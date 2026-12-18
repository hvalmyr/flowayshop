// Real same-origin administration UI in the installed runner Chromium.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile,mkdir,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import sharp from 'sharp';
assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
const chrome=['google-chrome','chromium','chromium-browser'].find(name=>spawnSync('which',[name],{stdio:'ignore'}).status===0);
assert.ok(chrome,'Runner Chromium is required');
const dir=await mkdtemp(join(tmpdir(),'floway-m3-chrome-'));
const out=process.env.FLOWAY_M3_VISUAL_DIR;assert.ok(out);await mkdir(out,{recursive:true});
const browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:'ignore'});
let ws,startError;
browser.once('error',error=>{startError=error});
const origin='http://127.0.0.1:9000',title='Админ CI '+randomUUID().slice(0,8),catName='Категория '+title,childName='Подкатегория '+title;
const password=process.env.FLOWAY_TEST_PASSWORD,ownerCode=process.env.FLOWAY_M3_OWNER_CODE,readerCode=process.env.FLOWAY_M3_READER_CODE;
const channel=process.env.FLOWAY_M3_CHANNEL,key=process.env.FLOWAY_M3_STORE_KEY,region=process.env.FLOWAY_M3_REGION;
assert.ok(password&&ownerCode&&readerCode&&channel&&key&&region);
try{
 let port;
 const deadline=Date.now()+30000;
 while(Date.now()<deadline){
   if(startError)throw startError;
   if(browser.exitCode!==null||browser.signalCode!==null)throw Error('Chromium exited before DevTools readiness');
   try{const p=Number((await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(Number.isInteger(p)&&p>0&&p<=65535){port=p;break}}catch{}
   await sleep(100);
 }
 assert.ok(port);
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json(),tab=tabs.find(x=>x.type==='page');assert.ok(tab);
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
 const pending=new Map(),errors=[];let seq=0,intercept=false,dialogs=0;
 function send(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})}
 ws.addEventListener('message',e=>{
   const m=JSON.parse(e.data);
   if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}
   else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);
   else if(m.method==='Page.javascriptDialogOpening'){
     dialogs++;send('Page.handleJavaScriptDialog',{accept:true}).catch(x=>errors.push(String(x)));
   }else if(m.method==='Fetch.requestPaused'){
     const id=m.params.requestId;
     const fail=intercept&&m.params.request.url.startsWith(origin+'/admin/products?');
     if(fail)intercept=false;
     (fail?send('Fetch.fulfillRequest',{requestId:id,responseCode:503,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Cache-Control',value:'no-store'}],body:Buffer.from(JSON.stringify({message:'Temporary test failure'})).toString('base64')}):send('Fetch.continueRequest',{requestId:id})).catch(x=>errors.push(String(x)));
   }
 });
 async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});assert.ok(!r.exceptionDetails,'Browser evaluation failed: '+(r.exceptionDetails?.text??''));return r.result.value}
 async function waitFor(expression,ms=20000){const limit=Date.now()+ms;while(Date.now()<limit){try{if(await evaluate(expression))return}catch{}await sleep(100)}const state=await evaluate('({view:document.querySelector("h1")?.textContent||"",notice:document.querySelector("#notice")?.textContent||"",busy:document.querySelector("#main")?.getAttribute("aria-busy"),saveGallery:document.querySelector("#save-gallery")?.disabled})').catch(()=>null);throw Error('Browser condition timed out: '+expression+' state='+JSON.stringify(state))}
 async function waitIdle(){await waitFor('!document.querySelector("#main[aria-busy=true]")',45000)}
 async function viewport(width){await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})}
 async function screenshot(name){await sleep(100);const r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(out,name+'.png'),Buffer.from(r.data,'base64'))}
 // Use DOM interaction, no direct token or app-state injection.
 async function click(selector){const s=JSON.stringify(selector);await waitFor('(()=>{const n=document.querySelector('+s+');return !!n&&!n.disabled})()');await evaluate('document.querySelector('+s+').click()');}
 async function fill(selector,value){const s=JSON.stringify(selector),v=JSON.stringify(value);await waitFor('!!document.querySelector('+s+')');await evaluate('(()=>{const n=document.querySelector('+s+');n.value='+v+';n.dispatchEvent(new Event("input",{bubbles:true}));n.dispatchEvent(new Event("change",{bubbles:true}));return true})()')}
 async function tick(selector){const s=JSON.stringify(selector);await evaluate('(()=>{const n=document.querySelector('+s+');if(!n.checked)n.click();return n.checked})()')}
 async function notice(text,ms=30000){await waitFor('document.querySelector("#notice").textContent.includes('+JSON.stringify(text)+')',ms);await waitIdle()}
 async function noOverflow(){assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);assert.equal(await evaluate('document.documentElement.lang'),'ru')}
 async function allWidths(prefix,scrollSelector){for(const width of [320,390,768,1440]){await viewport(width);await evaluate(scrollSelector?'document.querySelector('+JSON.stringify(scrollSelector)+').scrollIntoView({block:"start"})':'window.scrollTo(0,0)');await noOverflow();await screenshot(prefix+'-'+width)}}
 async function signIn(email,code){
   await fill('#email',email);await fill('#password',password);await click('#login-submit');
   await waitFor('!!document.querySelector("#mfa-code")');await fill('#mfa-method','recovery_code');await fill('#mfa-code',code);await click('#mfa-submit');
   await waitFor('!!document.querySelector("#nav-products") && document.querySelector("h1")?.textContent==="Товары"');await waitIdle();
 }
 async function byText(selector,text){const expr='[...document.querySelectorAll('+JSON.stringify(selector)+')].find(n=>n.textContent==='+JSON.stringify(text)+')';await waitFor('!!('+expr+')');await evaluate('('+expr+').click()')}
 async function search(text){await click('#nav-products');await waitIdle();await fill('#search',text);await click('#search-submit');await waitIdle()}
 async function productId(name){const expr='[...document.querySelectorAll("[data-product-id]")].find(n=>n.textContent==='+JSON.stringify(name)+')';await waitFor('!!('+expr+')');return evaluate('('+expr+').dataset.productId')}
 async function openProduct(name){await byText('[data-product-id]',name);await waitFor('!!document.querySelector("#product-title")');await waitIdle()}
 async function store(id,status){
   const r=await fetch(origin+'/store/products/'+id+'?region_id='+region+'&fields=id,*variants.calculated_price',{headers:{'x-publishable-api-key':key},signal:AbortSignal.timeout(15000)});
   assert.equal(r.status,status);return r.json();
 }
 await send('Page.enable');await send('Runtime.enable');await send('DOM.enable');await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
 await viewport(390);await send('Page.navigate',{url:origin+'/floway/catalog-admin'});await waitFor('!!document.querySelector("#email")');await screenshot('login-390');
 await signIn('staff@example.invalid',ownerCode);await allWidths('products');
 // Verify actual keyboard focus without resizing controls.
 await viewport(320);await evaluate('document.querySelector("#search").focus()');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
 assert.equal(await evaluate('document.activeElement?.id'),'search-submit');
 assert.equal(await evaluate('getComputedStyle(document.activeElement).borderWidth'),'2px');
 assert.notEqual(await evaluate('getComputedStyle(document.activeElement).outlineStyle'),'none');await screenshot('keyboard-focus-320');
 // Actual read error and explicit recovery.
 intercept=true;await send('Fetch.enable',{patterns:[{urlPattern:origin+'/admin/products?*'}]});await click('#refresh-products');await waitFor('!!document.querySelector("#retry-list")');await waitIdle();await screenshot('list-error-320');await send('Fetch.disable');await click('#retry-list');await waitIdle();
 // Create category, child, reorder/rename, then remove the unreferenced child.
 await click('#nav-categories');await waitIdle();await allWidths('categories');
 await click('#new-category');await waitFor('!!document.querySelector("#category-name")');await fill('#category-name',catName);await fill('#category-rank','0');await tick('#category-active');await click('#save-category');await notice('Категория сохранена');
 await click('#nav-categories');await waitIdle();
 const categoryId=await evaluate('[...document.querySelectorAll("[data-category-id]")].find(n=>n.textContent==='+JSON.stringify(catName)+')?.dataset.categoryId');assert.ok(categoryId);
 await click('#new-category');await waitFor('!!document.querySelector("#category-parent")');await fill('#category-name',childName);await fill('#category-parent',categoryId);await fill('#category-rank','2');await tick('#category-active');await click('#save-category');await notice('Категория сохранена');
 await fill('#category-name',childName+' изменена');await fill('#category-rank','1');await click('#save-category');await notice('Категория сохранена');await screenshot('category-edit-1440');
 await click('#remove-category');await notice('Категория удалена');assert.equal(await evaluate('![...document.querySelectorAll("[data-category-id]")].some(n=>n.textContent==='+JSON.stringify(childName+' изменена')+')'),true);
 // Draft creation and exact price input.
 await click('#nav-products');await waitIdle();await click('#new-product');await waitFor('!!document.querySelector("#product-title")');await waitIdle();
 await fill('#product-title',title);await fill('#product-price','3999,999');await fill('#product-channel',channel);await click('#save-product');await notice('не более двух знаков');
 await fill('#product-price','3999,99');await fill('#product-old-price','4500');await fill('#product-description','Синтетическое описание');await fill('#product-composition','Ель, хлопок');await fill('#product-unit','шт.');await fill('#product-country','RU');await fill('#product-length','45');await fill('#product-count','5');await tick('#cat-'+categoryId);await click('#save-product');await notice('Карточка сохранена');
 await waitFor('!!document.querySelector("#publish-product")');await allWidths('product-draft');
 await search(title);const source=await productId(title);await store(source,404);await openProduct(title);
 await click('#publish-product');await notice('ready main photo');await screenshot('publish-refused-1440');
 // Two actual files are staged, sanitized by the real worker, previewed, reordered and saved.
 const images=[join(dir,'fixture-a.jpg'),join(dir,'fixture-b.png')];
 await sharp({create:{width:40,height:60,channels:3,background:'#39715f'}}).jpeg().toFile(images[0]);
 await sharp({create:{width:40,height:60,channels:3,background:'#b97857'}}).png().toFile(images[1]);
 async function upload(file){
   const doc=await send('DOM.getDocument'),node=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'#photo-file'});assert.ok(node.nodeId);
   await send('DOM.setFileInputFiles',{nodeId:node.nodeId,files:[file]});await click('#upload-photo');await notice('Фото готово',45000);
   await waitFor('!!document.querySelector("#save-gallery:not(:disabled)")');
   await click('#save-gallery');await notice('Фотографии сохранены',45000);
 }
 await upload(images[0]);await upload(images[1]);await waitFor('document.querySelectorAll("#photo-list img").length===2 && [...document.querySelectorAll("#photo-list img")].every(i=>i.naturalWidth>0)');
 await evaluate('document.querySelectorAll("#photo-list .photo")[1].querySelectorAll("button")[2].click()');await waitIdle();await click('#save-gallery');await notice('Фотографии сохранены');
 await waitFor('document.querySelectorAll("#photo-list img").length===2 && [...document.querySelectorAll("#photo-list img")].every(i=>i.naturalWidth>0)');
 await allWidths('gallery','#gallery-panel');
 await click('#publish-product');await notice('Товар опубликован');const published=await store(source,200);assert.equal(Number(published.product.variants[0].calculated_price.calculated_amount),3999.99);
 await fill('#product-price','4200,50');await click('#save-product');await notice('Карточка сохранена');assert.equal(Number((await store(source,200)).product.variants[0].calculated_price.calculated_amount),4200.5);
 await allWidths('product-published');
 await click('#duplicate-product');await notice('Создан отдельный черновик');await waitFor('document.querySelector("#product-title")?.value==='+JSON.stringify(title+' — копия'));await screenshot('duplicate-draft-1440');
 await search(title);const duplicate=await productId(title+' — копия');assert.notEqual(duplicate,source);await store(duplicate,404);await openProduct(title);
 await click('#toggle-product');await notice('Видимость изменена');await store(source,404);
 await click('#nav-categories');await waitIdle();await byText('[data-category-id]',catName);await waitFor('!!document.querySelector("#remove-category")');await click('#remove-category');await notice('Конфликт');await screenshot('category-reference-refused-1440');
 // Real reader MFA, no editable fields or mutation controls, previews still work.
 await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('reader@example.invalid',readerCode);
 assert.equal(await evaluate('!document.querySelector("#new-product")'),true);
 await search(title);await openProduct(title);
 assert.equal(await evaluate('document.querySelector("#product-title").disabled&&!document.querySelector("#save-product")&&!document.querySelector("#duplicate-product")&&!document.querySelector("#save-gallery")'),true);
 await waitFor('document.querySelectorAll("#photo-list img").length===2 && [...document.querySelectorAll("#photo-list img")].every(i=>i.naturalWidth>0)');
 await allWidths('reader-product');
 await click('#nav-categories');await waitIdle();assert.equal(await evaluate('!document.querySelector("#new-category")'),true);await byText('[data-category-id]',catName);await waitFor('!!document.querySelector("#category-name")');assert.equal(await evaluate('document.querySelector("#category-name").disabled&&!document.querySelector("#remove-category")'),true);await screenshot('reader-category-1440');
 assert.ok(dialogs>=4,'Deliberate publish/remove confirmations');assert.deepEqual(errors,[]);
 const files=(await readdir(out)).filter(n=>n.endsWith('.png'));assert.ok(files.length>=25,'Complete M3 visual evidence');
 console.log('PASS A-01 Chromium owner/reader MFA, category CRUD and reference refusal, draft/publish, actual upload/order/preview, edit price, duplicate/hidden, read retry, keyboard and four responsive widths; '+files.length+' PNG');
}finally{if(ws)ws.close();browser.kill();await new Promise(resolve=>{if(browser.exitCode!==null||browser.signalCode!==null)resolve();else browser.once('close',resolve)});await rm(dir,{recursive:true,force:true})}
