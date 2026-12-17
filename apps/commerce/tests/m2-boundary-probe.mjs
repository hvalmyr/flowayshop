import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {setTimeout as sleep} from 'node:timers/promises';

export async function checkM2Boundaries({a,key,region,secondRegion,priceProduct,noPriceProduct,product,hidden,child,searchTitle,admin}){
 assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
 const port=5180,origin='http://127.0.0.1:'+port,site='https://shop.example.invalid';
 async function withStore(backend,regionId,indexable,run){
  const childProcess=spawn(process.execPath,['build'],{
   cwd:new URL('../../storefront/',import.meta.url),
   env:{...process.env,HOST:'127.0.0.1',PORT:String(port),MEDUSA_BACKEND_URL:backend,MEDUSA_PUBLISHABLE_KEY:key,MEDUSA_REGION_ID:regionId,NODE_ENV:'production',FLOWAY_SITE_ORIGIN:site,FLOWAY_INDEXABLE:indexable?'1':'0'},stdio:['ignore','inherit','inherit']
  });
  const done=new Promise(resolve=>childProcess.once('close',resolve));
  try{
   let ready=false;
   for(let i=0;i<60;i++){if(childProcess.exitCode!==null)break;try{const r=await fetch(origin+'/robots.txt',{signal:AbortSignal.timeout(1000)});if(r.ok){ready=true;break}}catch{}await sleep(100)}
   assert.ok(ready,'isolated built storefront ready');await run();
  }finally{childProcess.kill();await done}
 }
 async function page(path,status=200){const r=await fetch(origin+path,{signal:AbortSignal.timeout(30000),redirect:'error'});assert.equal(r.status,status,path);assert.equal(r.headers.get('cache-control'),'no-store');return {r,html:await r.text()}}
 const query='/catalog?q='+encodeURIComponent(searchTitle);
 // Prove the native default really resolves to the alternate RUB price, and
 // compare explicit BFF configurations against the same real product.
 const nativeDefault=await fetch(a+'/store/products/'+priceProduct.id+'?fields=id,*variants.calculated_price',{headers:{'x-publishable-api-key':key},signal:AbortSignal.timeout(10000)});
 assert.equal(nativeDefault.status,200);assert.equal(Number((await nativeDefault.json()).product.variants[0].calculated_price.calculated_amount),2222.22);
 for(const [id,price] of [[region.id,'1 111,11 ₽'],[secondRegion.id,'2 222,22 ₽']]){
  await withStore(a,id,false,async()=>{
   const r=await page('/product/'+priceProduct.id);assert.ok(r.html.replaceAll('\u00a0',' ').includes(price),id);
   assert.ok((await page('/product/'+noPriceProduct.id)).html.includes('Цена уточняется'));
  });
 }
 // Actual Medusa HTTP, not a parser mock: missing, malformed and nonexistent regions.
 for(const id of ['', 'not-a-region','reg_DOESNOTEXIST']){
  await withStore(a,id,false,async()=>{
   const list=await page(query),detail=await page('/product/'+product.id),home=await page('/');
   assert.ok(list.html.includes(product.id)&&!list.html.includes(hidden.id)&&list.html.includes('Цена уточняется'),id);
   assert.ok(detail.html.includes('Цена уточняется')&&!detail.html.includes('3 999,99'),id);
   assert.ok(home.html.includes('Цветы'));await page('/product/'+hidden.id,404);
   const alternate=await page('/product/'+priceProduct.id);assert.ok(alternate.html.includes('Цена уточняется')&&!alternate.html.replaceAll('\u00a0',' ').includes('2 222,22 ₽'));
  });
 }
 console.log('PASS M2 real Medusa alternate default RUB, two configured RUB regions, missing price and absent/malformed/nonexistent region list/detail/home');
 // Real cross-worker/native version change strictly between the two BFF reads.
 let arm=false,oldVersion,newVersion,readVersion,proxyError;
 const proxy=createServer(async(req,res)=>{
  try{
   const url=new URL(req.url,a);assert.equal(url.origin,new URL(a).origin);
   const get=async()=>fetch(url,{headers:{'x-publishable-api-key':key},redirect:'error',signal:AbortSignal.timeout(10000)});
   const r=await get(),body=Buffer.from(await r.arrayBuffer()),version=r.headers.get('x-floway-catalog-version');
   if(arm&&url.pathname==='/store/product-categories'){
    arm=false;oldVersion=version;assert.ok(oldVersion);
    await admin('/admin/products/'+product.id,{title:searchTitle});
    for(let i=0;i<40;i++){const latest=await get();const v=latest.headers.get('x-floway-catalog-version');await latest.arrayBuffer();if(latest.ok&&v&&v!==oldVersion){newVersion=v;break}await sleep(50)}
    assert.ok(newVersion&&newVersion!==oldVersion);
   }else if(url.pathname==='/store/products'&&newVersion){assert.equal(r.status,200);readVersion=version}
   const headers={'content-type':r.headers.get('content-type')??'application/json'};if(version)headers['x-floway-catalog-version']=version;
   res.writeHead(r.status,headers);res.end(body);
  }catch(e){proxyError=e;res.writeHead(500);res.end()}
 });
 await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
 try{await withStore('http://127.0.0.1:'+proxy.address().port,region.id,false,async()=>{
  for(const path of ['/catalog','/sitemap.xml']){
   arm=true;oldVersion=newVersion=readVersion=undefined;
   const bad=await page(path,503);assert.ok(!bad.html.includes(product.id));assert.equal(readVersion,newVersion);assert.notEqual(readVersion,oldVersion);
   assert.ok((await page(path)).html.includes(product.id));
  }
 });assert.ifError(proxyError)}finally{await new Promise(resolve=>proxy.close(resolve))}
 console.log('PASS M2 real catalog mutation between category/product and category/sitemap reads, 503 and stable recovery');
 // Deterministic upstream fixture: synthetic responses only, no production hooks.
 // Establish composed reads, pagination and index policy over real HTTP and actual built BFF.
 const cat='pcat_FIXTURE',cats=[{id:cat,name:'Синтетическая категория',handle:'fixture',parent_category_id:null,rank:0}];
 cats.push({id:'pcat_PARENT1',name:'Родитель А',handle:'parent-a',parent_category_id:null,rank:1},{id:'pcat_PARENT2',name:'Родитель Б',handle:'parent-b',parent_category_id:null,rank:2},{id:'pcat_CHILD1',name:'Одноимённая',handle:'child-a',parent_category_id:'pcat_PARENT1',rank:0},{id:'pcat_CHILD2',name:'Одноимённая',handle:'child-b',parent_category_id:'pcat_PARENT2',rank:0});
 const rows=Array.from({length:105},(_,i)=>({id:'prod_FIX'+String(i).padStart(3,'0'),title:'Синтетический товар '+i,description:'Описание',origin_country:null,details:{composition:'Ель',unit:'шт.'},images:[]}));
 rows[2].description='Общий префикс '.repeat(30)+' А';rows[3].description='Общий префикс '.repeat(30)+' Б';rows[4].description='';rows[5].title='Длинное название '.repeat(20)+' А';rows[6].title='Длинное название '.repeat(20)+' Б';rows[7].title='Товар <script>" & тест';

 // Detail-only fixtures keep all existing catalog rows and visual scenarios unchanged.
 const seoBase={title:'Зимняя композиция',description:'Праздничная композиция',composition:'Пихта и хлопок'};
 const longPrefix='Общий префикс 🌲 '.repeat(24);
 const seoFixtures=[];
 const addSeo=(overrides={},privateFields={})=>{
  const {title,description,composition,unit='шт.',stemCount,stemLengthCm,origin=null}={...seoBase,...overrides};
  const row={...privateFields,id:'prod_SEO'+String(seoFixtures.length).padStart(3,'0'),title,description,origin_country:origin,details:{composition,unit,...(stemCount===undefined?{}:{stemCount}),...(stemLengthCm===undefined?{}:{stemLengthCm})},images:[]};
  seoFixtures.push(row);return row;
 };
 const seoPairs=[
  ['SEO-01',addSeo(),addSeo({title:'Зимний букет'}),'Зимняя композиция','Зимний букет'],
  ['SEO-02',addSeo(),addSeo({description:'Настольная композиция'}),'Праздничная композиция','Настольная композиция'],
  ['SEO-03',addSeo(),addSeo({composition:'Пихта и шишки'}),'Состав: Пихта и хлопок','Состав: Пихта и шишки'],
  ['SEO-04',addSeo({description:''}),addSeo({description:'',composition:'Пихта и шишки'}),'Состав: Пихта и хлопок','Состав: Пихта и шишки'],
  ...['title','description','composition'].map((field,i)=>['SEO-0'+(i+5),addSeo({[field]:longPrefix+'Хлопок'}),addSeo({[field]:longPrefix+'Шишки'}),'Хлопок','Шишки'])
 ];
 const samePublic=[addSeo(),addSeo()];
 const middlePre='Свежие цветы собраны вручную и аккуратно упакованы для подарка. Композиция подходит для любого праздника. '.repeat(2);
 const middlePost=' Букет следует поставить в чистую вазу с прохладной водой, подрезать стебли и ежедневно менять воду.'.repeat(2);
 const specPairs=[
  ['SEO-12',addSeo({stemCount:7}),addSeo({stemCount:15}),'Стеблей: 7','Стеблей: 15'],
  ['SEO-13',addSeo({stemLengthCm:40}),addSeo({stemLengthCm:60}),'Длина стебля: 40 см','Длина стебля: 60 см'],
  ['SEO-14',addSeo({origin:'Россия'}),addSeo({origin:'Эквадор'}),'Страна происхождения: Россия','Страна происхождения: Эквадор'],
  ['SEO-15',addSeo({unit:'шт.'}),addSeo({unit:'упак.'}),'Единица продажи: шт.','Единица продажи: упак.'],
  ...['description','composition'].map((field,i)=>['SEO-'+(16+i),addSeo({[field]:middlePre+'7 роз.'+middlePost}),addSeo({[field]:middlePre+'15 роз.'+middlePost}),'7 роз.','15 роз.'])
 ];
 const graphemeFixture=addSeo({description:'А'.repeat(89)+'x\u0338'+'Б'.repeat(148)+'x\u0338'+'В'.repeat(88)});
 const privatePublic=[addSeo({}, {handle:'private-handle-a',metadata:{secret:'private-secret-a'},sku:'private-sku-a'}),addSeo({}, {handle:'private-handle-b',metadata:{secret:'private-secret-b'},sku:'private-sku-b'})];
 const special=addSeo({title:'Товар <script> " & тест',description:'Cafe\u0301\t 🌲 &lt; " &',composition:"Ель <ветка> & 'хлопок'"});
 let mode='stable',calls=[],fixtureError,visibleCount=rows.length;
 const fake=createServer((req,res)=>{
  try{
   assert.equal(req.headers['x-publishable-api-key'],key);
   const u=new URL(req.url,'http://127.0.0.1');calls.push(u);
   let version='41',payload;
   if(u.pathname==='/store/product-categories')payload={product_categories:cats,count:cats.length,offset:0,limit:100};
   else if(u.pathname==='/store/products'||u.pathname.startsWith('/store/products/')){
    const offset=Number(u.searchParams.get('offset')??0),limit=Number(u.searchParams.get('limit')??24);
    if(mode==='mixed'||mode==='late'&&offset>0)version='42';
    if(mode==='invalid')version='bad';if(mode==='missing')version='';
    const regionId=u.searchParams.get('region_id'),priced=u.searchParams.get('fields')?.includes('calculated_price');
    if(regionId==='reg_UNKNOWN'){res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({type:'invalid_data',message:'Region with id reg_UNKNOWN not found when populating the pricing context'}));return}
    const project=row=>({...row,variants:priced?[{calculated_price:{currency_code:regionId==='reg_USD'?'usd':'rub',calculated_amount:regionId==='reg_SECOND'?'2222.22':regionId==='reg_EMPTY'?null:'1111.11'}}]:[]});
    if(mode==='outage'){res.writeHead(503,{'content-type':'application/json'});res.end('{}');return}
    if(u.pathname==='/store/products'){
     const selected=rows.slice(0,visibleCount);
     const filtered=u.searchParams.get('q')==='missing'?[]:selected;
     payload={products:filtered.slice(offset,offset+limit).map(project),count:filtered.length,offset,limit};
    }else{
     const row=[...rows,...seoFixtures].find(row=>u.pathname==='/store/products/'+row.id);
     if(!row){res.writeHead(404);res.end();return}
     payload={product:project(row)};
    }
   }else{res.writeHead(404);res.end();return}
   res.setHeader('content-type','application/json');if(version)res.setHeader('x-floway-catalog-version',version);res.end(JSON.stringify(payload));
  }catch(e){fixtureError=e;res.writeHead(500);res.end()}
 });
 await new Promise(resolve=>fake.listen(0,'127.0.0.1',resolve));
 const backend='http://127.0.0.1:'+fake.address().port;
 try{
  for(const [id,label,expectPriced] of [['','Цена уточняется',false],['bad','Цена уточняется',false],['reg_UNKNOWN','Цена уточняется',true],['reg_FIRST','1 111,11 ₽',true],['reg_SECOND','2 222,22 ₽',true],['reg_USD','Цена уточняется',true],['reg_EMPTY','Цена уточняется',true]]){
   calls=[];await withStore(backend,id,false,async()=>{
    const r=await page('/product/'+rows[0].id);assert.ok(r.html.includes(label.replace(' ','\u00a0'))||r.html.includes(label),id);
    assert.ok((await page('/catalog')).html.includes(rows[0].id));
   });
   const products=calls.filter(u=>u.pathname.startsWith('/store/products'));
   assert.ok(products.length>=2);
   if(!expectPriced)assert.ok(products.every(u=>!u.searchParams.has('region_id')&&!u.searchParams.get('fields').includes('calculated_price')));
   if(id==='reg_UNKNOWN')assert.ok(products.some(u=>!u.searchParams.has('region_id')&&!u.searchParams.get('fields').includes('calculated_price')));
  }
  await withStore(backend,'reg_FIRST',true,async()=>{
   const list=await page('/catalog?category='+cat),next=await page('/catalog?category='+cat+'&page=2');
   assert.ok(list.html.includes('105 товаров')&&next.html.includes('105 товаров'));
   for(const [i,row] of rows.entries()){assert.equal(list.html.includes(row.id),i<24);assert.equal(next.html.includes(row.id),i>=24&&i<48)}
   assert.ok(list.html.includes('Далее')&&next.html.includes('Назад'));
   const main=await page('/'),robots=await page('/robots.txt'),map=await page('/sitemap.xml');
   assert.ok(main.html.includes('index,follow')&&!main.r.headers.has('x-robots-tag'));
   assert.ok(robots.html.includes('Allow: /')&&robots.html.includes(site+'/sitemap.xml'));
   assert.ok(map.html.includes(site+'/product/'+rows.at(-1).id)&&!map.html.includes('127.0.0.1'));
   assert.ok(list.html.includes('Синтетическая категория — цветы и композиции'));
   assert.ok(list.html.includes(site+'/catalog?category='+cat));
   const search=await page('/catalog?q=synthetic');assert.equal(search.r.headers.get('x-robots-tag'),'noindex, nofollow');assert.ok(search.html.includes('noindex,nofollow'));
   const metadata=html=>{
    const head=html.split('</head>')[0];
    const title=head.match(/<title>([^<]*)<\/title>/u)?.[1];
    const description=head.match(/<meta name="description" content="([^"]*)"\s*\/?\s*>/u)?.[1];
    assert.ok(title&&description,'actual SSR title and description');return {title,description};
   };
   const metas=[];
   for(const row of rows.slice(0,8)){const p=await page('/product/'+row.id);const m=metadata(p.html);metas.push(m);assert.ok(!m.description.includes(row.id));assert.ok(p.html.includes(site+'/product/'+row.id));}
   assert.equal(new Set(metas.map(m=>m.title)).size,8);assert.equal(new Set(metas.map(m=>m.description)).size,8);
   assert.ok(metas[4].description.includes('Состав: Ель'));assert.ok(metas[5].description.includes(' А'));assert.ok(metas[6].description.includes(' Б'));
   assert.ok(metas[7].description.includes('&lt;script')&&!metas[7].description.includes('<script'));

   // Inspect the actual built SSR head. Decode once, never recursively.
   const decode=value=>value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/giu,(_,entity)=>{
    if(entity[0]==='#')return String.fromCodePoint(entity[1].toLowerCase()==='x'?parseInt(entity.slice(2),16):Number(entity.slice(1)));
    return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[entity.toLowerCase()];
   });
   const actualMeta=async row=>{
    const p=await page('/product/'+row.id),head=p.html.split('</head>')[0],raw=metadata(p.html);
    assert.equal([...head.matchAll(/<title(?:\s[^>]*)?>/giu)].length,1,'one title');
    assert.equal([...head.matchAll(/<meta\b[^>]*\bname=["']description["'][^>]*>/giu)].length,1,'one description');
    assert.ok(p.html.includes(site+'/product/'+row.id),'canonical preserved');
    const decoded={title:decode(raw.title),description:decode(raw.description)};
    for(const field of ['title','description']){
     assert.ok(!decoded[field].includes(row.id),'no product ID in '+field);
     assert.ok(!/private-(?:handle|secret|sku)-[ab]/u.test(decoded[field]),'no private fields in '+field);
    }
    return {raw,decoded,head};
   };
   for(const [id,a,b,partA,partB] of seoPairs){
    const x=(await actualMeta(a)).decoded,y=(await actualMeta(b)).decoded;
    for(const field of ['title','description']){
     assert.notEqual(x[field],y[field],id+' '+field);
     assert.ok(x[field].includes(partA)&&y[field].includes(partB),id+' real public distinction '+field);
     assert.ok(x[field].includes('Состав:')&&y[field].includes('Состав:'),id+' composition retained '+field);
    }
    console.log('PASS '+id+' built SSR meaningful public distinction');
   }
   const sameA=(await actualMeta(samePublic[0])).decoded,sameB=(await actualMeta(samePublic[1])).decoded;
   assert.deepEqual(sameA,sameB);console.log('PASS SEO-08 built SSR honest identical public copy');
   const escaped=await actualMeta(special);
   for(const field of ['title','description']){
    assert.ok(escaped.decoded[field].includes('Товар <script> " & тест'));
    assert.ok(escaped.decoded[field].includes('Café 🌲 &lt; " &'));
    assert.ok(escaped.decoded[field].includes("Ель <ветка> & 'хлопок'"));
    assert.ok(!escaped.raw[field].includes('<script>')&&!escaped.raw[field].includes('<ветка>'));
    assert.ok(escaped.raw[field].includes('&lt;script')&&escaped.raw[field].includes('&amp;lt;'));
   }
   assert.ok(!escaped.head.includes('<script> " & тест'));console.log('PASS SEO-09 built SSR escaped HTML, ampersand, quotes and Unicode');
   assert.deepEqual((await actualMeta(special)).decoded,escaped.decoded);console.log('PASS SEO-10 built SSR deterministic repeat');
   assert.deepEqual((await actualMeta(privatePublic[0])).decoded,sameA);
   assert.deepEqual((await actualMeta(privatePublic[1])).decoded,sameA);
   console.log('PASS SEO-11 built SSR ignores internal IDs, handles, SKU and private metadata');
   for(const [id,a,b,partA,partB] of specPairs){
    const x=(await actualMeta(a)).decoded,y=(await actualMeta(b)).decoded;
    for(const field of ['title','description']){
     assert.notEqual(x[field],y[field],id+' '+field);
     assert.ok(x[field].includes(partA)&&y[field].includes(partB),id+' real public distinction '+field);
     assert.ok(x[field].includes(seoBase.title)&&y[field].includes(seoBase.title),id+' full title');
    }
    console.log('PASS '+id+' built SSR meaningful public distinction');
   }
   for(const field of ['title','description']){
    assert.ok(!/Стеблей:|Длина стебля:|Страна происхождения:/.test(sameA[field]));
    assert.ok(sameA[field].includes('Единица продажи: шт.'));
   }
   const graphemeMeta=(await actualMeta(graphemeFixture)).decoded;
   for(const field of ['title','description']){
    assert.ok(!/…\p{Mark}/u.test(graphemeMeta[field]));
    assert.ok(!graphemeMeta[field].includes('x…'));
   }
   console.log('PASS SEO-18 built SSR missing optional facts and grapheme-safe excerpts');
   const children=await Promise.all(['pcat_CHILD1','pcat_CHILD2'].map(async id=>metadata((await page('/catalog?category='+id)).html)));
   assert.notEqual(children[0].title,children[1].title);assert.notEqual(children[0].description,children[1].description);
   assert.ok(children[0].title.includes('Родитель А'));assert.ok(children[1].description.includes('Родитель Б'));
   assert.notEqual(metadata(list.html).title,metadata(next.html).title);assert.notEqual(metadata(list.html).description,metadata(next.html).description);
   assert.ok(next.html.includes(site+'/catalog?category='+cat+'&amp;page=2'));assert.ok(!map.html.includes('page='));
   const errorPolicy=async path=>{const bad=await page(path,404);assert.equal(bad.r.headers.get('x-robots-tag'),'noindex, nofollow');assert.ok(bad.html.includes('noindex,nofollow'));assert.ok(!bad.html.includes('rel="canonical"'));assert.ok(!bad.html.includes('Нет товаров.'));};
   for(const total of [0,1,23,24,25,48,49]){
    visibleCount=total;
    for(const prefix of ['/catalog','/catalog?category='+cat,'/catalog?category='+cat+'&q=synthetic']){
     const sep=prefix.includes('?')?'&':'?',last=Math.max(1,Math.ceil(total/24));
     for(const n of new Set([1,last])){
      const ok=await page(prefix+sep+'page='+n);assert.ok(ok.html.includes(total+' товаров'));
      for(const [i,row] of rows.entries())assert.equal(ok.html.includes('/product/'+row.id),i<total&&i>=(n-1)*24&&i<n*24);
      if(n===last)assert.ok(!ok.html.includes('Далее →'));
      if(n>1)assert.ok(ok.html.includes('Назад'));
     }
     await errorPolicy(prefix+sep+'page='+(last+1));
    }
   }
   for(const bad of ['0','-1','1.5','0001','418','999999999','abc'])await errorPolicy('/catalog?page='+bad);
   const zero=await page('/catalog?q=missing');assert.ok(zero.html.includes('Ничего не найдено'));await errorPolicy('/catalog?q=missing&page=2');
   visibleCount=25;await page('/catalog?page=2');visibleCount=24;await errorPolicy('/catalog?page=2');visibleCount=105;
   console.log('PASS MEDIUM-04 built SSR metadata uniqueness, named hierarchy, canonical pagination, 0/1/23/24/25/48/49 and shrinking catalog');
   for(const kind of ['mixed','invalid','missing']){
    mode=kind;for(const path of ['/catalog','/','/sitemap.xml']){const bad=await page(path,503);assert.ok(!bad.html.includes(rows[0].id));assert.equal(bad.r.headers.get('x-robots-tag'),'noindex, nofollow')}
    mode='stable';assert.ok((await page('/catalog')).html.includes(rows[0].id));
   }
   const {checkFinalBrowser}=await import('./m2-final-browser-probe.mjs');await checkFinalBrowser({origin,cat,setOutage:active=>{mode=active?'outage':'stable'}});
   mode='late';const failed=await page('/sitemap.xml',503);assert.ok(!failed.html.includes(rows[0].id));mode='stable';assert.ok((await page('/sitemap.xml')).html.includes(rows.at(-1).id));
  });
  assert.ifError(fixtureError);
 }finally{await new Promise(resolve=>fake.close(resolve))}
 console.log('PASS M2 built SSR explicit pricing contexts, deterministic mixed/missing/invalid epoch and multipage sitemap, 24-item paging and synthetic production SEO');
}
