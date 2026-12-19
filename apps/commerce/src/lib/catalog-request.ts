import {createHash} from 'node:crypto';
export type CatalogRequest=Readonly<{key:string;hash:string}>;
export function validRequestKey(value:unknown):value is string{
  return typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$(?![\s\S])/.test(value);
}
// Stable JSON wire identity: object key ordering is irrelevant; array order,
// path, epoch and all submitted fields are significant. Actor/key are the
// separate authenticated receipt lookup tuple. Only versioned canonical wire
// hashes can prove identity; older validated-body digests cannot.
function canonical(value:unknown):string{
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value!==null&&typeof value==='object'){
    const obj=value as Record<string,unknown>;
    return '{'+Object.keys(obj).sort().map(k=>JSON.stringify(k)+':'+canonical(obj[k])).join(',')+'}';
  }
  const scalar=JSON.stringify(value);if(scalar===undefined)throw new Error('Non-JSON catalog request');return scalar;
}
export function catalogRequest(key:string,path:string,version:string,body:unknown):CatalogRequest{
  const tuple=[path,version,body];
  return {key,hash:createHash('sha256').update(canonical(tuple)).digest('hex')};
}
export const REQUEST_HASH_SCHEME='canonical-wire-v2';
export function receiptIdentity(scheme:unknown,hash:string,request:CatalogRequest):'request_identity_unverifiable'|'request_key_conflict'|null{
  if(scheme!==REQUEST_HASH_SCHEME)return 'request_identity_unverifiable';
  return hash===request.hash?null:'request_key_conflict';
}
