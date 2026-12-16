import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
const f=JSON.parse(await readFile(join(process.env.FLOWAY_TEST_MAIL_DIR,'catalog-recovery-ci.json'),'utf8'));
const a='http://127.0.0.1:9000',b='http://127.0.0.1:9001';
for(const base of [a,b]){
 const r=await fetch(base+'/store/products/'+f.productId+'?fields=id',{headers:{'x-publishable-api-key':f.key},signal:AbortSignal.timeout(15000)});
 assert.equal(r.status,200);assert.equal((await r.json()).product.id,f.productId);
}
const write=await fetch(b+'/admin/products/'+f.productId,{method:'POST',headers:{authorization:'Bearer '+f.token,'content-type':'application/json'},body:JSON.stringify({title:f.title}),signal:AbortSignal.timeout(15000)});
assert.equal(write.status,200);assert.equal((await write.json()).product.id,f.productId);
const after=await fetch(a+'/store/products/'+f.productId+'?fields=id',{headers:{'x-publishable-api-key':f.key},signal:AbortSignal.timeout(15000)});
assert.equal(after.status,200);
console.log('PASS restarted two-worker HTTP catalog and valid write after audited recovery');
