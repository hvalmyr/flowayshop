import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Database } from './floway-db';
import { rows } from './floway-db';

type Registration = { name:string; phone:string; consentVersion:string };
type Account = { id:string; email:string; name:string; phone:string };
const validToken = /^[A-Za-z0-9_-]{43}$/;
const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u;
export function digest(value:string):string { return createHash('sha256').update(value).digest('hex'); }
function secretToken():string { return randomBytes(32).toString('base64url'); }
export function parseEmail(value:unknown):string|null {
  if(typeof value!=='string') return null;
  const email=value.trim().toLowerCase();
  return email.length<=254 && emailPattern.test(email) && !/[\u0000-\u001f\u007f]/u.test(email) ? email:null;
}
export function parseRegistration(value:unknown):Registration|null {
  if(!value||typeof value!=='object'||Array.isArray(value)) return null;
  const v=value as Record<string,unknown>;
  if(typeof v.name!=='string'||!v.name.trim()||v.name.length>120||/[\u0000-\u001f\u007f]/u.test(v.name))return null;
  if(typeof v.phone!=='string'||!/^\+[1-9][0-9]{7,14}$/.test(v.phone))return null;
  // This is the synthetic M1 consent version, not approved launch legal text.
  if(v.consent!==true||v.consentVersion!=='m1-fixture-v1')return null;
  return {name:v.name.trim(),phone:v.phone,consentVersion:v.consentVersion};
}
export function tokenDigest(value:unknown):string|null {
  return typeof value==='string'&&validToken.test(value)?digest(value):null;
}
export async function rateLimit(db:Database,key:string,limit:number):Promise<boolean>{
  const result=await rows<{count:number}>(db,`
    insert into floway_core.rate_bucket(bucket,window_start,count) values (?,now(),1)
    on conflict(bucket) do update set
    count=case when floway_core.rate_bucket.window_start>now()-interval '1 minute' then least(floway_core.rate_bucket.count+1,1000000) else 1 end,
    window_start=case when floway_core.rate_bucket.window_start>now()-interval '1 minute' then floway_core.rate_bucket.window_start else excluded.window_start end returning count
  `,[digest(key)]);
  return result[0].count<=limit;
}
export function fixtureMailEnabled():boolean {
  return process.env.CI==='true' && process.env.PAYMENT_MODE==='disabled' && process.env.NODE_ENV!=='production' && Boolean(process.env.FLOWAY_TEST_MAIL_DIR);
}
export async function issueLink(db:Database,email:string,registration:Registration|null):Promise<void>{
  if(!fixtureMailEnabled()) throw new Error('No approved email transport');
  if(!await rateLimit(db,'mail-global',120)||!await rateLimit(db,'mail:'+email,3))return;
  // Unknown account login has the same response and does not create an account.
  const account=await rows<{id:string}>(db,'select id from floway_core.account where email=?',[email]);
  if(!account.length&&!registration)return;
  const token=secretToken();
  const hash=digest(token);
  await db.raw("insert into floway_core.magic_link(digest,email,registration,expires_at) values(?,?,?::jsonb,now()+interval '10 minutes')",[hash,email,registration?JSON.stringify(registration):null]);
  try{
    // Private disposable CI mail spool only; raw token is never in the database or logs.
    await writeFile(join(process.env.FLOWAY_TEST_MAIL_DIR!,hash+'.json'),JSON.stringify({email,token}),{mode:0o600,flag:'wx'});
  }catch{
    await db.raw('delete from floway_core.magic_link where digest=?',[hash]);
    throw new Error('Email transport failed');
  }
}
export async function exchangeLink(db:Database,token:unknown,previous:unknown):Promise<{account:Account;session:string}|null>{
  const hash=tokenDigest(token);if(!hash)return null;
  return db.transaction(async trx=>{
    const [link]=await rows<{email:string;registration:Registration|null}>(trx,`
      update floway_core.magic_link set consumed_at=now()
      where digest=? and consumed_at is null and expires_at>now() returning email,registration
    `,[hash]);
    if(!link)return null;
    if(link.registration){
      await trx.raw(`insert into floway_core.account(id,email,name,phone,consent_version)
        values(?,?,?,?,?) on conflict(email) do nothing`,[randomUUID(),link.email,link.registration.name,link.registration.phone,link.registration.consentVersion]);
    }
    const [account]=await rows<Account>(trx,'select id,email,name,phone from floway_core.account where email=?',[link.email]);
    if(!account)return null;
    // Rotate the presented session; unrelated devices are not silently logged out.
    const old=tokenDigest(previous);
    if(old)await trx.raw('update floway_core.session set revoked_at=now() where digest=? and revoked_at is null',[old]);
    const session=secretToken();
    await trx.raw("insert into floway_core.session(digest,account_id,expires_at) values(?,?,now()+interval '24 hours')",[digest(session),account.id]);
    return {account,session};
  });
}
export async function sessionAccount(db:Database,session:unknown):Promise<Account|null>{
  const hash=tokenDigest(session);if(!hash)return null;
  const [account]=await rows<Account>(db,`select a.id,a.email,a.name,a.phone from floway_core.session s
    join floway_core.account a on a.id=s.account_id where s.digest=? and s.revoked_at is null and s.expires_at>now()`,[hash]);
  return account??null;
}
export async function revokeSession(db:Database,session:unknown){
  const hash=tokenDigest(session);if(hash)await db.raw('update floway_core.session set revoked_at=now() where digest=? and revoked_at is null',[hash]);
}
export function csrfFor(session:string):string{
  const key=process.env.COOKIE_SECRET;if(!key||key.length<32)throw new Error('Missing CSRF key');
  return createHmac('sha256',key).update('floway-csrf:'+session).digest('base64url');
}
export function validCsrf(session:string,value:unknown):boolean{
  return typeof value==='string'&&validToken.test(value)&&timingSafeEqual(Buffer.from(csrfFor(session)),Buffer.from(value));
}
