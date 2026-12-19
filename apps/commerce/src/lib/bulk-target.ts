import type {MedusaRequest,MedusaResponse} from '@medusajs/framework/http';
import {ContainerRegistrationKeys} from '@medusajs/framework/utils';
import {createHash} from 'node:crypto';
import {flowayDb,type Database} from './floway-db';
import {catalogReadVersion,catalogReadCurrent} from './catalog-boundary';
import {orderedAssets} from './core-assets';
import {plainPrice} from './catalog-publication';
import {readProductDetails} from './product-details';
import {minorToRub} from './rub';
import {parseBulkDraft,emptyBulkFields,type BulkFields} from './bulk-draft';

type Row=Record<string,unknown>;
const obj=(x:unknown):Row|null=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x as Row:null;
const list=(x:unknown):Row[]|null=>Array.isArray(x)&&x.every(v=>obj(v))?x as Row[]:null;
function canonical(x:unknown):unknown{
  if(Array.isArray(x))return x.map(canonical);
  if(x instanceof Date)return x.toISOString();
  if(obj(x))return Object.fromEntries(Object.entries(x as Row).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));
  return x;
}
export async function bulkTarget(req:MedusaRequest,db:Database,id:string){
  const result=await req.scope.resolve(ContainerRegistrationKeys.QUERY).graph({entity:'product',fields:['id','title','description','status','metadata','updated_at','categories.id','variants.id','variants.title','variants.manage_inventory','variants.price_set.prices.id','variants.price_set.prices.amount','variants.price_set.prices.currency_code','variants.price_set.prices.min_quantity','variants.price_set.prices.max_quantity','variants.price_set.prices.rules_count','variants.price_set.prices.price_list_id'],filters:{id}});
  const p=obj(result.data[0]);if(result.data.length!==1||!p||p.id!==id)return null;
  const variants=list(p.variants),categories=list(p.categories);
  if(!variants||variants.length!==1||variants[0].manage_inventory!==false||typeof variants[0].id!=='string'||!categories||categories.length>1||typeof p.title!=='string'||!['draft','published'].includes(String(p.status)))return null;
  const priceSet=variants[0].price_set;
  const prices=priceSet===null?[]:list(obj(priceSet)?.prices);
  if(!prices||prices.length>1)return null;
  const minor=prices.length?plainPrice(prices[0]):null;
  if(prices.length&&(minor===null||typeof prices[0].id!=='string'))return null;
  const details=readProductDetails(p.metadata),metadata=obj(p.metadata)??{};
  // No silent destruction of unrecognized detail metadata.
  if(metadata.floway_details!=null&&!details)return null;
  const fields:BulkFields={...emptyBulkFields(),title:p.title,description:typeof p.description==='string'?p.description:'',price:minor===null?'':minorToRub(minor),category:categories.length?String(categories[0].id):'',composition:details?.composition??'',unit:details?.unit??'',visible:p.status==='published'&&metadata.floway_visible===true};
  const gallery=await orderedAssets(db,id);
  const stamp=createHash('sha256').update(JSON.stringify(canonical({p,gallery}))).digest('hex');
  // Validate exactly the same shape that will be persisted.
  const target={id,stamp,originalPhotos:gallery,mode:'keep' as const,gallery};
  if(!parseBulkDraft({stage:1,photos:[],groups:[{id:'00000000-0000-0000-0000-000000000000',photos:[],fields,target}]}))return null;
  return {fields,target,status:String(p.status) as 'draft'|'published',metadata,details,variantId:variants[0].id,priceId:prices.length?String(prices[0].id):null};
}
export async function readBulkTarget(req:MedusaRequest,res:MedusaResponse){
  const db=flowayDb(req.scope),epoch=await catalogReadVersion(db);
  if(epoch===null){res.status(409).json({message:'Catalog mutation pending'});return;}
  const result=await bulkTarget(req,db,req.params.id);
  if(!await catalogReadCurrent(db,epoch)){res.status(409).json({message:'Catalog changed'});return;}
  if(!result){res.status(409).json({message:'Product unavailable or not a simple catalog product'});return;}
  res.setHeader('Cache-Control','no-store');res.json({fields:result.fields,target:result.target});
}
