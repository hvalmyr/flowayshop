import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {enroll} from './staff-mfa-helper.mjs';
assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
const a='http://127.0.0.1:9000',b='http://127.0.0.1:9001',email='recovery@example.invalid',password=process.env.FLOWAY_TEST_PASSWORD;
async function request(base,path,{method='GET',body,token,expected=[200]}={}){
  const r=await fetch(base+path,{method,headers:{...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  assert.ok(expected.includes(r.status),method+' '+path+' unexpected '+r.status);return {status:r.status,data:await r.json().catch(()=>null)};
}
const {token,codes}=await enroll(request,a,email,password);
await request(b,'/floway/staff/settings/season',{token});
await request(b,'/admin/products',{token,expected:[403]});
await request(a,'/auth/user/emailpass/update',{method:'POST',token,body:{password:'invalid'},expected:[401,403]});
await request(a,'/auth/user/emailpass/reset-password',{method:'POST',body:{identifier:email},expected:[201]});
let reset;
for(let i=0;i<30&&!reset;i++){
  for(const file of await readdir(process.env.FLOWAY_TEST_MAIL_DIR)){
    if(!file.startsWith('staff-reset-'))continue;
    const value=JSON.parse(await readFile(join(process.env.FLOWAY_TEST_MAIL_DIR,file),'utf8'));if(value.staffEmail===email)reset=value.resetToken;
  }
  if(!reset)await sleep(500);
}
assert.ok(reset,'Reset mail fixture must be delivered');
await sleep(1100);
const next=randomBytes(32).toString('hex');
const results=await Promise.all([request(a,'/auth/user/emailpass/update',{method:'POST',token:reset,body:{password:next},expected:[200,401,403]}),request(b,'/auth/user/emailpass/update',{method:'POST',token:reset,body:{password:next},expected:[200,401,403]})]);
assert.equal(results.filter(x=>x.status===200).length,1);
for(const base of [a,b]){
  await request(base,'/floway/staff/settings/season',{token,expected:[401]});
  await request(base,'/floway/staff/settings/season',{method:'POST',token,body:{expectedVersion:0,value:{mode:'off',startsAt:null,endsAt:null}},expected:[401]});
}
await request(a,'/auth/user/emailpass',{method:'POST',body:{email,password},expected:[401]});
await sleep(1100);
const challenge=(await request(b,'/auth/user/emailpass',{method:'POST',body:{email,password:next}})).data;
assert.equal(challenge.mfa_required,true);
const recovered=(await request(a,'/auth/mfa/challenges/'+challenge.mfa_challenge.id+'/verify',{method:'POST',token:challenge.token,body:{method:'recovery_code',code:codes[0]}})).data;
const settings=(await request(b,'/floway/staff/settings/season',{token:recovered.token})).data.setting;
const updated=(await request(a,'/floway/staff/settings/season',{method:'POST',token:recovered.token,body:{expectedVersion:settings.version,value:settings.value}})).data.setting;
assert.equal(updated.version,settings.version+1);
await request(b,'/admin/products',{token:recovered.token,expected:[403]});
await request(b,'/floway/staff/catalog/session',{token:recovered.token,expected:[403]});
await request(a,'/floway/staff/catalog/version',{token:recovered.token,expected:[403]});
await request(b,'/admin/product-categories',{token:recovered.token,expected:[403]});
await request(a,'/admin/product-categories',{method:'POST',token:recovered.token,body:{name:'Forbidden'},expected:[403]});
for(const path of ['/floway/staff/assets/product/prod_forbidden','/floway/staff/assets/12345678-1234-4234-8234-123456789abc/preview','/floway/staff/assets/product/prod_forbidden/12345678-1234-4234-8234-123456789abc/preview'])await request(a,path,{token:recovered.token,expected:[403]});
await request(a,'/floway/staff/catalog/products/prod_forbidden/duplicate',{method:'POST',token:recovered.token,body:{},expected:[403]});
await request(b,'/floway/staff/catalog/categories/pcat_forbidden/remove',{method:'POST',token:recovered.token,body:{},expected:[403]});
await request(b,'/auth/mfa/challenges/'+challenge.mfa_challenge.id+'/verify',{method:'POST',token:challenge.token,body:{method:'recovery_code',code:codes[0]},expected:[400,401,403]});
const second=(await request(a,'/auth/user/emailpass',{method:'POST',body:{email,password:next}})).data;
await request(b,'/auth/mfa/challenges/'+second.mfa_challenge.id+'/verify',{method:'POST',token:second.token,body:{method:'recovery_code',code:codes[0]},expected:[400,401,403]});
const another=(await request(b,'/auth/mfa/challenges/'+second.mfa_challenge.id+'/verify',{method:'POST',token:second.token,body:{method:'recovery_code',code:codes[1]}})).data;
await request(a,'/floway/staff/settings/season',{token:another.token});
await request(a,'/admin/products',{token:another.token,expected:[403]});
for(let i=0;i<5;i++)await request(i%2?a:b,'/auth/user/emailpass',{method:'POST',body:{email:'unknown-staff@example.invalid',password:'incorrect-fixture'},expected:[401]});
await request(a,'/auth/user/emailpass',{method:'POST',body:{email:'unknown-staff@example.invalid',password:'incorrect-fixture'},expected:[429]});
console.log('PASS native staff reset delivery, single-use concurrent reset, old credential revocation and MFA recovery code');
