// Real same-origin administration UI in the installed runner Chromium.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile,mkdir,readdir,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import sharp from 'sharp';
import pg from 'pg';
import {totp} from './staff-mfa-helper.mjs';
assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
const chrome=['google-chrome','chromium','chromium-browser'].find(name=>spawnSync('which',[name],{stdio:'ignore'}).status===0);
assert.ok(chrome,'Runner Chromium is required');
const dir=await mkdtemp(join(tmpdir(),'floway-m3-chrome-'));
const out=process.env.FLOWAY_M3_VISUAL_DIR;assert.ok(out);await mkdir(out,{recursive:true});
const browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-breakpad','--disable-crash-reporter','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:'ignore',detached:true});
let ws,startError,passMessage;
browser.once('error',error=>{startError=error});
const origin='http://127.0.0.1:9000',title='Админ CI '+randomUUID().slice(0,8),catName='Категория '+title,childName='Подкатегория '+title;
const password=process.env.FLOWAY_TEST_PASSWORD,ownerCode=process.env.FLOWAY_M3_OWNER_CODE,readerCode=process.env.FLOWAY_M3_READER_CODE,ownerCodes=JSON.parse(process.env.FLOWAY_M3_OWNER_CODES),otherCode=process.env.FLOWAY_M3_OTHER_CODE,otherCodes=JSON.parse(process.env.FLOWAY_M3_OTHER_CODES||'[]');
const recoveryFixture=process.env.FLOWAY_M3_RECOVERY?JSON.parse(process.env.FLOWAY_M3_RECOVERY):null;
const testToken=process.env.FLOWAY_M3_TEST_TOKEN,otherToken=process.env.FLOWAY_M3_OTHER_TOKEN;
const db=new pg.Client({connectionString:process.env.DATABASE_URL});let dbConnected=false;
const channel=process.env.FLOWAY_M3_CHANNEL,key=process.env.FLOWAY_M3_STORE_KEY,region=process.env.FLOWAY_M3_REGION;
try{
 assert.ok(password&&ownerCode&&readerCode&&channel&&key&&region&&otherCode&&testToken&&otherToken);await db.connect();dbConnected=true;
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
 const pending=new Map(),errors=[];let seq=0,intercept=false,dialogs=0,lossPath=null,loseReceipt=false,invalidReceipt=false,captured=null,dropBefore=null,forceDuplicate=false,uncertain=null,collideKey=false,collision=null,invalidRead=false,holdWrite=null;
 function send(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;const timeout=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},25000);const done=(fn,value)=>{clearTimeout(timeout);pending.delete(id);fn(value)};pending.set(id,{resolve:v=>done(resolve,v),reject:e=>done(reject,e)});try{ws.send(JSON.stringify({id,method,params}))}catch(e){done(reject,e)}})}
 ws.addEventListener('close',()=>{for(const p of pending.values())p.reject(Error('CDP connection closed'))});
 ws.addEventListener('message',e=>{
   const m=JSON.parse(e.data);
   if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}
   else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);
   else if(m.method==='Page.javascriptDialogOpening'){
     dialogs++;send('Page.handleJavaScriptDialog',{accept:true}).catch(x=>errors.push(String(x)));
   }else if(m.method==='Fetch.requestPaused'){
     const id=m.params.requestId;
     const req=m.params.request,receipt=req.url===origin+'/floway/staff/catalog/receipt';
     const fail=intercept&&req.url.startsWith(origin+'/admin/products?');
     let action;
     if(fail){intercept=false;action=send('Fetch.fulfillRequest',{requestId:id,responseCode:503,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Cache-Control',value:'no-store'}],body:Buffer.from(JSON.stringify({message:'Temporary test failure'})).toString('base64')})}
     else if(dropBefore&&req.url===origin+dropBefore&&req.method==='POST'){
       const headers=Object.fromEntries(Object.entries(req.headers).map(([k,v])=>[k.toLowerCase(),v]));captured={path:dropBefore,key:headers['x-floway-request-key'],version:headers['x-floway-catalog-version'],body:JSON.parse(req.postData)};dropBefore=null;action=send('Fetch.failRequest',{requestId:id,errorReason:'ConnectionReset'});
     }
     else if(invalidRead&&req.url.startsWith(origin+'/admin/products?')){
       invalidRead=false;const headers=Object.entries(req.headers).filter(([k])=>k.toLowerCase()!=='authorization').map(([name,value])=>({name,value}));headers.push({name:'Authorization',value:'Bearer invalid-session'});action=send('Fetch.continueRequest',{requestId:id,headers});
     }else if(collideKey&&req.url===origin+'/admin/product-categories'&&req.method==='POST'&&m.params.responseStatusCode===undefined){
       const headers=Object.fromEntries(Object.entries(req.headers).map(([k,v])=>[k.toLowerCase(),v]));
       const body=JSON.parse(req.postData);
       collision={path:'/admin/product-categories',key:headers['x-floway-request-key'],version:headers['x-floway-catalog-version'],body};
       // The browser's B is paused BEFORE entry. Real native A uses the same
       // actor/key/epoch with different payload. B then goes unchanged to server.
       action=(async()=>{
         const aBody={...body,name:'Collision A '+title,handle:'collision-a-'+randomUUID()};
         const a=await native(collision.path,{method:'POST',body:aBody,headers:{'x-floway-catalog-version':collision.version,'x-floway-request-key':collision.key}});
         collision.a=a.product_category;await receiptState(collision,'success');
         await send('Fetch.continueRequest',{requestId:id});
       })();
     }else if(collideKey&&req.url===origin+'/admin/product-categories'&&req.method==='POST'&&m.params.responseStatusCode!==undefined){
       collision.status=m.params.responseStatusCode;collideKey=false;action=send('Fetch.continueResponse',{requestId:id});
     }else if(holdWrite&&req.url===origin+holdWrite&&req.method==='POST'&&m.params.responseStatusCode===undefined){
       holdWrite=null;action=(async()=>{await sleep(600);await send('Fetch.continueRequest',{requestId:id})})();
     }else if(forceDuplicate&&req.url===origin+'/admin/products'&&req.method==='POST'&&m.params.responseStatusCode===undefined){
       const body=JSON.parse(req.postData);assert.equal(body.handle,process.env.FLOWAY_M3_DUP_HANDLE);
       const headers=Object.fromEntries(Object.entries(req.headers).map(([k,v])=>[k.toLowerCase(),v]));
       uncertain={path:'/admin/products',key:headers['x-floway-request-key'],version:headers['x-floway-catalog-version'],body};
       action=send('Fetch.continueRequest',{requestId:id});
     }else if(forceDuplicate&&req.url===origin+'/admin/products'&&m.params.responseStatusCode!==undefined){
       uncertain.status=m.params.responseStatusCode;forceDuplicate=false;action=send('Fetch.continueResponse',{requestId:id});
     }
     else if(lossPath&&req.url===origin+lossPath&&req.method==='POST'&&m.params.responseStatusCode!==undefined){
       // Actual server response exists; lose it at the browser transport.
       const headers=Object.fromEntries(Object.entries(req.headers).map(([k,v])=>[k.toLowerCase(),v]));
       captured={path:lossPath,key:headers['x-floway-request-key'],version:headers['x-floway-catalog-version'],body:JSON.parse(req.postData),status:m.params.responseStatusCode};
       lossPath=null;action=send('Fetch.failRequest',{requestId:id,errorReason:'ConnectionReset'});
     }else if(receipt&&loseReceipt){loseReceipt=false;action=send('Fetch.failRequest',{requestId:id,errorReason:'ConnectionReset'})}
     else if(receipt&&invalidReceipt){invalidReceipt=false;const headers=Object.entries(req.headers).filter(([k])=>k.toLowerCase()!=='authorization').map(([name,value])=>({name,value}));headers.push({name:'Authorization',value:'Bearer invalid-session'});action=send('Fetch.continueRequest',{requestId:id,headers})}
     else action=send(m.params.responseStatusCode!==undefined?'Fetch.continueResponse':'Fetch.continueRequest',{requestId:id});
     action.catch(x=>errors.push(String(x)));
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
 async function notice(text,ms=30000){await waitFor('document.querySelector("#notice").textContent.includes('+JSON.stringify(text)+')',ms);await waitIdle();assert.equal(await evaluate('(()=>{const n=document.querySelector("#notice"),r=n.getBoundingClientRect(),s=getComputedStyle(n);return r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight+1&&r.left>=0&&r.right<=innerWidth+1&&s.visibility==="visible"&&s.display!=="none"&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===n})()'),true,'Notice actually visible in viewport')}

 async function noOverflow(){assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth+1'),true);assert.equal(await evaluate('document.documentElement.lang'),'ru')}
 async function allWidths(prefix,scrollSelector){for(const width of [320,390,768,1440]){await viewport(width);await evaluate(scrollSelector?'document.querySelector('+JSON.stringify(scrollSelector)+').scrollIntoView({block:"start"})':'window.scrollTo(0,0)');await noOverflow();await screenshot(prefix+'-'+width)}}
 let lastTotpStep=-1;
 async function signIn(email,code){
   // Reload/re-authentication scenarios must respect the real five-logins
   // per minute actor limit. Read (never modify) persisted rate buckets and
   // wait for their actual expiry; no bypass or relaxed production settings.
   const digest=v=>createHash('sha256').update(v).digest('hex');
   const {rows:[bucket]}=await db.query("select coalesce(max(ceil(extract(epoch from (window_start+interval '1 minute'-clock_timestamp()))*1000)),0)::int as delay from floway_core.rate_bucket where (bucket=$1 and count>=5) or (bucket=$2 and count>=120)",[digest('staff-login:'+email),digest('staff-login:global')]);
   if(bucket.delay>0){assert.ok(bucket.delay<=60000,'Bounded native login wait');console.log('Respect native staff-login rate-limit window before browser reauthentication');await sleep(bucket.delay+350)}
   let method='recovery_code';
   if(!code&&email==='staff@example.invalid'&&process.env.FLOWAY_M3_OWNER_TOTP){
     method='totp';
     // Reserve final recovery codes for the restart; use a fresh genuine TOTP
     // only if the installed Medusa generated fewer codes than the scenarios.
     const delay=30000-Date.now()%30000;
     if(Math.floor(Date.now()/30000)===lastTotpStep||delay<5000)await sleep(delay+1000);
     lastTotpStep=Math.floor(Date.now()/30000);code=totp(process.env.FLOWAY_M3_OWNER_TOTP);
   }
   assert.ok(code,'Unused synthetic recovery code required');
   await fill('#email',email);await fill('#password',password);await click('#login-submit');
   await waitFor('!!document.querySelector("#mfa-code")');await fill('#mfa-method',method);await fill('#mfa-code',code);await click('#mfa-submit');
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
 async function native(path,{method='GET',body,token=testToken,headers={},status=200}={}){
   const r=await fetch('http://127.0.0.1:9001'+path,{method,headers:{authorization:'Bearer '+token,...(body===undefined?{}:{'content-type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
   assert.equal(r.status,status,path);return r.json();
 }
 async function otherWrite(path,body){const {version}=await native('/floway/staff/catalog/version',{token:otherToken});return native(path,{method:'POST',body,token:otherToken,headers:{'x-floway-catalog-version':version,'x-floway-request-key':randomUUID()}})}
 async function receiptState(record,result){
   assert.ok(record.key&&record.version&&record.body);
   let rows;for(let i=0;i<30;i++){rows=(await db.query("select result,entity from floway_core.audit where change->>'requestKey'=$1",[record.key])).rows;if(rows.length===1&&rows[0].result===result)break;await sleep(100)}
   assert.equal(rows.length,1);assert.equal(rows[0].result,result);return rows[0].entity;
 }
 async function startLoss(path){lossPath=path;loseReceipt=true;captured=null;await send('Fetch.enable',{patterns:[{urlPattern:origin+path,requestStage:'Response'},{urlPattern:origin+'/floway/staff/catalog/receipt',requestStage:'Request'}]})}
 async function lost(){await waitFor('!!document.querySelector("#retry-operation")');await waitIdle();assert.ok(captured);assert.equal(captured.status,200);return captured}
 async function replayNative(record,result){const r=await native(record.path,{method:'POST',body:record.body,headers:{'x-floway-catalog-version':record.version,'x-floway-request-key':record.key},status:409});assert.equal(r.result,result);return r}
 async function reloadAsOwner(){
   const oldOrigin=await evaluate('performance.timeOrigin');await send('Page.reload');await waitFor('performance.timeOrigin!=='+oldOrigin+'&&!!document.querySelector("#email")');await signIn('staff@example.invalid',ownerCodes.shift());
 }
 async function resumeDraft(){await click('#resume-draft');await waitFor('!!document.querySelector("#conflict-panel")');await waitIdle()}
 async function conflict(name){
   await waitFor('!!document.querySelector("#conflict-panel")');await waitIdle();await notice('Конфликт');
   if(name==='gallery')await waitFor('document.querySelectorAll("#conflict-panel img").length===4&&[...document.querySelectorAll("#conflict-panel img")].every(i=>i.naturalWidth>0)');
   await screenshot('write-conflict-'+name+'-1440');
   if(name==='category-create'){
     // Terminal not_applied -> separate encrypted proposal, durable on reload.
     await reloadAsOwner();assert.equal(await evaluate('!!document.querySelector("#resume-draft")&&!document.querySelector("#retry-operation")'),true);
     await resumeDraft();assert.ok((await evaluate('document.querySelector("#conflict-panel").textContent')).includes(catName));await screenshot('draft-reload-before-apply-1440');
   }
   await click('#apply-conflict');await notice('Изменения перенесены');
   if(name==='category-create'){
     assert.equal(await evaluate('document.querySelector("#category-name").value'),catName);
     await reloadAsOwner();await resumeDraft();await click('#apply-conflict');await notice('Изменения перенесены');
     assert.equal(await evaluate('document.querySelector("#category-name").value'),catName);await screenshot('draft-reload-after-apply-1440');
     // Search/list refresh and a different editor must not overwrite this proposal.
     await search('Not matching '+title);await click('#refresh-products');await waitIdle();await click('#new-product');await waitIdle();
     assert.equal(await evaluate('!!document.querySelector("#resume-draft")'),true);await resumeDraft();await click('#apply-conflict');await notice('Изменения перенесены');
     // A real HTTP 401 on the next read, followed by another actor and original MFA.
     invalidRead=true;await send('Fetch.enable',{patterns:[{urlPattern:origin+'/admin/products?*',requestStage:'Request'}]});
     await click('#nav-products');await waitFor('!!document.querySelector("#email")');await notice('Сессия истекла');await send('Fetch.disable');
     await signIn('second-owner@example.invalid',otherCode);assert.equal(await evaluate('!document.querySelector("#resume-draft")'),true);
     await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('staff@example.invalid',ownerCodes.shift());
     await resumeDraft();await click('#apply-conflict');await notice('Изменения перенесены');
     assert.equal(await evaluate('document.querySelector("#category-name").value'),catName);await screenshot('draft-relogin-1440');
     assert.equal((await db.query('select count(*)::int as n from product_category where name=$1 and deleted_at is null',[catName])).rows[0].n,0);
   }
 }
 await send('Page.enable');await send('Runtime.enable');await send('DOM.enable');await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
 await viewport(390);await send('Page.navigate',{url:origin+'/floway/catalog-admin'});await waitFor('!!document.querySelector("#email")');await screenshot('login-390');
 if(recoveryFixture){
   // Reopen the encrypted browser outbox saved by the earlier real Chromium
   // session; it contains no token, MFA secret or plaintext draft.
   await evaluate('(()=>{for(const [k,v] of Object.entries('+JSON.stringify(recoveryFixture.envelope)+'))sessionStorage.setItem(k,v);return true})()');
   await signIn('staff@example.invalid',ownerCode);await waitFor('!!document.querySelector("#retry-operation")');
   const migrated=await evaluate('Object.fromEntries(Object.entries(sessionStorage))');
   const envelopeKey=Object.keys(recoveryFixture.envelope).find(k=>k.startsWith('floway.catalog.outbox.v1:'));
   assert.ok(envelopeKey&&migrated[envelopeKey]!==recoveryFixture.envelope[envelopeKey],'Old encrypted envelope rewrapped after recovery-secret rotation');
   const before=await receiptState(recoveryFixture.record,'reconciled');assert.ok(before);
   const n=()=>db.query('select count(*)::int as n from product where handle=$1 and deleted_at is null',[recoveryFixture.record.body.handle]);
   assert.equal((await n()).rows[0].n,1);await click('#retry-operation');await notice('Сверка завершена. Итог записи не определён');
   assert.equal(await evaluate('!document.querySelector("#retry-operation")'),true);assert.equal((await n()).rows[0].n,1);await screenshot('reconciled-recovery-390');
   assert.equal(await evaluate('!!document.querySelector("#resume-draft")'),true);
   await reloadAsOwner();await resumeDraft();
   assert.ok((await evaluate('document.querySelector("#conflict-panel").textContent')).includes('Native duplicate handle'));
   await screenshot('reconciled-draft-reload-390');await click('#apply-conflict');await notice('Изменения перенесены');
   assert.ok((await evaluate('document.querySelector("#product-title").value')).startsWith('Native duplicate handle'));
   assert.equal((await n()).rows[0].n,1);
   await click('#discard-draft');await notice('Восстановленный черновик удалён');assert.equal(await evaluate('!document.querySelector("#resume-draft")'),true);
   await click('#nav-categories');await waitIdle();await click('#new-category');await fill('#category-name','After reconciliation '+title);await click('#save-category');await notice('Категория сохранена');
   assert.equal((await db.query('select count(*)::int as n from product_category where name=$1 and deleted_at is null',['After reconciliation '+title])).rows[0].n,1);
   passMessage='PASS Chromium reconciled receipt, no replay, subsequent valid mutation';
 }else{
 await signIn('staff@example.invalid',ownerCode);await allWidths('products');
 // Verify actual keyboard focus without resizing controls.
 for(const width of [320,390,768,1440]){
   await viewport(width);await evaluate('document.querySelector("#search").focus()');
   const metrics='(()=>{const n=document.querySelector("#search-submit"),r=n.getBoundingClientRect(),s=getComputedStyle(n);return {geometry:[r.x,r.y,r.width,r.height],border:s.borderColor,width:s.borderWidth,outline:s.outlineStyle}})()';
   const before=await evaluate(metrics);
   await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
   assert.equal(await evaluate('document.activeElement?.id'),'search-submit');
   const after=await evaluate(metrics);assert.equal(after.width,before.width);assert.equal(after.width,'2px');assert.notEqual(after.border,before.border);assert.equal(after.border,'rgb(255, 211, 106)');assert.equal(after.outline,'none');assert.deepEqual(after.geometry,before.geometry);await screenshot('keyboard-focus-'+width);
 }
 await viewport(320);
 // Actual read error and explicit recovery.
 intercept=true;await send('Fetch.enable',{patterns:[{urlPattern:origin+'/admin/products?*'}]});await click('#refresh-products');await waitFor('!!document.querySelector("#retry-list")');await waitIdle();await screenshot('list-error-320');await send('Fetch.disable');await click('#retry-list');await waitIdle();
 // Create category, child, reorder/rename, then remove the unreferenced child.
 await click('#nav-categories');await waitIdle();await allWidths('categories');
 await click('#new-category');await waitFor('!!document.querySelector("#category-name")');await fill('#category-name',catName);await fill('#category-rank','0');await tick('#category-active');
 // The second worker advances the epoch; the stale create must preserve fields.
 const bump=await otherWrite('/admin/product-categories',{name:'Conflict witness '+title,handle:'witness-'+randomUUID(),is_active:false});
 await click('#save-category');await conflict('category-create');assert.equal(await evaluate('document.querySelector("#category-name").value'),catName);
 await startLoss('/admin/product-categories');await click('#save-category');const categoryLoss=await lost();const categoryEntity=await receiptState(categoryLoss,'success');
 const catCount=async()=>Number((await db.query('select count(*)::int as n from product_category where name=$1 and deleted_at is null',[catName])).rows[0].n);
 assert.equal(await catCount(),1);await send('Fetch.disable');await click('#retry-operation');await notice('Операция уже выполнена');assert.equal(await catCount(),1);assert.equal((await replayNative(categoryLoss,'success')).entity,categoryEntity);
 await click('#nav-categories');await waitIdle();
 // Loss before a request reaches the server: the UI retries the very same
 // UUID/body/epoch; the initial absence and one final write are DB-proven.
 await click('#new-category');await waitFor('!!document.querySelector("#category-name")');await fill('#category-name','Retry '+title);
 dropBefore='/admin/product-categories';captured=null;await send('Fetch.enable',{patterns:[{urlPattern:origin+dropBefore,requestStage:'Request'}]});
 await click('#save-category');await waitFor('!!document.querySelector("#retry-operation")');await waitIdle();assert.ok(captured);const retryRecord=captured;
 assert.equal((await db.query('select count(*)::int as n from product_category where handle=$1 and deleted_at is null',[retryRecord.body.handle])).rows[0].n,0);
 assert.equal((await db.query("select count(*)::int as n from floway_core.audit where change->>'requestKey'=$1",[retryRecord.key])).rows[0].n,0);
 await send('Fetch.disable');await click('#retry-operation');await notice('Операция уже выполнена');await receiptState(retryRecord,'success');
 assert.equal((await db.query('select count(*)::int as n from product_category where handle=$1 and deleted_at is null',[retryRecord.body.handle])).rows[0].n,1);await click('#nav-categories');await waitIdle();
 // Browser B collides against previously executed A, with real HTTP 409.
 await click('#new-category');await waitFor('!!document.querySelector("#category-name")');await fill('#category-name','Collision B '+title);
 collideKey=true;await send('Fetch.enable',{patterns:[{urlPattern:origin+'/admin/product-categories',requestStage:'Request'},{urlPattern:origin+'/admin/product-categories',requestStage:'Response'}]});
 await click('#save-category');await notice('request_key_conflict');assert.equal(collision.status,409);
 assert.equal(await evaluate('!!document.querySelector("#retry-operation") && !!document.querySelector("#resolve-key-conflict")'),true);
 assert.equal(await evaluate('document.querySelector("#category-name").value'),'Collision B '+title);
 assert.equal((await db.query('select count(*)::int as n from product_category where handle=$1 and deleted_at is null',[collision.body.handle])).rows[0].n,0);
 assert.equal((await db.query('select name from product_category where id=$1',[collision.a.id])).rows[0].name,collision.a.name);
 await screenshot('request-key-conflict-1440');await send('Fetch.disable');await click('#retry-operation');await notice('request_key_conflict');
 await click('#resolve-key-conflict');await notice('Конфликт ключа: запись не повторялась');await click('#apply-conflict');await notice('Изменения перенесены');assert.equal(await evaluate('document.querySelector("#category-name").value'),'Collision B '+title);
 await click('#discard-draft');await notice('Восстановленный черновик удалён');assert.equal(await evaluate('!document.querySelector("#resume-draft")&&!document.querySelector("#retry-operation")'),true);
 await click('#nav-categories');await waitIdle();
 const categoryId=await evaluate('[...document.querySelectorAll("[data-category-id]")].find(n=>n.textContent==='+JSON.stringify(catName)+')?.dataset.categoryId');assert.ok(categoryId);
 await click('#new-category');await waitFor('!!document.querySelector("#category-parent")');await fill('#category-name',childName);await fill('#category-parent',categoryId);await fill('#category-rank','2');await tick('#category-active');await click('#save-category');await notice('Категория сохранена');
 await fill('#category-name',childName+' изменена');await fill('#category-rank','1');
 await otherWrite('/admin/product-categories/'+categoryId,{rank:3});await click('#save-category');await conflict('category-edit');assert.equal(await evaluate('document.querySelector("#category-name").value'),childName+' изменена');holdWrite='/admin/product-categories/'+(await db.query('select id from product_category where name=$1 and deleted_at is null',[childName])).rows[0].id;
 await send('Fetch.enable',{patterns:[{urlPattern:origin+holdWrite,requestStage:'Request'}]});
 await evaluate('document.querySelector("#category-name").focus()');await click('#save-category');
 await waitFor('document.querySelector("#main").inert');await send('Input.insertText',{text:'NOT DURING SAVE'});
 await notice('Категория сохранена');await send('Fetch.disable');assert.equal(await evaluate('document.querySelector("#category-name").value'),childName+' изменена');await screenshot('category-edit-1440');
 await click('#remove-category');await notice('Категория удалена');assert.equal(await evaluate('![...document.querySelectorAll("[data-category-id]")].some(n=>n.textContent==='+JSON.stringify(childName+' изменена')+')'),true);
 // Draft creation and exact price input.
 await click('#nav-products');await waitIdle();await click('#new-product');await waitFor('!!document.querySelector("#product-title")');await waitIdle();
 await fill('#product-title',title);await fill('#product-price','3999,999');await fill('#product-channel',channel);await click('#save-product');await notice('не более двух знаков');
 await fill('#product-price','3999,99');await fill('#product-old-price','4500');await fill('#product-description','Синтетическое описание');await fill('#product-composition','Ель, хлопок');await fill('#product-unit','шт.');await fill('#product-country','RU');await fill('#product-length','45');await fill('#product-count','5');await tick('#cat-'+categoryId);
 await otherWrite('/admin/product-categories/'+categoryId,{rank:4});await click('#save-product');await conflict('product-create');assert.equal(await evaluate('document.querySelector("#product-title").value'),title);
 await startLoss('/admin/products');await click('#save-product');const productLoss=await lost();const productEntity=await receiptState(productLoss,'success');
 const countProduct=async()=>Number((await db.query('select count(*)::int as n from product where handle=$1 and deleted_at is null',[productLoss.body.handle])).rows[0].n);
 assert.equal(await countProduct(),1);
 // Recovery request reaches the actual server with an invalid session, not a
 // mocked 401. The encrypted outbox survives logout, actor change and reload.
 invalidReceipt=true;await click('#retry-operation');await waitFor('!!document.querySelector("#email")');await notice('Сессия истекла');await send('Fetch.disable');
 const envelope=await evaluate('JSON.stringify(sessionStorage)');assert.ok(envelope.includes('ciphertext'));assert.ok(!envelope.includes(productLoss.body.handle)&&!envelope.includes(password)&&!envelope.includes(testToken));
 await signIn('second-owner@example.invalid',otherCodes.shift());assert.equal(await evaluate('!document.querySelector("#retry-operation")'),true);assert.equal(await countProduct(),1);
 await click('#account button');await waitFor('!!document.querySelector("#email")');const oldOrigin=await evaluate('performance.timeOrigin');await send('Page.reload');await waitFor('performance.timeOrigin!=='+oldOrigin+'&&!!document.querySelector("#email")');
 await signIn('staff@example.invalid',ownerCodes.shift());await waitFor('!!document.querySelector("#retry-operation")');await click('#retry-operation');await notice('Операция уже выполнена');assert.equal(await countProduct(),1);assert.equal((await replayNative(productLoss,'success')).entity,productEntity);await screenshot('recovery-success-1440');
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
 await evaluate('document.querySelectorAll("#photo-list .photo")[1].querySelectorAll("button")[2].click()');await waitIdle();
 await otherWrite('/admin/product-categories/'+categoryId,{rank:5});await click('#save-gallery');await conflict('gallery');
 await reloadAsOwner();await resumeDraft();await waitFor('document.querySelectorAll("#conflict-panel img").length===4&&[...document.querySelectorAll("#conflict-panel img")].every(i=>i.naturalWidth>0)');
 await screenshot('gallery-draft-reload-1440');await click('#apply-conflict');await notice('Изменения перенесены');
 await startLoss('/floway/staff/assets/product/'+source);await click('#save-gallery');const galleryLoss=await lost();assert.equal(await receiptState(galleryLoss,'success'),source);
 const galleryState=async()=>(await db.query('select asset_id::text as id from floway_core.product_asset where product_id=$1 order by rank',[source])).rows.map(x=>x.id);
 assert.deepEqual(await galleryState(),galleryLoss.body.ids);await send('Fetch.disable');await click('#retry-operation');await notice('Операция уже выполнена');assert.deepEqual(await galleryState(),galleryLoss.body.ids);await replayNative(galleryLoss,'success');assert.deepEqual(await galleryState(),galleryLoss.body.ids);
 await waitFor('document.querySelectorAll("#photo-list img").length===2 && [...document.querySelectorAll("#photo-list img")].every(i=>i.naturalWidth>0)');
 await allWidths('gallery','#gallery-panel');
 await click('#publish-product');await notice('Товар опубликован');const published=await store(source,200);assert.equal(Number(published.product.variants[0].calculated_price.calculated_amount),3999.99);
 // Definitive pre-workflow validation advances epoch but must keep dirty data.
 await fill('#product-description','');await click('#save-product');await notice('Publication requires');await waitFor('!!document.querySelector("#conflict-panel")');await screenshot('pre-workflow-refusal-1440');
 assert.equal((await native('/admin/products/'+source)).product.description,'Синтетическое описание');
 await reloadAsOwner();await resumeDraft();await screenshot('rolled-back-draft-reload-1440');await click('#apply-conflict');assert.equal(await evaluate('document.querySelector("#product-description").value'),'');await fill('#product-description','Синтетическое описание');await click('#save-product');await notice('Карточка сохранена');
 await fill('#product-price','4200,50');await otherWrite('/admin/products/'+source,{description:'Независимая правка '+title});await click('#save-product');await conflict('product-edit');assert.equal(await evaluate('document.querySelector("#product-description").value'),'Независимая правка '+title);await click('#save-product');await notice('Карточка сохранена');assert.equal((await native('/admin/products/'+source)).product.description,'Независимая правка '+title);assert.equal(Number((await store(source,200)).product.variants[0].calculated_price.calculated_amount),4200.5);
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
 assert.ok(dialogs>=4,'Deliberate publish/remove confirmations');
 await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('staff@example.invalid',ownerCodes.shift());
 await click('#new-product');await waitFor('!!document.querySelector("#product-title")');await waitIdle();await fill('#product-title','Native duplicate handle '+title);await fill('#product-channel',channel);
 assert.ok(process.env.FLOWAY_M3_DUP_HANDLE);forceDuplicate=true;
 // Simulate the extremely rare generated handle collision, not a tampered
 // request: original UI intent, outbox, wire body and server receipt agree.
 await evaluate('(()=>{const original=crypto.randomUUID.bind(crypto);crypto.randomUUID=()=>{crypto.randomUUID=original;return '+JSON.stringify(process.env.FLOWAY_M3_DUP_HANDLE.slice('floway-'.length))+'};return true})()');
 await send('Fetch.enable',{patterns:[{urlPattern:origin+'/admin/products',requestStage:'Request'},{urlPattern:origin+'/admin/products',requestStage:'Response'}]});
 await click('#save-product');await waitFor('!!document.querySelector("#retry-operation")');await waitIdle();assert.ok(uncertain);
 assert.ok([400,409,422].includes(uncertain.status));await receiptState(uncertain,'failed_or_unknown');
 assert.equal((await db.query('select count(*)::int as n from product where handle=$1 and deleted_at is null',[uncertain.body.handle])).rows[0].n,1);
 await send('Fetch.disable');await click('#retry-operation');await notice('Результат операции требует сверки');
 assert.equal(await evaluate('!!document.querySelector("#retry-operation")'),true);await screenshot('native-uncertain-1440');
 const uncertainEnvelope=await evaluate('Object.fromEntries(Object.entries(sessionStorage))');
 await writeFile(join(process.env.FLOWAY_TEST_MAIL_DIR,'browser-recovery-ci.json'),JSON.stringify({envelope:uncertainEnvelope,record:uncertain}),{mode:0o600,flag:'wx'});
 assert.deepEqual(errors,[]);
 const files=(await readdir(out)).filter(n=>n.endsWith('.png'));assert.ok(files.length>=25,'Complete M3 visual evidence');
 passMessage='PASS A-01 Chromium owner/reader MFA, category CRUD and reference refusal, draft/publish, actual upload/order/preview, edit price, duplicate/hidden, read retry, keyboard and four responsive widths; '+files.length+' PNG';
 }
}finally{
 // Close the DevTools transport and terminate the complete detached process
 // group. Chromium child exit/profile cleanup can lag the browser parent.
 let transportError;try{if(ws&&ws.readyState!==WebSocket.CLOSED){
   const closed=new Promise(resolve=>ws.addEventListener('close',resolve,{once:true}));
   if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify({id:900000000,method:'Browser.close'}));
   await Promise.race([closed,sleep(2000)]);
   if(ws.readyState!==WebSocket.CLOSED){ws.close();await Promise.race([closed,sleep(2000)])}
   assert.equal(ws.readyState,WebSocket.CLOSED,'CDP transport closed');
 }}catch(e){transportError=e}
 const groupAlive=()=>{
   if(!browser.pid)return false;
   const ps=spawnSync('ps',['-eo','pgid=,stat='],{encoding:'utf8'});assert.equal(ps.status,0);
   return ps.stdout.split('\n').some(line=>{const [pgid,state]=line.trim().split(/\s+/);return Number(pgid)===browser.pid&&state&&!state.startsWith('Z')});
 };
 const signal=sig=>{if(browser.pid)try{process.kill(-browser.pid,sig)}catch(e){if(e.code!=='ESRCH')throw e}};
 const waitGroup=async ms=>{const end=Date.now()+ms;while(groupAlive()&&Date.now()<end)await sleep(100);return !groupAlive()};
 if(!await waitGroup(2000)){signal('SIGTERM');if(!await waitGroup(4000)){signal('SIGKILL');assert.ok(await waitGroup(4000),'Chromium process group terminated')}}
 assert.ok(browser.exitCode!==null||browser.signalCode!==null||startError,'Chromium parent exited');
 await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:150});
 await assert.rejects(stat(dir),e=>e.code==='ENOENT');
 if(dbConnected)await db.end();
 if(transportError)throw transportError;
}
console.log(passMessage);
