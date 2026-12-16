import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
assert.equal(process.env.CI,'true');
const a='http://127.0.0.1:9000',b='http://127.0.0.1:9001',origin='http://localhost:5173';
const email='magic-'+randomUUID()+'@example.invalid',dir=process.env.FLOWAY_TEST_MAIL_DIR;
assert.ok(dir);
async function request(base,path,body,cookie,csrf,originHeader=origin){
  const response=await fetch(base+'/floway/account/'+path,{method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'content-type':'application/json',origin:originHeader}),...(cookie?{cookie}:{}),...(csrf?{'x-floway-csrf':csrf}:{})},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
  return {status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')};
}
async function mailTokens(target){
  const tokens=[];
  for(const file of await readdir(dir)){const v=JSON.parse(await readFile(join(dir,file),'utf8'));if(v.email===target)tokens.push(v.token);}
  return tokens;
}
const registration={name:'Fixture',phone:'+70000000000',consent:true,consentVersion:'m1-fixture-v1'};
assert.equal((await request(a,'request',{email,registration:{...registration,phone:''}})).status,400);
assert.equal((await request(a,'request',{email,registration},null,null,'https://evil.example.invalid')).status,403);
const unknown=await request(a,'request',{email:'unknown-'+randomUUID()+'@example.invalid'});
const issued=await request(a,'request',{email,registration});
assert.equal(issued.status,202);assert.deepEqual(unknown.data,issued.data);
const [token]=await mailTokens(email);assert.ok(token);
const raced=await Promise.all([request(a,'consume',{token}),request(b,'consume',{token})]);
assert.deepEqual(raced.map(r=>r.status).sort(),[200,401]);
const ok=raced.find(r=>r.status===200);assert.ok(ok.cookie.includes('HttpOnly')&&ok.cookie.includes('Secure')&&ok.cookie.includes('SameSite=Lax'));
const cookie=ok.cookie.split(';')[0];
const me=await request(b,'me',undefined,cookie);
assert.equal(me.data.account.email,email);assert.match(me.data.customerId,/^cus_/);assert.equal(me.data.customerId,ok.data.customerId);
const adminDenied=await fetch(a+'/admin/products',{headers:{cookie}});assert.ok([401,403].includes(adminDenied.status));
assert.equal((await request(b,'me')).status,401);
assert.equal((await request(b,'logout',{},cookie)).status,403);
assert.equal((await request(b,'logout',{},cookie,ok.data.csrf,'https://evil.example.invalid')).status,403);
assert.equal((await request(b,'logout',{},cookie,ok.data.csrf)).status,200);
assert.equal((await request(a,'me',undefined,cookie)).status,401);
assert.equal((await request(a,'consume',{token})).status,401);
for(let i=0;i<5;i++)assert.equal((await request(i%2?a:b,'request',{email})).status,202);
assert.ok((await mailTokens(email)).length<=3);
const nextToken=(await mailTokens(email)).find(t=>t!==token);assert.ok(nextToken);
const relogin=await request(a,'consume',{token:nextToken});assert.equal(relogin.status,200);assert.equal(relogin.data.customerId,me.data.customerId);
const rotationToken=(await mailTokens(email)).find(t=>t!==token&&t!==nextToken);assert.ok(rotationToken);
const presented=relogin.cookie.split(';')[0];
assert.equal((await request(b,'me',undefined,presented)).status,200);
const rotated=await request(b,'consume',{token:rotationToken},presented);
assert.equal(rotated.status,200);assert.equal(rotated.data.customerId,me.data.customerId);
assert.notEqual(rotated.cookie.split(';')[0],presented);
for(const base of [a,b]){
  assert.equal((await request(base,'me',undefined,presented)).status,401);
  assert.equal((await request(base,'me',undefined,rotated.cookie.split(';')[0])).status,200);
}
console.log('PASS presented buyer session rotation and cross-worker revocation');
const secondEmail='second-'+randomUUID()+'@example.invalid';
assert.equal((await request(b,'request',{email:secondEmail,registration})).status,202);
const [secondToken]=await mailTokens(secondEmail);
const other=await request(a,'consume',{token:secondToken});assert.equal(other.status,200);
assert.notEqual(other.data.customerId,me.data.customerId);
assert.notEqual(other.data.account.id,me.data.account.id);
const otherCookie=other.cookie.split(';')[0];
assert.equal((await request(b,'me',undefined,otherCookie)).data.account.email,secondEmail);
assert.equal((await request(b,'me',undefined,rotated.cookie.split(';')[0])).data.account.email,email);
assert.equal((await request(a,'request',{email:'unrelated@example.invalid',registration})).status,202);
const [unrelatedToken]=await mailTokens('unrelated@example.invalid');
const collision=await request(b,'consume',{token:unrelatedToken});assert.equal(collision.status,409);assert.equal(collision.cookie,null);
console.log('PASS stable native customer association, separate accounts, no adoption by email and no staff access via buyer cookie');
console.log('PASS two-worker magic-link registration, atomic replay rejection, secure session, CSRF, revocation and distributed rate limiting');
