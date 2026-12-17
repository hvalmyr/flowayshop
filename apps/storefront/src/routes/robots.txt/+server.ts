import {siteConfig} from '../../lib/server/seo';
export const GET=()=>{const {siteOrigin,indexable}=siteConfig();return new Response('User-agent: *\n'+(indexable?'Allow: /\nDisallow: /catalog?q=\n':'Disallow: /\n')+(siteOrigin?'Sitemap: '+siteOrigin+'/sitemap.xml\n':''),{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}})};
