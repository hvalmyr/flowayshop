import type {MedusaRequest,MedusaResponse,AuthenticatedMedusaRequest} from '@medusajs/framework/http';
import {ContainerRegistrationKeys} from '@medusajs/framework/utils';
import {createProductsWorkflow,deleteProductCategoriesWorkflow} from '@medusajs/medusa/core-flows';
import {randomUUID} from 'node:crypto';
import {catalogRecoveryKeys} from './catalog-recovery-keys';
import {permitted} from './staff-policy';
import {flowayDb,rows} from './floway-db';
import {beginNativeMutation,finishNativeMutation,previousCatalogRequest,recoverCatalogRequest} from './catalog-boundary';
import type {NativeMutation} from './catalog-boundary';
import {validCatalogVersion} from './catalog-version';
import {validRequestKey,catalogRequest} from './catalog-request';
import {readProductDetails} from './product-details';
import {plainPrice,MANAGED} from './catalog-publication';
import {minorToRub,rubToMinor} from './rub';
import {orderedAssets} from './core-assets';

type Row=Record<string,unknown>;
const obj=(v:unknown):Row|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Row:null;
const list=(v:unknown):Row[]|null=>Array.isArray(v)&&v.every(x=>obj(x))?v as Row[]:null;
const actor=(req:MedusaRequest)=>(req as AuthenticatedMedusaRequest).auth_context.actor_id;
type Outcome={status:number;entity:string|null;body:Record<string,unknown>};
const rejection=(status:number,message:string):Outcome=>({status,entity:null,body:{message}});
export async function catalogSession(req:MedusaRequest,res:MedusaResponse){
  const [record]=await rows<{role:string}>(flowayDb(req.scope),'select role from floway_core.staff_role where actor_id=? and active=true',[actor(req)]);
  if(record?.role!=='owner'&&record?.role!=='catalog_reader'){res.status(403).json({message:'Forbidden'});return;}
  const id=actor(req);
  // The local browser may keep an encrypted catalog draft, not credentials.
  // Only a valid staff Magic Link session for this actor can obtain its decryption key.
  if(record.role==='owner'){
    const keys=catalogRecoveryKeys(id,process.env);
    if(!keys){res.status(503).json({message:'Recovery unavailable'});return;}
    res.setHeader('Cache-Control','no-store');
    res.json({role:record.role,actor:id,recoveryKey:keys[0],previousRecoveryKeys:keys.slice(1)});return;
  }
  res.json({role:record.role,actor:id});
}
export async function catalogReceipt(req:MedusaRequest,res:MedusaResponse){
  const body=obj(req.body);
  if(!req.is('application/json')||!body||body.actor!==actor(req)||!validRequestKey(body.key)||!validCatalogVersion(body.version)||typeof body.seal!=='boolean'||typeof body.path!=='string'||!permitted('owner','POST',body.path)||!/^\/(?:admin\/(?:products|product-categories)(?:\/(?:prod|pcat)_[A-Za-z0-9]+)?|floway\/staff\/(?:catalog\/(?:products\/prod_[A-Za-z0-9]+\/duplicate|categories\/pcat_[A-Za-z0-9]+\/remove)|assets\/product\/prod_[A-Za-z0-9]+))$/.test(body.path)||!obj(body.payload)||Object.keys(body).length!==6){res.status(400).json({message:'Invalid recovery request'});return;}
  const result=await recoverCatalogRequest(flowayDb(req.scope),actor(req),catalogRequest(body.key,body.path,body.version,body.payload),body.version,body.seal);
  res.status('code' in result?409:200).json(result);
}
// Explicit custom operations use the same durable marker, audit and
// request receipt as native POST, with no silent retry or rollback guess.
async function operation(req:MedusaRequest,res:MedusaResponse,action:string,work:(op:NativeMutation,enter:()=>void)=>Promise<Outcome>){
  const id=req.params.id,owner=actor(req),db=flowayDb(req.scope),version=req.headers['x-floway-catalog-version'],key=req.headers['x-floway-request-key'];
  if(!validCatalogVersion(version)||!validRequestKey(key)||!req.is('application/json')||!obj(req.body)||Object.keys(obj(req.body)!).length){
    res.status(400).json({message:'Catalog version, request key and empty JSON body required'});return;
  }
  const receipt=catalogRequest(key,req.originalUrl.split('?')[0],version,{});
  const pending=await beginNativeMutation(db,owner,action,id,[],true,version,receipt);
  if(!pending){res.status(409).json(await previousCatalogRequest(db,owner,receipt)??{message:'Catalog changed or mutation pending'});return;}
  let entered=false,outcome:Outcome;
  try{outcome=await work(pending,()=>{entered=true;});}
  catch{
    await finishNativeMutation(db,pending,500,null,!entered);
    res.status(500).json({message:entered?'Operation outcome uncertain; reconciliation required':'Catalog operation unavailable'});return;
  }
  await finishNativeMutation(db,pending,outcome.status,outcome.entity,!entered);
  res.status(outcome.status).json(outcome.body);
}
function ids(v:unknown,prefix:string):{id:string}[]|null{
  const a=list(v);if(!a||a.some(x=>typeof x.id!=='string'||!x.id.startsWith(prefix)))return null;
  const result=a.map(x=>({id:x.id as string}));
  return new Set(result.map(x=>x.id)).size===result.length?result:null;
}
export async function duplicateProduct(req:MedusaRequest,res:MedusaResponse){
  await operation(req,res,'products.duplicate',async(pending,enter)=>{
    const query=req.scope.resolve(ContainerRegistrationKeys.QUERY),id=req.params.id,db=flowayDb(req.scope),owner=actor(req);
    const found=await query.graph({entity:'product',fields:['id','title','description','metadata','origin_country','collection_id','categories.id','sales_channels.id','variants.id','variants.price_set.prices.amount','variants.price_set.prices.currency_code','variants.price_set.prices.min_quantity','variants.price_set.prices.max_quantity','variants.price_set.prices.rules_count','variants.price_set.prices.price_list_id'],filters:{id}});
    const source=obj(found.data[0]);
    if(found.data.length!==1||source?.id!==id)return rejection(404,'Product not found');
    const categories=ids(source.categories,'pcat_'),channels=ids(source.sales_channels,'sc_');
    const variants=list(source.variants);
    if(!categories||!channels||!variants||variants.length>1||typeof source.title!=='string'||!source.title.trim())return rejection(409,'Source is not a simple catalog product');
    const prices=variants.length?list(obj(variants[0].price_set)?.prices):[];
    if(!prices||prices.length>1)return rejection(409,'Complex price cannot be duplicated');
    const minor=prices.length?plainPrice(prices[0]):null;
    if(prices.length&&minor===null)return rejection(409,'Complex price cannot be duplicated');
    const amount=minor===null?null:Number(minorToRub(minor));
    if(amount!==null&&rubToMinor(String(amount))!==minor)return rejection(409,'Price cannot be represented exactly');
    const details=readProductDetails(source.metadata);
    const photoIds=await orderedAssets(db,id);
    // Duplicate only links to ready assets already owned by this actor. Do not
    // change ownership or grant access to another owner's unattached uploads.
    const copyIds:string[]=[];
    for(const photo of photoIds){
      const [asset]=await rows<{id:string}>(db,"select id from floway_core.asset where id=? and owner=? and state='ready'",[photo,owner]);
      if(asset)copyIds.push(photo);
    }
    const payload={
      title:source.title.trim().slice(0,280)+' — копия',
      description:typeof source.description==='string'?source.description:undefined,
      status:'draft' as const,handle:'floway-'+randomUUID(),
      metadata:{[MANAGED]:true,floway_visible:false,...(details?{floway_details:details}:{})},
      categories,sales_channels:channels,
      ...(typeof source.origin_country==='string'?{origin_country:source.origin_country}:{}),
      ...(typeof source.collection_id==='string'?{collection_id:source.collection_id}:{}),
      options:[{title:'Default',values:['Default']}],
      variants:[{title:'Default',manage_inventory:false,options:{Default:'Default'},prices:amount===null?[]:[{currency_code:'rub',amount}]}]
    };
    enter();
    const {result}=await createProductsWorkflow(req.scope).run({input:{products:[payload]}});
    const newId=result[0]?.id;
    if(!newId||newId===id)throw new Error('Duplicate identity unavailable');
    await db.transaction(async trx=>{
      const [gate]=await rows<{active:string}>(trx,'select active from floway_core.catalog_boundary where id=1 for update');
      if(gate?.active!==pending.id)throw new Error('Catalog boundary mismatch');
      for(let i=0;i<copyIds.length;i++)await trx.raw('insert into floway_core.product_asset(product_id,asset_id,rank) values(?,?,?)',[newId,copyIds[i],i]);
    });
    return {status:200,entity:newId,body:{product:{id:newId,status:'draft'},copiedPhotos:copyIds.length,skippedPhotos:photoIds.length-copyIds.length}};
  });
}
export async function removeCategory(req:MedusaRequest,res:MedusaResponse){
  await operation(req,res,'product-categories.remove',async(_pending,enter)=>{
    const id=req.params.id,query=req.scope.resolve(ContainerRegistrationKeys.QUERY);
    const found=await query.graph({entity:'product_category',fields:['id','category_children.id','products.id'],filters:{id}});
    const category=obj(found.data[0]);
    if(found.data.length!==1||category?.id!==id)return rejection(404,'Category not found');
    const children=list(category.category_children),products=list(category.products);
    if(!children||!products||children.length||products.length)return rejection(409,'Category has references or reference state is unavailable');
    enter();
    await deleteProductCategoriesWorkflow(req.scope).run({input:[id]});
    return {status:200,entity:id,body:{id,deleted:true}};
  });
}
