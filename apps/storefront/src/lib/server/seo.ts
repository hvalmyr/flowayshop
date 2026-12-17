import {env} from 'node:process';
export function siteConfig(values:Record<string,string|undefined>=env){
  let siteOrigin:string|null=null;
  try{const u=new URL(values.FLOWAY_SITE_ORIGIN??'');if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&u.pathname==='/'&&!u.search&&!u.hash)siteOrigin=u.origin;}catch{}
  return {siteOrigin,indexable:!!siteOrigin&&siteOrigin.startsWith('https://')&&values.NODE_ENV==='production'&&values.FLOWAY_INDEXABLE==='1'};
}
