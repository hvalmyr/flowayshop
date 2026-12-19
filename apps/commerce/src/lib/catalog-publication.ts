import type {MedusaRequest,MedusaResponse,MedusaNextFunction} from '@medusajs/framework/http';
import {ContainerRegistrationKeys} from '@medusajs/framework/utils';
import {flowayDb} from './floway-db';
import {orderedAssets} from './core-assets';
import {readProductDetails} from './product-details';
import {rubToMinor} from './rub';

// Server-owned lifecycle marker. Existing imported/pre-M3 records may remain
// readable as legacy data; every HTTP-created product is marked, and any
// explicit publication adopts the strict lifecycle. Never accept this flag
// from an API caller.
export const MANAGED='floway_catalog_v1';
type RecordValue=Record<string,unknown>;
const obj=(v:unknown):RecordValue|null=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as RecordValue:null;
const nonempty=(v:unknown,max:number):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v);
const idPattern=/^pcat_[A-Za-z0-9]+$/;
function priceMinor(value:unknown):number|null{
  // Graph prices may be numeric, decimal strings, or Medusa BigNumber.
  let decimal:unknown=value;
  if(value!==null&&typeof value==='object'){
    const raw=obj((value as RecordValue).raw);
    if(raw&&typeof raw.value==='string')decimal=raw.value;
    else if(typeof (value as RecordValue).numeric==='number')decimal=(value as RecordValue).numeric;
    else return null;
  }
  if(typeof decimal!=='number'&&typeof decimal!=='string')return null;
  // Medusa raw BigNumber decimals can have precision-padding zeros.
  let s=String(decimal);
  if(s.includes('.'))s=s.replace(/0+$/,'').replace(/\.$/,'');
  try{const n=rubToMinor(s);return n>0?n:null;}catch{return null;}
}
export function plainPrice(value:unknown):number|null{
  const p=obj(value);if(!p||p.currency_code!=='rub'||p.min_quantity!=null||p.max_quantity!=null||p.price_list_id!=null)return null;
  if(p.rules!==undefined&&(!obj(p.rules)||Object.keys(obj(p.rules)!).length))return null;
  if(p.price_rules!==undefined&&(!Array.isArray(p.price_rules)||p.price_rules.length))return null;
  if(p.rules_count!=null&&p.rules_count!==0)return null;
  return priceMinor(p.amount);
}
function list(value:unknown):RecordValue[]|null{
  if(!Array.isArray(value)||value.some(v=>!obj(v)))return null;
  return value as RecordValue[];
}
function validInputVariant(value:unknown){
  const v=obj(value);
  if(!v||['sku','barcode','ean','upc','inventory_items','hs_code','mid_code'].some(k=>Object.hasOwn(v,k))||v.allow_backorder===true)return false;
  if(v.prices===undefined)return true;
  return Array.isArray(v.prices)&&v.prices.length<=1&&v.prices.every(p=>plainPrice(p)!==null);
}
function mergeMetadata(previous:unknown,provided:unknown){
  return {...(obj(previous)??{}),...(obj(provided)??{})};
}
function currentPrice(variant:RecordValue):number|null{
  const prices=list(obj(variant.price_set)?.prices);
  return prices?.length===1?plainPrice(prices[0]):null;
}
function finalPrice(body:RecordValue,current:RecordValue):number|null{
  const existing=list(current.variants)??[];
  if(body.variants===undefined)return existing.length===1&&existing[0].manage_inventory===false?currentPrice(existing[0]):null;
  const variants=list(body.variants);
  if(variants?.length!==1)return null;
  const v=variants[0],previous=existing.find(x=>x.id===v.id);
  if(v.manage_inventory===true||(!previous&&v.manage_inventory!==false))return null;
  if(v.prices===undefined)return previous?currentPrice(previous):null;
  const prices=list(v.prices);
  return prices?.length===1?plainPrice(prices[0]):null;
}
const error=(res:MedusaResponse,message:string)=>{res.status(400).json({message});};

