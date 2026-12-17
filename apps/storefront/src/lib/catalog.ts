export type Category={id:string;name:string;handle:string;parentId:string|null;rank:number};
export type Product={id:string;title:string;description:string;images:string[];composition:string;unit:string;stemCount:number|null;stemLengthCm:number|null;oldPriceMinor:number|null;origin:string;prices:number[]};
export const productId=(v:unknown):v is string=>typeof v==='string'&&/^prod_[A-Za-z0-9]{1,100}$/.test(v);
export const categoryId=(v:unknown):v is string=>typeof v==='string'&&/^pcat_[A-Za-z0-9]{1,100}$/.test(v);
export const assetId=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
export const regionId=(v:unknown):v is string=>typeof v==='string'&&/^reg_[A-Za-z0-9]{1,100}$/.test(v);
export function record(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid response');return value as Record<string,unknown>}
function str(v:unknown,max:number,required=false):string{if(v===null||v===undefined){if(!required)return '';throw new Error('Invalid text')}if(typeof v!=='string'||v.length>max||(required&&!v.trim()))throw new Error('Invalid text');return v}
function positive(v:unknown):number|null{return typeof v==='number'&&Number.isSafeInteger(v)&&v>0?v:null}
export function minor(v:unknown):number|null{
  if(typeof v!=='string'||v.length>19||! /^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$(?![\s\S])/.test(v))return null;
  const [whole,fraction='']=v.split('.'),n=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  return n<=BigInt(Number.MAX_SAFE_INTEGER)?Number(n):null;
}
export function parseJson(text:string):unknown{
  // Preserve the original JSON number token rather than converting a rounded float back to money.
  return JSON.parse(text,(key,value,context?:{source?:string})=>key==='calculated_amount'&&typeof value==='number'?context?.source??null:value);
}
export function category(value:unknown):Category{
  const c=record(value);if(!categoryId(c.id)||!(c.parent_category_id===null||categoryId(c.parent_category_id)))throw new Error('Invalid category');
  return {id:c.id,name:str(c.name,200,true),handle:str(c.handle,200,true),parentId:c.parent_category_id,rank:typeof c.rank==='number'&&Number.isSafeInteger(c.rank)?c.rank:0};
}
export function product(value:unknown,allowPrices=true):Product{
  const p=record(value);if(!productId(p.id))throw new Error('Invalid product');
  const d=record(p.details);
  if(!Array.isArray(p.images)||p.images.length>50)throw new Error('Invalid gallery');
  const images=p.images.map((v,i)=>{const a=record(v);if(!assetId(a.id)||a.rank!==i||a.url!=='/floway/images/'+a.id)throw new Error('Invalid gallery');return a.id;});
  if(new Set(images).size!==images.length)throw new Error('Invalid gallery');
  const prices:number[]=[];
  if(allowPrices&&Array.isArray(p.variants)&&p.variants.length){
    for(const v of p.variants){const c=record(v).calculated_price;if(!c||typeof c!=='object'||Array.isArray(c)){prices.length=0;break;}const price=record(c),n=price.currency_code==='rub'?minor(price.calculated_amount):null;if(n===null){prices.length=0;break;}prices.push(n)}
  }
  return {id:p.id,title:str(p.title,500,true),description:str(p.description,100000),images,composition:str(d.composition,10000,true),unit:str(d.unit,80,true),stemCount:positive(d.stemCount),stemLengthCm:positive(d.stemLengthCm),oldPriceMinor:positive(d.oldPriceMinor),origin:str(p.origin_country,100),prices};
}
export function formatRub(n:number):string{
  const amount=BigInt(n),whole=(amount/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,' '),fraction=amount%100n;
  return whole+(fraction?','+String(fraction).padStart(2,'0'):'')+' ₽';
}
export function priceLabel(p:Product):string{
  if(!p.prices.length)return 'Цена уточняется';
  const low=Math.min(...p.prices),high=Math.max(...p.prices);
  return low===high?formatRub(low):formatRub(low)+' — '+formatRub(high);
}
export function categoryOrder(categories:Category[]):Category[]{return [...categories].sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name,'ru')||a.id.localeCompare(b.id));}
