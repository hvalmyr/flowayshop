import {createHash,randomUUID} from 'node:crypto';
import type {Database} from './floway-db';
import {rows} from './floway-db';
import {galleryMutation,previousCatalogRequest,requestAudit} from './catalog-boundary';
import type {CatalogRequest} from './catalog-request';
import type {AssetStore} from './asset-store';
import {InvalidImage,sanitizeRaster,MAX_IMAGE_BYTES} from './image-codec';
import {enqueueJob,claimJob,finishJob} from './core-jobs';
import type {Job} from './core-jobs';
export type Asset={id:string;owner:string;digest:string;state:'staged'|'ready'|'failed';original_key:string;derivative_key:string};
const hash=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex');
export const assetId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export async function stageAsset(db:Database,store:AssetStore,owner:string,bytes:Buffer):Promise<Asset>{
  if(!owner||bytes.length>MAX_IMAGE_BYTES)throw new Error('Invalid upload');
  const digest=hash(bytes),prefix=hash(owner),original='original/'+prefix+'/'+digest,derivative='derivative/'+prefix+'/'+digest+'.webp';
  const [existing]=await rows<Asset>(db,'select * from floway_core.asset where owner=? and digest=?',[owner,digest]);
  if(existing)return existing;
  // Quarantine bytes first. A crash before DB insert may leave an orphan, never a public file.
  await store.put(original,bytes,'application/octet-stream');
  return db.transaction(async trx=>{
    const [asset]=await rows<Asset>(trx,`insert into floway_core.asset(id,owner,digest,state,original_key,derivative_key)
      values(?,?,?,'staged',?,?) on conflict(owner,digest) do update set digest=excluded.digest returning *`,
      [randomUUID(),owner,digest,original,derivative]);
    await enqueueJob(trx,'asset',asset.id,{id:asset.id},3);
    return asset;
  });
}
export async function claimAsset(db:Database,leaseSeconds=60){return claimJob(db,'asset',leaseSeconds);}
export async function processAsset(db:Database,store:AssetStore,job:Job){
  const payload=job.payload as {id?:unknown};if(!payload||!assetId(payload.id))throw new Error('Invalid asset job');
  const [asset]=await rows<Asset>(db,'select * from floway_core.asset where id=?',[payload.id]);
  if(!asset)throw new Error('Asset not found');
  let state:'ready'|'failed'='ready';
  try{
    const original=await store.get(asset.original_key);
    if(hash(original)!==asset.digest)throw new InvalidImage();
    const sanitized=await sanitizeRaster(original);
    await store.put(asset.derivative_key,sanitized,'image/webp');
  }catch(error){
    if(error instanceof InvalidImage)state='failed';
    else{
      await db.transaction(async trx=>{
        if(await finishJob(trx,job,false)&&job.attempts>=job.max_attempts)await trx.raw("update floway_core.asset set state='failed' where id=? and state='staged'",[asset.id]);
      });
      return;
    }
  }
  await db.transaction(async trx=>{
    // Fencing and asset publication state are committed together.
    if(!await finishJob(trx,job,true))return;
    await trx.raw("update floway_core.asset set state=? where id=? and state='staged'",[state,asset.id]);
  });
}
export async function orderedAssets(db:Database,productId:string):Promise<string[]>{
  const result=await rows<{asset_id:string}>(db,`select pa.asset_id from floway_core.product_asset pa join floway_core.asset a on a.id=pa.asset_id
    where pa.product_id=? and a.state='ready' order by pa.rank`,[productId]);
  return result.map(r=>r.asset_id);
}
export async function replaceAssets(db:Database,productId:string,ids:string[],actor:string,expectedVersion?:string,request?:CatalogRequest,beforeReplace?:()=>Promise<void>){
  if(ids.length>50||new Set(ids).size!==ids.length||ids.some(x=>!assetId(x)))throw new Error('Invalid gallery');
  await galleryMutation(db,async trx=>{
    if(request&&await previousCatalogRequest(trx,actor,request))throw new Error('Request already recorded');
    if(beforeReplace)await beforeReplace();
    for(const id of ids){
      const [asset]=await rows<Asset>(trx,"select * from floway_core.asset where id=? and owner=? and state='ready'",[id,actor]);
      if(!asset)throw new Error('Asset unavailable');
    }
    await trx.raw('delete from floway_core.product_asset where product_id=?',[productId]);
    for(let i=0;i<ids.length;i++)await trx.raw('insert into floway_core.product_asset(product_id,asset_id,rank) values(?,?,?)',[productId,ids[i],i]);
    await trx.raw("insert into floway_core.audit(id,actor,action,entity,result,change) values(?,?,?,?,'success',?::jsonb)",
      [randomUUID(),actor,'gallery.replace',productId,JSON.stringify({count:ids.length,...requestAudit(request)})]);
  },expectedVersion);
}
export async function findPublicAsset(db:Database,id:string,visibleIds:readonly string[]):Promise<Asset|null>{
  if(!assetId(id)||!visibleIds.length)return null;
  const [asset]=await rows<Asset>(db,"select * from floway_core.asset where id=? and state='ready'",[id]);
  if(!asset)return null;
  const links=await rows<{product_id:string}>(db,'select product_id from floway_core.product_asset where asset_id=?',[id]);
  const visible=new Set(visibleIds);return links.some(l=>visible.has(l.product_id))?asset:null;
}

