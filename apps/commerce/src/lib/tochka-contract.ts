// F-04 contract only. No transport, credentials, settlement or provider registration.
type RecordValue = Record<string, unknown>;
export type LinkIntent = { customerCode: string; merchantId: string; paymentLinkId: string; amount: string };
const statuses = new Set(['CREATED','APPROVED','ON-REFUND','REFUNDED','EXPIRED','REFUNDED_PARTIALLY','AUTHORIZED','WAIT_FULL_PAYMENT']);
function object(value: unknown): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Tochka object');
  return value as RecordValue;
}
function string(value: unknown, pattern: RegExp): string {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error('Invalid Tochka field');
  return value;
}
const operationPattern = /^[A-Za-z0-9_-]{1,128}$/;
const linkPattern = /^[A-Za-z0-9_-]{1,45}$/;
function exactAmount(value: unknown): string {
  // Bank schema uses number, examples also use decimal strings. The conservative
  // numeric branch only accepts a range where one kopeck is distinguishable.
  if (typeof value === 'number' && (!Number.isFinite(value) || value > 1000000000)) throw new Error('Invalid Tochka amount');
  const raw = typeof value === 'number' ? String(value) : value;
  const text = string(raw,/^(0|[1-9][0-9]{0,12})(\.[0-9]{1,2})?$(?![\s\S])/);
  const [whole, fraction=''] = text.split('.');
  const minor = BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  if (minor <= 0n || minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Invalid Tochka amount');
  return whole+'.'+fraction.padEnd(2,'0');
}
function httpsLink(value: unknown): string {
  if (typeof value !== 'string' || value.length>2083) throw new Error('Invalid Tochka URL');
  const url = new URL(value);
  if (url.protocol!=='https:' || url.username || url.password) throw new Error('Invalid Tochka URL');
  return url.href;
}
export function createLinkPayload(intent: LinkIntent) {
  const customerCode = string(intent.customerCode,/^[A-Za-z0-9]{9}$/);
  const merchantId = string(intent.merchantId,/^[0-9]{15}$/);
  const paymentLinkId = string(intent.paymentLinkId,linkPattern);
  const amount = exactAmount(intent.amount);
  return {Data:{customerCode,merchantId,paymentLinkId,amount,purpose:'Floway Shop order '+paymentLinkId,
    paymentMode:['card','sbp'],saveCard:false,preAuthorization:false}};
}
function state(value: unknown): string {
  if (typeof value !== 'string' || !statuses.has(value)) throw new Error('Unknown Tochka status');
  return value;
}
export function parseCreated(value: unknown) {
  const data = object(object(value).Data);
  return {operationId:string(data.operationId,operationPattern),paymentLink:httpsLink(data.paymentLink),
    amount:exactAmount(data.amount),status:state(data.status ?? 'CREATED')};
}
export function parseOperation(value: unknown) {
  const operations = object(object(value).Data).Operation;
  if (!Array.isArray(operations) || operations.length!==1) throw new Error('Expected one Tochka operation');
  const data = object(operations[0]);
  return {operationId:string(data.operationId,operationPattern),customerCode:string(data.customerCode,/^[A-Za-z0-9]{9}$/),
    merchantId:string(data.merchantId,/^[0-9]{15}$/),paymentLinkId:string(data.paymentLinkId,linkPattern),
    amount:exactAmount(data.amount),status:state(data.status),preAuthorization:data.preAuthorization,
    paymentType:data.paymentType};
}
// A matched APPROVED response is evidence for later reconciliation, NOT a paid-order mutation.
// Call only with an authenticated canonical response, never a webhook or browser redirect.
export function matchCanonical(value: unknown, intent: LinkIntent, operationId: string) {
  const expected = createLinkPayload(intent).Data;
  const actual = parseOperation(value);
  if (actual.operationId!==string(operationId,operationPattern) || actual.customerCode!==expected.customerCode ||
      actual.merchantId!==expected.merchantId || actual.paymentLinkId!==expected.paymentLinkId ||
      actual.amount!==expected.amount || actual.preAuthorization===true) throw new Error('Tochka intent mismatch');
  return actual.status==='APPROVED' && (actual.paymentType==='card' || actual.paymentType==='sbp')
    ? 'matched-approval' : 'reconcile';
}
