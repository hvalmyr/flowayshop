import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash,createHmac,randomUUID} from 'node:crypto';
import pg from 'pg';
import {requestStaffMail} from './staff-magic-helper.mjs';
assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
const a='http://127.0.0.1:9000',b='http://127.0.0.1:9001',email='recovery@example.invalid',origin=a;
async function request(base,path,{method='GET',body,token,expected=[200],originHeader=origin}={}){
 const r=await fetch(base+path,{method,headers:{...(body===undefined?{}:{'content-type':'application/json',origin:originHeader}),...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 assert.ok(expected.includes(r.status),method+' '+path+' unexpected '+r.status);return {status:r.status,data:await r.json().catch(()=>null)};
}
const paths=['/auth/user/emailpass','/auth/user/emailpass/register','/auth/user/emailpass/reset-password','/auth/user/emailpass/update','/auth/token/refresh','/auth/session','/auth/mfa/factors','/auth/mfa/recovery-codes'];
for(const path of paths)await request(a,path,{method:'POST',body:{email,password:'fixture'},expected:[404]});
const hash=v=>createHash('sha256').update(v).digest('hex');
const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
try{
 const before=new Set(await readdir(process.env.FLOWAY_TEST_MAIL_DIR));
 const unknown='unknown-'+randomUUID()+'@example.invalid';
 const unknownReply=await request(a,'/floway/staff-auth/request',{method:'POST',body:{email:unknown},expected:[202]});
 assert.deepEqual(new Set(await readdir(process.env.FLOWAY_TEST_MAIL_DIR)),before);
 const mail=await requestStaffMail(request,a,email);
 assert.deepEqual(unknownReply.data,{message:'If eligible, an email will be sent'});
 assert.equal(mail.link,origin+'/floway/catalog-admin#staff-link='+mail.token);
 const [link]=(await db.query('select digest,actor_id,expires_at,consumed_at from floway_core.staff_magic_link where digest=$1',[hash(mail.token)])).rows;
 assert.ok(link);assert.equal(link.consumed_at,null);assert.ok(Date.parse(link.expires_at)>Date.now());
 await request(a,'/admin/products',{token:mail.token,expected:[401,403]});
 await request(a,'/floway/staff-auth/consume',{method:'POST',body:{token:mail.token},originHeader:'https://evil.example.invalid',expected:[403]});
 const results=await Promise.all([a,b].map(base=>request(base,'/floway/staff-auth/consume',{method:'POST',body:{token:mail.token},expected:[200,401]})));
 assert.deepEqual(results.map(x=>x.status).sort(),[200,401]);
 const token=results.find(x=>x.status===200).data.token;
 for(const base of [a,b])await request(base,'/floway/staff/settings/season',{token});
 await request(b,'/admin/products',{token,expected:[403]});
 // A correctly signed JWT with matching actor but no issued DB session cannot bypass the boundary.
 const [head,payload]=token.split('.');const claims=JSON.parse(Buffer.from(payload,'base64url'));
 const forgedBody=head+'.'+Buffer.from(JSON.stringify({...claims,jti:randomUUID()})).toString('base64url');
 const forged=forgedBody+'.'+createHmac('sha256',process.env.JWT_SECRET).update(forgedBody).digest('base64url');
 await request(a,'/floway/staff/settings/season',{token:forged,expected:[401,403]});
 const expired=await requestStaffMail(request,a,email);
 await db.query("update floway_core.staff_magic_link set expires_at=now()-interval '1 second' where digest=$1",[hash(expired.token)]);
 await request(b,'/floway/staff-auth/consume',{method:'POST',body:{token:expired.token},expected:[401]});
 const fresh=await requestStaffMail(request,b,email);
 const rotated=(await request(b,'/floway/staff-auth/consume',{method:'POST',token,body:{token:fresh.token}})).data.token;
 for(const base of [a,b]){
   await request(base,'/floway/staff/settings/season',{token,expected:[401]});
   await request(base,'/floway/staff/settings/season',{method:'POST',token,body:{expectedVersion:0,value:{mode:'off',startsAt:null,endsAt:null}},expected:[401]});
 }
const settings=(await request(b,'/floway/staff/settings/season',{token:rotated})).data.setting;
const updated=(await request(a,'/floway/staff/settings/season',{method:'POST',token:rotated,body:{expectedVersion:settings.version,value:settings.value}})).data.setting;
assert.equal(updated.version,settings.version+1);
await request(b,'/admin/products',{token:rotated,expected:[403]});
await request(b,'/floway/staff/catalog/session',{token:rotated,expected:[403]});
await request(a,'/floway/staff/catalog/version',{token:rotated,expected:[403]});
await request(b,'/admin/product-categories',{token:rotated,expected:[403]});
await request(a,'/admin/product-categories',{method:'POST',token:rotated,body:{name:'Forbidden'},expected:[403]});
for(const path of ['/floway/staff/assets/product/prod_forbidden','/floway/staff/assets/12345678-1234-4234-8234-123456789abc/preview','/floway/staff/assets/product/prod_forbidden/12345678-1234-4234-8234-123456789abc/preview'])await request(a,path,{token:rotated,expected:[403]});
await request(a,'/floway/staff/catalog/products/prod_forbidden/duplicate',{method:'POST',token:rotated,body:{},expected:[403]});
await request(b,'/floway/staff/catalog/categories/pcat_forbidden/remove',{method:'POST',token:rotated,body:{},expected:[403]});

 await request(a,'/floway/staff-auth/logout',{method:'POST',token:rotated,body:{},originHeader:'https://evil.example.invalid',expected:[403]});
 await request(b,'/floway/staff/settings/season',{token:rotated});
 await request(a,'/floway/staff-auth/logout',{method:'POST',token:rotated,body:{}});
 for(const base of [a,b])await request(base,'/floway/staff/settings/season',{token:rotated,expected:[401]});
 const inactive=await requestStaffMail(request,a,email);
 await db.query('update floway_core.staff_role set active=false where actor_id=$1',[link.actor_id]);
 try{await request(b,'/floway/staff-auth/consume',{method:'POST',body:{token:inactive.token},expected:[401]});}
 finally{await db.query('update floway_core.staff_role set active=true where actor_id=$1',[link.actor_id]);}
 const rateEmail='rate-'+randomUUID()+'@example.invalid';
 for(let i=0;i<6;i++)await request(i%2?a:b,'/floway/staff-auth/request',{method:'POST',body:{email:rateEmail},expected:[202]});
 const [bucket]=(await db.query('select count from floway_core.rate_bucket where bucket=$1',[hash('staff-link:'+rateEmail)])).rows;
 assert.equal(bucket.count,6);
 console.log('PASS staff Magic Link expiry, atomic replay, revocation, rotation, role and native auth denial, neutral request, origin and distributed rate limiting');
}finally{await db.end();}
