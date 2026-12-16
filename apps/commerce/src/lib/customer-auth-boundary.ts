import type { MedusaRequest,MedusaResponse,MedusaNextFunction } from '@medusajs/framework/http';
// Native customer password endpoints are available only in the isolated legacy CI actor probe.
// Production is independently disabled in medusa-config. Remove CI exception when probe migrates.
export function nativeCustomerBoundary(req:MedusaRequest,res:MedusaResponse,next:MedusaNextFunction){
  if(process.env.CI==='true'&&process.env.PAYMENT_MODE==='disabled'&&process.env.NODE_ENV!=='production'){next();return;}
  res.status(404).json({message:'Not found'});
}
