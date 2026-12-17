import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdir,writeFile,cp} from 'node:fs/promises';
import {join,dirname,resolve} from 'node:path';
import assert from 'node:assert/strict';
const source='bcc62f3e2c3e6711231ac0d8af320022378b160d',prefix='/flowayshop',out='/tmp/floway-export';
const ids=['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333'];
const colors=['UklGRkIAAABXRUJQVlA4IDYAAAAQAwCdASogADAAPm02l0ikIyIhJWgAgA2JZwAAKa7iZgAA/vHcj6D4mr/6Fesvvpl31+/gAAA=','UklGRkAAAABXRUJQVlA4IDQAAAAwAwCdASogADAAPm02l0ikIyIhJWgAgA2JZwDR+BBF2G4AAP7ww0LfVWlubFstn4gAAAAA','UklGRjwAAABXRUJQVlA4IDAAAADwAgCdASogADAAPm02l0ikIyIhJWgAgA2JaQAAKUNt8AD+9aDxNz/ztWx8OAAAAAA='];
const cats=[{id:'pcat_demo',name:'Новый год',handle:'new-year',parent_category_id:null,rank:0}];
const items=[['prod_demo1','Демо · новогодняя композиция','Хвоя, декоративные элементы',3999.99,[0,1]],['prod_demo2','Демо · зимний букет','Хвоя, хлопок',4500,[2,0]]].map(([id,title,composition,amount,photos])=>({id,title,description:'Синтетический пример карточки товара. Не продаётся. Изображения — тестовые цветовые образцы.',origin_country:null,details:{composition,unit:'шт.'},images:photos.map((p,rank)=>({id:ids[p],rank,url:'/floway/images/'+ids[p]})),variants:[{calculated_price:{currency_code:'rub',calculated_amount:amount}}]}));
const api=createServer((req,res)=>{const u=new URL(req.url,'http://127.0.0.1:5182'),send=(obj,status=200)=>{res.writeHead(status,{'content-type':'application/json','x-floway-catalog-version':'1'});res.end(JSON.stringify(obj))};
const list=(key,values)=>{let offset=Number(u.searchParams.get('offset')||0),limit=Number(u.searchParams.get('limit')||24);send({[key]:values.slice(offset,offset+limit),count:values.length,offset,limit})};
if(u.pathname==='/store/product-categories')return list('product_categories',cats);
if(u.pathname==='/store/products')return list('products',items.filter(p=>p.title.toLowerCase().includes((u.searchParams.get('q')||'').toLowerCase())));
if(u.pathname.startsWith('/store/products/')){const product=items.find(p=>p.id===u.pathname.split('/').pop());return send(product?{product}:{},product?200:404)}
if(u.pathname.startsWith('/floway/images/')){const idx=ids.indexOf(u.pathname.split('/').pop());if(idx<0)return send({},404);res.writeHead(200,{'content-type':'image/webp'});return res.end(Buffer.from(colors[idx],'base64'))}
if(u.pathname.startsWith('/floway/content/'))return send({content:null});
send({},404)});
await new Promise(r=>api.listen(5182,'127.0.0.1',r));
const app=spawn(process.execPath,['build'],{cwd:'apps/storefront',env:{...process.env,HOST:'127.0.0.1',PORT:'5183',MEDUSA_BACKEND_URL:'http://127.0.0.1:5182',MEDUSA_PUBLISHABLE_KEY:'pk_synthetic_preview',MEDUSA_REGION_ID:'reg_demo',FLOWAY_SITE_ORIGIN:'',FLOWAY_INDEXABLE:'0'},stdio:'inherit'});
const get=path=>fetch('http://127.0.0.1:5183'+path,{signal:AbortSignal.timeout(10000)});
const save=async(path,data)=>{const f=join(out,path);await mkdir(dirname(f),{recursive:true});await writeFile(f,data)};
try {
 let ready=false;for(let i=0;i<60;i++){try{if((await get('/health')).ok){ready=true;break}}catch{}await new Promise(r=>setTimeout(r,500))}assert.ok(ready,'SSR failed to start');
 await mkdir(out,{recursive:true});
 await cp(resolve('apps/storefront/build/client/_app'),join(out,'_app'),{recursive:true});
 for(const id of ids){const r=await get('/media/'+id);assert.equal(r.status,200);await save('media/'+id+'.webp',Buffer.from(await r.arrayBuffer()))}
 for(const path of ['/','/catalog','/contacts','/delivery-payment',...items.map(p=>'/product/'+p.id)]){
  const r=await get(path);assert.equal(r.status,200,path);let html=await r.text();assert.ok(html.includes('ФЛОВЕЙ'));assert.ok(html.includes('noindex'));assert.ok(!html.includes('pk_synthetic_preview'));
  html=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*rel=["']modulepreload["'][^>]*>/gi,'');
  html=html.replace(/(href|src|action)="([^"]+)"/g,(all,attr,url)=>{
    if(url.startsWith('/_app/'))return attr+'="'+prefix+url+'"';
    if(url.startsWith('./_app/'))return attr+'="'+prefix+url.slice(1)+'"';
    if(/^(?:\.\.\/)+_app\//.test(url))return attr+'="'+prefix+'/'+url.replace(/^(?:\.\.\/)+/,'')+'"';
    if(url.startsWith('/media/'))return attr+'="'+prefix+url+'.webp"';
    if(url==='/'||/^\/(?:catalog|contacts|delivery-payment|product\/[^?#/]+)(?:[?#]|$)/.test(url)){const m=url.match(/^([^?#]*)(.*)$/);return attr+'="'+prefix+m[1]+(m[1].endsWith('/')?'':'/')+m[2]+'"'}
    return all;
  });
  const banner='<aside style="padding:8px 4vw;background:#E2C6D6;color:#2A3125;font:13px/1.5 Arial,sans-serif">Демонстрационная версия M2 · тестовые товары и изображения · заказы и оплата недоступны · <a href="/flowayshop/development/">Ход разработки</a></aside>';
  html=html.replace(/(<body[^>]*>)/i,'$1'+banner).replace('</body>','<script src="/flowayshop/preview-interactions.js" defer></script></body>');
  await save(path==='/'?'index.html':path.slice(1)+'/index.html',html);
 }
 await save('robots.txt','User-agent: *\nDisallow: /\n');
 await save('preview-source.json',JSON.stringify({source,mode:'SSR static snapshot; synthetic catalog; no live commerce',exportedAt:new Date().toISOString()},null,2));
 await save('preview-interactions.js',`
(() => {
 const q=new URLSearchParams(location.search).get('q')||'', input=document.querySelector('#q');
 if(input){input.value=q;const cards=[...document.querySelectorAll('.product-grid .card')];let count=0;for(const card of cards){card.hidden=!card.textContent.toLowerCase().includes(q.toLowerCase());if(!card.hidden)count++;}const p=document.querySelector('main > .stack > p.muted');if(p)p.textContent=(q?'По запросу «'+q+'»: ':'')+count+' товаров';if(!count&&cards.length){const n=document.createElement('p');n.className='notice';n.textContent='Ничего не найдено. Попробуйте другой запрос.';document.querySelector('.product-grid').after(n);}}
 const photos={'prod_demo1':['11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222'],'prod_demo2':['33333333-3333-3333-3333-333333333333','11111111-1111-1111-1111-111111111111']};
 for(const gallery of document.querySelectorAll('.gallery')){const card=gallery.closest('.card'),id=(card?.querySelector('h3 a')?.getAttribute('href')||location.pathname).split('/').filter(Boolean).pop(),images=photos[id];if(!images)continue;let active=0,start=null;const frame=gallery.querySelector('.frame'),dialog=gallery.querySelector('dialog'),open=gallery.querySelector('button.action'),controls=gallery.querySelector('.controls'),move=n=>{active=(n+images.length)%images.length;for(const img of gallery.querySelectorAll('img'))img.src='/flowayshop/media/'+images[active]+'.webp';for(const span of gallery.querySelectorAll('.controls span'))span.textContent=(active+1)+' / '+images.length;};for(const group of gallery.querySelectorAll('.controls')){const buttons=[...group.querySelectorAll('button')];for(const b of buttons){if(b.textContent.includes('←'))b.onclick=()=>move(active-1);else if(b.textContent.includes('→'))b.onclick=()=>move(active+1);else if(b.textContent.includes('Закрыть'))b.onclick=()=>dialog?.close();b.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(active+(e.key==='ArrowRight'?1:-1));}});}}
 if(card){frame.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'){const r=frame.getBoundingClientRect();move(Math.min(images.length-1,Math.max(0,Math.floor((e.clientX-r.left)/r.width*images.length))));}});frame.addEventListener('pointerleave',()=>move(0));}
 frame.addEventListener('touchstart',e=>{start=e.touches[0]?.clientX??null;},{passive:true});frame.addEventListener('touchend',e=>{const x=e.changedTouches[0]?.clientX;if(start!==null&&x!==undefined&&Math.abs(x-start)>35)move(active+(x<start?1:-1));start=null;},{passive:true});if(open&&dialog){open.onclick=()=>dialog.showModal();dialog.addEventListener('close',()=>open.focus());}
 }
})();
`);
 console.log('PASS exact M2 SSR export',source);
} finally {app.kill();api.close();}
