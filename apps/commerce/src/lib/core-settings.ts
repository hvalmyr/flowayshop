import { randomUUID } from 'node:crypto';
import type { Database } from './floway-db';
import { rows } from './floway-db';

export type SeasonSettings = {mode:'off'|'scheduled'|'on'; startsAt:string|null; endsAt:string|null};
export type ContactsSettings = {name:string; email:string; phone:string; address:string};
export const settingKeys=['season','contacts','delivery_payment_page','delivery','pickup','promotions','banners','collections'] as const;
export type SettingKey = typeof settingKeys[number];
export function isSettingKey(key:unknown):key is SettingKey{return typeof key==='string'&&(settingKeys as readonly string[]).includes(key);}
export type DeliverySettings={enabled:boolean;minimumOrderMinor:number;zones:{id:string;name:string;feeMinor:number|null;quoteRequired:boolean}[]};
export type PickupSettings={enabled:boolean;address:string;instructions:string};
// Native Medusa promotion/collection entities remain the source of truth for discounts and products.
export type PromotionSettings={enabled:boolean;promotionIds:string[]};
export type BannerSettings={items:{id:string;title:string;text:string;assetId:string|null;enabled:boolean}[]};
export type CollectionSettings={items:{collectionId:string;enabled:boolean}[]};
type Value=SeasonSettings|ContactsSettings|{text:string}|DeliverySettings|PickupSettings|PromotionSettings|BannerSettings|CollectionSettings;
function exact(v:Record<string,unknown>,keys:string[]){return Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));}
function plain(v:unknown,max:number):v is string{return typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v);}
function date(v:unknown):v is string{return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;}
function record(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==='object'&&!Array.isArray(v);}
function ident(v:unknown):v is string{return typeof v==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(v);}
function minor(v:unknown):v is number{return typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=100000000000;}
function unique<T>(items:T[],key:(item:T)=>string):boolean{return new Set(items.map(key)).size===items.length;}
function array(v:unknown,max:number):v is unknown[]{return Array.isArray(v)&&v.length<=max;}
export function parseSetting(key:SettingKey,value:unknown):Value{
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid setting');
  const v=value as Record<string,unknown>;
  if(key==='season'&&exact(v,['mode','startsAt','endsAt'])&&['off','scheduled','on'].includes(String(v.mode))){
    if(v.mode==='scheduled'&&date(v.startsAt)&&date(v.endsAt)&&v.startsAt<v.endsAt)return {mode:'scheduled',startsAt:v.startsAt,endsAt:v.endsAt};
    if((v.mode==='off'||v.mode==='on')&&v.startsAt===null&&v.endsAt===null)return {mode:v.mode,startsAt:null,endsAt:null};
  }
  if(key==='contacts'&&exact(v,['name','email','phone','address'])&&plain(v.name,200)&&plain(v.email,254)&&plain(v.phone,40)&&plain(v.address,1000))
    return {name:v.name,email:v.email,phone:v.phone,address:v.address};
  if(key==='delivery_payment_page'&&exact(v,['text'])&&plain(v.text,20000))return {text:v.text};
  if(key==='delivery'&&exact(v,['enabled','minimumOrderMinor','zones'])&&typeof v.enabled==='boolean'&&minor(v.minimumOrderMinor)&&array(v.zones,100)){
    const zones=v.zones.map(z=>{
      if(!record(z)||!exact(z,['id','name','feeMinor','quoteRequired'])||!ident(z.id)||!plain(z.name,200)||!z.name.trim()||typeof z.quoteRequired!=='boolean'||(z.quoteRequired?z.feeMinor!==null:!minor(z.feeMinor)))throw new Error('Invalid delivery zone');
      return {id:z.id,name:z.name,feeMinor:z.feeMinor as number|null,quoteRequired:z.quoteRequired};
    });
    if(unique(zones,z=>z.id))return {enabled:v.enabled,minimumOrderMinor:v.minimumOrderMinor,zones};
  }
  if(key==='pickup'&&exact(v,['enabled','address','instructions'])&&typeof v.enabled==='boolean'&&plain(v.address,1000)&&plain(v.instructions,4000)&&(!v.enabled||v.address.trim()))return {enabled:v.enabled,address:v.address,instructions:v.instructions};
  if(key==='promotions'&&exact(v,['enabled','promotionIds'])&&typeof v.enabled==='boolean'&&array(v.promotionIds,200)&&v.promotionIds.every(x=>typeof x==='string'&&/^promo_[A-Za-z0-9]+$/.test(x))&&new Set(v.promotionIds).size===v.promotionIds.length)return {enabled:v.enabled,promotionIds:v.promotionIds as string[]};
  if(key==='banners'&&exact(v,['items'])&&array(v.items,50)){
    const items=v.items.map(b=>{
      if(!record(b)||!exact(b,['id','title','text','assetId','enabled'])||!ident(b.id)||!plain(b.title,200)||!plain(b.text,2000)||!(b.assetId===null||typeof b.assetId==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(b.assetId))||typeof b.enabled!=='boolean')throw new Error('Invalid banner');
      return {id:b.id,title:b.title,text:b.text,assetId:b.assetId as string|null,enabled:b.enabled};
    });
    if(unique(items,b=>b.id))return {items};
  }
  if(key==='collections'&&exact(v,['items'])&&array(v.items,100)){
    const items=v.items.map(c=>{
      if(!record(c)||!exact(c,['collectionId','enabled'])||typeof c.collectionId!=='string'||!/^pcol_[A-Za-z0-9]+$/.test(c.collectionId)||typeof c.enabled!=='boolean')throw new Error('Invalid collection');
      return {collectionId:c.collectionId,enabled:c.enabled};
    });
    if(unique(items,c=>c.collectionId))return {items};
  }
  throw new Error('Invalid setting');
}
export type Setting = {key:string;value:Value;version:number};
export async function readSetting(db:Database,key:SettingKey):Promise<Setting|null>{
  const [row]=await rows<Setting>(db,'select key,value,version from floway_core.setting where key=?',[key]);
  return row?{...row,value:parseSetting(key,row.value)}:null;
}
// Internal primitive. Caller must supply a server-authenticated, authorized actor.
// Do not expose directly over HTTP before RBAC is verified.
export async function writeSetting(db:Database,key:SettingKey,value:unknown,expectedVersion:number,actor:string):Promise<Setting|null>{
  const parsed=parseSetting(key,value);
  if(!Number.isSafeInteger(expectedVersion)||expectedVersion<0||!/^[-_A-Za-z0-9]{1,120}$/.test(actor))throw new Error('Invalid version or actor');
  return db.transaction(async trx=>{
    const data=JSON.stringify(parsed);
    const [updated]=expectedVersion===0?
      await rows<Setting>(trx,'insert into floway_core.setting(key,value,version) values(?,?::jsonb,1) on conflict(key) do nothing returning *',[key,data]):
      await rows<Setting>(trx,'update floway_core.setting set value=?::jsonb,version=version+1 where key=? and version=? returning *',[data,key,expectedVersion]);
    if(!updated)return null;
    // Record versions, never settings content (contact details or secrets).
    await trx.raw("insert into floway_core.audit(id,actor,action,entity,result,change) values(?,?,?,?,'success',?::jsonb)",
      [randomUUID(),actor,'settings.write',key,JSON.stringify({from:expectedVersion,to:updated.version})]);
    return updated;
  });
}
