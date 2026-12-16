import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {verifyNotice} from '../src/lib/tochka-contract.ts';
const keys=generateKeyPairSync('rsa',{modulusLength:2048}),other=generateKeyPairSync('rsa',{modulusLength:2048});
const intent={customerCode:'123456789',merchantId:'123456789012345',paymentLinkId:'fixture-1',amount:'4000.00'};
const fixture={webhookType:'acquiringInternetPayment',operationId:'fixture-op',...intent,status:'APPROVED',paymentType:'card',payerName:'fixture private',maskedPan:'fixture private'};
function token(payload=fixture,header={alg:'RS256',typ:'JWT'},key=keys.privateKey){
  const head=Buffer.from(JSON.stringify(header)).toString('base64url'),body=Buffer.from(JSON.stringify(payload)).toString('base64url');
  return head+'.'+body+'.'+sign('RSA-SHA256',Buffer.from(head+'.'+body),key).toString('base64url');
}
const check=t=>verifyNotice(t,keys.publicKey,intent,'fixture-op',1000);
test('signed card and SBP notices are redacted reconciliation triggers',()=>{
  const card=check(token()),sbp=check(token({...fixture,paymentType:'sbp'}));
  assert.equal(card.status,'APPROVED');assert.equal(sbp.paymentType,'sbp');
  assert.equal(card.fingerprint,check(token({...fixture,payerName:'changed'})).fingerprint);
  assert.notEqual(card.fingerprint,sbp.fingerprint);assert.ok(!('payerName' in card));assert.ok(!('maskedPan' in card));
});
test('reject algorithm downgrade, attacker keys, malformed signature, untrusted key header',()=>{
  for(const t of [token(fixture,{alg:'none'}),token(fixture,{alg:'HS256'}),token(fixture,{alg:'RS256',jku:'https://example.invalid'}),token(fixture,undefined,other.privateKey),token().slice(0,-8),token()+'='])assert.throws(()=>check(t));
});
test('reject wrong merchant, order, amount, operation, status, payment mode, expired claims',()=>{
  for(const p of [{merchantId:'000000000000000'},{paymentLinkId:'other'},{amount:'4000.01'},{operationId:'other'},{status:'CREATED'},{paymentType:'dolyame'},{paymentType:'sbp',status:'AUTHORIZED'},{exp:1000},{nbf:1050},{iat:1050},{exp:'1100'}])assert.throws(()=>check(token({...fixture,...p})));
});
