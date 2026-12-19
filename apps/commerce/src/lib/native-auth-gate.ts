import type {MedusaRequest,MedusaResponse} from '@medusajs/framework/http';
// Native password, MFA, recovery, registration, session and refresh routes
// must not mint a staff session. Buyer magic links use a separate API.
export function nativeAuthGate(_req:MedusaRequest,res:MedusaResponse){
  res.setHeader('Cache-Control','no-store');
  res.status(404).json({message:'Not found'});
}
