import {env} from 'node:process';
import {assetId,category,categoryId,product,productId,regionId,record,parseJson,type Category,type Product} from '../catalog';
import {error} from '@sveltejs/kit';
const fields='id,title,description,origin_country';
const pricedFields=fields+',*variants.calculated_price';
export const pageSize=24;
export function config(){
  const origin=new URL(env.MEDUSA_BACKEND_URL??'');
  if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||!env.MEDUSA_PUBLISHABLE_KEY)throw new Error('Store unavailable');
  return {origin,key:env.MEDUSA_PUBLISHABLE_KEY,region:regionId(env.MEDUSA_REGION_ID)?env.MEDUSA_REGION_ID:null};
}
export async function upstream(path:string,params?:URLSearchParams){
  const c=config(),url=new URL(path,c.origin);if(url.origin!==c.origin.origin)throw new Error('Invalid origin');
  if(params)url.search=params.toString();
  return fetch(url,{headers:{'x-publishable-api-key':c.key},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
}
export async function body(response:Response,limit=4*1024*1024):Promise<Uint8Array>{
  if(!response.body)throw new Error('Empty response');
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>limit)throw new Error('Response too large');chunks.push(value)}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  const out=new Uint8Array(total);let at=0;for(const c of chunks){out.set(c,at);at+=c.length}return out;
}
export type ReadFence={version?:string};
export async function json(path:string,params?:URLSearchParams,missing=false,fence?:ReadFence){
  return responseJson(await upstream(path,params),missing,fence);
}
async function responseJson(r:Response,missing=false,fence?:ReadFence){
  if(missing&&r.status===404)return null;
  if(!r.ok||!r.headers.get('content-type')?.includes('application/json'))throw new Error('Store unavailable');
  if(fence){const version=r.headers.get('x-floway-catalog-version');if(!version||!/^\d+$/.test(version)||fence.version!==undefined&&fence.version!==version)throw new Error('Catalog changed');fence.version=version;}
  return record(parseJson(new TextDecoder().decode(await body(r))));
}
// Never request calculated prices with an implicit/default region. A missing
// configured region is a price-unavailable state, not a catalog outage.
// Retry only the pinned native INVALID_DATA response for a nonexistent region;
// never recover an authorization, transport, catalog-fence or other API error.
async function productRead(path:string,params:URLSearchParams,missing=false,fence:ReadFence={}){
  const region=config().region;
  params.set('fields',fields);
  if(!region)return {data:await json(path,params,missing,fence),priced:false};
  params.set('fields',pricedFields);
  params.set('region_id',region);
  const r=await upstream(path,params);
  if(r.status===400&&r.headers.get('content-type')?.includes('application/json')){
    const failure=record(parseJson(new TextDecoder().decode(await body(r,64*1024))));
    if(failure.type!=='invalid_data'||failure.message!==`Region with id ${region} not found when populating the pricing context`)throw new Error('Store unavailable');
    params.delete('region_id');params.set('fields',fields);
    return {data:await json(path,params,missing,fence),priced:false};
  }
  return {data:await responseJson(r,missing,fence),priced:true};
}
function paginated<T>(data:Record<string,unknown>,key:string,decode:(v:unknown)=>T,offset:number,limit:number){
  const list=data[key],count=data.count;
  if(!Array.isArray(list)||list.length>limit||typeof count!=='number'||!Number.isSafeInteger(count)||count<0||count>10000||data.offset!==offset||data.limit!==limit||list.length!==Math.min(limit,Math.max(0,count-offset)))throw new Error('Invalid pagination');
  return {items:list.map(decode),count};
}
export async function categories(fence:ReadFence={}):Promise<Category[]>{
  const all:Category[]=[];let expected:number|undefined;const deadline=Date.now()+15000;
  for(let offset=0;offset<10000;offset+=100){
    const p=new URLSearchParams({fields:'id,name,handle,parent_category_id,rank',limit:'100',offset:String(offset),order:'id'});
    if(Date.now()>deadline)throw new Error('Catalog timeout');
    const data=await json('/store/product-categories',p,false,fence);if(!data)throw new Error('Invalid categories');
    const page=paginated(data,'product_categories',category,offset,100);
    if(expected!==undefined&&expected!==page.count)throw new Error('Catalog changed');
    expected=page.count;all.push(...page.items);if(all.length>=page.count)break;
  }
  const ids=new Set(all.map(c=>c.id));if(ids.size!==all.length||all.some(c=>c.parentId&&!ids.has(c.parentId)))throw new Error('Invalid category tree');return all;
}
export async function products(input:{offset?:number;limit?:number;category?:string[];q?:string}={},fence:ReadFence={}){
  const offset=input.offset??0,limit=input.limit??pageSize,params=new URLSearchParams({offset:String(offset),limit:String(limit),order:'id'});
  if(input.category){if(input.category.length>100||input.category.some(v=>!categoryId(v)))throw new Error('Invalid category');for(const id of input.category)params.append('category_id[]',id)}
  if(input.q)params.set('q',input.q);
  const {data,priced}=await productRead('/store/products',params,false,fence);if(!data)throw new Error('Invalid products');
  return paginated(data,'products',v=>product(v,priced),offset,limit);
}
export async function detail(id:string):Promise<Product|null>{
  if(!productId(id))return null;
  const {data,priced}=await productRead('/store/products/'+id,new URLSearchParams(),true);if(!data)return null;const item=product(data.product,priced);
  if(item.id!==id)throw new Error('Invalid product');return item;
}
export function noStore(setHeaders:(headers:Record<string,string>)=>void){setHeaders({'cache-control':'no-store'});}
export function unavailable():never{error(503,'Временно недоступно');}
export async function derivative(id:string){
  if(!assetId(id))return new Response(null,{status:404,headers:{'cache-control':'no-store'}});
  try{const r=await upstream('/floway/images/'+id);if(r.status===404)return new Response(null,{status:404,headers:{'cache-control':'no-store'}});
    if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='image/webp')throw new Error('Unavailable');
    const bytes=await body(r,20*1024*1024);
    if(bytes.length<12||new TextDecoder().decode(bytes.slice(0,4))!=='RIFF'||new TextDecoder().decode(bytes.slice(8,12))!=='WEBP')throw new Error('Invalid image');
    return new Response(bytes.buffer as ArrayBuffer,{headers:{'content-type':'image/webp','cache-control':'no-store','x-content-type-options':'nosniff'}});
  }catch{return new Response(null,{status:503,headers:{'cache-control':'no-store'}})}
}

export async function publicIds(fence:ReadFence):Promise<string[]>{
  const ids:string[]=[];let expected:number|undefined;const deadline=Date.now()+15000;
  for(let offset=0;offset<10000;offset+=100){
    if(Date.now()>deadline)throw new Error('Catalog timeout');
    const params=new URLSearchParams({fields:'id',offset:String(offset),limit:'100',order:'id'});
    const data=await json('/store/products',params,false,fence);if(!data)throw new Error('Invalid products');
    const result=paginated(data,'products',v=>{const id=record(v).id;if(!productId(id))throw new Error('Invalid product');return id},offset,100);
    if(expected!==undefined&&expected!==result.count)throw new Error('Catalog changed');expected=result.count;
    ids.push(...result.items);if(ids.length>=result.count)break;
  }
  if(new Set(ids).size!==ids.length)throw new Error('Invalid products');return ids;
}
