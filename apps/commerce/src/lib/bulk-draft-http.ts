import type {MedusaRequest,MedusaResponse,AuthenticatedMedusaRequest} from '@medusajs/framework/http';
import {flowayDb,rows,type Database} from './floway-db';
import {parseBulkDraft,emptyBulkDraft,validBulkRevision,MAX_BULK_PHOTOS,type BulkDraft} from './bulk-draft';
import {stageAsset} from './core-assets';
import {decodeUpload} from './image-codec';
import {localS3} from './asset-store';
import {rateLimit} from './customer-auth';
type Stored={revision:string;draft:BulkDraft};
const actor=(req:MedusaRequest)=>(req as AuthenticatedMedusaRequest).auth_context.actor_id;
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
async function lockDraft(db:Database,owner:string):Promise<Stored>{
  await db.raw('insert into floway_core.bulk_draft(actor_id,revision,draft) values(?,0,?::jsonb) on conflict(actor_id) do nothing',[owner,JSON.stringify(emptyBulkDraft())]);
  const [stored]=await rows<Stored>(db,'select revision::text,draft from floway_core.bulk_draft where actor_id=? for update',[owner]);
  if(!stored||!parseBulkDraft(stored.draft))throw Error('Bulk draft unavailable');
  return stored;
}
async function save(db:Database,owner:string,draft:BulkDraft):Promise<Stored>{
  const [result]=await rows<Stored>(db,'update floway_core.bulk_draft set revision=revision+1,draft=?::jsonb,updated_at=now() where actor_id=? returning revision::text,draft',[JSON.stringify(draft),owner]);
  if(!result)throw Error('Bulk draft unavailable');return result;
}
export async function readBulkDraft(req:MedusaRequest,res:MedusaResponse){
  const [stored]=await rows<Stored>(flowayDb(req.scope),'select revision::text,draft from floway_core.bulk_draft where actor_id=?',[actor(req)]);
  res.json(stored??{revision:'0',draft:emptyBulkDraft()});
}
export async function writeBulkDraft(req:MedusaRequest,res:MedusaResponse){
  const b=record(req.body),draft=parseBulkDraft(b?.draft);
  if(!req.is('application/json')||!b||Object.keys(b).length!==2||!validBulkRevision(b.revision)||!draft){res.status(400).json({message:'Invalid bulk draft'});return;}
  const owner=actor(req),db=flowayDb(req.scope);
  const outcome=await db.transaction(async trx=>{
    const current=await lockDraft(trx,owner);
    if(current.revision!==b.revision)return {status:409,data:{message:'Bulk draft version conflict'}};
    // Only IDs already registered by the owner-scoped upload endpoint can enter
    // this draft. Neither arbitrary prior uploads nor another user's ID can be added.
    if(draft.photos.some(id=>!current.draft.photos.includes(id)))return {status:400,data:{message:'Unknown bulk photo'}};
    for(const id of draft.photos){
      const [asset]=await rows<{state:string}>(trx,'select state from floway_core.asset where id=? and owner=?',[id,owner]);
      if(!asset)return {status:400,data:{message:'Unknown bulk photo'}};
      if(draft.groups.some(g=>g.photos.includes(id))&&asset.state!=='ready')return {status:400,data:{message:'Grouped photo is not ready'}};
    }
    return {status:200,data:await save(trx,owner,draft)};
  });
  res.status(outcome.status).json(outcome.data);
}
export async function uploadBulkPhoto(req:MedusaRequest,res:MedusaResponse){
  const b=record(req.body),owner=actor(req),db=flowayDb(req.scope);
  if(!req.is('application/json')||!b||Object.keys(b).length!==2||!validBulkRevision(b.revision)){res.status(400).json({message:'Invalid bulk upload'});return;}
  let bytes:Buffer;try{bytes=decodeUpload(b.data);}catch{res.status(400).json({message:'Invalid image'});return;}
  // Reuse the same per-owner limit and decoder as A-01 (not a bypass).
  if(!await rateLimit(db,'asset:'+owner,20)){res.status(429).json({message:'Try again later'});return;}
  const outcome=await db.transaction(async trx=>{
    const current=await lockDraft(trx,owner);
    if(current.revision!==b.revision)return {status:409,data:{message:'Bulk draft version conflict'}};
    if(current.draft.stage!==1||current.draft.photos.length>=MAX_BULK_PHOTOS)return {status:409,data:{message:'Bulk photo limit or stage reached'}};
    // Nested stageAsset transaction shares the locked draft transaction; on
    // failure no asset registration/job/draft is committed. Quarantine blob
    // orphan behavior is unchanged from A-01.
    const asset=await stageAsset(trx,localS3(),owner,bytes);
    if(current.draft.photos.includes(asset.id))return {status:200,data:{...current,asset:{id:asset.id,state:asset.state}}};
    const stored=await save(trx,owner,{...current.draft,photos:[...current.draft.photos,asset.id]});
    return {status:202,data:{...stored,asset:{id:asset.id,state:asset.state}}};
  });
  res.status(outcome.status).json(outcome.data);
}
