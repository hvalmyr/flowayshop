import type {MedusaRequest,MedusaResponse,MedusaNextFunction} from '@medusajs/framework/http';
import {flowayDb} from './floway-db';
import {fixtureMailEnabled,parseEmail,rateLimit} from './customer-auth';
// Only the staff email/password and native MFA/reset routes are enabled.
// Customer native password registration and session/refresh alternatives stay closed.
export async function nativeAuthGate(req:MedusaRequest,res:MedusaResponse,next:MedusaNextFunction){
  res.setHeader('Cache-Control','no-store');
  const path=req.originalUrl.split('?')[0],method=req.method;
  const login=path==='/auth/user/emailpass'&&method==='POST';
  const reset=path==='/auth/user/emailpass/reset-password'&&method==='POST';
  const update=path==='/auth/user/emailpass/update'&&method==='POST';
  const mfa=(method==='GET'&&path==='/auth/mfa/factors')||(method==='POST'&&(/^\/auth\/mfa\/(?:factors|recovery-codes)$/.test(path)||/^\/auth\/mfa\/(?:factors|challenges)\/[A-Za-z0-9_-]+\/verify$/.test(path)));
  if(!login&&!reset&&!update&&!mfa){res.status(404).json({message:'Not found'});return;}
  if(reset&&!fixtureMailEnabled()){res.status(503).json({message:'Recovery transport unavailable'});return;}
  if(login||reset){
    const body=req.body as Record<string,unknown>|undefined,email=parseEmail(login?body?.email:body?.identifier);
    if(!email){res.status(400).json({message:'Invalid request'});return;}
    const kind=login?'staff-login':'staff-reset',db=flowayDb(req.scope);
    if(!await rateLimit(db,kind+':global',120)||!await rateLimit(db,kind+':'+email,5)){res.status(429).json({message:'Try again later'});return;}
  }
  if(update&&!await rateLimit(flowayDb(req.scope),'staff-update:global',120)){res.status(429).json({message:'Try again later'});return;}
  next();
}