// Invoked only after native input validation and after claiming the durable
// catalog mutation marker. No native workflow has entered yet.
export async function validateCatalogPublication(req:MedusaRequest,res:MedusaResponse,next:MedusaNextFunction){
  const body=obj(req.validatedBody),raw=obj(req.body),id=req.params.id;
  if(!body){error(res,'Invalid product');return;}
  if(body.metadata!==undefined&&body.metadata!==null&&!obj(body.metadata)){error(res,'Invalid metadata');return;}
  if(obj(body.metadata)&&Object.hasOwn(obj(body.metadata)!,MANAGED)){error(res,'Reserved catalog metadata');return;}
  if(body.status!==undefined&&body.status!=='draft'&&body.status!=='published'){error(res,'Unsupported product status');return;}
  if(body.title!==undefined&&!nonempty(body.title,300)){error(res,'Invalid title');return;}
  if(obj(body.metadata)&&Object.hasOwn(obj(body.metadata)!,'floway_visible')&&typeof obj(body.metadata)!.floway_visible!=='boolean'){error(res,'Invalid visibility');return;}
  if(raw&&['images','thumbnail'].some(k=>Object.hasOwn(raw,k))){error(res,'Use the protected gallery');return;}
  if(raw?.variants!==undefined&&(!Array.isArray(raw.variants)||raw.variants.length>1||raw.variants.some(v=>!validInputVariant(v)))){error(res,'Invalid variant or RUB price');return;}
  if(body.categories!==undefined){
    const categories=list(body.categories);
    if(!categories||categories.some(c=>typeof c.id!=='string'||!idPattern.test(c.id))||new Set(categories.map(c=>c.id)).size!==categories.length){error(res,'Invalid categories');return;}
    if(categories.length){
      const query=req.scope.resolve(ContainerRegistrationKeys.QUERY);
      const found=await query.graph({entity:'product_category',fields:['id'],filters:{id:categories.map(c=>c.id) as string[]}});
      if(found.data.length!==categories.length){error(res,'Category unavailable');return;}
    }
  }
  if(!id){
    if(body.status!=='draft'&&body.status!==undefined&&body.status!==null){error(res,'Create a draft before publishing');return;}
    body.status='draft';body.metadata={...mergeMetadata(null,body.metadata),[MANAGED]:true,floway_visible:false};
    next();return;
  }
  const query=req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const result=await query.graph({entity:'product',fields:['id','title','description','status','metadata'],filters:{id}});
  const current=obj(result.data[0]);
  if(result.data.length!==1||!current){error(res,'Product unavailable');return;}
  const existing=obj(current.metadata),provided=obj(body.metadata),managed=existing?.[MANAGED]===true;
  const publish=body.status==='published'||(current.status==='published'&&existing?.floway_visible!==true&&provided?.floway_visible===true);
  const finalStatus=body.status??current.status;
  const strict=publish||(managed&&finalStatus==='published');
  if(managed||publish){
    if(body.metadata===null){error(res,'Cannot clear managed metadata');return;}
    if(body.metadata!==undefined||publish)body.metadata={...mergeMetadata(existing,body.metadata),[MANAGED]:true};
  }
  if(strict){
    const full=await query.graph({entity:'product',fields:['id','categories.id','variants.id','variants.manage_inventory','variants.price_set.prices.amount','variants.price_set.prices.currency_code','variants.price_set.prices.min_quantity','variants.price_set.prices.max_quantity','variants.price_set.prices.rules_count','variants.price_set.prices.price_list_id'],filters:{id}});
    const persisted=obj(full.data[0]);
    if(full.data.length!==1||!persisted){error(res,'Product unavailable');return;}
    const categories=list(body.categories??persisted.categories),details=readProductDetails(mergeMetadata(existing,body.metadata));
    const price=finalPrice(body,persisted);
    if(!nonempty(body.title??current.title,300)||!nonempty(Object.hasOwn(body,'description')?body.description:current.description,10000)||!categories?.length||!details||price===null||(details.oldPriceMinor!==undefined&&details.oldPriceMinor<=price)){
      error(res,'Publication requires title, description, category, composition, unit and valid RUB price');return;
    }
    if(!(await orderedAssets(flowayDb(req.scope),id)).length){error(res,'Publication requires a ready main photo');return;}
  }
  next();
}
