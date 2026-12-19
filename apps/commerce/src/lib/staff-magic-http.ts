import type {MedusaRequest,MedusaResponse} from '@medusajs/framework/http';
import {fixtureMailEnabled,parseEmail,rateLimit} from './customer-auth';
import {flowayDb} from './floway-db';
import {staffSmtpConfig} from './staff-smtp';
import {consumeStaffLink,issueStaffLink,revokeStaffSession,staffBearer} from './staff-magic';
function prepare(req:MedusaRequest,res:MedusaResponse):string|null{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
  const origin=req.headers.origin;
  const allowed=(process.env.ADMIN_CORS??'').split(',').map(s=>s.trim());
  // CI browser uses 127.0.0.1 while the existing fixture config uses localhost.
  // This is a fixed loopback alias only, never a production origin wildcard.
  const fixtureAlias=fixtureMailEnabled()&&origin==='http://127.0.0.1:9000'&&allowed.includes('http://localhost:9000');
  if(typeof origin!=='string'||(!allowed.includes(origin)&&!fixtureAlias)||!req.is('application/json')||!/^https?:\/\/[^/]+$/.test(origin)){
    res.status(403).json({message:'Forbidden'});return null;
  }
  return origin;
}
function body(req:MedusaRequest):Record<string,unknown>{
  return req.body&&typeof req.body==='object'&&!Array.isArray(req.body)?req.body as Record<string,unknown>:{};
}
export async function requestStaffLink(req:MedusaRequest,res:MedusaResponse){
  const origin=prepare(req,res);if(!origin)return;
  const email=parseEmail(body(req).email);
  if(!email){res.status(400).json({message:'Invalid request'});return;}
  const smtp=staffSmtpConfig(process.env);
  if(smtp){
    // Prepare while request scope is live. SMTP runs after preparation and
    // returns the same neutral response regardless of mailbox eligibility.
    try{await issueStaffLink(req.scope,email,origin)}
    catch{console.warn('FLOWAY_STAFF_SMTP_PREPARE_FAILED')}
    res.status(202).json({message:'If eligible, an email will be sent'});return;
  }
  if(!fixtureMailEnabled()||process.env.FLOWAY_STAFF_SMTP_ENABLED==='1'){res.status(503).json({message:'Email transport unavailable'});return;}
  try{await issueStaffLink(req.scope,email,origin);}
  catch{res.status(503).json({message:'Email transport unavailable'});return;}
  res.status(202).json({message:'If eligible, an email will be sent'});
}
export async function consumeStaff(req:MedusaRequest,res:MedusaResponse){
  if(!prepare(req,res))return;
  if(!await rateLimit(flowayDb(req.scope),'staff-exchange:global',240)){res.status(429).json({message:'Try again later'});return;}
  const token=await consumeStaffLink(req.scope,body(req).token,staffBearer(req.headers.authorization));
  if(!token){res.status(401).json({message:'Invalid or expired link'});return;}
  res.json({token});
}
export async function logoutStaff(req:MedusaRequest,res:MedusaResponse){
  if(!prepare(req,res))return;
  const token=staffBearer(req.headers.authorization);
  if(!token){res.status(401).json({message:'Unauthorized'});return;}
  await revokeStaffSession(req.scope,token);
  res.json({ok:true});
}
