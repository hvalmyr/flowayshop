import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
const f=JSON.parse(await readFile(join(process.env.FLOWAY_TEST_MAIL_DIR,'catalog-recovery-ci.json'),'utf8'));
const a='http://127.0.0.1:9000',b='http://127.0.0.1:9001';
for(const base of [a,b]){
 const r=await fetch(base+'/store/products/'+f.productId+'?fields=id',{headers:{'x-publishable-api-key':f.key},signal:AbortSignal.timeout(15000)});
 assert.equal(r.status,200);assert.equal((await r.json()).product.id,f.productId);
}
const epoch=await fetch(b+'/floway/staff/catalog/version',{headers:{authorization:'Bearer '+f.token},signal:AbortSignal.timeout(15000)});
assert.equal(epoch.status,200);
const version=(await epoch.json()).version;
for(const [record,result] of [[f.successfulRequest,'success'],[f.uncertainRequest,'reconciled']]){
  const replay=await fetch(b+record.path,{method:'POST',headers:{authorization:'Bearer '+f.token,'content-type':'application/json','x-floway-catalog-version':record.version,'x-floway-request-key':record.key},body:JSON.stringify(record.body),signal:AbortSignal.timeout(15000)});
  assert.equal(replay.status,409);const receipt=await replay.json();assert.equal(receipt.code,'request_already_recorded');assert.equal(receipt.result,result);
}
const afterReplay=await fetch(a+'/floway/staff/catalog/version',{headers:{authorization:'Bearer '+f.token},signal:AbortSignal.timeout(15000)});
assert.equal((await afterReplay.json()).version,version);
console.log('PASS A-01 durable successful and reconciled operation receipts survive worker restart without replay');
const write=await fetch(b+'/admin/products/'+f.productId,{method:'POST',headers:{authorization:'Bearer '+f.token,'content-type':'application/json','x-floway-catalog-version':version,'x-floway-request-key':randomUUID()},body:JSON.stringify({title:f.title}),signal:AbortSignal.timeout(15000)});
assert.equal(write.status,200);assert.equal((await write.json()).product.id,f.productId);
const after=await fetch(a+'/store/products/'+f.productId+'?fields=id',{headers:{'x-publishable-api-key':f.key},signal:AbortSignal.timeout(15000)});
assert.equal(after.status,200);
console.log('PASS restarted two-worker HTTP catalog and valid write after audited recovery');

const browser=JSON.parse(await readFile(join(process.env.FLOWAY_TEST_MAIL_DIR,'browser-recovery-ci.json'),'utf8'));
const child=spawn(process.execPath,['tests/m3-browser-probe.mjs'],{env:{...process.env,FLOWAY_M3_RECOVERY:JSON.stringify(browser),FLOWAY_M3_OWNER_CODE:f.browser.ownerCode,FLOWAY_M3_OWNER_CODES:JSON.stringify(f.browser.ownerCodes),FLOWAY_M3_OTHER_CODE:f.browser.otherCode,FLOWAY_M3_READER_CODE:f.browser.readerCode,FLOWAY_M3_CHANNEL:f.browser.channel,FLOWAY_M3_REGION:f.browser.region,FLOWAY_M3_STORE_KEY:f.key,FLOWAY_M3_TEST_TOKEN:f.token,FLOWAY_M3_OTHER_TOKEN:f.browser.otherToken},stdio:'inherit',timeout:180000});
assert.equal(await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)}),0,'Browser reconciled recovery');
