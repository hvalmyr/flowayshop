// Deliberate opt-in sandbox shape probe; never registered as a runtime payment provider.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createLinkPayload,parseCreated} from '../src/lib/tochka-contract.ts';
assert.equal(process.env.PAYMENT_MODE,'disabled');
assert.equal(process.env.FLOWAY_TOCHKA_SANDBOX_PROBE,'1');
const base='https://enter.tochka.com/sandbox/v2/acquiring/v1.0/payments';
async function request(url,body) {
  const result=await fetch(url,{method:body?'POST':'GET',headers:{accept:'application/json','content-type':'application/json',authorization:'Bearer sandbox.jwt.token'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
  assert.equal(result.status,200,'Sandbox HTTP status');
  return result.json();
}
const created=parseCreated(await request(base,createLinkPayload({customerCode:'1234567ab',merchantId:'200000000001097',paymentLinkId:randomUUID(),amount:'4000.01'})));
const info=await request(base+'/'+encodeURIComponent(created.operationId));
assert.ok(Array.isArray(info?.Data?.Operation) && info.Data.Operation.length>0,'Expected operation response shape');
for(const row of info.Data.Operation) {
  assert.equal(typeof row.operationId,'string');
  assert.equal(typeof row.status,'string');
  assert.ok(typeof row.amount==='number'||typeof row.amount==='string');
}
// Static sandbox responses need not correlate with the request or one another.
console.log('PASS Tochka static sandbox create/info response shapes (not settlement or identity matching)');
