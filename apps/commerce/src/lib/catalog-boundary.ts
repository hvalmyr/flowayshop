import {randomUUID} from 'node:crypto';
import type {Database} from './floway-db';
import {rows} from './floway-db';
export type NativeMutation={id:string;guarded:boolean};
type Boundary={version:string;active:string|null};
async function boundary(db:Database):Promise<Boundary>{
  const [row]=await rows<Boundary>(db,'select version::text,active from floway_core.catalog_boundary where id=1 for update');
  if(!row)throw new Error('Catalog boundary not migrated');
  return row;
}
// Persist a pending record before native mutation. If the process crashes or the
// connection closes prematurely, leave pending and fail closed. Never auto-clear
// an uncertain native transaction based on elapsed time.
export async function beginNativeMutation(db:Database,actor:string,action:string,entity:string,keys:string[],guarded:boolean):Promise<NativeMutation|null>{
  return db.transaction(async trx=>{
    if(guarded&&(await boundary(trx)).active)return null;
    const id=randomUUID();
    await trx.raw("insert into floway_core.audit(id,actor,action,entity,result,change) values(?,?,?,?,'pending',?::jsonb)",
      [id,actor,action,entity,JSON.stringify({fields:keys})]);
    if(guarded)await trx.raw('update floway_core.catalog_boundary set active=? where id=1',[id]);
    return {id,guarded};
  });
}
export async function finishNativeMutation(db:Database,mutation:NativeMutation,status:number,entity:string|null){
  await db.transaction(async trx=>{
    if(mutation.guarded){
      const current=await boundary(trx);
      if(current.active!==mutation.id)throw new Error('Catalog boundary mismatch');
    }
    const result=status>=200&&status<300?'success':'failed_or_unknown';
    const changed=await rows<{id:string}>(trx,`update floway_core.audit set result=?,entity=coalesce(?,entity),change=change||jsonb_build_object('httpStatus',?::integer)
      where id=? and result='pending' returning id`,[result,entity,status,mutation.id]);
    if(changed.length!==1)throw new Error('Audit transition mismatch');
    if(mutation.guarded)await trx.raw('update floway_core.catalog_boundary set active=null,version=version+1 where id=1');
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
