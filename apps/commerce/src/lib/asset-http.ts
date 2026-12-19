import type { MedusaRequest,MedusaResponse,AuthenticatedMedusaRequest } from '@medusajs/framework/http';
import {ContainerRegistrationKeys} from '@medusajs/framework/utils';
import {flowayDb,rows} from './floway-db';
import {stageAsset,assetId,orderedAssets,replaceAssets,findPublicAsset,inspectAsset,retryAsset} from './core-assets';
import {decodeUpload} from './image-codec';
import {localS3} from './asset-store';
import {rateLimit} from './customer-auth';
import {snapshot} from './catalog-gate';
import {startCatalogRead,catalogReadCurrent,previousCatalogRequest} from './catalog-boundary';
import {validRequestKey,catalogRequest} from './catalog-request';
import {validCatalogVersion} from './catalog-version';
const actor=(req:MedusaRequest)=>(req as AuthenticatedMedusaRequest).auth_context.actor_id;
export async function uploadAsset(req:MedusaRequest,res:MedusaResponse){
  const db=flowayDb(req.scope),owner=actor(req);
  if(!await rateLimit(db,'asset:'+owner,20)){res.status(429).json({message:'Try again later'});return;}
  if(!req.is('application/json')){res.status(415).json({message:'JSON required'});return;}
  let bytes:Buffer;
  try{bytes=decodeUpload((req.body as Record<string,unknown>|undefined)?.data);}
  catch{res.status(400).json({message:'Invalid image'});return;}
  const asset=await stageAsset(db,localS3(),owner,bytes);
  res.status(202).json({id:asset.id,state:asset.state});
}
export async function assetStatus(req:MedusaRequest,res:MedusaResponse){
  if(!assetId(req.params.id)){res.status(404).json({message:'Not found'});return;}
  const asset=await inspectAsset(flowayDb(req.scope),req.params.id,actor(req));
  if(!asset){res.status(404).json({message:'Not found'});return;}
  res.json(asset);
}
export async function retryFailedAsset(req:MedusaRequest,res:MedusaResponse){
  const id=req.params.id,owner=actor(req),db=flowayDb(req.scope);
  if(!assetId(id)||!await inspectAsset(db,id,owner)){res.status(404).json({message:'Not found'});return;}
  if(!await rateLimit(db,'asset-retry:'+owner,10)){res.status(429).json({message:'Try again later'});return;}
  if(!await retryAsset(db,id,owner)){res.status(409).json({message:'Asset is not retryable'});return;}
  res.status(202).json(await inspectAsset(db,id,owner));
}
export async function updateGallery(req:MedusaRequest,res:MedusaResponse){
  const id=req.params.id,ids=(req.body as Record<string,unknown>|undefined)?.ids;
  if(!/^prod_[A-Za-z0-9]+$/.test(id)||!Array.isArray(ids)||ids.some(x=>!assetId(x))||ids.length>50||new Set(ids).size!==ids.length){res.status(400).json({message:'Invalid gallery'});return;}
  const query=req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const p=await query.graph({entity:'product',fields:['id'],filters:{id}});
  if(p.data.length!==1){res.status(404).json({message:'Not found'});return;}
  const expectedVersion=req.headers['x-floway-catalog-version'];
  const requestKey=req.headers['x-floway-request-key'];
  if(!validCatalogVersion(expectedVersion)||!validRequestKey(requestKey)){res.status(400).json({message:'Catalog version and request key required'});return;}
  const db=flowayDb(req.scope),owner=actor(req),receipt=catalogRequest(requestKey,'/floway/staff/assets/product/'+id,expectedVersion,req.body);
  try{await replaceAssets(db,id,ids,owner,expectedVersion,receipt,async()=>{
    const found=await query.graph({entity:'product',fields:['id','status','metadata'],filters:{id}});
    const product=found.data[0] as {id?:string;status?:string;metadata?:Record<string,unknown>}|undefined;
    if(found.data.length!==1||product?.id!==id)throw new Error('Product unavailable');
    if(product.status==='published'&&product.metadata?.floway_catalog_v1===true&&!ids.length)throw new Error('Published product requires a main photo');
  });}
  catch{
    const recorded=await previousCatalogRequest(db,owner,receipt);
    res.status(409).json(recorded??{message:'Asset unavailable or catalog changed'});return;
  }
  res.json({ids,primary:ids[0]??null});
}
export async function publicGallery(req:MedusaRequest,res:MedusaResponse){
  res.setHeader('Cache-Control','no-store');
  const id=req.params.id,db=flowayDb(req.scope),version=await startCatalogRead(db);
  if(version===null){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  if(!(await snapshot(req,true)).includes(id)){res.status(404).json({message:'Not found'});return;}
  const ids=await orderedAssets(db,id);
  if(!await catalogReadCurrent(db,version)){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  res.json({ids,primary:ids[0]??null});
}
export async function publicAsset(req:MedusaRequest,res:MedusaResponse){
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  const db=flowayDb(req.scope),version=await startCatalogRead(db);
  if(version===null){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  const asset=await findPublicAsset(db,req.params.id,await snapshot(req,true));
  if(!asset){res.status(404).json({message:'Not found'});return;}
  const bytes=await localS3().get(asset.derivative_key);
  if(!await catalogReadCurrent(db,version)){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  res.setHeader('Content-Type','image/webp');res.send(bytes);
}

type PreviewAsset={derivative_key:string};
const validProductId=(id:unknown):id is string=>typeof id==='string'&&/^prod_[A-Za-z0-9]+$/.test(id);
function previewHeaders(res:MedusaResponse){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
}
async function productExists(req:MedusaRequest,id:string){
  const query=req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const result=await query.graph({entity:'product',fields:['id'],filters:{id}});
  return result.data.length===1&&(result.data[0] as {id?:string}).id===id;
}
// Owner can preview an unattached ready upload, but never another owner's upload,
// quarantined original or failed derivative. The existing staff boundary checks MFA.
export async function staffAssetPreview(req:MedusaRequest,res:MedusaResponse){
  previewHeaders(res);
  const id=req.params.id;
  if(!assetId(id)){res.status(404).json({message:'Not found'});return;}
  const [asset]=await rows<PreviewAsset>(flowayDb(req.scope),"select derivative_key from floway_core.asset where id=? and owner=? and state='ready'",[id,actor(req)]);
  if(!asset){res.status(404).json({message:'Not found'});return;}
  const bytes=await localS3().get(asset.derivative_key);
  res.setHeader('Content-Type','image/webp');res.send(bytes);
}
// Staff catalog reads include drafts and hidden products. No raw metadata or storage keys.
export async function staffGallery(req:MedusaRequest,res:MedusaResponse){
  previewHeaders(res);
  const id=req.params.id,db=flowayDb(req.scope);
  if(!validProductId(id)){res.status(404).json({message:'Not found'});return;}
  const version=await startCatalogRead(db);
  if(version===null){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  if(!await productExists(req,id)){res.status(404).json({message:'Not found'});return;}
  const ids=await orderedAssets(db,id);
  if(!await catalogReadCurrent(db,version)){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  res.json({ids,primary:ids[0]??null,version});
}
// Reader may only retrieve derivatives actually linked to the requested existing
// product. The common read fence also detects a concurrent gallery unlink.
export async function staffProductAssetPreview(req:MedusaRequest,res:MedusaResponse){
  previewHeaders(res);
  const id=req.params.id,photoId=req.params.assetId,db=flowayDb(req.scope);
  if(!validProductId(id)||!assetId(photoId)){res.status(404).json({message:'Not found'});return;}
  const version=await startCatalogRead(db);
  if(version===null){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  if(!await productExists(req,id)){res.status(404).json({message:'Not found'});return;}
  const [asset]=await rows<PreviewAsset>(db,`select a.derivative_key from floway_core.product_asset pa join floway_core.asset a on a.id=pa.asset_id
    where pa.product_id=? and pa.asset_id=? and a.state='ready'`,[id,photoId]);
  if(!asset){res.status(404).json({message:'Not found'});return;}
  const bytes=await localS3().get(asset.derivative_key);
  if(!await catalogReadCurrent(db,version)){res.status(503).json({message:'Catalog temporarily unavailable'});return;}
  res.setHeader('Content-Type','image/webp');res.send(bytes);
}
