import {createHash,verify,constants,type KeyObject} from 'node:crypto';
import {createLinkPayload,type LinkIntent} from './tochka-contract';
// Bank's signed webhook is only a reconciliation trigger, never proof of payment.
// Accept an independently configured trusted RSA public key, not any key in the token.
function decoded(segment:string):Buffer{
  if(!/^[A-Za-z0-9_-]+$/.test(segment))throw new Error('Invalid webhook');
  const bytes=Buffer.from(segment,'base64url');
  if(bytes.toString('base64url')!==segment)throw new Error('Invalid webhook');
  return bytes;
}
function json(segment:string):Record<string,unknown>{
  const obj=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decoded(segment)));
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw new Error('Invalid webhook');
  return obj as Record<string,unknown>;
}
export type VerifiedNotice={operationId:string;paymentLinkId:string;status:'APPROVED'|'AUTHORIZED';paymentType:'card'|'sbp';fingerprint:string};
export function verifyNotice(token:unknown,trustedKey:KeyObject,intent:LinkIntent,operationId:string,nowSeconds=Math.floor(Date.now()/1000)):VerifiedNotice{
  if(typeof token!=='string'||token.length>32768||trustedKey.type!=='public'||trustedKey.asymmetricKeyType!=='rsa'||(trustedKey.asymmetricKeyDetails?.modulusLength??0)<2048)throw new Error('Invalid webhook');
  const parts=token.split('.');if(parts.length!==3)throw new Error('Invalid webhook');
  const [h,p,s]=parts,header=json(h);
  if(header.alg!=='RS256'||Object.keys(header).some(k=>!['alg','typ','kid'].includes(k))||(header.typ!==undefined&&header.typ!=='JWT'))throw new Error('Invalid webhook');
  if(!verify('RSA-SHA256',Buffer.from(h+'.'+p),{key:trustedKey,padding:constants.RSA_PKCS1_PADDING},decoded(s)))throw new Error('Invalid webhook');
  const data=json(p);
  for(const k of ['exp','nbf','iat']){
    const value=data[k];
    if(value!==undefined&&(typeof value!=='number'||!Number.isSafeInteger(value)))throw new Error('Invalid webhook');
  }
  if(typeof data.exp==='number'&&data.exp<=nowSeconds||typeof data.nbf==='number'&&data.nbf>nowSeconds+30||typeof data.iat==='number'&&data.iat>nowSeconds+30)throw new Error('Invalid webhook');
  const expected=createLinkPayload(intent).Data;
  const amount=typeof data.amount==='string'?data.amount:typeof data.amount==='number'?String(data.amount):'';
  if(!/^(0|[1-9][0-9]{0,12})(\.[0-9]{1,2})?$/.test(amount))throw new Error('Invalid webhook amount');
  const [whole,fraction='']=amount.split('.');
  const normalized=whole+'.'+fraction.padEnd(2,'0');
  if(data.webhookType!=='acquiringInternetPayment'||data.operationId!==operationId||!/^[A-Za-z0-9_-]{1,128}$/.test(operationId)||
    data.paymentLinkId!==expected.paymentLinkId||data.customerCode!==expected.customerCode||data.merchantId!==expected.merchantId||normalized!==expected.amount||
    (data.paymentType!=='card'&&data.paymentType!=='sbp')||(data.status!=='APPROVED'&&data.status!=='AUTHORIZED')||
    (data.paymentType==='sbp'&&data.status!=='APPROVED'))throw new Error('Webhook intent mismatch');
  // Semantic dedup key excludes JWT/card/payer fields. C-04 must persist and reconcile it.
  const fingerprint=createHash('sha256').update(JSON.stringify([data.operationId,data.paymentLinkId,data.status,data.paymentType])).digest('hex');
  return {operationId,paymentLinkId:expected.paymentLinkId,status:data.status,paymentType:data.paymentType,fingerprint};
}
