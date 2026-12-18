import type {MedusaRequest,MedusaResponse} from '@medusajs/framework/http';
import {ADMIN_JS} from '../../../../lib/catalog-admin-script';
export function GET(_req:MedusaRequest,res:MedusaResponse){
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  if(process.env.NODE_ENV==='production'||process.env.PAYMENT_MODE!=='disabled'){res.status(404).json({message:'Not found'});return;}
  res.setHeader('Content-Type','application/javascript; charset=utf-8');res.send(ADMIN_JS);
}
