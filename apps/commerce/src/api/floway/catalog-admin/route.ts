import type {MedusaRequest,MedusaResponse} from '@medusajs/framework/http';
import {ADMIN_HTML} from '../../../lib/catalog-admin-page';
export function GET(_req:MedusaRequest,res:MedusaResponse){
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Robots-Tag','noindex, nofollow');
  if(process.env.NODE_ENV==='production'||process.env.PAYMENT_MODE!=='disabled'){res.status(404).json({message:'Not found'});return;}
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Type','text/html; charset=utf-8');res.send(ADMIN_HTML);
}