export type AssetStatus={id:string;state:Asset['state'];job:{state:string;attempts:number;maxAttempts:number;error:string|null}};
export async function inspectAsset(db:Database,id:string,owner:string):Promise<AssetStatus|null>{
  const [a]=await rows<{id:string;state:Asset['state'];job_state:string;attempts:number;max_attempts:number;last_error:string|null}>(db,
    `select a.id,a.state,j.state as job_state,j.attempts,j.max_attempts,j.last_error
      from floway_core.asset a join floway_core.job j on j.kind='asset' and j.dedup_key=a.id::text
      where a.id=? and a.owner=?`,[id,owner]);
  if(!a)return null;
  return {id:a.id,state:a.state==='staged'&&a.job_state==='dead'?'failed':a.state,job:{state:a.job_state,attempts:a.attempts,maxAttempts:a.max_attempts,error:a.last_error}};
}
// Only exhausted transient work can be retried. Invalid decoded content is terminal
// (job done, asset failed). Same durable job, object keys and dedup identity.
export async function retryAsset(db:Database,id:string,owner:string):Promise<boolean>{
  return db.transaction(async trx=>{
    const changed=await rows<{id:string}>(trx,`update floway_core.job j set state='queued',attempts=0,available_at=now(),lease_until=null,fence=null,last_error=null
      where j.kind='asset' and j.dedup_key=? and j.state='dead' and j.last_error in ('handler_failed','lease_expired')
      and exists(select 1 from floway_core.asset a where a.id=? and a.owner=? and a.state in ('staged','failed')) returning j.id`,[id,id,owner]);
    if(!changed.length)return false;
    await trx.raw("update floway_core.asset set state='staged' where id=? and owner=?",[id,owner]);
    await trx.raw("insert into floway_core.audit(id,actor,action,entity,result,change) values(?,?,?,?,'success',?::jsonb)",
      [randomUUID(),owner,'asset.retry',id,JSON.stringify({jobId:changed[0].id})]);
    return true;
  });
}

// Single bounded query for the Store projection; native arbitrary URLs are never public.
export async function galleriesForProducts(db:Database,ids:string[]):Promise<Map<string,string[]>>{
  if(!ids.length)return new Map();
  const result=await db('floway_core.product_asset as pa').join('floway_core.asset as a','a.id','pa.asset_id')
    .whereIn('pa.product_id',ids).where('a.state','ready').select('pa.product_id','pa.asset_id').orderBy('pa.rank','asc');
  const out=new Map<string,string[]>();
  for(const row of result){const id=String(row.product_id),list=out.get(id)??[];list.push(String(row.asset_id));out.set(id,list);}
  return out;
}
