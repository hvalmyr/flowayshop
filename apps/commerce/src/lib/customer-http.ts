import type { MedusaRequest, MedusaResponse } from '@medusajs/framework/http';
import {ensureCustomer} from './customer-link';
import { flowayDb } from './floway-db';
import { csrfFor, exchangeLink, fixtureMailEnabled, issueLink, parseEmail, parseRegistration, rateLimit, revokeSession, sessionAccount, validCsrf } from './customer-auth';
const cookieName='__Host-floway_session';
export function sessionCookie(req:MedusaRequest):string{
  const matches=(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(cookieName+'='));
  return matches.length===1?matches[0].slice(cookieName.length+1):'';
}
function setSession(res:MedusaResponse,value:string,maxAge:number){
  res.setHeader('Set-Cookie',cookieName+'='+value+'; Path=/; Max-Age='+maxAge+'; HttpOnly; Secure; SameSite=Lax');
}
function allowedOrigin(req:MedusaRequest):boolean{
  const origins=(process.env.STORE_CORS??'').split(',').map(s=>s.trim());
  return typeof req.headers.origin==='string'&&origins.includes(req.headers.origin)&&req.headers.origin!=='null';
}
function prepare(req:MedusaRequest,res:MedusaResponse,mutation:boolean):boolean{
  res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
  if(mutation&&(!allowedOrigin(req)||!req.is('application/json'))){res.status(403).json({message:'Forbidden'});return false;}
  return true;
}
function body(req:MedusaRequest):Record<string,unknown>{
  const b=req.body;return b&&typeof b==='object'&&!Array.isArray(b)?b as Record<string,unknown>:{};
}
export async function requestLink(req:MedusaRequest,res:MedusaResponse){
  if(!prepare(req,res,true))return;
  const b=body(req),email=parseEmail(b.email);
  const registering=b.registration!==undefined;
  const registration=registering?parseRegistration(b.registration):null;
  if(!email||(registering&&!registration)){res.status(400).json({message:'Invalid request'});return;}
  if(!fixtureMailEnabled()){
    if(process.env.CI==='true')console.warn('FLOWAY_MAIL_FIXTURE unavailable');
    res.status(503).json({message:'Email transport unavailable'});return;
  }
  try{await issueLink(flowayDb(req.scope),email,registration);}
  catch(error){
    if(process.env.CI==='true'){
      const code=(error as {code?:unknown})?.code;
      console.warn('FLOWAY_MAIL_FIXTURE failure '+(typeof code==='string'&&/^[A-Z0-9_]{1,20}$/.test(code)?code:'unknown'));
    }
    res.status(503).json({message:'Email transport unavailable'});return;
  }
  res.status(202).json({message:'If eligible, an email will be sent'});
}
export async function consumeLink(req:MedusaRequest,res:MedusaResponse){
  if(!prepare(req,res,true))return;
  const db=flowayDb(req.scope);
  if(!await rateLimit(db,'exchange-global',240)){res.status(429).json({message:'Try again later'});return;}
  const result=await exchangeLink(db,body(req).token,sessionCookie(req));
  if(!result){res.status(401).json({message:'Invalid or expired link'});return;}
  let customerId:string;
  try{customerId=await ensureCustomer(req.scope,result.account);}
  catch{await revokeSession(db,result.session);res.status(409).json({message:'Account association unavailable'});return;}
  setSession(res,result.session,86400);
  res.json({account:result.account,customerId,csrf:csrfFor(result.session)});
}
export async function getMe(req:MedusaRequest,res:MedusaResponse){
  if(!prepare(req,res,false))return;
  const session=sessionCookie(req),account=await sessionAccount(flowayDb(req.scope),session);
  if(!account){res.status(401).json({message:'Unauthorized'});return;}
  let customerId:string;
  try{customerId=await ensureCustomer(req.scope,account);}
  catch{res.status(409).json({message:'Account association unavailable'});return;}
  res.json({account,customerId,csrf:csrfFor(session)});
}
export async function logout(req:MedusaRequest,res:MedusaResponse){
  if(!prepare(req,res,true))return;
  const session=sessionCookie(req),db=flowayDb(req.scope);
  if(!await sessionAccount(db,session)){res.status(401).json({message:'Unauthorized'});return;}
  if(!validCsrf(session,req.headers['x-floway-csrf'])){res.status(403).json({message:'Forbidden'});return;}
  await revokeSession(db,session);setSession(res,'',0);res.status(200).json({ok:true});
}
