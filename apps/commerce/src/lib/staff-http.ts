import type { AuthenticatedMedusaRequest,MedusaRequest,MedusaResponse,MedusaNextFunction } from '@medusajs/framework/http';
import { flowayDb,rows } from './floway-db';
import { permitted } from './staff-policy';
import type { StaffRole } from './staff-policy';
import { parseSetting,readSetting,writeSetting } from './core-settings';
import type { SettingKey } from './core-settings';

const pathOf=(req:MedusaRequest)=>req.originalUrl.split('?')[0];
export async function staffBoundary(req:MedusaRequest,res:MedusaResponse,next:MedusaNextFunction){
  res.setHeader('Cache-Control','no-store');
  const auth=(req as AuthenticatedMedusaRequest).auth_context;
  if(!auth||auth.actor_type!=='user'||!auth.actor_id){res.status(401).json({message:'Unauthorized'});return;}
  // Native authenticate checks MFA on enrolled users. Explicitly require enrollment
  // outside disposable CI; actual provisioning/recovery remains a separate gate.
  if(!(process.env.CI==='true'&&process.env.PAYMENT_MODE==='disabled'&&process.env.NODE_ENV!=='production')){
    if(!auth.mfa_enabled||!auth.mfa_challenge_completed_at){res.status(403).json({message:'MFA required'});return;}
  }
  const [assignment]=await rows<{role:StaffRole}>(flowayDb(req.scope),'select role from floway_core.staff_role where actor_id=? and active=true',[auth.actor_id]);
  const path=pathOf(req);
  if(!assignment||!permitted(assignment.role,req.method,path)){res.status(403).json({message:'Forbidden'});return;}
  // Do not issue secret admin API keys in M1.
  if(req.method==='POST'&&path==='/admin/api-keys'){
    const body=req.body as Record<string,unknown>|undefined;
    if(body?.type!=='publishable'){res.status(403).json({message:'Forbidden'});return;}
  }
  next();
}
export function denyRbac(_req:MedusaRequest,res:MedusaResponse){res.status(403).json({message:'Forbidden'});}
function key(req:MedusaRequest):SettingKey|null{
  const k=req.params.key;
  return k==='season'||k==='contacts'||k==='delivery_payment_page'?k:null;
}
export async function getSetting(req:MedusaRequest,res:MedusaResponse){
  const k=key(req);if(!k){res.status(404).json({message:'Not found'});return;}
  res.json({setting:await readSetting(flowayDb(req.scope),k)});
}
export async function updateSetting(req:MedusaRequest,res:MedusaResponse){
  const k=key(req);if(!k){res.status(404).json({message:'Not found'});return;}
  const b=req.body as Record<string,unknown>|undefined;
  if(!b||typeof b.expectedVersion!=='number'){res.status(400).json({message:'Invalid setting'});return;}
  const actor=(req as AuthenticatedMedusaRequest).auth_context.actor_id;
  // Validate separately; database failures are not mislabeled as invalid user input.
  try{parseSetting(k,b.value);if(!Number.isSafeInteger(b.expectedVersion)||b.expectedVersion<0)throw new Error('Invalid version');}
  catch{res.status(400).json({message:'Invalid setting'});return;}
  const result=await writeSetting(flowayDb(req.scope),k,b.value,b.expectedVersion,actor);
  if(!result){res.status(409).json({message:'Version conflict'});return;}
  res.json({setting:result});
}
