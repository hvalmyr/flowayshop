import {createHash} from 'node:crypto';
export type CatalogRequest=Readonly<{key:string;hash:string;legacyHash:string}>;
export function validRequestKey(value:unknown):value is string{
  return typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$(?![\s\S])/.test(value);
}
// Stable JSON wire identity: object key ordering is irrelevant; array order,
// path, epoch and all submitted fields are significant. Actor/key are the
// separate authenticated receipt lookup tuple. The old exact-wire digest is
// accepted only when it actually matches (never infer identity from the key).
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
  return {key,hash:createHash('sha256').update(canonical(tuple)).digest('hex'),legacyHash:createHash('sha256').update(JSON.stringify(tuple)).digest('hex')};
}
export function matchesRequestHash(hash:string,request:CatalogRequest):boolean{
  return hash===request.hash||hash===request.legacyHash;
}
