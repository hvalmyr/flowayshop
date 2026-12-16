import {AbstractPaymentProvider,ModuleProvider,Modules,PaymentActions} from '@medusajs/framework/utils';
import type {InitiatePaymentInput,InitiatePaymentOutput,AuthorizePaymentInput,AuthorizePaymentOutput,GetPaymentStatusInput,GetPaymentStatusOutput,RetrievePaymentInput,RetrievePaymentOutput,WebhookActionResult} from '@medusajs/framework/types';
import {createLinkPayload,parseCreated,matchCanonical,type LinkIntent} from '../../lib/tochka-contract';
import {minorToRub,rubToMinor} from '../../lib/rub';
// M1 adapter interface proof, not a payment provider for checkout.
// The only transport is deterministic synthetic create/info response generation.
export class TochkaFeasibilityProvider extends AbstractPaymentProvider{
  static identifier='floway-tochka-fixture';
  constructor(container:Record<string,unknown>,options:Record<string,unknown>){
    super(container,options);
    if(process.env.CI!=='true'||process.env.PAYMENT_MODE!=='disabled'||process.env.FLOWAY_CI_TOCHKA_ADAPTER!=='1'||process.env.NODE_ENV==='production')throw new Error('Fixture-only payment adapter');
  }
  async initiatePayment(input:InitiatePaymentInput):Promise<InitiatePaymentOutput>{
    if(input.currency_code!=='rub')throw new Error('RUB only');
    const sessionId=input.data?.session_id;
    if(typeof sessionId!=='string'||!/^payses_[A-Za-z0-9]+$/.test(sessionId))throw new Error('Expected native session ID');
    const amount=minorToRub(rubToMinor(String(input.amount)));
    const intent:LinkIntent={customerCode:'1234567ab',merchantId:'200000000001097',paymentLinkId:sessionId,amount};
    const payload=createLinkPayload(intent);
    const operationId='fixture-'+sessionId;
    const created=parseCreated({Data:{operationId,paymentLink:'https://example.invalid/'+sessionId,amount:payload.Data.amount,status:'CREATED'}});
    if(created.amount!==intent.amount)throw new Error('Fixture amount mismatch');
    return {id:created.operationId,status:'pending',data:{fixture:true,intent,operationId:created.operationId,paymentLink:created.paymentLink}};
  }
  private read(data:unknown){
    if(!data||typeof data!=='object')throw new Error('Invalid fixture');
    const d=data as Record<string,unknown>,intent=d.intent as LinkIntent,operationId=d.operationId;
    if(d.fixture!==true||typeof operationId!=='string'||!intent||operationId!=='fixture-'+intent.paymentLinkId)throw new Error('Invalid fixture');
    const expected=createLinkPayload(intent).Data;
    const match=matchCanonical({Data:{Operation:[{operationId,...expected,status:'CREATED',paymentType:'card'}]}},intent,operationId);
    if(match!=='reconcile')throw new Error('Fixture must not authorize');
    return {fixture:true,intent,operationId,paymentLink:'https://example.invalid/'+intent.paymentLinkId};
  }
  async authorizePayment(input:AuthorizePaymentInput):Promise<AuthorizePaymentOutput>{return {status:'pending_authorization',data:this.read(input.data)};}
  async retrievePayment(input:RetrievePaymentInput):Promise<RetrievePaymentOutput>{return {data:this.read(input.data)};}
  async getPaymentStatus(input:GetPaymentStatusInput):Promise<GetPaymentStatusOutput>{return {status:'pending',data:this.read(input.data)};}
  private denied():never{throw new Error('Payment operation is outside M1');}
  async capturePayment():Promise<never>{return this.denied();}
  async cancelPayment():Promise<never>{return this.denied();}
  async deletePayment():Promise<never>{return this.denied();}
  async refundPayment():Promise<never>{return this.denied();}
  async updatePayment():Promise<never>{return this.denied();}
  async getWebhookActionAndData():Promise<WebhookActionResult>{return {action:PaymentActions.NOT_SUPPORTED};}
}
export default ModuleProvider(Modules.PAYMENT,{services:[TochkaFeasibilityProvider]});
