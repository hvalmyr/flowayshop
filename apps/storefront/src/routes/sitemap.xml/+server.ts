import {siteConfig} from '../../lib/server/seo';
import {categories,publicIds,type ReadFence} from '../../lib/server/store';
import {xmlEscape} from '../../lib/seo';
export const GET=async()=>{
  const {siteOrigin}=siteConfig();const headers={'cache-control':'no-store','content-type':'application/xml; charset=utf-8'};
  if(!siteOrigin)return new Response('Site origin unavailable',{status:503,headers:{'cache-control':'no-store'}});
  try{const fence:ReadFence={},cats=await categories(fence),ids=await publicIds(fence);
    const paths=['/','/catalog','/delivery-payment','/contacts',...cats.map(c=>'/catalog?category='+encodeURIComponent(c.id)),...ids.map(id=>'/product/'+id)];
    return new Response('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+paths.map(p=>'<url><loc>'+xmlEscape(new URL(p,siteOrigin).href)+'</loc></url>').join('')+'</urlset>',{headers});
  }catch{return new Response('Catalog unavailable',{status:503,headers:{'cache-control':'no-store'}})}
};
