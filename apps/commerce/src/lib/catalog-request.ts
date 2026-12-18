import {createHash} from 'node:crypto';
export type CatalogRequest=Readonly<{key:string;hash:string}>;
export function validRequestKey(value:unknown):value is string{
  return typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$(?![\s\S])/.test(value);
}
export function catalogRequest(key:string,path:string,version:string,body:unknown):CatalogRequest{
  return {key,hash:createHash('sha256').update(JSON.stringify([path,version,body])).digest('hex')};
}
