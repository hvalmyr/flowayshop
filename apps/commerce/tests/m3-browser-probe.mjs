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
import {freshStaffMail} from './staff-magic-helper.mjs';
assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
const chrome=['google-chrome','chromium','chromium-browser'].find(name=>spawnSync('which',[name],{stdio:'ignore'}).status===0);
assert.ok(chrome,'Runner Chromium is required');
const dir=await mkdtemp(join(tmpdir(),'floway-m3-chrome-'));
const out=process.env.FLOWAY_M3_VISUAL_DIR;assert.ok(out);await mkdir(out,{recursive:true});
const browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-breakpad','--disable-crash-reporter','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:'ignore',detached:true});
let ws,startError,passMessage;
browser.once('error',error=>{startError=error});
const origin='http://127.0.0.1:9000',title='Админ CI '+randomUUID().slice(0,8),catName='Категория '+title,childName='Подкатегория '+title;
const draftEmail='stale-owner@example.invalid';
const recoveryFixture=process.env.FLOWAY_M3_RECOVERY?JSON.parse(process.env.FLOWAY_M3_RECOVERY):null;
const testToken=process.env.FLOWAY_M3_TEST_TOKEN,otherToken=process.env.FLOWAY_M3_OTHER_TOKEN;
const db=new pg.Client({connectionString:process.env.DATABASE_URL});let dbConnected=false;
const channel=process.env.FLOWAY_M3_CHANNEL,key=process.env.FLOWAY_M3_STORE_KEY,region=process.env.FLOWAY_M3_REGION;
try{
 assert.ok(channel&&key&&region&&testToken&&otherToken);await db.connect();dbConnected=true;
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
 const pending=new Map(),errors=[];let seq=0,intercept=false,dialogs=0,rejectNextDialog=false,lossPath=null,loseReceipt=false,invalidReceipt=false,captured=null,dropBefore=null,forceDuplicate=false,uncertain=null,collideKey=false,collision=null,invalidRead=false,holdWrite=null,observeAuth=null,observedBearer=null,observedStatus=null,holdAuthRequest=false,heldAuthRequest=null;
 function send(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;const timeout=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method))},25000);const done=(fn,value)=>{clearTimeout(timeout);pending.delete(id);fn(value)};pending.set(id,{resolve:v=>done(resolve,v),reject:e=>done(reject,e)});try{ws.send(JSON.stringify({id,method,params}))}catch(e){done(reject,e)}})}
 ws.addEventListener('close',()=>{for(const p of pending.values())p.reject(Error('CDP connection closed'))});
 ws.addEventListener('message',e=>{
   const m=JSON.parse(e.data);
   if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}
   else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);
   else if(m.method==='Page.javascriptDialogOpening'){
     dialogs++;const accept=!rejectNextDialog;rejectNextDialog=false;send('Page.handleJavaScriptDialog',{accept}).catch(x=>errors.push(String(x)));
   }else if(m.method==='Fetch.requestPaused'){
     const id=m.params.requestId;
     const req=m.params.request,receipt=req.url===origin+'/floway/staff/catalog/receipt';
     const fail=intercept&&req.url.startsWith(origin+'/admin/products?');
     let action;
     if(holdAuthRequest&&req.url===origin+'/floway/staff-auth/request'&&m.params.responseStatusCode===undefined){heldAuthRequest=id;return}
     if(observeAuth&&req.url.startsWith(origin+observeAuth)){
       // Observe the actual browser request/response without replacing headers,
       // fulfilling responses, or injecting tokens. Never print the credential.
       if(m.params.responseStatusCode===undefined){
         const bearer=Object.entries(req.headers).find(([k])=>k.toLowerCase()==='authorization')?.[1];
         assert.ok(bearer?.startsWith('Bearer '),'Browser sent real Magic Link bearer');
         if(observedBearer)assert.ok(bearer===observedBearer,'Same browser credential');
         else observedBearer=bearer;
       }else observedStatus=m.params.responseStatusCode;
       action=send(m.params.responseStatusCode!==undefined?'Fetch.continueResponse':'Fetch.continueRequest',{requestId:id});
     }else if(fail){intercept=false;action=send('Fetch.fulfillRequest',{requestId:id,responseCode:503,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Cache-Control',value:'no-store'}],body:Buffer.from(JSON.stringify({message:'Temporary test failure'})).toString('base64')})}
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
 async function authWidths(prefix,selector){
   for(const width of [320,390,768,1440]){
     await viewport(width);await noOverflow();
     assert.equal(await evaluate('(()=>{const n=document.querySelector('+JSON.stringify(selector)+'),r=n?.getBoundingClientRect();return !!r&&r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1})()'),true,'Login control fits at '+width);
     await screenshot(prefix+'-'+width);
   }
 }
 async function fixtureLink(email){
   const before=new Set(await readdir(process.env.FLOWAY_TEST_MAIL_DIR));
   const response=await fetch(origin+'/floway/staff-auth/request',{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({email})});assert.equal(response.status,202);
   return freshStaffMail(email,before);
 }
 async function productPickerGeometry(prefix){
   // Validate every label Range and checkbox including offscreen scroll rows,
   // because root noOverflow cannot detect flex/grid text overlap.
   const inspect='('+function(){
     const picker=document.querySelector('.category-picker'),labels=[...picker.querySelectorAll('label.check')],issues=[];
     const bounds=picker.getBoundingClientRect();
     if(!labels.length)return ['Empty category picker'];
     for(const label of labels){
       const r=label.getBoundingClientRect(),input=label.querySelector('input').getBoundingClientRect(),span=label.querySelector('span'),range=document.createRange();range.selectNodeContents(span);
       if(r.height<44||input.left<r.left-1||input.right>r.right+1||input.top<r.top-1||input.bottom>r.bottom+1||r.left<bounds.left-1||r.right>bounds.right+1)issues.push('Checkbox geometry '+label.textContent);
       for(const rr of range.getClientRects())if(rr.left<input.right-1||rr.right>r.right+1||rr.top<r.top-1||rr.bottom>r.bottom+1)issues.push('Label outside its row '+label.textContent);
       for(const other of labels){if(other===label)continue;const o=other.getBoundingClientRect();if(Math.min(r.right,o.right)-Math.max(r.left,o.left)>1&&Math.min(r.bottom,o.bottom)-Math.max(r.top,o.top)>1)issues.push('Overlapping label rows')}
     }
     return issues;
   }.toString()+')()';
   for(const width of [320,390,768,1440]){
     await viewport(width);await evaluate('document.querySelector(".category-picker").scrollIntoView({block:"center"})');await noOverflow();assert.deepEqual(await evaluate(inspect),[],'Category picker '+width);
     const previous=await evaluate('document.querySelector(".category-picker .check span").textContent');
     try{
       await evaluate('document.querySelector(".category-picker .check span").textContent='+JSON.stringify('Длинная иерархия категорий / Интерьерные композиции '.repeat(5)));
       assert.deepEqual(await evaluate(inspect),[],'Long valid label '+width);
     }finally{await evaluate('document.querySelector(".category-picker .check span").textContent='+JSON.stringify(previous))}
     await evaluate('document.querySelector(".category-picker").scrollTop=0');await screenshot(prefix+'-'+width);
   }
 }
 async function galleryWords(){
   for(const width of [320,390,768,1440]){
     await viewport(width);await noOverflow();
     assert.equal(await evaluate('(()=>{const nodes=[...document.querySelectorAll("#photo-list .photo .actions button")].filter(b=>["Основная","Убрать"].includes(b.textContent));return nodes.length>0&&nodes.every(b=>{const r=b.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(b);const rr=[...range.getClientRects()];return r.height>=44&&rr.length===1&&rr[0].left>=r.left&&rr[0].right<=r.right})})()'),true,'Whole gallery labels at '+width);
   }
 }
 async function sectionState(section){
   const state=await evaluate('(()=>({route:document.querySelector("#route-label").textContent,current:[...document.querySelectorAll("#nav [aria-current=page]")].map(n=>n.id),products:document.querySelector("#nav-products").getAttribute("aria-current"),categories:document.querySelector("#nav-categories").getAttribute("aria-current"),color:getComputedStyle(document.querySelector("#nav-'+section+'")).backgroundColor}))()');
   assert.deepEqual(state,{route:'Администрирование / '+(section==='categories'?'Категории':'Товары'),current:['nav-'+section],products:section==='products'?'page':'false',categories:section==='categories'?'page':'false',color:'rgb(226, 198, 214)'});
 }
 const standardCategoryNames=['Новый год','Цветы в пачках','Цветочные наборы','Интерьерные букеты','Композиции','Наборы с кензаном','Аксессуары'];
 const categoryWidths=[320,390,550,551,768,1440];
 async function categoryGeometry(){
   const problems=await evaluate('('+function(standardNames){
     const issues=[],panel=document.querySelector('.categories-panel'),heading=panel?.querySelector('.category-heading');
     if(!heading)return ['Missing category heading'];
     const mobile=innerWidth<=550,visible=n=>n.getClientRects().length>0;
     const inside=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;
     const rect=n=>n.getBoundingClientRect();
     const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1;
     const rows=[heading,...panel.querySelectorAll('.category-row')].filter(visible);
     if(rows.length<2)issues.push('Missing category rows');
     const titles=[...panel.querySelectorAll('.category-name .title')].filter(visible);
     for(const name of standardNames)if(!titles.some(n=>n.textContent===name&&!n.closest('.category-row').classList.contains('child')))issues.push('Missing standard seed category: '+name);
     for(let i=1;i<rows.length;i++)if(overlap(rect(rows[i-1]),rect(rows[i])))issues.push('Overlapping category rows');
     for(const row of rows){
       const cells=[...row.children].filter(visible),expected=mobile?3:4;
       if(cells.length!==expected)issues.push('Wrong column count: '+cells.length);
       if(visible(row.querySelector('.category-order'))===mobile)issues.push('Wrong rank visibility');
       for(let i=0;i<cells.length;i++){
         const cell=cells[i],bounds=rect(cell);
         if(!inside(bounds,rect(row))||!inside(bounds,rect(panel)))issues.push('Cell outside row: '+cell.textContent);
         for(let j=i+1;j<cells.length;j++)if(overlap(bounds,rect(cells[j])))issues.push('Overlapping cells');
         const controls=[...cell.querySelectorAll('.tree-toggle,.title,.switch,.tag,summary')].filter(visible);
         for(let j=0;j<controls.length;j++){
           if(!inside(rect(controls[j]),bounds))issues.push('Control outside cell: '+controls[j].textContent);
           if(!controls[j].classList.contains('tag')&&(rect(controls[j]).width<43.9||rect(controls[j]).height<43.9))issues.push('Undersized category target: '+controls[j].textContent);
           for(let k=j+1;k<controls.length;k++)if(overlap(rect(controls[j]),rect(controls[k])))issues.push('Overlapping controls');
         }
         const targets=row===heading||cell.classList.contains('category-order')?[cell]:[...cell.querySelectorAll('.title,.tag,summary')].filter(visible);
         for(const target of targets){
           const walker=document.createTreeWalker(target,NodeFilter.SHOW_TEXT);
           for(let node=walker.nextNode();node;node=walker.nextNode()){
             for(const match of node.textContent.matchAll(/\S+/g)){
               const range=document.createRange();range.setStart(node,match.index);range.setEnd(node,match.index+match[0].length);
               const fragments=[...range.getClientRects()];
               if(!fragments.length||fragments.some(r=>!inside(r,rect(target))||!inside(r,bounds)))issues.push('Clipped/overflowing word: '+match[0]);
               if((row===heading||target.classList.contains('tag')||standardNames.includes(target.textContent))&&fragments.length!==1)issues.push('Fragmented ordinary word: '+target.textContent+': '+match[0]);
             }
           }
         }
       }
     }
     return issues;
   }.toString()+')('+JSON.stringify(standardCategoryNames)+')');
   assert.deepEqual(problems,[],'Category internal geometry at '+await evaluate('innerWidth'));
   await noOverflow();
 }
 async function categoryWordSensitivity(){
   await viewport(320);
   // Deliberately break each actual seed title in Chromium. The same positive
   // assertion must reject that specific fragmented name, not merely overflow.
   for(const name of standardCategoryNames){
     const selector='[...document.querySelectorAll(".category-name .title")].find(n=>n.textContent==='+JSON.stringify(name)+')';
     const previous=await evaluate('('+selector+').getAttribute("style")');
     try{
       await evaluate('Object.assign(('+selector+').style,{width:"20px",minWidth:"20px",maxWidth:"20px",padding:"0",wordBreak:"break-all",overflowWrap:"anywhere"});true');
       await assert.rejects(categoryGeometry,error=>error.code==='ERR_ASSERTION'&&Array.isArray(error.actual)&&error.actual.some(issue=>issue.startsWith('Fragmented ordinary word: '+name+': ')),'Geometry assertion must reject fragmented '+name);
     }finally{
       await evaluate(previous===null?'('+selector+').removeAttribute("style")':'('+selector+').setAttribute("style",'+JSON.stringify(previous)+')');
     }
   }
   await categoryGeometry();
   console.log('PASS Swiss Winter geometry negative control rejects fragmented words in all seven standard category names; restored layout passes');
 }
 async function categoryRankGeometry(){
   for(const width of categoryWidths){
     await viewport(width);
     assert.equal(await evaluate('(()=>{const n=document.querySelector("#category-rank"),r=n.getBoundingClientRect();return n.type==="number"&&!n.disabled&&!n.readOnly&&r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth+1})()'),true,'Editable category order at '+width);
     await noOverflow();
   }
 }
 async function categoryMenuGeometry(){
   await viewport(320);
   const selector='.category-row .action-menu summary';
   await evaluate('document.querySelector('+JSON.stringify(selector)+').scrollIntoView({block:"center"})');
   await click(selector);
   try{
     const problems=await evaluate('('+function(){
       const details=document.querySelector('.category-row .action-menu[open]'),menu=details?.querySelector('.row-actions');
       if(!menu)return ['Missing open category action menu'];
       const issues=[],bounds=menu.getBoundingClientRect(),trigger=details.querySelector('summary').getBoundingClientRect();
       if(bounds.left<0||bounds.right>innerWidth+1||bounds.top<trigger.bottom-1||bounds.bottom>innerHeight+1)issues.push('Menu offscreen or overlaps trigger');
       const buttons=[...menu.querySelectorAll('button')];
       if(buttons.length!==2)issues.push('Missing category menu action');
       let bottom=bounds.top;
       for(const button of buttons){
         const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
         if(r.width<44||r.height<44||r.left<bounds.left||r.right>bounds.right||r.bottom>bounds.bottom||r.top<bottom||!button.contains(hit))issues.push('Clipped, overlapped or undersized menu action: '+button.textContent);
         bottom=r.bottom;
       }
       return issues;
     }.toString()+')()');
     assert.deepEqual(problems,[],'Open category action menu at 320');
     await screenshot('swiss-category-actions-320');
   }finally{await click(selector)}
   await categoryGeometry();
 }
 async function signIn(email){
   const digest=v=>createHash('sha256').update(v).digest('hex');
   const {rows:[bucket]}=await db.query("select coalesce(max(ceil(extract(epoch from (window_start+interval '1 minute'-clock_timestamp()))*1000)),0)::int as delay from floway_core.rate_bucket where (bucket=$1 and count>=5) or (bucket=$2 and count>=120)",[digest('staff-link:'+email),digest('staff-link:global')]);
   if(bucket.delay>0){assert.ok(bucket.delay<=60000);await sleep(bucket.delay+350)}
   const before=new Set(await readdir(process.env.FLOWAY_TEST_MAIL_DIR));
   await fill('#email',email);await click('#login-submit');await waitIdle();
   const mail=await freshStaffMail(email,before);
   assert.equal(await evaluate('!!document.querySelector("#password")'),false);
   assert.ok(mail.link.startsWith(origin+'/floway/catalog-admin#staff-link='));
   await send('Page.navigate',{url:mail.link});
   await waitFor('!!document.querySelector("#magic-confirm")');
   assert.equal(await evaluate('location.hash'),'');
   await click('#magic-confirm');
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
 async function native(path,{method='GET',body,token=testToken,headers={},status=200,base='http://127.0.0.1:9001'}={}){
   const r=await fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json',origin}),...headers},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
   assert.equal(r.status,status,path);
   return r.json();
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
   const oldOrigin=await evaluate('performance.timeOrigin');await send('Page.reload');await waitFor('performance.timeOrigin!=='+oldOrigin+'&&!!document.querySelector("#email")');await signIn('staff@example.invalid');
 }
 async function resumeDraft(){await click('#resume-draft');await waitFor('!!document.querySelector("#conflict-panel")');await waitIdle()}
 // Targeted residual scenarios use the already-enrolled disposable stale
 // owner (distinct from the main browser owner). Actual session logout
 // revokes only this actor, so the existing main-owner replay/restart tests
 // retain their original credentials and evidence.
 async function signInDraft(){await signIn(draftEmail)}
 async function reloadDraftOwner(){
   const oldOrigin=await evaluate('performance.timeOrigin');await send('Page.reload');
   await waitFor('performance.timeOrigin!=='+oldOrigin+'&&!!document.querySelector("#email")');await signInDraft();
 }
 async function observe(path){
   observeAuth=path;observedStatus=null;
   await send('Fetch.enable',{patterns:[{urlPattern:origin+path+'*',requestStage:'Request'},{urlPattern:origin+path+'*',requestStage:'Response'}]});
 }
 async function stopObserve(){observeAuth=null;await send('Fetch.disable')}
 async function revokeDraftSession(){
   assert.ok(observedBearer?.startsWith('Bearer '));const token=observedBearer.slice(7);
   for(const base of [origin,'http://127.0.0.1:9001']){
     const session=await native('/floway/staff/catalog/session',{base,token});
     assert.equal(session.role,'owner');assert.ok(session.recoveryKey);
   }
   await native('/floway/staff-auth/logout',{method:'POST',token,body:{}});
   for(const base of [origin,'http://127.0.0.1:9001'])await native('/floway/staff/catalog/session',{base,token,status:401});
   // The next actual browser read sends the same authenticated JWT, not a
   // substituted bearer. The real server now rejects it.
   await observe('/admin/products?');await click('#nav-products');
   await waitFor('!!document.querySelector("#email")');await notice('Сессия истекла');
   assert.equal(observedStatus,401,'Native browser response revoked formerly valid JWT');
   await stopObserve();observedBearer=null;
   await signInDraft();await resumeDraft();await click('#apply-conflict');await notice('Изменения перенесены');
 }
 async function categoryFields(expected){
   const fields=await evaluate('({name:document.querySelector("#category-name")?.value,parent:document.querySelector("#category-parent")?.value,rank:document.querySelector("#category-rank")?.value,active:document.querySelector("#category-active")?.checked})');
   assert.deepEqual(fields,expected);
 }
 async function categorySnapshot(){
   return (await db.query('select to_jsonb(c) as row from product_category c order by id')).rows;
 }
 async function fillCategory(values){
   await fill('#category-name',values.name);await fill('#category-parent',values.parent);await fill('#category-rank',values.rank);
   await evaluate('(()=>{const n=document.querySelector("#category-active");if(n.checked!=='+JSON.stringify(values.active)+')n.click();return true})()');
 }
 async function draftCiphertext(){
   const result=await evaluate('Object.fromEntries(Object.entries(sessionStorage))');
   const encrypted=Object.values(result).filter(v=>{try{return !!JSON.parse(v).ciphertext}catch{return false}});
   assert.ok(encrypted.length>0);return encrypted;
 }
 async function laterCategoryEdits(kind,disposition,parentA,parentB){
   const prefix='residual-'+kind+'-'+disposition,initial=prefix+' initial '+title,submitted=prefix+' submitted '+title,latest=prefix+' latest '+title;
   const independent='Independent '+prefix+' '+title;
   const editing=kind==='edit';
   const target=editing?(await otherWrite('/admin/product-categories',{name:initial,handle:'residual-'+randomUUID(),parent_category_id:parentA,rank:0,is_active:false})).product_category:null;
   await click('#nav-categories');await waitIdle();
   if(editing)await byText('[data-category-id]',initial);else await click('#new-category');
   await waitIdle();await waitFor('!!document.querySelector("#category-name")');
   const a={name:submitted,parent:parentA,rank:'1',active:true};
   const b={name:latest,parent:parentB,rank:'0',active:false};
   await fillCategory(a);
   // Independent staff changes an unedited field of the same existing
   // category, or a separate parent for create; receipt must not overwrite it.
   const witness=editing?target.id:parentA;
   await otherWrite('/admin/product-categories/'+witness,{description:independent});
   const before=await categorySnapshot();
   await click('#save-category');await notice('Конфликт');await waitFor('!!document.querySelector("#conflict-panel")');
   assert.deepEqual(await categorySnapshot(),before,'Stale native request did not mutate category DB');
   await click('#apply-conflict');await notice('Изменения перенесены');await categoryFields(a);
   const prior=await draftCiphertext();
   const storageKeys=await evaluate('Object.keys(sessionStorage).filter(k=>k.startsWith("floway.catalog.outbox.v1:"))');
   assert.equal(storageKeys.length,1,'Isolated recovered outbox');
   await fillCategory(b);await categoryFields(b);
   // WebCrypto writes asynchronously. Observe actor ciphertext changing before
   // actual page reload, not an injected app-state or storage write.
   await waitFor('JSON.stringify(Object.values(sessionStorage).filter(v=>{try{return !!JSON.parse(v).ciphertext}catch{return false}}))!=='+JSON.stringify(JSON.stringify(prior)));
   await screenshot(prefix+'-edited-1440');
   assert.deepEqual(await categorySnapshot(),before,'Post-apply edits are not server writes');
   await reloadDraftOwner();
   if(kind==='create'&&disposition==='save')await observe('/admin/product-categories?');
   await resumeDraft();
   assert.ok((await evaluate('document.querySelector("#conflict-panel").textContent')).includes(latest));
   await click('#apply-conflict');await notice('Изменения перенесены');await categoryFields(b);
   await screenshot(prefix+'-reloaded-1440');
   if(kind==='create'&&disposition==='save'){
     assert.equal(observedStatus,200);await stopObserve();await revokeDraftSession();await categoryFields(b);
     await screenshot(prefix+'-revoked-relogin-1440');
   }
   await search('Not matching '+title);await click('#refresh-products');await waitIdle();await click('#new-product');await waitIdle();
   await click('#nav-categories');await waitIdle();await click('#refresh-categories');await waitIdle();
   await click('#new-category');await waitIdle();await resumeDraft();await click('#apply-conflict');await notice('Изменения перенесены');await categoryFields(b);
   assert.deepEqual(await categorySnapshot(),before,'Reload, relogin, navigation and comparison do not mutate DB');
   if(disposition==='save'){
     await click('#save-category');await notice('Категория сохранена');await categoryFields(b);
     assert.equal(await evaluate('!document.querySelector("#resume-draft")&&!document.querySelector("#retry-operation")'),true);
     const matches=(await db.query('select id,name,parent_category_id,rank,is_active from product_category where name=$1 and deleted_at is null',[latest])).rows;
     assert.equal(matches.length,1);if(editing)assert.equal(matches[0].id,target.id);
     assert.deepEqual({name:matches[0].name,parent:matches[0].parent_category_id,rank:String(matches[0].rank),active:matches[0].is_active},b);
     const actual=(await native('/admin/product-categories/'+matches[0].id)).product_category;
     assert.equal(actual.name,latest);assert.equal(actual.parent_category_id,parentB);assert.equal(actual.is_active,false);
     assert.equal((await db.query('select count(*)::int as n from product_category where name=$1 and deleted_at is null',[submitted])).rows[0].n,0);
     await screenshot(prefix+'-saved-1440');
   }else{
     await click('#discard-draft');await notice('Восстановленный черновик удалён');
     assert.equal(await evaluate('!document.querySelector("#resume-draft")&&!document.querySelector("#retry-operation")'),true);
     assert.deepEqual(await categorySnapshot(),before,'Explicit discard is not a native write');
     await screenshot(prefix+'-discarded-1440');
   }
   assert.equal(await evaluate('sessionStorage.getItem('+JSON.stringify(storageKeys[0])+')===null'),true,'Confirmed save or explicit discard removed actor envelope');
   const witnessRow=(await db.query('select description from product_category where id=$1',[witness])).rows[0];
   assert.equal(witnessRow.description,independent);
 }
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
     // A real HTTP 401 on the next read, followed by another actor and original Magic Link.
     invalidRead=true;await send('Fetch.enable',{patterns:[{urlPattern:origin+'/admin/products?*',requestStage:'Request'}]});
     await click('#nav-products');await waitFor('!!document.querySelector("#email")');await notice('Сессия истекла');await send('Fetch.disable');
     await signIn('second-owner@example.invalid');assert.equal(await evaluate('!document.querySelector("#resume-draft")'),true);
     await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('staff@example.invalid');
     await resumeDraft();await click('#apply-conflict');await notice('Изменения перенесены');
     assert.equal(await evaluate('document.querySelector("#category-name").value'),catName);await screenshot('draft-relogin-1440');
     assert.equal((await db.query('select count(*)::int as n from product_category where name=$1 and deleted_at is null',[catName])).rows[0].n,0);
   }
 }
 await send('Page.enable');await send('Runtime.enable');await send('DOM.enable');await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
 await viewport(390);await send('Page.navigate',{url:origin+'/floway/catalog-admin'});await waitFor('!!document.querySelector("#email")');await screenshot('login-390');
 if(recoveryFixture){
   // Reopen the encrypted browser outbox saved by the earlier real Chromium
   // session; it contains no token, Magic Link secret or plaintext draft.
   await evaluate('(()=>{for(const [k,v] of Object.entries('+JSON.stringify(recoveryFixture.envelope)+'))sessionStorage.setItem(k,v);return true})()');
   await signIn('staff@example.invalid');await waitFor('!!document.querySelector("#retry-operation")');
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
 // Exact new login states at all mandatory viewports, real HTTP expiry, and
 // a same-document incoming link while request is genuinely paused in Chromium.
 await authWidths('login','#login-submit');
 const staleMail=await fixtureLink('auth-evidence@example.invalid');
 await db.query("update floway_core.staff_magic_link set expires_at=now()-interval '1 second' where digest=$1",[createHash('sha256').update(staleMail.token).digest('hex')]);
 await fill('#email','unknown-'+randomUUID()+'@example.invalid');await click('#login-submit');await notice('Если для этого адреса есть доступ');await authWidths('login-sent','#login-submit');
 holdAuthRequest=true;await send('Fetch.enable',{patterns:[{urlPattern:origin+'/floway/staff-auth/request'}]});
 await click('#login-submit');await waitFor('document.querySelector("#main[aria-busy=true]")!==null');
 for(let i=0;i<100&&!heldAuthRequest;i++)await sleep(20);assert.ok(heldAuthRequest);
 await authWidths('login-resend-loading','#login-submit');
 await evaluate('location.hash='+JSON.stringify('#staff-link='+staleMail.token));await waitFor('location.hash===""');
 assert.equal(await evaluate('!!document.querySelector("#email")&&!document.querySelector("#magic-confirm")'),true,'Pending request keeps current login view');
 holdAuthRequest=false;await send('Fetch.continueRequest',{requestId:heldAuthRequest});heldAuthRequest=null;await waitIdle();await send('Fetch.disable');
 await waitFor('!!document.querySelector("#magic-confirm")');await authWidths('login-confirm','#magic-confirm');
 assert.equal(await evaluate('location.hash'),'');await click('#magic-confirm');await notice('Ссылка недействительна или истекла');await authWidths('login-expired','#login-submit');
 await evaluate('location.hash="#staff-link=invalid"');await waitFor('location.hash===""');await notice('Ссылка недействительна');await authWidths('login-error','#login-submit');
 console.log('PASS real Chromium Magic Link login, neutral resend, paused request hash cleanup, confirmation, expired HTTP link and invalid hash across four widths');
 // Explicit reauthentication of an already authenticated reader rotates the
 // previous real session rather than silently consuming or dropping the link.
 await signIn('auth-evidence@example.invalid');
 const priorSession=(await db.query("select s.digest from floway_core.staff_session s join floway_core.staff_role r on r.actor_id=s.actor_id where s.email=$1 and s.revoked_at is null and s.expires_at>now() order by s.expires_at desc limit 1",['auth-evidence@example.invalid'])).rows[0];assert.ok(priorSession);
 const switchMail=await fixtureLink('auth-evidence@example.invalid'),switchDigest=createHash('sha256').update(switchMail.token).digest('hex');
 await evaluate('location.hash='+JSON.stringify('#staff-link='+switchMail.token));await waitFor('location.hash===""&&!!document.querySelector("#magic-switch")');
 assert.equal((await db.query('select consumed_at from floway_core.staff_magic_link where digest=$1',[switchDigest])).rows[0].consumed_at,null);
 await click('#magic-switch');await waitIdle();await waitFor('document.querySelector("h1")?.textContent==="Товары"');
 assert.ok((await db.query('select consumed_at from floway_core.staff_magic_link where digest=$1',[switchDigest])).rows[0].consumed_at);
 assert.ok((await db.query('select revoked_at from floway_core.staff_session where digest=$1',[priorSession.digest])).rows[0].revoked_at);
 await click('#account button');await waitFor('!!document.querySelector("#email")');await waitIdle();
 console.log('PASS active staff Magic Link explicit reauthentication and rotation in real Chromium');
 await signIn('staff@example.invalid');await allWidths('products');
 // Final Swiss Winter design: actual table, palette, grid, and mobile menu.
 assert.deepEqual(await evaluate('[...document.querySelectorAll(".list th")].map(n=>n.textContent)'),['Фотография','Название','Категория','Цена','Видимость','Действия']);
 assert.deepEqual(await evaluate('[...document.querySelectorAll("#nav button")].map(n=>[n.textContent,n.disabled])'),[['Заказы',true],['Товары',false],['Категории',false],['Покупатели',true],['Оформление',true],['Настройки',true]]);
 assert.equal(await evaluate('getComputedStyle(document.querySelector("#sidebar")).backgroundColor'),'rgb(42, 49, 37)');
 assert.equal(await evaluate('getComputedStyle(document.querySelector("#nav-products")).backgroundColor'),'rgb(226, 198, 214)');
 await click('#mode-grid');await waitIdle();await waitFor('!!document.querySelector(".product-grid")');await allWidths('swiss-grid');
 await click('#mode-table');await waitIdle();await viewport(390);
 await click('#menu-toggle');await waitFor('document.querySelector("#menu-toggle").getAttribute("aria-expanded")==="true"');await noOverflow();await screenshot('swiss-mobile-menu-390');
 await click('#menu-close');await waitFor('document.querySelector("#menu-toggle").getAttribute("aria-expanded")==="false"');
 await click('#menu-toggle');await click('#nav-products');await waitIdle();assert.equal(await evaluate('document.querySelector("#menu-toggle").getAttribute("aria-expanded")'),'false');

 // Verify actual keyboard focus without resizing controls.
 for(const width of [320,390,768,1440]){
   await viewport(width);await evaluate('document.querySelector("#search").focus()');
   const metrics='(()=>{const n=document.querySelector("#search-submit"),r=n.getBoundingClientRect(),s=getComputedStyle(n);return {geometry:[r.x,r.y,r.width,r.height],border:s.borderColor,width:s.borderWidth,outline:s.outlineStyle}})()';
   const before=await evaluate(metrics);
   await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
   assert.equal(await evaluate('document.activeElement?.id'),'search-submit');
   const after=await evaluate(metrics);assert.equal(after.width,before.width);assert.equal(after.width,'2px');assert.notEqual(after.border,before.border);assert.equal(after.border,'rgb(226, 198, 214)');assert.equal(after.outline,'none');assert.deepEqual(after.geometry,before.geometry);await screenshot('keyboard-focus-'+width);
 }
 await viewport(320);
 // Actual read error and explicit recovery.
 intercept=true;await send('Fetch.enable',{patterns:[{urlPattern:origin+'/admin/products?*'}]});await click('#refresh-products');await waitFor('!!document.querySelector("#retry-list")');await waitIdle();await screenshot('list-error-320');await send('Fetch.disable');await click('#retry-list');await waitIdle();
 // Create category, child, reorder/rename, then remove the unreferenced child.
 await click('#nav-categories');await waitIdle();await sectionState('categories');await allWidths('categories');
 for(const width of categoryWidths){
   await viewport(width);await evaluate('window.scrollTo(0,0)');await sectionState('categories');await categoryGeometry();await screenshot('swiss-category-geometry-'+width);
   if(width<=551){
     await evaluate('[...document.querySelectorAll(".category-name .title")].find(n=>n.textContent==="Интерьерные букеты").closest(".category-row").scrollIntoView({block:"center"})');
     await screenshot('swiss-category-interior-'+width);
   }
 }
 await categoryWordSensitivity();await categoryMenuGeometry();await viewport(1440);await evaluate('window.scrollTo(0,0)');
 await click('#refresh-categories');await waitIdle();await sectionState('categories');await categoryGeometry();
 await viewport(390);await click('#menu-toggle');await sectionState('categories');await screenshot('swiss-category-mobile-menu-390');
 await click('#nav-products');await waitIdle();await sectionState('products');
 assert.equal(await evaluate('document.querySelector("#menu-toggle").getAttribute("aria-expanded")'),'false');
 await click('#menu-toggle');await click('#nav-categories');await waitIdle();await sectionState('categories');await categoryGeometry();
 assert.equal(await evaluate('document.querySelector("#menu-toggle").getAttribute("aria-expanded")'),'false');
 await viewport(1440);
 const treeSelector='[data-category-tree]';await waitFor('!!document.querySelector('+JSON.stringify(treeSelector)+')');
 await click(treeSelector);await waitIdle();assert.equal(await evaluate('document.querySelector("[data-category-tree]").getAttribute("aria-expanded")'),'false');await sectionState('categories');await screenshot('swiss-tree-collapsed-1440');
 await click(treeSelector);await waitIdle();assert.equal(await evaluate('document.querySelector("[data-category-tree]").getAttribute("aria-expanded")'),'true');await sectionState('categories');

 await click('#new-category');await waitFor('!!document.querySelector("#category-name")');await sectionState('categories');assert.equal(await evaluate('document.querySelector("#category-rank").disabled'),false);await categoryRankGeometry();await fill('#category-name',catName);await fill('#category-rank','0');await tick('#category-active');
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
 const categorySwitch='[data-visibility-category="'+categoryId+'"]';
 const categoryStatus=async()=>(await db.query('select is_active from product_category where id=$1',[categoryId])).rows[0].is_active;
 assert.equal(await categoryStatus(),true);rejectNextDialog=true;await click(categorySwitch);await waitIdle();assert.equal(await categoryStatus(),true);
 await click(categorySwitch);await notice('Видимость категории изменена');assert.equal(await categoryStatus(),false);await sectionState('categories');await categoryGeometry();await screenshot('swiss-category-disabled-1440');
 await click(categorySwitch);await notice('Видимость категории изменена');assert.equal(await categoryStatus(),true);await sectionState('categories');

 await evaluate('document.querySelector('+JSON.stringify('[data-category-tree="'+categoryId+'"]')+').closest(".category-row").nextElementSibling.querySelector(".category-add button").click()');
 await waitIdle();await waitFor('!!document.querySelector("#category-parent")');
 assert.equal(await evaluate('document.querySelector("#category-parent").value'),categoryId);
 await click('#nav-categories');await waitIdle();
 await click('#new-category');await waitFor('!!document.querySelector("#category-parent")');await fill('#category-name',childName);await fill('#category-parent',categoryId);await fill('#category-rank','2');await tick('#category-active');await click('#save-category');await notice('Категория сохранена');await sectionState('categories');
 await fill('#category-name',childName+' изменена');await fill('#category-rank','1');
 await otherWrite('/admin/product-categories/'+categoryId,{rank:3});await click('#save-category');await conflict('category-edit');assert.equal(await evaluate('document.querySelector("#category-name").value'),childName+' изменена');holdWrite='/admin/product-categories/'+(await db.query('select id from product_category where name=$1 and deleted_at is null',[childName])).rows[0].id;
 await send('Fetch.enable',{patterns:[{urlPattern:origin+holdWrite,requestStage:'Request'}]});
 await evaluate('document.querySelector("#category-name").focus()');await click('#save-category');
 await waitFor('document.querySelector("#main").inert');await send('Input.insertText',{text:'NOT DURING SAVE'});
 await notice('Категория сохранена');await send('Fetch.disable');assert.equal(await evaluate('document.querySelector("#category-name").value'),childName+' изменена');await sectionState('categories');await screenshot('category-edit-1440');await screenshot('swiss-category-editor-active-1440');
 // Inspect the persisted child, not a synthetic tree, at all six widths before removal.
 const childId=(await db.query('select id from product_category where name=$1 and parent_category_id=$2 and is_active=true and deleted_at is null',[childName+' изменена',categoryId])).rows[0]?.id;assert.ok(childId,'Persisted child, parent and visibility');
 const childSelector='[data-category-id="'+childId+'"]',parentTree='[data-category-tree="'+categoryId+'"]';
 await click('#nav-categories');await waitIdle();
 for(const width of categoryWidths){
   await viewport(width);await sectionState('categories');
   assert.equal(await evaluate('document.querySelector('+JSON.stringify(parentTree)+').getAttribute("aria-expanded")'),'true');
   assert.equal(await evaluate('(()=>{const n=document.querySelector('+JSON.stringify(childSelector)+'),p=document.querySelector('+JSON.stringify(parentTree)+').closest(".category-row"),r=n.closest(".category-row"),g=p.nextElementSibling;return g.contains(r)&&r.classList.contains("child")&&n.getClientRects().length>0&&parseFloat(getComputedStyle(r.querySelector(".category-name")).paddingLeft)>0&&r.querySelector(".switch").getAttribute("aria-checked")==="true"})()'),true,'Visible indented native child at '+width);
   await categoryGeometry();
   if(width<=551){
     await evaluate('document.querySelector('+JSON.stringify(parentTree)+').closest(".category-row").scrollIntoView({block:"center"})');
     await screenshot('swiss-category-expanded-'+width);
   }
 }
 await viewport(320);await click(parentTree);await waitIdle();assert.equal(await evaluate('document.querySelector('+JSON.stringify(childSelector)+').getClientRects().length'),0);await categoryGeometry();
 await click(parentTree);await waitIdle();assert.equal(await evaluate('document.querySelector('+JSON.stringify(childSelector)+').getClientRects().length>0'),true);await categoryGeometry();
 // Emergency wrapping is still required for arbitrary unbroken user-entered names.
 const savedChildTitle=await evaluate('document.querySelector('+JSON.stringify(childSelector)+').textContent');
 try{
   await evaluate('document.querySelector('+JSON.stringify(childSelector)+').textContent="Ж".repeat(300)');await categoryGeometry();
 }finally{await evaluate('document.querySelector('+JSON.stringify(childSelector)+').textContent='+JSON.stringify(savedChildTitle))}
 await categoryGeometry();await viewport(1440);await click(childSelector);await waitIdle();await sectionState('categories');
 await click('#remove-category');await notice('Категория удалена');assert.equal(await evaluate('![...document.querySelectorAll("[data-category-id]")].some(n=>n.textContent==='+JSON.stringify(childName+' изменена')+')'),true);
 await sectionState('categories');
 console.log('PASS Swiss Winter category internal grid/word/control geometry 320/390/768/1440, refresh/collapse/visibility/create/edit and mobile navigation/current section');
 console.log('PASS Swiss Winter all seven names, exact 550/551 breakpoint, 44px controls and open menu, editable rank, persisted expanded child and arbitrary 300-character name geometry at targeted widths');
 // Draft creation and exact price input.
 await click('#nav-products');await waitIdle();await click('#new-product');await waitFor('!!document.querySelector("#product-title")');await waitIdle();
 await fill('#product-title',title);
 const activeMail=await fixtureLink('auth-evidence@example.invalid'),activeHash=createHash('sha256').update(activeMail.token).digest('hex');
 await evaluate('location.hash='+JSON.stringify('#staff-link='+activeMail.token));await waitFor('location.hash===""&&!!document.querySelector("#magic-switch")');
 assert.equal(await evaluate('document.querySelector("#product-title").value'),title);assert.equal((await db.query('select consumed_at from floway_core.staff_magic_link where digest=$1',[activeHash])).rows[0].consumed_at,null);
 await allWidths('magic-active-editor','#magic-incoming');rejectNextDialog=true;await click('#magic-switch');await waitIdle();assert.equal(await evaluate('document.querySelector("#product-title").value'),title);
 await click('#magic-dismiss');await waitIdle();assert.equal(await evaluate('document.querySelector("#product-title").value'),title);assert.equal((await db.query('select consumed_at from floway_core.staff_magic_link where digest=$1',[activeHash])).rows[0].consumed_at,null);
 console.log('PASS authenticated editor hash cleanup, explicit confirmation cancellation and preservation of dirty draft without auto-consume');
 await fill('#product-price','3999,999');await fill('#product-channel',channel);await click('#save-product');await notice('не более двух знаков');
 await fill('#product-price','3999,99');await fill('#product-old-price','4500');await fill('#product-description','Синтетическое описание');await fill('#product-composition','Ель, хлопок');await fill('#product-unit','шт.');await fill('#product-country','RU');await fill('#product-length','45');await fill('#product-count','5');await tick('#cat-'+categoryId);
 await otherWrite('/admin/product-categories/'+categoryId,{rank:4});await click('#save-product');await conflict('product-create');assert.equal(await evaluate('document.querySelector("#product-title").value'),title);
 await startLoss('/admin/products');await click('#save-product');const productLoss=await lost();const productEntity=await receiptState(productLoss,'success');
 const countProduct=async()=>Number((await db.query('select count(*)::int as n from product where handle=$1 and deleted_at is null',[productLoss.body.handle])).rows[0].n);
 assert.equal(await countProduct(),1);
 // Recovery request reaches the actual server with an invalid session, not a
 // mocked 401. The encrypted outbox survives logout, actor change and reload.
 invalidReceipt=true;await click('#retry-operation');await waitFor('!!document.querySelector("#email")');await notice('Сессия истекла');await send('Fetch.disable');
 const envelope=await evaluate('JSON.stringify(sessionStorage)');assert.ok(envelope.includes('ciphertext'));assert.ok(!envelope.includes(productLoss.body.handle)&&!envelope.includes(testToken));
 await signIn('second-owner@example.invalid');assert.equal(await evaluate('!document.querySelector("#retry-operation")'),true);assert.equal(await countProduct(),1);
 await click('#account button');await waitFor('!!document.querySelector("#email")');const oldOrigin=await evaluate('performance.timeOrigin');await send('Page.reload');await waitFor('performance.timeOrigin!=='+oldOrigin+'&&!!document.querySelector("#email")');
 await signIn('staff@example.invalid');await waitFor('!!document.querySelector("#retry-operation")');await click('#retry-operation');await notice('Операция уже выполнена');assert.equal(await countProduct(),1);assert.equal((await replayNative(productLoss,'success')).entity,productEntity);await screenshot('recovery-success-1440');
 await waitFor('!!document.querySelector("#publish-product")');await allWidths('product-draft');await productPickerGeometry('product-picker-draft');
 assert.equal(await evaluate('document.querySelector(".editor-card").getBoundingClientRect().right<=document.querySelector("#gallery-panel").getBoundingClientRect().left'),true,'Desktop gallery to the right');
 await viewport(390);
 assert.equal(await evaluate('(()=>{const sections=document.querySelectorAll(".form-section"),gallery=document.querySelector("#gallery-panel").getBoundingClientRect();return sections[0].getBoundingClientRect().bottom<=gallery.top&&gallery.bottom<=sections[1].getBoundingClientRect().top})()'),true,'Mobile gallery directly after primary fields');
 await viewport(1440);
 await search(title);const source=await productId(title);await store(source,404);
 await click('[data-visibility-product="'+source+'"]');await notice('ready main photo');await store(source,404);await screenshot('swiss-table-publication-refused-1440');await waitFor('!!document.querySelector("#publish-product")');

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
 await click('#photo-list .photo:nth-child(2) .thumb-preview');await waitIdle();await waitFor('document.querySelector("#gallery-preview img")?.alt==="Фото 2"&&document.querySelector("#gallery-preview img").naturalWidth>0');await screenshot('swiss-gallery-selected-1440');
 assert.equal(await evaluate('document.querySelector("#save-gallery").disabled'),true,'Preview selection may not alter gallery order');
 const priorGallery=(await db.query('select asset_id::text as id from floway_core.product_asset where product_id=$1 order by rank',[source])).rows.map(x=>x.id);
 // Dispatch the browser's real DragEvent/DataTransfer handlers, then use an
 // accessible arrow to restore the initial order before the legacy main-photo
 // workflow. No storage mutation may happen before explicit save.
 await evaluate('(()=>{const tiles=document.querySelectorAll("#photo-list .photo"),dt=new DataTransfer();tiles[1].dispatchEvent(new DragEvent("dragstart",{bubbles:true,dataTransfer:dt}));tiles[0].dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:dt}));return true})()');await waitIdle();
 await waitFor('!!document.querySelector("#save-gallery:not(:disabled)")');
 assert.deepEqual((await db.query('select asset_id::text as id from floway_core.product_asset where product_id=$1 order by rank',[source])).rows.map(x=>x.id),priorGallery);
 await screenshot('swiss-gallery-drag-1440');
 await click('#photo-list .photo:nth-child(1) button[aria-label="Переместить фото 1 ниже"]');await waitIdle();


 await evaluate('[...document.querySelectorAll("#photo-list .photo")[1].querySelectorAll("button")].find(b=>b.textContent==="Основная").click()');await waitIdle();
 await otherWrite('/admin/product-categories/'+categoryId,{rank:5});await click('#save-gallery');await conflict('gallery');
 await reloadAsOwner();await resumeDraft();await waitFor('document.querySelectorAll("#conflict-panel img").length===4&&[...document.querySelectorAll("#conflict-panel img")].every(i=>i.naturalWidth>0)');
 await screenshot('gallery-draft-reload-1440');await click('#apply-conflict');await notice('Изменения перенесены');
 await startLoss('/floway/staff/assets/product/'+source);await click('#save-gallery');const galleryLoss=await lost();assert.equal(await receiptState(galleryLoss,'success'),source);
 const galleryState=async()=>(await db.query('select asset_id::text as id from floway_core.product_asset where product_id=$1 order by rank',[source])).rows.map(x=>x.id);
 assert.deepEqual(await galleryState(),galleryLoss.body.ids);await send('Fetch.disable');await click('#retry-operation');await notice('Операция уже выполнена');assert.deepEqual(await galleryState(),galleryLoss.body.ids);await replayNative(galleryLoss,'success');assert.deepEqual(await galleryState(),galleryLoss.body.ids);
 await waitFor('document.querySelectorAll("#photo-list img").length===2 && [...document.querySelectorAll("#photo-list img")].every(i=>i.naturalWidth>0)');
 await allWidths('gallery','#gallery-panel');await galleryWords();
 await click('#publish-product');await notice('Товар опубликован');const published=await store(source,200);assert.equal(Number(published.product.variants[0].calculated_price.calculated_amount),3999.99);
 // Definitive pre-workflow validation advances epoch but must keep dirty data.
 await fill('#product-description','');await click('#save-product');await notice('Publication requires');await waitFor('!!document.querySelector("#conflict-panel")');await screenshot('pre-workflow-refusal-1440');
 assert.equal((await native('/admin/products/'+source)).product.description,'Синтетическое описание');
 await reloadAsOwner();await resumeDraft();await screenshot('rolled-back-draft-reload-1440');await click('#apply-conflict');assert.equal(await evaluate('document.querySelector("#product-description").value'),'');await fill('#product-description','Синтетическое описание');await click('#save-product');await notice('Карточка сохранена');
 await fill('#product-price','4200,50');await otherWrite('/admin/products/'+source,{description:'Независимая правка '+title});await click('#save-product');await conflict('product-edit');assert.equal(await evaluate('document.querySelector("#product-description").value'),'Независимая правка '+title);await click('#save-product');await notice('Карточка сохранена');assert.equal((await native('/admin/products/'+source)).product.description,'Независимая правка '+title);assert.equal(Number((await store(source,200)).product.variants[0].calculated_price.calculated_amount),4200.5);
 await allWidths('product-published');await productPickerGeometry('product-picker-published');console.log('PASS category picker Range containment, long labels and whole gallery buttons at 320/390/768/1440');
 await search(title);
 const sourceSwitch='[data-visibility-product="'+source+'"]';
 await waitFor('!!document.querySelector('+JSON.stringify(sourceSwitch)+')');
 const sourceRow='document.querySelector('+JSON.stringify(sourceSwitch)+').closest("tr")';
 await waitFor(sourceRow+'.querySelector(".product-thumb img")?.naturalWidth>0');
 assert.equal(await evaluate(sourceRow+'.querySelector(".price").textContent'),'4\u00a0200,50\u00a0₽');
 assert.ok((await evaluate(sourceRow+'.cells[2].textContent')).includes(catName));
 await fill('#search-category',categoryId);await click('#search-submit');await waitIdle();
 await waitFor('!!document.querySelector('+JSON.stringify(sourceSwitch)+')');
 assert.equal(await evaluate('document.querySelector("#search-category").value'),categoryId);
 await screenshot('swiss-category-filter-1440');
 const beforeCancel=await native('/admin/products/'+source);rejectNextDialog=true;await click(sourceSwitch);await waitIdle();
 assert.equal((await native('/admin/products/'+source)).product.metadata.floway_visible,beforeCancel.product.metadata.floway_visible);await store(source,200);
 await click(sourceSwitch);await notice('Видимость изменена');await store(source,404);await screenshot('swiss-table-hidden-1440');
 await click(sourceSwitch);await notice('Видимость изменена');await store(source,200);await screenshot('swiss-table-visible-1440');
 await click('#mode-grid');await waitIdle();await waitFor('!!document.querySelector(".product-grid")');await screenshot('swiss-grid-filter-1440');
 await click('#mode-table');await waitIdle();await openProduct(title);

 await click('#duplicate-product');await notice('Создан отдельный черновик');await waitFor('document.querySelector("#product-title")?.value==='+JSON.stringify(title+' — копия'));await screenshot('duplicate-draft-1440');
 await search(title);const duplicate=await productId(title+' — копия');assert.notEqual(duplicate,source);await store(duplicate,404);await openProduct(title);
 await click('#toggle-product');await notice('Видимость изменена');await store(source,404);
 await click('#nav-categories');await waitIdle();await byText('[data-category-id]',catName);await waitFor('!!document.querySelector("#remove-category")');await click('#remove-category');await notice('Конфликт');await screenshot('category-reference-refused-1440');
 // Real reader Magic Link, no editable fields or mutation controls, previews still work.
 await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('reader@example.invalid');
 assert.equal(await evaluate('!document.querySelector("#new-product")'),true);
 await search(title);assert.equal(await evaluate('[...document.querySelectorAll("[data-visibility-product]")].every(n=>n.disabled)'),true);await openProduct(title);
 assert.equal(await evaluate('document.querySelector("#product-title").disabled&&!document.querySelector("#save-product")&&!document.querySelector("#duplicate-product")&&!document.querySelector("#save-gallery")'),true);
 await waitFor('document.querySelectorAll("#photo-list img").length===2 && [...document.querySelectorAll("#photo-list img")].every(i=>i.naturalWidth>0)');
 await allWidths('reader-product');
 await click('#nav-categories');await waitIdle();assert.equal(await evaluate('!document.querySelector("#new-category")'),true);await byText('[data-category-id]',catName);await waitFor('!!document.querySelector("#category-name")');assert.equal(await evaluate('document.querySelector("#category-name").disabled&&!document.querySelector("#remove-category")'),true);await screenshot('reader-category-1440');
 // Additional real browser/native residual create and edit, each with
 // separate save and discard paths. Preserve every existing screenshot.
 await click('#account button');await waitFor('!!document.querySelector("#email")');await signInDraft();
 const parentA=(await otherWrite('/admin/product-categories',{name:'Residual parent A '+title,handle:'residual-'+randomUUID(),is_active:false})).product_category.id;
 const parentB=(await otherWrite('/admin/product-categories',{name:'Residual parent B '+title,handle:'residual-'+randomUUID(),is_active:false})).product_category.id;
 for(const kind of ['create','edit'])for(const disposition of ['save','discard'])await laterCategoryEdits(kind,disposition,parentA,parentB);
 console.log('PASS real Chromium recovered category create/edit later field changes, reload, native session revocation 401, explicit save/discard, DB and independent edits');
 console.log('PASS Swiss Winter A-01: six-column list, grid, native category filter, mobile menu, collapse, category and product switches, rejected publication, real private thumbnail, gallery preview/drag and keyboard ordering');
 assert.ok(dialogs>=4,'Deliberate publish/remove confirmations');
 await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('staff@example.invalid');
 // A-02 draft UI: real staged thumbnails from the original core HTTP probe.
 await click('#bulk-open');await waitIdle();await waitFor('document.querySelectorAll(".bulk-pool img[src^=blob]").length===2');
 for(const width of [320,390,768,1440]){await viewport(width);await screenshot('bulk-pool-'+width);assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true)}
 await click('.bulk-pool .bulk-photo');await waitIdle();
 await click('.bulk-pool .bulk-tile:nth-child(2) .bulk-photo');await waitIdle();
 await click('.bulk-pool .bulk-tile:nth-child(2) .bulk-photo');await waitIdle();
 await waitFor('document.querySelectorAll(".bulk-groups .bulk-group").length===1');
 assert.equal(await evaluate('document.querySelectorAll(".bulk-pool .bulk-photo").length'),0);
 await screenshot('bulk-groups-1440');
 await evaluate('Array.from(document.querySelectorAll(".bulk-workspace button")).find(b=>b.textContent==="Подтвердить группы и продолжить").click()');await waitIdle();
 await waitFor('!!document.querySelector(".bulk-table")');
 const fieldId=await evaluate('document.querySelector(".bulk-table input[id$=-title]").id');
 await fill('#'+fieldId,'Bulk browser fixture');await waitFor('document.querySelector("#main").textContent.includes("Сохранено на сервере")');
 for(const width of [320,390,768,1440]){await viewport(width);await screenshot('bulk-table-'+width);assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true)}
 await evaluate('Array.from(document.querySelectorAll(".bulk-workspace button")).find(b=>b.textContent==="К товарам").click()');await waitIdle();
 await click('#bulk-open');await waitIdle();await waitFor('!!document.querySelector(".bulk-table")');
 assert.equal(await evaluate('document.querySelector(".bulk-table input[id$=-title]").value'),'Bulk browser fixture');
 await fill('#bulk-channel',channel);
 await screenshot('bulk-confirm-1440');
 rejectNextDialog=true;await click('#bulk-apply');await waitIdle();
 assert.equal(await evaluate('!!document.querySelector(".bulk-table")'),true);
 lossPath='/floway/staff/catalog/bulk/apply';captured=null;
 await send('Fetch.enable',{patterns:[{urlPattern:origin+lossPath,requestStage:'Response'}]});
 await click('#bulk-apply');await waitIdle();await waitFor('!!document.querySelector(".bulk-pool")');
 await send('Fetch.disable');assert.equal(captured?.status,200);
 await waitFor('document.querySelector("#main").textContent.includes("Подтверждено обработанных: 1")');
 const bulkProduct=(await native('/admin/products?q='+encodeURIComponent('Bulk browser fixture')+'&fields=id,title,status')).products.find(p=>p.title==='Bulk browser fixture');
 assert.ok(bulkProduct);assert.equal(bulkProduct.status,'draft');
 assert.equal((await native('/floway/staff/assets/product/'+bulkProduct.id)).ids.length,2);
 await screenshot('bulk-applied-1440');
 // Select existing product without new photos; save changes and inspect native outcome.
 await fill('#bulk-search','Bulk browser fixture');await byText('.bulk-workspace button','Найти');await waitIdle();
 await byText('.bulk-workspace button','Bulk browser fixture');await waitIdle();
 await waitFor('document.querySelectorAll(".bulk-group-photos img[src^=blob]").length===2');
 await screenshot('bulk-existing-1440');
 await byText('.bulk-workspace button','Подтвердить группы и продолжить');await waitIdle();
 await waitFor('!!document.querySelector(".bulk-table")');
 const existingTitle=await evaluate('document.querySelector(".bulk-table input[id$=-title]").id');
 await fill('#'+existingTitle,'Bulk browser edited');await waitFor('document.querySelector("#main").textContent.includes("Сохранено на сервере")');
 await click('#bulk-apply');await waitIdle();await waitFor('!!document.querySelector(".bulk-pool")');
 assert.equal((await native('/admin/products/'+bulkProduct.id)).product.title,'Bulk browser edited');
 // Fifty ready thumbnails are displayed, cross-actor login isolates the draft.
 await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('second-owner@example.invalid');
 await click('#bulk-open');await waitIdle();await waitFor('document.querySelectorAll(".bulk-pool img[src^=blob]").length===50');
 for(const width of [320,390,768,1440]){await viewport(width);await screenshot('bulk-fifty-'+width);assert.equal(await evaluate('document.documentElement.scrollWidth<=innerWidth'),true)}
 await click('.bulk-pool .bulk-photo');await waitIdle();await click('.bulk-pool .bulk-photo');await waitIdle();
 await waitFor('document.querySelectorAll(".bulk-groups .bulk-group").length===1');
 await screenshot('bulk-fifty-group-1440');
 await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('second-owner@example.invalid');
 await click('#bulk-open');await waitIdle();await waitFor('document.querySelectorAll(".bulk-groups .bulk-group").length===1');
 await byText('.bulk-workspace button','Отменить сессию');await waitIdle();await waitFor('document.querySelectorAll(".bulk-pool .bulk-photo").length===0');
 await click('#account button');await waitFor('!!document.querySelector("#email")');await signIn('staff@example.invalid');
 await click('#bulk-open');await waitIdle();await waitFor('!!document.querySelector(".bulk-pool")');
 await evaluate('Array.from(document.querySelectorAll(".bulk-workspace button")).find(b=>b.textContent==="К товарам").click()');await waitIdle();
 console.log('PASS A-02 real Chromium 50 thumbnails, grouping, table edits, relogin, confirmation refusal, native create/update and four widths');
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
 passMessage='PASS A-01 Chromium owner/reader Magic Link, category CRUD and reference refusal, draft/publish, actual upload/order/preview, edit price, duplicate/hidden, read retry, keyboard and four responsive widths; '+files.length+' PNG';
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
