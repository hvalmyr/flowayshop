import type {IAuthModuleService} from '@medusajs/framework/types';
import {Modules,ContainerRegistrationKeys} from '@medusajs/framework/utils';
import type { AuthenticatedMedusaRequest,MedusaRequest,MedusaResponse,MedusaNextFunction } from '@medusajs/framework/http';
import {setTimeout as sleep} from 'node:timers/promises';
import {beginNativeMutation,finishNativeMutation,proveAvailable,startCatalogRead,catalogReadCurrent,previousCatalogRequest} from './catalog-boundary';
import {validCatalogVersion} from './catalog-version';
import {validRequestKey,catalogRequest} from './catalog-request';
import {snapshot} from './catalog-gate';
import {validateProductDetailsWrite} from './product-details-write';
import {validateCatalogPublication} from './catalog-publication';
import {categoryParentAllowed} from './category-structure';
import type {CategoryLink} from './category-structure';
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
  // Bind an administrative list/detail read to a stable version. Unlike the
  // public read, this route returns native catalog fields to authorized staff.
  if(req.method==='GET'&&/^\/admin\/(products|product-categories)(\/[A-Za-z0-9_]+)?$/.test(path)){
    const db=flowayDb(req.scope),version=await startCatalogRead(db);
    if(version===null){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
    const send=res.json.bind(res);
    res.json=((body:unknown)=>{
      if(res.statusCode>=400)return send(body);
      void catalogReadCurrent(db,version).then(current=>{
        if(res.destroyed||res.headersSent)return;
        if(!current){res.status(503);send({message:'Catalog changed'});return;}
        res.setHeader('X-Floway-Catalog-Version',version);send(body);
      }).catch(()=>{if(!res.destroyed&&!res.headersSent){res.status(503);send({message:'Catalog temporarily unavailable'});}});
      return res;
    }) as typeof res.json;
  }
  next();
}

// Exact POST middleware, ordered after native Medusa body/query validation.
// All admitted native writes participate; an absent validated body fails closed
// BEFORE claiming the gate. The global staffBoundary has already authorized.
export async function guardNativeMutation(req:MedusaRequest,res:MedusaResponse,next:MedusaNextFunction){
  const path=pathOf(req),parts=path.split('/'),group=parts[2],entity=parts[3]??group;
  const auth=(req as AuthenticatedMedusaRequest).auth_context;
  if(!auth?.actor_id||req.method!=='POST'||!permitted('owner',req.method,path)){
    res.status(403).json({message:'Forbidden'});return;
  }
  if(!req.validatedBody||typeof req.validatedBody!=='object'||Array.isArray(req.validatedBody)){
    res.status(400).json({message:'Native validation required'});return;
  }
  const db=flowayDb(req.scope);
  const safeFields=new Set(['title','name','description','status','handle','metadata','categories','variants','options','is_active','is_internal','parent_category_id','rank','sales_channels','countries','currency_code','type','add','remove','images','thumbnail','collection_id','origin_country','length']);
  const keys=Object.keys(req.validatedBody as Record<string,unknown>).filter(k=>safeFields.has(k)).sort();
  const expectedVersion=req.headers['x-floway-catalog-version'];
  if(expectedVersion!==undefined&&!validCatalogVersion(expectedVersion)){
    res.status(400).json({message:'Invalid catalog version'});return;
  }
  const catalog=group==='products'||group==='product-categories';
  const requestKey=req.headers['x-floway-request-key'];
  if(catalog&&(!validCatalogVersion(expectedVersion)||!validRequestKey(requestKey))){
    res.status(400).json({message:'Catalog version and request key required'});return;
  }
  const receipt=catalog&&validCatalogVersion(expectedVersion)&&validRequestKey(requestKey)
    ?catalogRequest(requestKey,path,expectedVersion,req.validatedBody):undefined;
  let operation=await beginNativeMutation(db,auth.actor_id,group+'.write',entity,keys,true,expectedVersion,receipt);
  // A stale conditional edit must never be silently replayed against a new
  // version. Non-catalog M1 setup calls retain prior behavior.
  for(let i=0;expectedVersion===undefined&&!operation&&i<20;i++){await sleep(50);operation=await beginNativeMutation(db,auth.actor_id,group+'.write',entity,keys,true);}
  if(!operation){
    const recorded=receipt?await previousCatalogRequest(db,auth.actor_id,receipt):null;
    res.status(409).json(recorded??{message:'Catalog changed or mutation pending'});return;
  }
  const pending=operation;
  // Until next() enters the native handler, no native write is possible. Capture
  // our validation responses and commit the proven no-op before sending them.
  let rejection:{status:number;body:unknown}|null=null;
  const originalJson=res.json.bind(res);
  res.json=((body:unknown)=>{rejection={status:res.statusCode,body};return res;}) as typeof res.json;
  try{
    if(parts[3]){
      const query=req.scope.resolve(ContainerRegistrationKeys.QUERY);
      const nativeEntity=group==='products'?'product':group==='product-categories'?'product_category':'api_key';
      const fields=group==='api-keys'?['id','type']:['id'];
      const found=await query.graph({entity:nativeEntity,fields,filters:{id:entity}});
      const row=found.data[0] as {id?:string;type?:string}|undefined;
      if(found.data.length!==1||row?.id!==entity)res.status(404).json({message:'Not found'});
      else if(group==='api-keys'&&row.type!=='publishable')res.status(400).json({message:'Publishable key required'});
    }
    if(!rejection&&group==='product-categories'){
      const body=req.validatedBody as Record<string,unknown>;
      if(body.name!==undefined&&(typeof body.name!=='string'||!body.name.trim()||body.name.length>300))res.status(400).json({message:'Invalid category name'});
      if(!rejection&&body.rank!==undefined&&(typeof body.rank!=='number'||!Number.isSafeInteger(body.rank)||body.rank<0))res.status(400).json({message:'Invalid category rank'});
      // Read the proposed parent after native validation and while the durable
      // write marker excludes other admitted catalog mutations.
      if(!rejection&&(!parts[3]||body.parent_category_id!==undefined)){
        const query=req.scope.resolve(ContainerRegistrationKeys.QUERY);
        const result=await query.graph({entity:'product_category',fields:['id','parent_category_id'],pagination:{skip:0,take:10001}});
        if(result.data.length>10000||(result.metadata?.count??0)>10000){
          res.status(503).json({message:'Category structure unavailable'});
        }else if(!categoryParentAllowed(result.data as unknown as CategoryLink[],parts[3]??null,body.parent_category_id??null)){
          res.status(400).json({message:'Invalid category parent'});
        }
      }
    }
    if(!rejection&&group==='products'){
      let validated=false;
      await validateProductDetailsWrite(req,res,()=>{validated=true;});
      if(!validated&&!rejection)throw new Error('Missing product validation outcome');
      if(!rejection){
        let publicationValidated=false;
        await validateCatalogPublication(req,res,()=>{publicationValidated=true;});
        if(!publicationValidated&&!rejection)throw new Error('Missing publication validation outcome');
      }
    }
  }catch(error){
    // Exception before native entry is also a proven no-op. No guess from HTTP status.
    res.json=originalJson;
    await finishNativeMutation(db,pending,500,null,true);
    throw error;
  }
  res.json=originalJson;
  const denied=rejection as {status:number;body:unknown}|null;
  if(denied){
    await finishNativeMutation(db,pending,denied.status,null,true);
    res.status(denied.status).json(denied.body);return;
  }
  let resultEntity:string|null=null;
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
      console.error('Native mutation audit completion failed',pending.id);
    });
  });
  // From here on, every non-success is uncertain unless reconciled offline.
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
