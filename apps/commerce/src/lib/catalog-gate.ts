import type { MedusaRequest, MedusaResponse, MedusaNextFunction } from '@medusajs/framework/http';
import { ContainerRegistrationKeys } from '@medusajs/framework/utils';
import { availabilityPolicy } from './availability';
import {flowayDb} from './floway-db';
import {startCatalogRead,catalogReadCurrent} from './catalog-boundary';
import {galleriesForProducts} from './core-assets';
import { readProductDetails } from './product-details';

type Category = { id: string; parent_category_id: string | null; is_active: boolean; is_internal: boolean };
type Product = { id: string; title?: string; status: string; metadata: Record<string, unknown> | null; categories: { id: string }[] | null };
const limit = 10000;

// M1 bounded snapshot; never silently truncate a policy decision. Rework before a larger catalog.
export async function snapshot(req: MedusaRequest, products: boolean, literalQuery='') {
  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const c = await query.graph({
    entity: 'product_category',
    fields: ['id','parent_category_id','is_active','is_internal'],
    pagination: { skip: 0, take: limit + 1 },
  });
  const categories = c.data as unknown as Category[];
  if (categories.length > limit || (c.metadata?.count ?? 0) > limit) throw new Error('Catalog policy capacity exceeded');
  const policy = availabilityPolicy(categories.map(c => ({
    id: c.id, parentId: c.parent_category_id, enabled: c.is_active === true && c.is_internal === false
  })));
  const active = categories.filter(c => policy.active(c.id)).map(c => c.id);
  if (!products) return active;
  const p = await query.graph({
    entity: 'product', fields: ['id','status','metadata','categories.id',...(literalQuery?['title']:[])],
    filters: {status:'published'}, pagination: {skip:0,take:limit+1},
  });
  const rows = p.data as unknown as Product[];
  if (rows.length > limit || (p.metadata?.count ?? 0) > limit) throw new Error('Catalog policy capacity exceeded');
  // Search only the public title, literally, within the already bounded
  // authoritative snapshot. Native category/sales-channel filters and pagination
  // still run on the resulting ID intersection. No SKU/barcode or LIKE patterns.
  return rows.filter(p => (!literalQuery||(typeof p.title==='string'&&p.title.toLocaleLowerCase('ru').includes(literalQuery))) && readProductDetails(p.metadata) !== null && policy.visible({
    status:p.status, visible:p.metadata?.floway_visible === true,
    categoryIds:(p.categories ?? []).map(c => c.id)
  })).map(p => p.id);
}

const productFields = new Set([
  'id','title','subtitle','description','handle','thumbnail','collection_id','origin_country','length',
  'images.id','images.url','images.rank','variants.id','variants.title','variants.calculated_price',
  'variants.calculated_price.*','*variants.calculated_price','variants.options.id','variants.options.value'
]);
const categoryFields = new Set(['id','name','description','handle','rank','parent_category_id']);
function narrowFields(req: MedusaRequest, fields: Set<string>) {
  // Medusa prepareListQuery normalizes *relation to relation.* before this middleware.
  const wanted = req.queryConfig.fields.flatMap(f => {
    if (fields.has(f)) return [f];
    if (fields === productFields && f === 'variants.*') return ['variants.id','variants.title'];
    if (fields === productFields && f === 'images.*') return ['images.id','images.url','images.rank'];
    if (fields === productFields && f === 'variants.options.*') return ['variants.options.id','variants.options.value'];
    return [];
  });
  if (wanted.some(f => f.startsWith('variants.'))) wanted.push('variants.id');
  req.queryConfig.fields = [...new Set(['id', ...wanted])];
}
function narrowIds(allowed: string[], filter: unknown): string[] {
  if (filter === undefined) return allowed;
  const requested = typeof filter === 'string' ? [filter] : Array.isArray(filter) && filter.every(v => typeof v === 'string') ? filter : [];
  const set = new Set(requested);
  return allowed.filter(id => set.has(id));
}
export function catalogGate(products: boolean, detail: boolean) {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    const db=flowayDb(req.scope),version=await startCatalogRead(db);
    if(version===null){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
    // Native handlers serialize through res.json. Delay successful JSON until the
    // complete projection has been checked against the initial stable version.
    // A changed/active version discards the entire response, not just its IDs.
    const sendJson=res.json.bind(res);
    res.json=((body:unknown)=>{
      if(res.statusCode>=400)return sendJson(body);
      void catalogReadCurrent(db,version).then(current=>{
        if(res.destroyed||res.headersSent)return;
        if(!current){res.status(503);sendJson({message:'Catalog temporarily unavailable'});return;}
        // Public read epoch, not an authorization credential. Allows the BFF to
        // reject mixed category/product pages and multi-page sitemap snapshots.
        res.setHeader('X-Floway-Catalog-Version',version);
        sendJson(body);
      }).catch(()=>{
        if(!res.destroyed&&!res.headersSent){res.status(503);sendJson({message:'Catalog temporarily unavailable'});}
      });
      return res;
    }) as typeof res.json;
    let literalQuery='';
    if(products&&req.filterableFields?.q!==undefined){
      const q=req.filterableFields.q;
      if(typeof q!=='string'||q.length>120||/[\u0000-\u001f\u007f]/u.test(q)){res.status(400).json({message:'Invalid search query'});return;}
      literalQuery=q.trim().toLocaleLowerCase('ru');
      // Do not let the native free-text filter widen matching to private variant fields.
      delete req.filterableFields.q;
    }
    const allowed = await snapshot(req, products, literalQuery);
    const ids = narrowIds(allowed, req.filterableFields?.id);
    narrowFields(req, products ? productFields : categoryFields);
    if (products) {
      // Read private metadata internally; expose only the typed projection.
      req.queryConfig.fields.push('metadata');
      const galleries=await galleriesForProducts(flowayDb(req.scope),ids);
      const originalJson = res.json.bind(res);
      const project = (row: unknown) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
        const { metadata,images:_nativeImages,thumbnail:_nativeThumbnail,...rest } = row as Record<string, unknown>;
        const images=(galleries.get(String(rest.id))??[]).map((id,rank)=>({id,rank,url:'/floway/images/'+id}));
        return { ...rest, details: readProductDetails(metadata),images,thumbnail:images[0]?.url??null };
      };
      res.json = ((body: unknown) => {
        if (body && typeof body === 'object' && !Array.isArray(body)) {
          const value = body as Record<string, unknown>;
          if (Array.isArray(value.products)) body = { ...value, products: value.products.map(project) };
          else if (value.product) body = { ...value, product: project(value.product) };
        }
        return originalJson(body);
      }) as typeof res.json;
    }
    if (detail) {
      if (!ids.includes(req.params.id)) { res.status(404).json({message:'Not found'}); return; }
      req.filterableFields = {...req.filterableFields, id:req.params.id};
    } else {
      if (ids.length === 0) {
        res.json({[products ? 'products' : 'product_categories']:[],count:0,offset:req.queryConfig.pagination?.skip ?? 0,limit:req.queryConfig.pagination?.take ?? 50});
        return;
      }
      req.filterableFields = {...req.filterableFields,id:ids};
    }
    next();
  };
}

// No unimplemented public routes during M1. Customer endpoints remain for the disposable
// actor-isolation probe; F-05 must replace password-based customer authentication.
export function storeM1Boundary(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const path = req.originalUrl.split('?')[0];
  const method = req.method;
  if (method === 'GET' && /^\/store\/(products|product-categories)(\/[A-Za-z0-9_-]+)?\/?$/.test(path)) { next(); return; }

  res.status(404).json({message:'Not found'});
}
