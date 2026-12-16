import { randomUUID } from 'node:crypto';
import type { Database } from './floway-db';
import { rows } from './floway-db';

export type SeasonSettings = {mode:'off'|'scheduled'|'on'; startsAt:string|null; endsAt:string|null};
export type ContactsSettings = {name:string; email:string; phone:string; address:string};
export type SettingKey = 'season'|'contacts'|'delivery_payment_page';
type Value = SeasonSettings|ContactsSettings|{text:string};
function exact(v:Record<string,unknown>,keys:string[]){return Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));}
function plain(v:unknown,max:number):v is string{return typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v);}
function date(v:unknown):v is string{return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;}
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
