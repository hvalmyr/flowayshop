import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {IAuthModuleService,IUserModuleService,MedusaContainer} from '@medusajs/framework/types';
import {Modules} from '@medusajs/framework/utils';
import {digest,fixtureMailEnabled,parseEmail,tokenDigest,rateLimit} from './customer-auth';
import {flowayDb,rows} from './floway-db';
import type {StaffRole} from './staff-policy';
import {deliverStaffSmtp,staffSmtpConfig,smtpMailbox} from './staff-smtp';

export const staffProvider='floway-staff-magic';
type StaffIdentity={actor_id:string;email:string;auth_identity_id:string};

// Use Medusa's existing user/identity association; never create or adopt a
// native user via an email link. The old password provider is provisioning
// metadata only: its HTTP authentication routes are closed.
async function identity(scope:MedusaContainer,email:string):Promise<StaffIdentity|null>{
  const users=scope.resolve<IUserModuleService>(Modules.USER);
  const candidates=await users.listUsers({email},{take:2});
  if(candidates.length!==1||parseEmail(candidates[0].email)!==email)return null;
  const actor_id=candidates[0].id;
  const [role]=await rows<{role:StaffRole}>(flowayDb(scope),'select role from floway_core.staff_role where actor_id=? and active=true',[actor_id]);
  if(!role)return null;
  const service=scope.resolve<IAuthModuleService>(Modules.AUTH);
  const providers=await service.listProviderIdentities({provider:'emailpass',entity_id:email},{take:2});
  if(providers.length!==1||!providers[0].auth_identity_id)return null;
  const native=await service.retrieveAuthIdentity(providers[0].auth_identity_id);
  if(native.app_metadata?.user_id!==actor_id)return null;
  return {actor_id,email,auth_identity_id:native.id};
}

// Native Medusa routes still authenticate a normal HS256 bearer. An independently
// stored digest of the *entire* issued JWT is required on every privileged call,
// so neither old native JWTs nor arbitrary other signed actor types can enter.
function signSession(who:StaffIdentity):string{
  const secret=process.env.JWT_SECRET;
  if(!secret||secret.length<32)throw Error('Missing JWT configuration');
  const iat=Math.floor(Date.now()/1000);
  const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const payload=encode({actor_id:who.actor_id,actor_type:'user',auth_identity_id:who.auth_identity_id,
    auth_provider:staffProvider,app_metadata:{user_id:who.actor_id},iat,exp:iat+900,jti:randomUUID()});
  const message=encode({alg:'HS256',typ:'JWT'})+'.'+payload;
  return message+'.'+createHmac('sha256',secret).update(message).digest('base64url');
}
export function staffBearer(header:unknown):string|null{
  if(typeof header!=='string'||header.length>4096)return null;
  const match=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(header);
  return match?.[1]??null;
}
// Bound asynchronous delivery without holding a request-scoped container
// after response completion. Only the already resolved shared DB is captured.
let smtpInFlight=0;
export async function issueStaffLink(scope:MedusaContainer,email:string,origin:string){
  const smtp=staffSmtpConfig(process.env),fixture=fixtureMailEnabled()&&process.env.FLOWAY_STAFF_SMTP_ENABLED!=='1';
  if(!smtp&&!fixture)throw Error('No approved staff mail transport');
  if(smtp&&(!smtpMailbox(email)||smtpInFlight>=4))return;
  if(smtp)smtpInFlight++;
  let detached=false;
  try{
    const db=flowayDb(scope);
    if(!await rateLimit(db,'staff-link:global',120)||!await rateLimit(db,'staff-link:'+email,5))return;
    const who=await identity(scope,email);if(!who)return;
    const token=randomBytes(32).toString('base64url'),hash=digest(token);
    await db.raw("insert into floway_core.staff_magic_link(digest,actor_id,email,expires_at) values(?,?,?,now()+interval '10 minutes')",[hash,who.actor_id,email]);
    const link=(smtp?.origin??origin)+'/floway/catalog-admin#staff-link='+token;
    if(smtp){
      detached=true;
      // SMTP latency/failure cannot distinguish eligible from unknown addresses
      // via public HTTP. Never log PII, raw links, credentials or curl output.
      void deliverStaffSmtp(smtp,email,link).catch(async()=>{
        await db.raw('delete from floway_core.staff_magic_link where digest=?',[hash]);
        console.warn('FLOWAY_STAFF_SMTP_DELIVERY_FAILED');
      }).catch(()=>console.warn('FLOWAY_STAFF_SMTP_CLEANUP_FAILED')).finally(()=>{smtpInFlight--;});
      return;
    }
    try{
      await writeFile(join(process.env.FLOWAY_TEST_MAIL_DIR!,'staff-link-'+hash+'.json'),JSON.stringify({staffEmail:email,token,link}),{mode:0o600,flag:'wx'});
    }catch{
      await db.raw('delete from floway_core.staff_magic_link where digest=?',[hash]);
      throw Error('Staff mail delivery failed');
    }
  }finally{if(smtp&&!detached)smtpInFlight--;}
}
export async function consumeStaffLink(scope:MedusaContainer,raw:unknown,previous:string|null):Promise<string|null>{
  const hash=tokenDigest(raw);if(!hash)return null;
  const db=flowayDb(scope);
  const [pending]=await rows<{actor_id:string;email:string}>(db,'select actor_id,email from floway_core.staff_magic_link where digest=? and consumed_at is null and expires_at>now()',[hash]);
  if(!pending)return null;
  const who=await identity(scope,pending.email);
  if(!who||who.actor_id!==pending.actor_id)return null;
  return db.transaction(async trx=>{
    // Concurrent exchanges have exactly one winner, even across workers.
    const [claimed]=await rows<{actor_id:string}>(trx,`update floway_core.staff_magic_link l set consumed_at=now()
      where l.digest=? and l.actor_id=? and l.email=? and l.consumed_at is null and l.expires_at>now()
      and exists(select 1 from floway_core.staff_role r where r.actor_id=l.actor_id and r.active)
      returning l.actor_id`,[hash,who.actor_id,who.email]);
    if(!claimed)return null;
    if(previous)await trx.raw('update floway_core.staff_session set revoked_at=now() where digest=? and revoked_at is null',[digest(previous)]);
    const token=signSession(who);
    await trx.raw("insert into floway_core.staff_session(digest,actor_id,email,auth_identity_id,expires_at) values(?,?,?,?,now()+interval '15 minutes')",[digest(token),who.actor_id,who.email,who.auth_identity_id]);
    return token;
  });
}
export async function currentStaff(scope:MedusaContainer,token:string,actor:string,authIdentity:string):Promise<StaffRole|null>{
  const [record]=await rows<{email:string;role:StaffRole}>(flowayDb(scope),`select s.email,r.role from floway_core.staff_session s
    join floway_core.staff_role r on r.actor_id=s.actor_id
    where s.digest=? and s.actor_id=? and s.auth_identity_id=? and s.revoked_at is null and s.expires_at>now() and r.active`,[digest(token),actor,authIdentity]);
  if(!record)return null;
  const who=await identity(scope,record.email);
  return who?.actor_id===actor&&who.auth_identity_id===authIdentity?record.role:null;
}
export async function revokeStaffSession(scope:MedusaContainer,token:string){
  await flowayDb(scope).raw('update floway_core.staff_session set revoked_at=now() where digest=? and revoked_at is null',[digest(token)]);
}
