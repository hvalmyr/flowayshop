// Actual installed runner Chromium via built-in WebSocket/CDP, no npm dependency.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
assert.equal(process.env.CI,'true');
const chrome=['google-chrome','chromium','chromium-browser'].find(name=>spawnSync('which',[name],{stdio:'ignore'}).status===0);
assert.ok(chrome,'Runner Chromium is required, not silently skipped');
const dir=await mkdtemp(join(tmpdir(),'floway-chrome-'));
const out=process.env.FLOWAY_VISUAL_DIR;assert.ok(out);await mkdir(out,{recursive:true});
const browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=0','--user-data-dir='+dir,'about:blank'],{stdio:'ignore'});
let ws,startError;
browser.once('error',error=>{startError=error});
try{
 let port;
 // Slow CI runners must still launch a real browser; never skip the probe.
 const startupDeadline=Date.now()+30000;
 while(Date.now()<startupDeadline){
   if(startError)throw startError;
   if(browser.exitCode!==null||browser.signalCode!==null)throw Error('Chromium exited before DevTools readiness: '+browser.exitCode+' / '+browser.signalCode);
   try{const candidate=Number((await readFile(join(dir,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(Number.isInteger(candidate)&&candidate>0&&candidate<=65535){port=candidate;break}}catch{}
   await sleep(100);
 }
 assert.ok(port,'Chromium DevTools port ready within 30 seconds');
 const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();const tab=tabs.find(x=>x.type==='page');assert.ok(tab);
 ws=new WebSocket(tab.webSocketDebuggerUrl);
 await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
 const pending=new Map(),errors=[];let seq=0;let intercept=null,intercepted=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);else if(m.method==='Fetch.requestPaused'){const {requestId,request}=m.params;const status=intercept?.(request.url);if(status)intercepted.push({url:request.url,status});const action=status===-1?sleep(650).then(()=>send('Fetch.continueRequest',{requestId})):status?send('Fetch.fulfillRequest',{requestId,responseCode:status,responseHeaders:[{name:'Cache-Control',value:'no-store'},{name:'Content-Type',value:'text/plain'}],body:''}):send('Fetch.continueRequest',{requestId});action.catch(e=>errors.push(String(e)))}});
 function send(method,params={}){return new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})}
 async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value}
 async function waitFor(expression){for(let i=0;i<100;i++){try{if(await evaluate(expression))return}catch{}await sleep(100)}throw Error('Browser condition timed out: '+expression)}
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
 const origin='http://127.0.0.1:5173',product=process.env.FLOWAY_M2_PRODUCT,query=process.env.FLOWAY_M2_QUERY,images=JSON.parse(process.env.FLOWAY_M2_IMAGES);
 assert.ok(product&&query&&images.length>=2);
 async function go(path){const url=origin+path;await send('Page.navigate',{url});await waitFor('location.href==='+JSON.stringify(url)+' && document.readyState==="complete"');await sleep(350)}
 async function screenshot(name){const r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(out,name+'.png'),Buffer.from(r.data,'base64'))}
 async function viewport(width){await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})}
 for(const width of [320,390,768,1440]){
   await viewport(width);await go('/catalog?q='+encodeURIComponent(query));
   await waitFor('document.querySelectorAll("article.card").length===2');
   assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth+1'),true);
   assert.equal(await evaluate('document.querySelector("html").lang'), 'ru');
   assert.equal(await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim().toUpperCase()'),'#FAF8F4');
   assert.equal(await evaluate('Array.from(document.querySelectorAll("button")).every(b=>b.getBoundingClientRect().height>=44)'),true);
   assert.equal(await evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'),true);
   await screenshot('catalog-'+width);
 }
 await viewport(1440);await go('/');
 await screenshot('home-1440');
 assert.ok(await evaluate('document.querySelector(".hero-image img")?.naturalWidth>0'),'real hero has a derivative');
 await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
 intercept=url=>url.startsWith(origin+'/media/')?503:0;await send('Fetch.enable',{patterns:[{urlPattern:origin+'/media/*'}]});
 await send('Network.clearBrowserCache');await go('/?image-probe=hero');await waitFor('document.querySelector(".hero-image [role=status]")');assert.ok(intercepted.some(x=>x.status===503));await screenshot('home-hero-error-1440');
 await send('Fetch.disable');intercept=null;
 await go('/catalog?q='+encodeURIComponent(query));
 await evaluate('document.querySelector("a[href="+JSON.stringify("/product/'+product+'")+"]").closest("article").querySelector(".frame").scrollIntoView({block:"center"})');
 const pos=await evaluate('(()=>{const e=document.querySelector("a[href="+JSON.stringify("/product/'+product+'")+"]").closest("article").querySelector(".frame"),r=e.getBoundingClientRect();return {x:r.right-3,y:r.top+r.height/2}})()');
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:pos.x,y:pos.y});
 await waitFor('document.querySelector("a[href="+JSON.stringify("/product/'+product+'")+"]").closest("article").querySelector(".frame img").getAttribute("src")==='+JSON.stringify('/media/'+images[1]));
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:2,y:2});
 await waitFor('document.querySelector("a[href="+JSON.stringify("/product/'+product+'")+"]").closest("article").querySelector(".frame img").getAttribute("src")==='+JSON.stringify('/media/'+images[0]));
 await go('/product/'+product);
 await waitFor('document.querySelector(".frame img")?.complete');
 assert.equal(await evaluate('document.querySelector(".frame img").naturalWidth>0'),true);
 await evaluate('document.querySelector("button[aria-label=\'Следующая фотография\']").focus()');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
 await waitFor('document.querySelector(".frame img").getAttribute("src")==='+JSON.stringify('/media/'+images[1]));
 await evaluate('document.querySelector(".gallery .action").focus(); document.querySelector(".gallery .action").click()');
 await waitFor('document.querySelector("dialog").open');
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
 await waitFor('!document.querySelector("dialog").open && document.activeElement===document.querySelector(".gallery .action")');
 assert.equal(await evaluate('window.__flowayXss===undefined'),true);
 assert.equal(await evaluate('Array.from(document.querySelectorAll(".copy")).some(e=>e.textContent.includes("<script>window.__flowayXss=1</script>"))'),true);
 await evaluate('scrollTo(0,0)');await screenshot('product-1440');
 // The current photograph must not determine dialog lifetime or return focus.
 // Use a fresh document for each outcome and enable interception before loading it.
 async function freshProduct(tag){
   await send('Page.navigate',{url:'about:blank'});await waitFor('location.href==="about:blank"');
   await send('Network.clearBrowserCache');
   await go('/product/'+product+'?image-probe='+tag);
   await waitFor('document.querySelector(".frame img")?.naturalWidth>0');
 }
 intercept=url=>url===origin+'/media/'+images[1]?-1:0;intercepted=[];
 await send('Fetch.enable',{patterns:[{urlPattern:origin+'/media/*'}]});
 await freshProduct('slow');
 const slowHeight=await evaluate('document.querySelector(".frame").getBoundingClientRect().height');
 await evaluate('document.querySelector(".gallery button[aria-label=\'Следующая фотография\']").click()');
 await waitFor('document.querySelector(".frame img")?.getAttribute("src")==='+JSON.stringify('/media/'+images[1]));
 assert.equal(await evaluate('document.querySelector(".frame").getBoundingClientRect().height'),slowHeight);
 await waitFor('document.querySelector(".frame img")?.naturalWidth>0');
 assert.ok(intercepted.some(x=>x.status===-1),'real delayed derivative request');
 await send('Fetch.disable');intercept=null;
 for(const status of [404,503]){
   intercept=url=>url===origin+'/media/'+images[1]?status:0;intercepted=[];
   await send('Fetch.enable',{patterns:[{urlPattern:origin+'/media/*'}]});
   await freshProduct(String(status));
   const frameHeight=await evaluate('document.querySelector(".frame").getBoundingClientRect().height');
   await evaluate('document.querySelector(".gallery .action").click()');await waitFor('document.querySelector("dialog").open');
   if(status===404)await screenshot('product-modal-1440');
   await evaluate('document.querySelector("dialog button[aria-label=\'Следующее фото\']").click()');
   try{await waitFor('document.querySelector("dialog[open] .modal-frame [role=status]")')}
   catch(e){console.error('Image failure diagnostic',JSON.stringify({intercepted,errors,dom:await evaluate('({dialog:document.querySelector("dialog")?.open,frame:document.querySelector(".frame")?.innerHTML,modal:document.querySelector(".modal-frame")?.innerHTML})')}));throw e}
   assert.ok(intercepted.some(x=>x.status===status),'real intercepted derivative '+status);
   assert.equal(await evaluate('document.querySelector(".frame").getBoundingClientRect().height'),frameHeight);
   await screenshot('product-modal-'+status);
   await send('Fetch.disable');intercept=null;
   await evaluate('document.querySelector("dialog .modal-frame button").focus()');
   await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
   await waitFor('document.activeElement===document.querySelector("dialog button[aria-label=\\\'Закрыть фото\\\']")');
   await waitFor('document.querySelector("dialog img")?.naturalWidth>0 && document.querySelector("dialog img").getAttribute("src").includes("?retry=1")');
   await screenshot('final-modal-retry-focus-'+status);
   if(status===404){
     await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
   }else await evaluate('document.querySelector("dialog button[aria-label=\'Закрыть фото\']").click()');
   await waitFor('!document.querySelector("dialog").open && document.activeElement===document.querySelector(".gallery .action")');
 }
 const emptyProduct=process.env.FLOWAY_M2_EMPTY_PRODUCT;assert.ok(emptyProduct);
 await go('/product/'+emptyProduct);assert.equal(await evaluate('!document.querySelector(".gallery dialog")&&!document.querySelector(".gallery button")&&!!document.querySelector(".frame [role=status]")'),true);await screenshot('product-no-image-1440');
 const oneProduct=process.env.FLOWAY_M2_ONE_PRODUCT;assert.ok(oneProduct);await go('/product/'+oneProduct);await waitFor('document.querySelector(".frame img")?.naturalWidth>0');assert.equal(await evaluate('!document.querySelector(".gallery button[aria-label=\'Следующая фотография\']")&&!!document.querySelector(".gallery .action")'),true);await screenshot('product-one-image-1440');
 await viewport(390);await go('/product/'+product);
 await evaluate('document.querySelector(".frame").scrollIntoView({block:"center"})');
 const point=await evaluate('(()=>{const r=document.querySelector(".frame").getBoundingClientRect();return {x:r.left+r.width*.8,y:r.top+r.height*.5}})()');
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
 await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
 await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x-100,y:point.y}]});
 await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 await waitFor('document.querySelector(".frame img").getAttribute("src")==='+JSON.stringify('/media/'+images[1]));
 await evaluate('scrollTo(0,0)');await screenshot('product-390');await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 await go('/delivery-payment');assert.equal(await evaluate('window.__flowayXss===undefined'),true);assert.equal(await evaluate('document.querySelector(".copy").textContent.includes("<script>window.__flowayXss=2</script>")'),true);await screenshot('delivery-390');
 await go('/contacts');await screenshot('contacts-390');
 await go('/catalog');await evaluate('document.querySelector("#q").focus(); document.querySelector("#q").select()');
 await send('Input.insertText',{text:query});
 assert.equal(await evaluate('document.querySelector("#q").value'),query,'search field accepts input');
 const submit=await evaluate('(()=>{const b=document.querySelector("#search button");b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
 await send('Input.dispatchMouseEvent',{type:'mousePressed',x:submit.x,y:submit.y,button:'left',clickCount:1});
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:submit.x,y:submit.y,button:'left',clickCount:1});
 try{await waitFor('new URL(location.href).searchParams.get("q")==='+JSON.stringify(query)+' && document.querySelectorAll("article.card").length===2')}catch(e){console.error('Search submission diagnostic:',await evaluate('({path:location.pathname,q:new URL(location.href).searchParams.get("q"),value:document.querySelector("#q")?.value,cards:document.querySelectorAll("article.card").length,title:document.title})'));throw e}
 await send('Page.navigateToHistoryEntry',{entryId:(await send('Page.getNavigationHistory')).entries.at(-2).id});
 await waitFor('location.pathname==="/catalog" && !new URL(location.href).searchParams.has("q")');
 // Exercise the real GET form with keyboard, category state, back/forward and reload.
 const category=process.env.FLOWAY_M2_CATEGORY;assert.ok(category);
 await go('/catalog?category='+category);
 await evaluate('document.querySelector("#q").focus()');
 await send('Input.insertText',{text:query});
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});
 await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
 const state='new URL(location.href).searchParams.get("q")==='+JSON.stringify(query)+' && new URL(location.href).searchParams.get("category")==='+JSON.stringify(category)+' && document.querySelectorAll("article.card").length===2';
 await waitFor(state);
 let history=await send('Page.getNavigationHistory');
 await send('Page.navigateToHistoryEntry',{entryId:history.entries[history.currentIndex-1].id});
 await waitFor('new URL(location.href).searchParams.get("category")==='+JSON.stringify(category)+' && !new URL(location.href).searchParams.has("q")');
 history=await send('Page.getNavigationHistory');await send('Page.navigateToHistoryEntry',{entryId:history.entries[history.currentIndex+1].id});await waitFor(state);
 await send('Page.reload',{ignoreCache:true});await waitFor(state);
 // 320 CSS px is also the reflow viewport at 400% on a 1280px display.
 await viewport(320);
 for(const [path,name] of [['/','home'],['/product/'+product,'product'],['/contacts','contacts'],['/delivery-payment','delivery'],['/product/prod_MISSING','404'],['/catalog?q='+encodeURIComponent(query),'search']]){
   await go(path);
   assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth+1'),true,path+' reflow');
   assert.equal(await evaluate('Array.from(document.querySelectorAll("button,input:not([type=hidden]),a.action,nav a")).filter(e=>e.getClientRects().length).every(e=>e.getBoundingClientRect().height>=44)'),true,path+' target height');
   await screenshot('reflow-'+name+'-320');
 }
 assert.deepEqual(errors,[],'No uncaught browser runtime exception');
 console.log('PASS Chromium 320/390/768/1440, pointer reset, keyboard, dialog Escape/focus, touch swipe, search history and XSS');
}finally{ws?.close();browser.kill();await sleep(250);await rm(dir,{recursive:true,force:true}).catch(()=>{})}
