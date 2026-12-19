import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import type {Database} from './floway-db';
import {rows} from './floway-db';
import {receiptIdentity,REQUEST_HASH_SCHEME,type CatalogRequest} from './catalog-request';
export type NativeMutation={id:string;guarded:boolean};
type RequestRecord={entity:string;result:string;hash:string;action:string;scheme:string|null};
export async function previousCatalogRequest(db:Database,actor:string,request:CatalogRequest){
  const [record]=await rows<RequestRecord>(db,"select entity,result,action,change->>'requestHash' as hash,change->>'requestHashVersion' as scheme from floway_core.audit where actor=? and change->>'requestKey'=?",[actor,request.key]);
  if(!record)return null;
  const problem=receiptIdentity(record.scheme,record.hash,request);
  if(problem)return {code:problem};
  if(record.action==='catalog.request_abandon')return {code:'request_key_conflict'};
  // A replay never executes a workflow, even after offline reconciliation.
  return {code:'request_already_recorded',result:record.result,entity:record.entity};
}
export function requestAudit(request?:CatalogRequest){return request?{requestKey:request.key,requestHash:request.hash,requestHashVersion:REQUEST_HASH_SCHEME}:{};}
type Boundary={version:string;active:string|null};
async function boundary(db:Database):Promise<Boundary>{
  const [row]=await rows<Boundary>(db,'select version::text,active from floway_core.catalog_boundary where id=1 for update');
  if(!row)throw new Error('Catalog boundary not migrated');
  return row;
}
// Recovery is scoped to the authenticated actor. Lock the same fence as every
// admitted native/gallery write so absence cannot race a delayed original request.
export async function recoverCatalogRequest(db:Database,actor:string,request:CatalogRequest,expectedVersion:string,seal:boolean){
  return db.transaction(async trx=>{
    const gate=await boundary(trx);
    const [record]=await rows<RequestRecord>(trx,"select entity,result,action,change->>'requestHash' as hash,change->>'requestHashVersion' as scheme from floway_core.audit where actor=? and change->>'requestKey'=?",[actor,request.key]);
    if(record){
      const problem=receiptIdentity(record.scheme,record.hash,request);
      if(problem)return {code:problem};
      return record.action==='catalog.request_abandon'?{result:'rolled_back',abandoned:true}:{result:record.result,entity:record.entity};
    }
    if(BigInt(gate.version)>BigInt(expectedVersion))return {result:'not_applied'};
    if(gate.active||gate.version!==expectedVersion||!seal)return {result:'unrecorded'};
    // Explicit abandonment of an unrecorded request. Advance the monotonic
    // epoch and reserve the original key; a delayed request cannot now enter.
    await trx.raw("insert into floway_core.audit(id,actor,action,entity,result,change) values(?,?,?,'catalog','rolled_back',?::jsonb)",[randomUUID(),actor,'catalog.request_abandon',JSON.stringify({...requestAudit(request),expectedVersion})]);
    await trx.raw('update floway_core.catalog_boundary set version=version+1 where id=1');
    return {result:'rolled_back',abandoned:true};
  });
}
// Persist a pending record before native mutation. If the process crashes or the
// connection closes prematurely, leave pending and fail closed. Never auto-clear
// an uncertain native transaction based on elapsed time.
export async function beginNativeMutation(db:Database,actor:string,action:string,entity:string,keys:string[],guarded:boolean,expectedVersion?:string,request?:CatalogRequest):Promise<NativeMutation|null>{
  return db.transaction(async trx=>{
    if(guarded){
      const current=await boundary(trx);
      if(current.active||(expectedVersion!==undefined&&current.version!==expectedVersion))return null;
      if(request&&await previousCatalogRequest(trx,actor,request))return null;
    }
    const id=randomUUID();
    await trx.raw("insert into floway_core.audit(id,actor,action,entity,result,change) values(?,?,?,?,'pending',?::jsonb)",
      [id,actor,action,entity,JSON.stringify({fields:keys,...requestAudit(request)})]);
    if(guarded)await trx.raw('update floway_core.catalog_boundary set active=? where id=1',[id]);
    return {id,guarded};
  });
}
export async function finishNativeMutation(db:Database,mutation:NativeMutation,status:number,entity:string|null,provenRollback=false){
  await db.transaction(async trx=>{
    if(mutation.guarded){
      const current=await boundary(trx);
      if(current.active!==mutation.id)throw new Error('Catalog boundary mismatch');
    }
    const success=status>=200&&status<300;
    const result=success?'success':provenRollback?'rolled_back':'failed_or_unknown';
    const changed=await rows<{id:string}>(trx,`update floway_core.audit set result=?,entity=coalesce(?,entity),change=change||jsonb_build_object('httpStatus',?::integer)
      where id=? and result='pending' returning id`,[result,entity,status,mutation.id]);
    if(changed.length!==1)throw new Error('Audit transition mismatch');
    // An HTTP error does not prove rollback. Keep the marker until verified reconciliation.
    if(mutation.guarded&&(success||provenRollback))await trx.raw('update floway_core.catalog_boundary set active=null,version=version+1 where id=1');
  });
}
export type AvailabilityProof={id:string;product_id:string;catalog_version:string};
export type ProofResult={status:'busy'|'unavailable'}|{status:'available';proof:AvailabilityProof};
export async function proveAvailable(db:Database,productId:string,readVisible:()=>Promise<string[]>):Promise<ProofResult>{
  return db.transaction(async trx=>{
    const gate=await boundary(trx);
    if(gate.active)return {status:'busy'};
    // All supported catalog writes must claim this same boundary before native
    // workflows. Hold the row lock until the availability evidence is persisted.
    if(!(await readVisible()).includes(productId))return {status:'unavailable'};
    const [proof]=await rows<AvailabilityProof>(trx,'insert into floway_core.availability_probe(id,product_id,catalog_version) values(?,?,?::bigint) returning id,product_id,catalog_version::text',[randomUUID(),productId,gate.version]);
    return {status:'available',proof};
  });
}

/** Read token: no locks across native queries or HTTP/object-store I/O. */
export async function catalogReadVersion(db:Database):Promise<string|null>{
  const [row]=await rows<Boundary>(db,'select version::text,active from floway_core.catalog_boundary where id=1');
  return row&&row.active===null?row.version:null;
}
export async function startCatalogRead(db:Database):Promise<string|null>{
  // A normal native response can precede its audit commit by a few milliseconds.
  for(let i=0;i<20;i++){
    const version=await catalogReadVersion(db);
    if(version!==null)return version;
    await sleep(50);
  }
  return null;
}
export async function catalogReadCurrent(db:Database,version:string):Promise<boolean>{
  return (await catalogReadVersion(db))===version;
}
// Gallery writes are atomic in our own schema, so no durable pending marker is needed.
// Native writes and reads observe the same version/active row.
export async function galleryMutation<T>(db:Database,work:(trx:Database)=>Promise<T>,expectedVersion?:string):Promise<T>{
  return db.transaction(async trx=>{
    const current=await boundary(trx);
    if(current.active)throw new Error('Catalog mutation pending');
    if(expectedVersion!==undefined&&current.version!==expectedVersion)throw new Error('Catalog version conflict');
    const result=await work(trx);
    await trx.raw('update floway_core.catalog_boundary set version=version+1 where id=1');
    return result;
  });
}
