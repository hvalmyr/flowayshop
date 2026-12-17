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
