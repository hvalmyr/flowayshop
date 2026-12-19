// A-02 staging contract. This module has no native mutation or storage side effects.
export const MAX_BULK_PHOTOS=50;
export const MAX_BULK_ROWS=50;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const cat=/^pcat_[A-Za-z0-9]+$/;
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const text=(x:unknown,max:number):x is string=>typeof x==='string'&&x.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(x);
const id=(x:unknown):x is string=>typeof x==='string'&&uuid.test(x);
const ids=(x:unknown,max:number):x is string[]=>Array.isArray(x)&&x.length<=max&&x.every(id)&&new Set(x).size===x.length;
export type BulkFields={title:string;price:string;category:string;description:string;composition:string;unit:string;visible:boolean};
export type BulkTarget={id:string;stamp:string;originalPhotos:string[];mode:'keep'|'append'|'replace';gallery:string[]};
export type BulkGroup={id:string;photos:string[];fields:BulkFields;target?:BulkTarget};
export type BulkDraft={stage:1|2;photos:string[];groups:BulkGroup[]};
export function emptyBulkDraft():BulkDraft{return {stage:1,photos:[],groups:[]};}
export function emptyBulkFields():BulkFields{return {title:'',price:'',category:'',description:'',composition:'',unit:'',visible:false};}
export function validBulkRevision(x:unknown):x is string{return typeof x==='string'&&/^(0|[1-9][0-9]{0,8})$/.test(x);}
export function parseBulkDraft(x:unknown):BulkDraft|null{
  if(!obj(x)||!exact(x,['stage','photos','groups'])||(x.stage!==1&&x.stage!==2)||!ids(x.photos,MAX_BULK_PHOTOS)||!Array.isArray(x.groups)||x.groups.length>MAX_BULK_ROWS)return null;
  const assigned=new Set<string>(),groups=new Set<string>(),targets=new Set<string>();const pool=new Set(x.photos);
  for(const g of x.groups){
    if(!obj(g)||!exact(g,Object.hasOwn(g,'target')?['id','photos','fields','target']:['id','photos','fields'])||!id(g.id)||groups.has(g.id)||!ids(g.photos,4)||!obj(g.fields))return null;
    if(g.target===undefined){if(!g.photos.length)return null;}
    else{
      const t=g.target;
      if(!obj(t)||!exact(t,['id','stamp','originalPhotos','mode','gallery'])||typeof t.id!=='string'||!/^prod_[A-Za-z0-9]+$/.test(t.id)||targets.has(t.id)||typeof t.stamp!=='string'||!(/^[a-f0-9]{64}$/).test(t.stamp)||!ids(t.originalPhotos,50)||!ids(t.gallery,t.mode==='keep'?50:4))return null;
      targets.add(t.id);
      if(t.mode!=='keep'&&t.mode!=='append'&&t.mode!=='replace')return null;
      if(t.mode==='keep'&&g.photos.length||t.mode!=='keep'&&!g.photos.length)return null;
      const gallery=t.gallery,original=t.originalPhotos;
      const expected=t.mode==='keep'?original:t.mode==='append'?[...original,...g.photos]:g.photos;
      if(expected.length!==gallery.length||new Set(expected).size!==expected.length||expected.some(x=>!gallery.includes(x)))return null;
      if(t.mode==='keep'&&original.some((x,i)=>x!==gallery[i])&&gallery.length>4)return null;
    }
    groups.add(g.id);
    for(const photo of g.photos){if(!pool.has(photo)||assigned.has(photo))return null;assigned.add(photo);}
    const f=g.fields;
    if(!exact(f,['title','price','category','description','composition','unit','visible'])||!text(f.title,300)||!text(f.price,19)||!text(f.category,120)|| (f.category!==''&&!cat.test(f.category))||!text(f.description,10000)||!text(f.composition,10000)||!text(f.unit,80)||typeof f.visible!=='boolean')return null;
  }
  if(x.stage===2&&(!x.groups.length||assigned.size!==pool.size))return null;
  // Exact-field validation forbids arbitrary native request bodies, storage keys,
  // actor IDs, publication status, or extra metadata in an autosave.
  return x as unknown as BulkDraft;
}
