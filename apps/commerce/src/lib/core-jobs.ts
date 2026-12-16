import { randomUUID } from 'node:crypto';
import type { Database } from './floway-db';
import { rows } from './floway-db';

export type Job = {id:string; kind:string; dedup_key:string; payload:unknown; state:string; attempts:number; max_attempts:number; fence:string|null};
const keyPattern=/^[A-Za-z0-9:_-]{1,120}$/;
export async function enqueueJob(db:Database,kind:string,key:string,payload:unknown,maxAttempts=3):Promise<Job>{
  if(!keyPattern.test(kind)||!keyPattern.test(key)||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>10)throw new Error('Invalid job');
  const encoded=JSON.stringify(payload);
  if(!encoded||Buffer.byteLength(encoded)>65536)throw new Error('Invalid payload');
  // Identical key with different payload must not silently reuse work.
  const [job]=await rows<Job>(db,`insert into floway_core.job(id,kind,dedup_key,payload,state,max_attempts)
    values(?,?,?,?::jsonb,'queued',?) on conflict(kind,dedup_key) do update set dedup_key=excluded.dedup_key
    where floway_core.job.payload=excluded.payload and floway_core.job.max_attempts=excluded.max_attempts returning *`,
    [randomUUID(),kind,key,encoded,maxAttempts]);
  if(!job)throw new Error('Idempotency conflict');
  return job;
}
export async function claimJob(db:Database,kind:string,leaseSeconds=60):Promise<Job|null>{
  if(!keyPattern.test(kind)||!Number.isInteger(leaseSeconds)||leaseSeconds<1||leaseSeconds>600)throw new Error('Invalid lease');
  return db.transaction(async trx=>{
    await trx.raw(`update floway_core.job set state='dead',fence=null,lease_until=null,last_error='lease_expired'
      where kind=? and state='running' and lease_until<=now() and attempts>=max_attempts`,[kind]);
    const [job]=await rows<Job>(trx,`with candidate as (
      select id from floway_core.job where kind=? and attempts<max_attempts and
      ((state='queued' and available_at<=now()) or (state='running' and lease_until<=now()))
      order by available_at,id for update skip locked limit 1
    ) update floway_core.job j set state='running',attempts=j.attempts+1,fence=?,
      lease_until=now()+(? * interval '1 second') from candidate where j.id=candidate.id returning j.*`,
      [kind,randomUUID(),leaseSeconds]);
    return job??null;
  });
}
export async function finishJob(db:Database,job:Job,success:boolean):Promise<boolean>{
  if(!job.fence)return false;
  const result=await rows<{id:string}>(db,`update floway_core.job set state=case when ? then 'done' when attempts>=max_attempts then 'dead' else 'queued' end,
    available_at=now()+(least(attempts*attempts,60)*interval '1 second'),fence=null,lease_until=null,
    last_error=case when ? then null else 'handler_failed' end
    where id=? and fence=? and state='running' and lease_until>now() returning id`,
    [success,success,job.id,job.fence]);
  return result.length===1;
}
