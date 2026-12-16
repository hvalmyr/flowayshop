import type {ExecArgs,IPaymentModuleService} from '@medusajs/framework/types';
import {Modules} from '@medusajs/framework/utils';
import assert from 'node:assert/strict';
import {TochkaFeasibilityProvider} from '../modules/tochka-feasibility';
export default async function probe({container}:ExecArgs){
  assert.equal(process.env.CI,'true');assert.equal(process.env.FLOWAY_CI_TOCHKA_ADAPTER,'1');assert.equal(process.env.PAYMENT_MODE,'disabled');
  const payments=container.resolve<IPaymentModuleService>(Modules.PAYMENT);
  const providerId='pp_floway-tochka-fixture_fixture';
  const providers=await payments.listPaymentProviders({id:providerId});
  assert.equal(providers.length,1);
  const collection=await payments.createPaymentCollections({amount:'4000.01',currency_code:'rub'});
  const session=await payments.createPaymentSession(collection.id,{provider_id:providerId,amount:'4000.01',currency_code:'rub',data:{}});
  assert.equal(session.status,'pending');assert.equal((session.data.intent as {amount:string}).amount,'4000.01');
  assert.match(String(session.data.operationId),/^fixture-payses_/);
  assert.equal(await payments.authorizePaymentSession(session.id,{}),null);
  const stored=await payments.retrievePaymentSession(session.id);
  assert.equal(stored.status,'pending_authorization');
  assert.equal((await payments.listPayments({payment_session_id:session.id})).length,0);
  const instance=new TochkaFeasibilityProvider({},{});
  assert.equal((await instance.getPaymentStatus({data:stored.data})).status,'pending');
  assert.equal((await instance.retrievePayment({data:stored.data})).data?.operationId,stored.data.operationId);
  await assert.rejects(instance.initiatePayment({amount:'4000.01',currency_code:'usd',data:{session_id:session.id}}));
  await assert.rejects(instance.authorizePayment({data:{...stored.data,operationId:'forged'}}));
  for(const method of ['capturePayment','cancelPayment','refundPayment','updatePayment','deletePayment'] as const)await assert.rejects(instance[method]());
  assert.equal((await instance.getWebhookActionAndData()).action,'not_supported');
  console.log('PASS native Medusa payment session, exact RUB, hosted-link fixture, pending authorization and denied settlement');
}
