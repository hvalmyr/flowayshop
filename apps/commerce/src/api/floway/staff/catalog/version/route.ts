import type {MedusaRequest,MedusaResponse} from '@medusajs/framework/http';
import {flowayDb} from '../../../../../lib/floway-db';
import {startCatalogRead} from '../../../../../lib/catalog-boundary';
export async function GET(req:MedusaRequest,res:MedusaResponse){
  const version=await startCatalogRead(flowayDb(req.scope));
  if(version===null){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  res.json({version});
}
