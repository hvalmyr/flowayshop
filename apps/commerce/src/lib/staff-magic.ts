import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {writeFile,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import type {IAuthModuleService,IUserModuleService,MedusaContainer} from '@medusajs/framework/types';
import {Modules} from '@medusajs/framework/utils';
import {digest,fixtureMailEnabled,parseEmail,tokenDigest,rateLimit} from './customer-auth';
import {flowayDb,rows} from './floway-db';
import type {Database} from './floway-db';
import {boundedStaffDispatch} from './staff-link-dispatch';
import type {StaffRole} from './staff-policy';
import {deliverStaffSmtp,staffSmtpConfig,smtpMailbox} from './staff-smtp';
import type {StaffSmtpConfig} from './staff-smtp';

export const staffProvider='floway-staff-magic';
type StaffIdentity={actor_id:string;email:string;auth_identity_id:string};

// Use Medusa's existing user/identity association; never create or adopt a
// native user via an email link. The old password provider is provisioning
// metadata only: its HTTP authentication routes are closed.
type IdentityServices={users:IUserModuleService;auth:IAuthModuleService;db:Database};
function identityServices(scope:MedusaContainer):IdentityServices{return {users:scope.resolve<IUserModuleService>(Modules.USER),auth:scope.resolve<IAuthModuleService>(Modules.AUTH),db:flowayDb(scope)}}
async function identity({users,auth,db}:IdentityServices,email:string):Promise<StaffIdentity|null>{
  const candidates=await users.listUsers({email},{take:2});
  if(candidates.length!==1||parseEmail(candidates[0].email)!==email)return null;
  const actor_id=candidates[0].id;
  const [role]=await rows<{role:StaffRole}>(db,'select role from floway_core.staff_role where actor_id=? and active=true',[actor_id]);
  if(!role)return null;
  const providers=await auth.listProviderIdentities({provider:'emailpass',entity_id:email},{take:2});
  if(providers.length!==1||!providers[0].auth_identity_id)return null;
  const native=await auth.retrieveAuthIdentity(providers[0].auth_identity_id);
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
// The public response does not await any eligibility lookup, token insert or
// transport. Resolve shared services while the request scope is still alive.
// Rate admission is identical for every syntactically valid address. Bounded
// best-effort dispatch applies to all, not just known recipients; no queue status
// is exposed. A lost/overloaded preview request can be retried after rate limits.
const dispatch=boundedStaffDispatch(4,120,()=>console.warn('FLOWAY_STAFF_LINK_DISPATCH_FAILED'));
export async function issueStaffLink(scope:MedusaContainer,email:string,origin:string){
  const smtp=staffSmtpConfig(process.env),fixture=fixtureMailEnabled()&&process.env.FLOWAY_STAFF_SMTP_ENABLED!=='1';
  if(!smtp&&!fixture)throw Error('No approved staff mail transport');
  const services=identityServices(scope),{db}=services;
  if(!await rateLimit(db,'staff-link:global',120)||!await rateLimit(db,'staff-link:'+email,5))return;
  const fixtureDir=fixture?process.env.FLOWAY_TEST_MAIL_DIR!:null;
  dispatch(()=>prepareAndDeliver(services,email,origin,smtp,fixtureDir));
}
async function prepareAndDeliver(services:IdentityServices,email:string,origin:string,smtp:StaffSmtpConfig|null,fixtureDir:string|null){
  if(smtp&&!smtpMailbox(email))return;
  const {db}=services,who=await identity(services,email);if(!who)return;
  const token=randomBytes(32).toString('base64url'),hash=digest(token);
  await db.raw("insert into floway_core.staff_magic_link(digest,actor_id,email,expires_at) values(?,?,?,now()+interval '10 minutes')",[hash,who.actor_id,email]);
  const link=(smtp?.origin??origin)+'/floway/catalog-admin#staff-link='+token;
  try{
    if(smtp)await deliverStaffSmtp(smtp,email,link);
    else if(fixtureDir){
      // Publish a complete CI fixture atomically; readers never see partial JSON.
      const target=join(fixtureDir,'staff-link-'+hash+'.json'),temp=join(fixtureDir,'.staff-link-'+hash+'.tmp');
      try{await writeFile(temp,JSON.stringify({staffEmail:email,token,link}),{mode:0o600,flag:'wx'});await rename(temp,target)}
      finally{await rm(temp,{force:true})}
    }else throw Error('No approved staff mail transport');
  }catch{
    try{await db.raw('delete from floway_core.staff_magic_link where digest=?',[hash])}
    catch{console.warn('FLOWAY_STAFF_SMTP_CLEANUP_FAILED')}
    throw Error('Staff mail delivery failed');
  }
}
export async function consumeStaffLink(scope:MedusaContainer,raw:unknown,previous:string|null):Promise<string|null>{
  const hash=tokenDigest(raw);if(!hash)return null;
  const db=flowayDb(scope);
  const [pending]=await rows<{actor_id:string;email:string}>(db,'select actor_id,email from floway_core.staff_magic_link where digest=? and consumed_at is null and expires_at>now()',[hash]);
  if(!pending)return null;
  const who=await identity(identityServices(scope),pending.email);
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
  const who=await identity(identityServices(scope),record.email);
  return who?.actor_id===actor&&who.auth_identity_id===authIdentity?record.role:null;
}
export async function revokeStaffSession(scope:MedusaContainer,token:string){
  await flowayDb(scope).raw('update floway_core.staff_session set revoked_at=now() where digest=? and revoked_at is null',[digest(token)]);
}
