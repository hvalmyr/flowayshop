import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TochkaMock} from './fixtures/tochka-mock.mjs';
const request = {key:'attempt-1',orderId:'order-1',amountMinor:400001,currency:'RUB',method:'card'};
test('create, status, idempotent retry, conflicting key, card and SBP',()=>{
  const mock = new TochkaMock();
  const p = mock.create(request);
  assert.equal(p.status,'pending');
  assert.equal(p.amountMinor,400001);
  assert.equal(p.url,'https://payment.example.invalid/'+p.operationId);
  assert.deepEqual(mock.create(request),p);
  assert.throws(()=>mock.create({...request,amountMinor:400002}));
  assert.throws(()=>mock.status('missing'));
  assert.notEqual(mock.create({...request,key:'attempt-2',method:'sbp'}).operationId,p.operationId);
  assert.throws(()=>mock.create({...request,key:'bad',currency:'USD'}));
  for (const amountMinor of [0,-1,1.5,NaN,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>mock.create({...request,key:'bad',amountMinor}));
});
test('pending refusal, partial and full remainder, cumulative bound, replay',()=>{
  const mock = new TochkaMock();
  const {operationId} = mock.create(request);
  const a={key:'refund-1',operationId,amountMinor:1};
  assert.throws(()=>mock.refund(a));
  mock.settleForTest(operationId);
  const r=mock.refund(a);
  assert.deepEqual(mock.refund(a),r);
  assert.throws(()=>mock.refund({...a,amountMinor:2}));
  assert.throws(()=>mock.refund({key:'too-much',operationId,amountMinor:400001}));
  mock.refund({key:'refund-2',operationId,amountMinor:400000});
  assert.equal(mock.status(operationId).refundedMinor,400001);
  assert.throws(()=>mock.refund({key:'over',operationId,amountMinor:1}));
  assert.deepEqual(mock.refund(a),r);
});
test('full refund in one operation',()=>{
  const mock = new TochkaMock();
  const {operationId}=mock.create(request);
  mock.settleForTest(operationId);
  mock.refund({key:'full',operationId,amountMinor:request.amountMinor});
  assert.equal(mock.status(operationId).refundedMinor,request.amountMinor);
});
