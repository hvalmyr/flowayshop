import type {Handle} from '@sveltejs/kit/hooks';
import {siteConfig} from './lib/server/seo';
export const handle:Handle=async({event,resolve})=>{
  const result=await resolve(event);
  const headers=new Headers(result.headers);
  headers.set('cache-control','no-store');
  if(!siteConfig().indexable||result.status!==200||event.url.searchParams.has('q'))headers.set('x-robots-tag','noindex, nofollow');
  headers.set('x-content-type-options','nosniff');
  return new Response(result.body,{status:result.status,statusText:result.statusText,headers});
};
