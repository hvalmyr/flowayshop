import type {IAuthModuleService} from '@medusajs/framework/types';
import {Modules} from '@medusajs/framework/utils';
import type { AuthenticatedMedusaRequest,MedusaRequest,MedusaResponse,MedusaNextFunction } from '@medusajs/framework/http';
import {setTimeout as sleep} from 'node:timers/promises';
import {beginNativeMutation,finishNativeMutation,proveAvailable} from './catalog-boundary';
import {snapshot} from './catalog-gate';
import {validateProductDetailsWrite} from './product-details-write';
import { flowayDb,rows } from './floway-db';
import { permitted } from './staff-policy';
import type { StaffRole } from './staff-policy';
import { isSettingKey,parseSetting,readSetting,writeSetting } from './core-settings';
import type { SettingKey } from './core-settings';

const pathOf=(req:MedusaRequest)=>req.originalUrl.split('?')[0];
export async function staffBoundary(req:MedusaRequest,res:MedusaResponse,next:MedusaNextFunction){
  res.setHeader('Cache-Control','no-store');
  const auth=(req as AuthenticatedMedusaRequest).auth_context;
  if(!auth||auth.actor_type!=='user'||!auth.actor_id){res.status(401).json({message:'Unauthorized'});return;}
  // No CI bypass: require current enrollment and a completed native challenge.
  if(!auth.mfa_enabled||!auth.mfa_challenge_completed_at||auth.auth_provider!=='emailpass'){
    res.status(403).json({message:'MFA required'});return;
  }
  const service=req.scope.resolve<IAuthModuleService>(Modules.AUTH);
  const identity=await service.retrieveAuthIdentity(auth.auth_identity_id);
  if(identity.app_metadata?.user_id!==auth.actor_id){res.status(401).json({message:'Unauthorized'});return;}
  const factors=await service.listAuthMfa({auth_identity_id:auth.auth_identity_id,status:'enabled'},{select:['id']});
  if(!factors.length){res.status(403).json({message:'MFA required'});return;}
  const [provider]=await service.listProviderIdentities({auth_identity_id:auth.auth_identity_id,provider:'emailpass'},{take:1});
  if(!provider){res.status(401).json({message:'Unauthorized'});return;}
  const updated=await service.getCredentialsUpdatedAt('emailpass',provider);
  if(updated&&(typeof auth.iat!=='number'||auth.iat<=Math.floor(new Date(updated).getTime()/1000))){
    res.status(401).json({message:'Credentials changed'});return;
  }
  const [assignment]=await rows<{role:StaffRole}>(flowayDb(req.scope),'select role from floway_core.staff_role where actor_id=? and active=true',[auth.actor_id]);
  const path=pathOf(req);
  if(!assignment||!permitted(assignment.role,req.method,path)){res.status(403).json({message:'Forbidden'});return;}
  // Do not issue secret admin API keys in M1.
  if(req.method==='POST'&&path==='/admin/api-keys'){
    const body=req.body as Record<string,unknown>|undefined;
    if(body?.type!=='publishable'){res.status(403).json({message:'Forbidden'});return;}
  }
  if(req.method==='POST'&&path.startsWith('/admin/')){
    const parts=path.split('/'),group=parts[2];
    const guarded=group==='products'||group==='product-categories'||group==='sales-channels'||group==='regions'||group==='api-keys';
    // Reject our own validation errors before creating a pending native operation.
    if(group==='products'){
      let validated=false;
      await validateProductDetailsWrite(req,res,()=>{validated=true;});
      if(!validated)return;
    }
    const entity=parts[3]??group;
    // Allowlisted top-level field names only, never values, nested metadata,
    // secret names, tokens, addresses or customer content.
    const safeFields=new Set(['title','name','description','status','handle','metadata','categories','variants','options','is_active','is_internal','parent_category_id','rank','sales_channels','countries','currency_code','type','add','remove','images','thumbnail','collection_id','origin_country','length']);
    const body=req.body as Record<string,unknown>|undefined;
    const keys=Object.keys(body??{}).filter(k=>safeFields.has(k)).sort();
    const db=flowayDb(req.scope);
    let operation=await beginNativeMutation(db,auth.actor_id,group+'.write',entity,keys,guarded);
    // Briefly tolerate the normal previous response-finish audit commit.
    for(let i=0;!operation&&i<20;i++){await sleep(50);operation=await beginNativeMutation(db,auth.actor_id,group+'.write',entity,keys,guarded);}
    if(!operation){res.status(409).json({message:'Catalog mutation pending'});return;}
    const pending=operation;let resultEntity:string|null=null;
    const originalJson=res.json.bind(res);
    res.json=((body:unknown)=>{
      if(body&&typeof body==='object'){
        const data=body as Record<string,unknown>;
        const candidate=data.product??data.product_category??data.sales_channel??data.region??data.api_key;
        if(candidate&&typeof candidate==='object'){
          const id=(candidate as Record<string,unknown>).id;
          if(typeof id==='string'&&/^[A-Za-z0-9_]{1,120}$/.test(id))resultEntity=id;
        }
      }
      return originalJson(body);
    }) as typeof res.json;
    res.once('finish',()=>{
      void finishNativeMutation(db,pending,res.statusCode,resultEntity).catch(()=>{
        // A pending guarded mutation blocks payable evidence until verified
        // recovery. Do not silently release on an audit/storage error.
        console.error('Native mutation audit completion failed',pending.id);
      });
    });
  }
  next();
}
export function denyRbac(_req:MedusaRequest,res:MedusaResponse){res.status(403).json({message:'Forbidden'});}
function key(req:MedusaRequest):SettingKey|null{
  const k=req.params.key;
  return isSettingKey(k)?k:null;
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

// Explicit disposable technical probe; no cart, order, amount or payment route.
function probeEnabled(){return process.env.CI==='true'&&process.env.PAYMENT_MODE==='disabled'&&process.env.NODE_ENV!=='production';}
export async function availabilityIntentProbe(req:MedusaRequest,res:MedusaResponse){
  if(!probeEnabled()){res.status(404).json({message:'Not found'});return;}
  const productId=(req.body as Record<string,unknown>|undefined)?.productId;
  if(typeof productId!=='string'||!/^prod_[A-Za-z0-9]+$/.test(productId)){res.status(400).json({message:'Invalid probe'});return;}
  const result=await proveAvailable(flowayDb(req.scope),productId,()=>snapshot(req,true));
  if(result.status!=='available'){res.status(409).json({status:result.status});return;}
  res.status(201).json(result);
}
export async function auditProbe(req:MedusaRequest,res:MedusaResponse){
  if(!probeEnabled()){res.status(404).json({message:'Not found'});return;}
  const result=await rows<{action:string;entity:string;result:string;change:unknown;actor:string}>(flowayDb(req.scope),
    "select action,entity,result,change,actor from floway_core.audit order by occurred_at desc limit 200");
  res.json({audit:result});
}
