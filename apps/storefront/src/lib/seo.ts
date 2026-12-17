import type {Product} from './catalog';
export function canonicalPath(url:{pathname:string;searchParams:{get(name:string):string|null}}):string{
  if(url.pathname!=='/catalog')return ['/','/contacts','/delivery-payment'].includes(url.pathname)||/^\/product\/prod_[A-Za-z0-9]{1,100}$/.test(url.pathname)?url.pathname:'/';
  const p=new URLSearchParams(),category=url.searchParams.get('category'),page=url.searchParams.get('page');
  if(category&&/^pcat_[A-Za-z0-9]{1,100}$/.test(category))p.set('category',category);
  if(!url.searchParams.get('q')&&page&&/^[1-9][0-9]{0,2}$/.test(page)&&Number(page)>1)p.set('page',page);
  return '/catalog'+(p.size?'?'+p:'');
}
export function xmlEscape(v:string):string{return v.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;');}
export function safeEmail(value:string):string|null{return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value)&&!/[?&#%]/.test(value)?'mailto:'+value:null}
export function safePhone(value:string):string|null{const n=value.replace(/[ ()-]/g,'');return /^\+?[0-9]{7,15}$/.test(n)?'tel:'+n:null}

// Use approved public text only. Keep the entire bounded name even if longer
// than a typical snippet: truncating the name could erase its distinguishing suffix.
const clean=(text:string)=>text.replace(/\s+/gu,' ').trim();
// Independent bounded excerpts retain the previous 90/89-point ends and
// a representative middle window. Never cut a Unicode grapheme in half.
// Arbitrary differences outside these windows can still require editorial copy.
const productText=(text:string)=>clean(text.normalize('NFC'));
const graphemes=new Intl.Segmenter('ru',{granularity:'grapheme'});
function excerpt(text:string):string{
  const value=productText(text),chars=Array.from(value);
  if(chars.length<=240)return value;
  const segments=graphemes.segment(value);
  const window=(first:number,last:number)=>{
    let from=chars.slice(0,first).join('').length,to=chars.slice(0,last).join('').length;
    const a=segments.containing(from),b=segments.containing(to);
    if(a&&a.index<from)from=a.index+a.segment.length;
    if(b&&b.index<to)to=b.index;
    return from<to?value.slice(from,to).trim():'';
  };
  const middle=Math.floor((chars.length-59)/2);
  return [window(0,90),window(middle,middle+59),window(chars.length-89,chars.length)].filter(Boolean).join('…');
}
type ProductSeoFields=Pick<Product,'title'|'description'|'composition'|'unit'|'stemCount'|'stemLengthCm'|'origin'>;
export function productSeo(p:ProductSeoFields){
  const name=productText(p.title),description=excerpt(p.description),composition=excerpt(p.composition);
  const parts=[name];
  // Stable, validated public facts already rendered on the detail page.
  // Regional/current/old prices and image identifiers are deliberately not identity copy.
  if(p.stemCount)parts.push('Стеблей: '+p.stemCount);
  if(p.stemLengthCm)parts.push('Длина стебля: '+p.stemLengthCm+' см');
  const origin=productText(p.origin??''),unit=productText(p.unit??'');
  if(origin)parts.push('Страна происхождения: '+origin);
  if(unit)parts.push('Единица продажи: '+unit);
  if(description)parts.push('Описание: '+description);
  if(composition)parts.push('Состав: '+composition);
  const copy=parts.join(' — ');
  return {title:copy+' — Фловей',description:copy};
}
export function catalogSeo(categories:readonly {id:string;name:string;parentId:string|null}[],selected:string,page:number){
  const byId=new Map(categories.map(c=>[c.id,c])),seen=new Set<string>(),names:string[]=[];
  let id:string|null=selected;
  while(id&&!seen.has(id)){seen.add(id);const c=byId.get(id);if(!c)break;names.unshift(clean(c.name));id=c.parentId;}
  const name=names.join(' / ')||'Каталог',suffix=page>1?' — страница '+page:'';
  return {title:name+suffix+' — Фловей',description:(selected?name+' — цветы и композиции в каталоге Фловей.':'Каталог цветов Фловей.')+(page>1?' Страница '+page+'.':'')};
}
