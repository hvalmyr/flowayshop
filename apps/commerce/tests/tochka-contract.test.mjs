import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLinkPayload,parseCreated,parseOperation,matchCanonical} from '../src/lib/tochka-contract.ts';
const intent={customerCode:'1234567ab',merchantId:'200000000001097',paymentLinkId:'fixture-order',amount:'4000.01'};
const row={...intent,operationId:'fixture-operation',status:'APPROVED',paymentType:'sbp',preAuthorization:false};
const response=(changes={})=>({Data:{Operation:[{...row,...changes}]}});
test('hosted one-stage RUB link request only card/SBP, no card storage',()=>{
  assert.deepEqual(createLinkPayload(intent).Data,{...intent,purpose:'Floway Shop order fixture-order',paymentMode:['card','sbp'],saveCard:false,preAuthorization:false});
});
test('reject malformed or nonpositive amount and identifiers',()=>{
  for(const amount of ['0','-1','1.001','1e3','1\n','01','99999999999999999999']) assert.throws(()=>createLinkPayload({...intent,amount}));
  for(const paymentLinkId of ['','a'.repeat(46),'../bad']) assert.throws(()=>createLinkPayload({...intent,paymentLinkId}));
  assert.throws(()=>createLinkPayload({...intent,merchantId:'bad'}));
});
test('created response supports documented numeric and string amounts',()=>{
  for(const amount of [4000.01,'4000.01']) assert.deepEqual(parseCreated({Data:{operationId:row.operationId,paymentLink:'https://example.invalid/pay',amount}}),{operationId:row.operationId,paymentLink:'https://example.invalid/pay',amount:'4000.01',status:'CREATED'});
  for(const paymentLink of ['http://example.invalid','javascript:alert(1)','https://user:pass@example.invalid']) assert.throws(()=>parseCreated({Data:{...row,paymentLink}}));
});
test('canonical matching rejects operation, customer, merchant, order and amount mismatch',()=>{
  assert.equal(matchCanonical(response(),intent,row.operationId),'matched-approval');
  for(const changes of [{operationId:'other'},{customerCode:'999999999'},{merchantId:'111111111111111'},{paymentLinkId:'other'},{amount:'4000.02'},{preAuthorization:true},{status:'UNKNOWN'}]) assert.throws(()=>matchCanonical(response(changes),intent,row.operationId));
  for(const value of [{},{Data:{Operation:[]}},{Data:{Operation:[row,row]}}]) assert.throws(()=>parseOperation(value));
});
test('nonfinal, refunds and unsupported payment methods never match approval',()=>{
  for(const status of ['CREATED','AUTHORIZED','WAIT_FULL_PAYMENT','EXPIRED','ON-REFUND','REFUNDED','REFUNDED_PARTIALLY']) assert.equal(matchCanonical(response({status}),intent,row.operationId),'reconcile');
  assert.equal(matchCanonical(response({paymentType:'digitalRuble'}),intent,row.operationId),'reconcile');
});
