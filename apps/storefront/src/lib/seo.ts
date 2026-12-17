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
// Give each public field its own budget. A shared long prefix must not consume
// the whole excerpt: retain both ends, including the distinguishing suffix.
// Bounded excerpts cannot guarantee uniqueness when only omitted middle text
// differs; editorial differentiation is required in that case.
const productText=(text:string)=>clean(text.normalize('NFC'));
function excerpt(text:string,max:number):string{
  const chars=Array.from(productText(text));
  if(chars.length<=max)return chars.join('');
  const head=Math.ceil((max-1)/2),tail=max-1-head;
  return chars.slice(0,head).join('').trimEnd()+'…'+chars.slice(-tail).join('').trimStart();
}
export function productSeo(p:{title:string;description:string;composition:string}){
  const name=productText(p.title),description=excerpt(p.description,180),composition=excerpt(p.composition,180);
  const parts=[name];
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
