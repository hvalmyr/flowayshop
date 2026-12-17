// Real browser page zoom (Chrome tabs API), not pinch zoom, DPR emulation or resized viewport.
// The unpacked extension exists only in this ephemeral CI profile.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';

export async function checkFinalBrowser({origin,cat,setOutage}){
 assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
 const chrome=['chromium','chromium-browser','google-chrome'].find(name=>spawnSync('which',[name],{stdio:'ignore'}).status===0);
 assert.ok(chrome);const profile=await mkdtemp(join(tmpdir(),'floway-native-zoom-')),ext=join(profile,'ext');
 await mkdir(ext);
 await writeFile(join(ext,'manifest.json'),JSON.stringify({manifest_version:3,name:'Floway CI native zoom',version:'1.0',permissions:['tabs'],background:{service_worker:'worker.js'}}));
 await writeFile(join(ext,'worker.js'),"chrome.tabs.onUpdated.addListener(async(id,change)=>{if(!change.url)return;const u=new URL(change.url);if(u.origin!=="+JSON.stringify(origin)+")return;const z=Number(u.searchParams.get('ci-zoom'));if([1,2,4].includes(z)){await chrome.tabs.setZoom(id,z)}});");
 const browser=spawn(chrome,['--headless=new','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=0','--user-data-dir='+profile,'--window-size=1280,900','--disable-features=DisableLoadExtensionCommandLineSwitch','--disable-extensions-except='+ext,'--load-extension='+ext,'about:blank'],{stdio:'ignore'});
 let ws;const errors=[],statuses=[];
 try{
  let port;for(let i=0;i<300;i++){try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port)break}catch{}await sleep(100)}assert.ok(port,'Native zoom browser startup');
  const tab=(await (await fetch('http://127.0.0.1:'+port+'/json/list')).json()).find(x=>x.type==='page');assert.ok(tab);
  ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true})});
  let seq=0;const pending=new Map();
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result)}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);else if(m.method==='Network.responseReceived'&&m.params.type==='Document')statuses.push({url:m.params.response.url,status:m.params.response.status})});
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))});
  const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value};
  async function waitFor(expression){for(let i=0;i<100;i++){try{if(await evaluate(expression))return}catch{}await sleep(100)}throw Error('Native zoom condition: '+expression)}
  await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
  async function go(path,status=200){const url=origin+path;statuses.length=0;await send('Page.navigate',{url});await waitFor('location.href==='+JSON.stringify(url)+' && document.readyState==="complete"');await sleep(350);assert.ok(statuses.some(r=>r.url===url&&r.status===status),JSON.stringify(statuses))}
  const metrics=()=>evaluate('({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,scale:visualViewport.scale,outer:outerWidth})');
  async function screenshot(name){const r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(join(process.env.FLOWAY_VISUAL_DIR,name+'.png'),Buffer.from(r.data,'base64'))}
  async function reflow(){assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth+1 && Array.from(document.querySelectorAll("main button,main input:not([type=hidden]),main a,header a,footer a")).filter(e=>e.getClientRects().length).every(e=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+1})'),true,'native zoom reflow and horizontal control clipping')}
  async function key(key,code,vk,text){await send('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:vk,...(text?{text}:{})});await send('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:vk})}
  const base='/catalog?category='+cat;
  await go(base+'&ci-zoom=1');const baseline=await metrics();
  assert.ok(baseline.width>=1200&&baseline.width<=1300);assert.equal(baseline.scale,1);
  await screenshot('final-catalog-page-1');await evaluate('document.querySelector(".pages").scrollIntoView({block:"center"})');await screenshot('final-pagination-controls-first');
  await go(base+'&page=2');await screenshot('final-catalog-page-2');await evaluate('document.querySelector(".pages").scrollIntoView({block:"center"})');await screenshot('final-pagination-controls-middle');
  await go(base+'&page=5');await screenshot('final-catalog-last-page');await evaluate('document.querySelector(".pages").scrollIntoView({block:"center"})');await screenshot('final-pagination-controls-last');
  await go(base+'&page=6',404);await screenshot('final-catalog-beyond-last-404');
  for(const z of [2,4]){
   await go(base+'&ci-zoom='+z);
   await waitFor('Math.abs(devicePixelRatio/'+baseline.dpr+'-'+z+')<0.05 && innerWidth<='+Math.ceil(baseline.width/z+2));
   const actual=await metrics();assert.equal(actual.scale,1);assert.equal(actual.outer,baseline.outer);
   assert.ok(Math.abs(actual.width*z-baseline.width)<=z*3,JSON.stringify({baseline,actual}));
   await reflow();await screenshot('final-catalog-zoom-'+(z*100));await evaluate('document.querySelector("main h1").scrollIntoView({block:"start"})');await screenshot('final-catalog-content-zoom-'+(z*100));
   console.log('PASS native browser tab zoom',JSON.stringify({factor:z,baseline,actual,mechanism:'chrome.tabs.setZoom'}));
  }
  setOutage(true);
  await go(base+'&ci-zoom=4&failure=1',503);await waitFor('document.querySelector("main button")?.textContent.includes("Повторить запрос")');
  await reflow();await screenshot('final-http-503-zoom-400');await evaluate('document.querySelector("main h1").scrollIntoView({block:"start"})');await screenshot('final-http-503-heading-zoom-400');
  // Traverse actual tab order from the document; do not programmatically focus retry.
  const order=[];for(let i=0;i<20;i++){await key('Tab','Tab',9);order.push(await evaluate('document.activeElement.textContent.trim()'));if(await evaluate('document.activeElement===document.querySelector("main button")'))break}
  assert.ok(order.includes('Контакты')&&order.at(-1)==='Повторить запрос',JSON.stringify(order));console.log('PASS HTTP 503 keyboard tab order',JSON.stringify(order));
  assert.ok(await evaluate('document.activeElement===document.querySelector("main button") && document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineStyle!=="none"'));
  await screenshot('final-http-503-retry-focus');
  setOutage(false);statuses.length=0;
  await key('Enter','Enter',13,'\r');await waitFor('document.querySelectorAll("article.card").length===24 && document.readyState==="complete"');
  assert.ok(statuses.some(r=>r.status===200));await reflow();await screenshot('final-http-503-recovered-zoom-400');
  assert.deepEqual(errors,[]);console.log('PASS actual built HTTP 503 keyboard retry and 200 recovery, native zoom 200/400, paging visuals and no browser exceptions');
 }finally{setOutage(false);ws?.close();browser.kill();await sleep(250);await rm(profile,{recursive:true,force:true}).catch(()=>{})}
}
