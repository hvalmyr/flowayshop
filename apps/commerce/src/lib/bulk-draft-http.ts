import type {MedusaRequest,MedusaResponse,AuthenticatedMedusaRequest} from '@medusajs/framework/http';
import {flowayDb,rows,type Database} from './floway-db';
import {parseBulkDraft,emptyBulkDraft,validBulkRevision,MAX_BULK_PHOTOS,type BulkDraft} from './bulk-draft';
import {stageAsset} from './core-assets';
import {decodeUpload} from './image-codec';
import {localS3} from './asset-store';
import {rateLimit} from './customer-auth';
import {ContainerRegistrationKeys} from '@medusajs/framework/utils';
import {createProductsWorkflow,updateProductsWorkflow} from '@medusajs/medusa/core-flows';
import {randomUUID} from 'node:crypto';
import {beginNativeMutation,finishNativeMutation,catalogReadVersion,previousCatalogRequest} from './catalog-boundary';
import {catalogRequest} from './catalog-request';
import {MANAGED} from './catalog-publication';
import {prepareBulkFields} from './bulk-apply';
import {bulkTarget} from './bulk-target';
import {rubToMinor} from './rub';
type Stored={revision:string;draft:BulkDraft};
const actor=(req:MedusaRequest)=>(req as AuthenticatedMedusaRequest).auth_context.actor_id;
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
async function lockDraft(db:Database,owner:string):Promise<Stored>{
  await db.raw('insert into floway_core.bulk_draft(actor_id,revision,draft) values(?,0,?::jsonb) on conflict(actor_id) do nothing',[owner,JSON.stringify(emptyBulkDraft())]);
  const [stored]=await rows<Stored>(db,'select revision::text,draft from floway_core.bulk_draft where actor_id=? for update',[owner]);
  if(!stored||!parseBulkDraft(stored.draft))throw Error('Bulk draft unavailable');
  return stored;
}
async function applying(db:Database,owner:string):Promise<boolean>{
  const active=await rows<{id:string}>(db,"select a.id from floway_core.catalog_boundary b join floway_core.audit a on a.id=b.active where b.id=1 and a.actor=? and a.action in ('products.bulk_create','products.bulk_update')",[owner]);
  return active.length>0;
}
async function save(db:Database,owner:string,draft:BulkDraft):Promise<Stored>{
  const [result]=await rows<Stored>(db,'update floway_core.bulk_draft set revision=revision+1,draft=?::jsonb,updated_at=now() where actor_id=? returning revision::text,draft',[JSON.stringify(draft),owner]);
  if(!result)throw Error('Bulk draft unavailable');return result;
}
export async function readBulkDraft(req:MedusaRequest,res:MedusaResponse){
  const [stored]=await rows<Stored>(flowayDb(req.scope),'select revision::text,draft from floway_core.bulk_draft where actor_id=?',[actor(req)]);
  res.setHeader('Cache-Control','no-store');
  const blocked=await applying(flowayDb(req.scope),actor(req));
  res.json({...(stored??{revision:'0',draft:emptyBulkDraft()}),...(blocked?{blocked:true}:{})});
}
export async function writeBulkDraft(req:MedusaRequest,res:MedusaResponse){
  const b=record(req.body),draft=parseBulkDraft(b?.draft);
  if(!req.is('application/json')||!b||Object.keys(b).length!==2||!validBulkRevision(b.revision)||!draft){res.status(400).json({message:'Invalid bulk draft'});return;}
  const owner=actor(req),db=flowayDb(req.scope);
  const outcome=await db.transaction(async trx=>{
    const current=await lockDraft(trx,owner);
    if(await applying(trx,owner))return {status:409,data:{message:'Bulk apply pending or uncertain; reconciliation required'}};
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
  if(!await rateLimit(db,'asset:'+owner,20)){res.setHeader('Retry-After','60');res.status(429).json({message:'Try again later'});return;}
  const outcome=await db.transaction(async trx=>{
    const current=await lockDraft(trx,owner);
    if(await applying(trx,owner))return {status:409,data:{message:'Bulk apply pending or uncertain; reconciliation required'}};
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

// One explicit group at a time. The draft lock and catalog fence prevent both
// competing draft edits and native writes; the receipt survives process loss.
export async function applyBulkGroup(req:MedusaRequest,res:MedusaResponse){
  const b=record(req.body),owner=actor(req),db=flowayDb(req.scope);
  if(!req.is('application/json')||!b||Object.keys(b).length!==3||!validBulkRevision(b.revision)||typeof b.groupId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(b.groupId)||typeof b.channel!=='string'||(b.channel!==''&&!/^sc_[A-Za-z0-9]+$/.test(b.channel))){
    res.status(400).json({message:'Invalid bulk apply'});return;
  }
  const groupId=b.groupId,channel=b.channel,query=req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const prepared=await db.transaction(async trx=>{
    const current=await lockDraft(trx,owner);
    if(await applying(trx,owner))return {error:'Bulk apply pending or uncertain; reconciliation required',status:409} as const;
    if(current.revision!==b.revision||current.draft.stage!==2)return {error:'Bulk draft version or stage conflict',status:409} as const;
    const group=current.draft.groups.find(g=>g.id===groupId);
    if(!group)return {error:'Unknown bulk group',status:400} as const;
    const epoch=await catalogReadVersion(trx);
    if(epoch===null)return {error:'Catalog mutation pending',status:409} as const;
    const target=group.target?await bulkTarget(req,trx,group.target.id):null;
    if(group.target&&(!target||target.target.stamp!==group.target.stamp||target.target.originalPhotos.join(',')!==group.target.originalPhotos.join(',')))return {error:'Existing product changed; select it again',status:409} as const;
    let fields;try{fields=prepareBulkFields(group.fields);}catch{return {error:'Invalid fields; check title, price, category, composition and unit',status:400} as const;}
    const gallery=group.target?.gallery??group.photos;
    const galleryChanged=!target||gallery.join(',')!==target.target.originalPhotos.join(',');
    const finalStatus: 'draft'|'published'=fields.visible?'published':target?.status??'draft';
    const details=fields.details?{...target?.details,...fields.details}:null;
    if(finalStatus==='published'&&(!fields.description||!fields.category||!details||fields.amount===null||!gallery.length||(details.oldPriceMinor!==undefined&&details.oldPriceMinor<=rubToMinor(String(fields.amount)))))return {error:'Published product requires complete valid fields and ready gallery',status:400} as const;
    // Do not discard existing optional detailed attributes through a partial edit.
    if(target?.details&&!details)return {error:'Cannot clear existing product details',status:400} as const;
    if(!target){
      if(!channel)return {error:'Sales channel required',status:400} as const;
      const channels=await query.graph({entity:'sales_channel',fields:['id','is_disabled'],filters:{id:channel}});
      if(channels.data.length!==1||channels.data[0]?.is_disabled===true)return {error:'Sales channel unavailable',status:400} as const;
    }
    if(fields.category){
      const categories=await query.graph({entity:'product_category',fields:['id'],filters:{id:fields.category}});
      if(categories.data.length!==1)return {error:'Category unavailable',status:400} as const;
    }
    for(const id of galleryChanged?gallery:group.photos){
      const assets=await rows<{id:string}>(trx,"select id from floway_core.asset where id=? and owner=? and state='ready'",[id,owner]);
      if(assets.length!==1)return {error:'Photo unavailable',status:400} as const;
    }
    const receipt=catalogRequest(groupId,'/floway/staff/catalog/bulk/apply',epoch,{revision:b.revision,group,channel});
    if(await previousCatalogRequest(trx,owner,receipt))return {error:'Group already recorded; reload or reconcile',status:409} as const;
    const pending=await beginNativeMutation(trx,owner,target?'products.bulk_update':'products.bulk_create',target?.target.id??groupId,['bulk_group'],true,epoch,receipt);
    if(!pending)return {error:'Catalog changed or mutation pending',status:409} as const;
    return {current,group,fields,pending,target,gallery,galleryChanged,finalStatus,details} as const;
  });
  if('error' in prepared){res.status(prepared.status!).json({message:prepared.error});return;}
  const {current,group,fields,pending,target,gallery,galleryChanged,finalStatus,details}=prepared;
  let productId:string|null=null;
  try{
    const metadata={ ...target?.metadata,[MANAGED]:true,floway_visible:false,...(details?{floway_details:details}:{}) };
    if(target){productId=target.target.id;}else{
    const {result}=await createProductsWorkflow(req.scope).run({input:{products:[{
      title:fields.title,description:fields.description,status:'draft',handle:'floway-'+randomUUID(),metadata,
      category_ids:fields.category?[fields.category]:[],sales_channels:[{id:channel}],
      options:[{title:'Default',values:['Default']}],
      variants:[{title:'Default',manage_inventory:false,options:{Default:'Default'},prices:fields.amount===null?[]:[{currency_code:'rub',amount:fields.amount}]}]
    }]}});
    productId=result[0]?.id??null;if(!productId)throw Error('Product identity unavailable');
    }
    if(galleryChanged)await db.transaction(async trx=>{
      const [gate]=await rows<{active:string}>(trx,'select active from floway_core.catalog_boundary where id=1 for update');
      if(gate?.active!==pending.id)throw Error('Catalog boundary mismatch');
      if(target)await trx.raw('delete from floway_core.product_asset where product_id=?',[productId]);
      for(const [rank,id] of gallery.entries())await trx.raw('insert into floway_core.product_asset(product_id,asset_id,rank) values(?,?,?)',[productId,id,rank]);
      // Record the created native ID before the optional publish step, for offline reconciliation.
      await trx.raw("update floway_core.audit set entity=? where id=? and result='pending'",[productId,pending.id]);
    });
    if(target){
      const changedPrice=(fields.amount===null?'':String(fields.amount))!==(target.fields.price===''?'':String(Number(target.fields.price)));
      const variants=changedPrice?[{id:target.variantId,prices:fields.amount===null?[]:[{...(target.priceId?{id:target.priceId}:{}),currency_code:'rub',amount:fields.amount}]}]:undefined;
      await updateProductsWorkflow(req.scope).run({input:{products:[{id:productId!,title:fields.title,description:fields.description,status:finalStatus,metadata:{...metadata,floway_visible:fields.visible},category_ids:fields.category?[fields.category]:[],...(variants?{variants}:{})}]}});
    }else if(fields.visible)await updateProductsWorkflow(req.scope).run({input:{products:[{id:productId!,status:'published',metadata:{...metadata,floway_visible:true}}]}});
    const resultDraft=await db.transaction(async trx=>{
      const locked=await lockDraft(trx,owner);
      if(locked.revision!==current.revision)throw Error('Bulk draft changed during apply');
      const groups=locked.draft.groups.filter(g=>g.id!==group.id);
      const photos=locked.draft.photos.filter(id=>!group.photos.includes(id));
      const saved=await save(trx,owner,{stage:groups.length?2:1,groups,photos});
      await finishNativeMutation(trx,pending,200,productId);
      return saved;
    });
    res.json({...resultDraft,productId});
  }catch{
    // Do not infer native rollback or automatically re-enter the workflow.
    await finishNativeMutation(db,pending,500,productId);
    res.status(500).json({message:'Bulk apply outcome uncertain; reconciliation required'});
  }
}

// Receipt projection for the authenticated owner only. A lost response cannot
// cause a second create; absence is not a proof of failure.
export async function readBulkReceipt(req:MedusaRequest,res:MedusaResponse){
  const key=req.params.id;
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(key)){res.status(400).json({message:'Invalid group ID'});return;}
  const [receipt]=await rows<{result:string;entity:string}>(flowayDb(req.scope),"select result,entity from floway_core.audit where actor=? and change->>'requestKey'=? and action in ('products.bulk_create','products.bulk_update')",[actor(req),key]);
  res.setHeader('Cache-Control','no-store');res.json(receipt?{result:receipt.result,productId:receipt.result==='success'?receipt.entity:null}:{result:'unrecorded',productId:null});
}
