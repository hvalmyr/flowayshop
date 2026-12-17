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
 const rows=Array.from({length:105},(_,i)=>({id:'prod_FIX'+String(i).padStart(3,'0'),title:'Синтетический товар '+i,description:'Описание',origin_country:null,details:{composition:'Ель',unit:'шт.'},images:[]}));
 let mode='stable',calls=[],fixtureError;
 const fake=createServer((req,res)=>{
  try{
   assert.equal(req.headers['x-publishable-api-key'],key);
   const u=new URL(req.url,'http://127.0.0.1');calls.push(u);
   let version='41',payload;
   if(u.pathname==='/store/product-categories')payload={product_categories:cats,count:1,offset:0,limit:100};
   else if(u.pathname==='/store/products'||u.pathname.startsWith('/store/products/')){
    const offset=Number(u.searchParams.get('offset')??0),limit=Number(u.searchParams.get('limit')??24);
    if(mode==='mixed'||mode==='late'&&offset>0)version='42';
    if(mode==='invalid')version='bad';if(mode==='missing')version='';
    const regionId=u.searchParams.get('region_id'),priced=u.searchParams.get('fields')?.includes('calculated_price');
    if(regionId==='reg_UNKNOWN'){res.writeHead(400,{'content-type':'application/json'});res.end(JSON.stringify({type:'invalid_data',message:'Region with id reg_UNKNOWN not found when populating the pricing context'}));return}
    const project=row=>({...row,variants:priced?[{calculated_price:{currency_code:regionId==='reg_USD'?'usd':'rub',calculated_amount:regionId==='reg_SECOND'?'2222.22':regionId==='reg_EMPTY'?null:'1111.11'}}]:[]});
    if(u.pathname==='/store/products')payload={products:rows.slice(offset,offset+limit).map(project),count:rows.length,offset,limit};
    else payload={product:project(rows[0])};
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
   for(const kind of ['mixed','invalid','missing']){
    mode=kind;for(const path of ['/catalog','/','/sitemap.xml']){const bad=await page(path,503);assert.ok(!bad.html.includes(rows[0].id));assert.equal(bad.r.headers.get('x-robots-tag'),'noindex, nofollow')}
    mode='stable';assert.ok((await page('/catalog')).html.includes(rows[0].id));
   }
   mode='late';const failed=await page('/sitemap.xml',503);assert.ok(!failed.html.includes(rows[0].id));mode='stable';assert.ok((await page('/sitemap.xml')).html.includes(rows.at(-1).id));
  });
  assert.ifError(fixtureError);
 }finally{await new Promise(resolve=>fake.close(resolve))}
 console.log('PASS M2 built SSR explicit pricing contexts, deterministic mixed/missing/invalid epoch and multipage sitemap, 24-item paging and synthetic production SEO');
}
