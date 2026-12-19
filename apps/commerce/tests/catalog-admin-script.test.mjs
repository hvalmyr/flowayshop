import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {ADMIN_JS} from '../src/lib/catalog-admin-script.ts';
import {ADMIN_HTML,ADMIN_CSS} from '../src/lib/catalog-admin-page.ts';
test('admin shell and script are static and parseable',()=>{
  assert.doesNotThrow(()=>new Script(ADMIN_JS));
  assert.match(ADMIN_HTML,/lang="ru"/);
  assert.match(ADMIN_HTML,/src="\/floway\/catalog-admin\/script"/);
  assert.match(ADMIN_CSS,/:focus-visible/);
  assert.match(ADMIN_CSS,/outline:none/);
  assert.match(ADMIN_JS,/crypto\.subtle\.encrypt/);
  assert.match(ADMIN_JS,/sessionStorage\.setItem\(storageName\(\),JSON\.stringify\(\{iv:encode\(iv\),ciphertext:encode\(ciphertext\)\}\)\)/);
  assert.doesNotMatch(ADMIN_JS,/sessionStorage\.setItem[^;]*(token|password|recoveryKey)/);
  assert.doesNotMatch(ADMIN_JS,/localStorage|innerHTML|document\.write/);
});

test('encrypted tab outbox restores only the authenticated actor and retains unknown 4xx',async()=>{
  const {createContext,runInContext}=await import('node:vm');
  const storage=new Map(),sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const context=createContext({crypto:globalThis.crypto,TextEncoder,TextDecoder,Uint8Array,btoa,atob,sessionStorage,document:{getElementById:()=>({})}});
  runInContext(ADMIN_JS.replace(/loginView\(\);\s*$/,''),context);
  const run=s=>runInContext(s,context);
  run("drawReplay=()=>{};role='owner';actor='actor-a';");
  const keyA=Buffer.alloc(32,1).toString('base64'),keyB=Buffer.alloc(32,2).toString('base64');
  await run(`loadPending({actor:'actor-a',recoveryKey:${JSON.stringify(keyA)}})`);
  await run("savePending({actor:'actor-a',path:'/admin/products',body:{title:'Private fixture'},version:'4',key:'12345678-1234-4234-8234-123456789abc'})");
  const ciphertext=storage.get('floway.catalog.outbox.v1:actor-a');assert.ok(ciphertext);assert.deepEqual(Object.keys(JSON.parse(ciphertext)).sort(),['ciphertext','iv']);assert.ok(!ciphertext.includes('Private fixture')&&!ciphertext.includes(keyA));
  await run("pendingRequest=null;recoveryKey=null;actor='';");
  await run(`loadPending({actor:'actor-b',recoveryKey:${JSON.stringify(keyB)}})`);assert.equal(run('pendingRequest'),null);
  storage.set('floway.catalog.outbox.v1:actor-b',ciphertext);
  await assert.rejects(run(`loadPending({actor:'actor-b',recoveryKey:${JSON.stringify(keyB)}})`),/недоступна/);
  await run(`loadPending({actor:'actor-a',recoveryKey:${JSON.stringify(keyA)}})`);assert.equal(run('pendingRequest.body.title'),'Private fixture');
  run("api=async()=>{throw new HttpError(400,{message:'native workflow outcome unknown'})};inspect=async()=>({result:'failed_or_unknown'})");
  await assert.rejects(run('sendMutation(pendingRequest)'),/native workflow outcome unknown/);assert.equal(run('pendingRequest.key'),'12345678-1234-4234-8234-123456789abc');assert.equal(storage.get('floway.catalog.outbox.v1:actor-a'),ciphertext);
});

test('hash conflict never inspects an unrelated success; terminal receipt preserves proposal; previous actor key rewrap', async()=>{
 const {createContext,runInContext}=await import('node:vm');
 const {catalogRecoveryKeys}=await import('../src/lib/catalog-recovery-keys.ts');
 const storage=new Map(),sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const ctx=createContext({crypto:globalThis.crypto,TextEncoder,TextDecoder,Uint8Array,btoa,atob,sessionStorage,document:{getElementById:()=>({})}});
 runInContext(ADMIN_JS.replace(/loginView\(\);\s*$/,''),ctx);
 const run=s=>runInContext(s,ctx);
 run("drawReplay=()=>{};role='owner';");
 const old='old-fixture-'.repeat(4),fresh='new-fixture-'.repeat(4),actor='actor-test';
 const oldKeys=catalogRecoveryKeys(actor,{COOKIE_SECRET:old});
 const newKeys=catalogRecoveryKeys(actor,{COOKIE_SECRET:old,FLOWAY_CATALOG_RECOVERY_SECRET:fresh,FLOWAY_CATALOG_RECOVERY_PREVIOUS_SECRETS:JSON.stringify([old])});
 assert.equal(newKeys[1],oldKeys[0]);assert.notEqual(newKeys[0],oldKeys[0]);
 assert.notEqual(catalogRecoveryKeys('actor-other',{COOKIE_SECRET:old})[0],oldKeys[0]);
 assert.equal(catalogRecoveryKeys(actor,{COOKIE_SECRET:old,FLOWAY_CATALOG_RECOVERY_PREVIOUS_SECRETS:'["bad"]'}),null);
 await run(`loadPending({actor:'actor-test',recoveryKey:${JSON.stringify(oldKeys[0])}})`);
 await run("savePending({actor:'actor-test',path:'/admin/products',body:{title:'Private B'},version:'4',key:'12345678-1234-4234-8234-123456789abc',draft:{view:'product-detail',id:null,fields:{'product-title':'Private B'},gallery:null}})");
 const storageKey='floway.catalog.outbox.v1:'+actor,oldEnvelope=storage.get(storageKey);
 // Explicit known conflict cannot be reconciled by an unrelated success.
 run("api=async()=>{throw new HttpError(409,{code:'request_key_conflict'})};inspect=async()=>{throw Error('must not inspect after explicit conflict')}");
 await assert.rejects(run('sendMutation(pendingRequest)'),e=>e.status===409&&e.data.code==='request_key_conflict');
 assert.equal(storage.get(storageKey),oldEnvelope);
 // Without previous key: fail closed and retain bytes. Operator provides the
 // previous secret through server configuration and same actor MFA relogin.
 await assert.rejects(run(`loadPending({actor:'actor-test',recoveryKey:${JSON.stringify(newKeys[0])}})`),/недоступна/);
 assert.equal(storage.get(storageKey),oldEnvelope);
 await run(`loadPending({actor:'actor-test',recoveryKey:${JSON.stringify(newKeys[0])},previousRecoveryKeys:${JSON.stringify(newKeys.slice(1))}})`);
 assert.notEqual(storage.get(storageKey),oldEnvelope);
 assert.equal(run('pendingRequest.body.title'),'Private B');
 for(const result of ['reconciled','rolled_back','not_applied']){
   const p={actor,path:'/admin/products',body:{title:'Private B'},version:'4',key:'12345678-1234-4234-8234-123456789abc',draft:{view:'product-detail',id:null,fields:{'product-title':'Private B'},gallery:null}};
   await run(`savePending(${JSON.stringify(p)})`);
   await run(`settle(pendingRequest,{result:${JSON.stringify(result)}})`);
   assert.equal(run('pendingRequest'),null);assert.equal(run("recoveredDraft.fields['product-title']"),'Private B');
   run('recoveredDraft=null;recoveryKey=null');
   await run(`loadPending({actor:'actor-test',recoveryKey:${JSON.stringify(newKeys[0])}})`);
   assert.equal(run("recoveredDraft.fields['product-title']"),'Private B');
   assert.ok(!storage.get(storageKey).includes('Private B'));
 }
});

test('category create and edit use the shared durable form handler for all subsequent changes',async()=>{
 const {createContext,runInContext}=await import('node:vm');
 // Both actual editor builders must use the shared handler; do not merely
 // assert the helper's behavior while leaving the category listener disconnected.
 const category=ADMIN_JS.slice(ADMIN_JS.indexOf('async function categoryView('));
 assert.match(category,/f\.addEventListener\('input',formChanged\);f\.addEventListener\('change',formChanged\)/);
 const storage=new Map(),sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const ctx=createContext({crypto:globalThis.crypto,TextEncoder,TextDecoder,Uint8Array,btoa,atob,sessionStorage,document:{getElementById:()=>({})}});
 runInContext(ADMIN_JS.replace(/loginView\(\);\s*$/,''),ctx);
 const run=s=>runInContext(s,ctx);
 const key=Buffer.alloc(32,3).toString('base64'),session={actor:'category-actor',recoveryKey:key};
 run("drawReplay=()=>{};role='owner';");
 await run('loadPending('+JSON.stringify(session)+')');
 for(const id of [null,'pcat_fixture']){
   const fields={'category-name':'Submitted A','category-parent':'pcat_parent_a','category-rank':'1','category-active':true};
   const latest={'category-name':'Edited B','category-parent':'pcat_parent_b','category-rank':'0','category-active':false};
   const d={view:'category-detail',id,fields,gallery:null,sourceKey:'source-key',phase:'applied'};
   run('view="category-detail";currentId='+JSON.stringify(id)+';formBaseline={};appliedDraft=true;');
   await run('saveState(null,'+JSON.stringify(d)+',false)');
   const before=storage.get('floway.catalog.outbox.v1:category-actor');
   run('values=()=>('+JSON.stringify({...fields,'category-name':'Intermediate'})+');formChanged();');
   run('values=()=>('+JSON.stringify(latest)+');formChanged();');
   await run('flushDraft()');
   assert.notEqual(storage.get('floway.catalog.outbox.v1:category-actor'),before);
   run("recoveryKey=null;recoveredDraft=null;appliedDraft=false;");
   await run('loadPending('+JSON.stringify(session)+')');
   assert.deepEqual(JSON.parse(run('JSON.stringify(recoveredDraft.fields)')),latest);
   assert.equal(run('recoveredDraft.id'),id);assert.equal(run('pendingRequest'),null);
 }
});

test('Swiss Winter list formats exact RUB, distinguishes effective visibility and confirms native mutation',async()=>{
 const {createContext,runInContext}=await import('node:vm');
 const ctx=createContext({document:{getElementById:()=>({})}});
 runInContext(ADMIN_JS.replace(/loginView\(\);\s*$/,''),ctx);
 const run=s=>runInContext(s,ctx);
 const item={id:'prod_fixture',title:'Товар',status:'published',metadata:{floway_visible:true},categories:[{id:'pcat_child'}],variants:[{prices:[{currency_code:'rub',amount:4200.5}]}]};
 run('globalThis.fixture='+JSON.stringify(item));
 assert.equal(run('listPrice(fixture)'),'4\u00a0200,50\u00a0₽');
 assert.equal(run("listPrice({...fixture,variants:[{prices:[{currency_code:'usd',amount:4200.5}]}]})"),'—');
 assert.equal(run("listPrice({...fixture,variants:[{prices:[{currency_code:'rub',amount:1.123}]}]})"),'—');
 assert.equal(run("listPrice({...fixture,variants:[{prices:[{currency_code:'rub',amount:1,price_list_id:'conditional'}]}]})"),'—');
 const categories=[{id:'pcat_parent',is_active:false,is_internal:false,parent_category_id:null},{id:'pcat_child',is_active:true,is_internal:false,parent_category_id:'pcat_parent'}];
 run('globalThis.cats='+JSON.stringify(categories));
 assert.equal(run('availabilityLabel(fixture,cats)'),'Включён · скрыт категорией');
 assert.equal(run('cats[0].is_active=true;availabilityLabel(fixture,cats)'),'Включён');
 assert.equal(run("availabilityLabel({...fixture,status:'draft'},cats)"),'Черновик');
 run("role='owner';globalThis.calls=[];globalThis.confirm=()=>false;mutate=async(...args)=>calls.push(args);productsView=async()=>{};say=()=>{}");
 await run("setListVisibility(fixture,'',0)");assert.equal(run('calls.length'),0);
 run('globalThis.confirm=()=>true');await run("setListVisibility(fixture,'',0)");
 assert.deepEqual(JSON.parse(run('JSON.stringify(calls)')),[['/admin/products/prod_fixture',{metadata:{floway_visible:false}}]]);
 run('calls=[]');await run("setListVisibility({...fixture,status:'draft',metadata:{}},'',0)");
 assert.deepEqual(JSON.parse(run('JSON.stringify(calls)')),[['/admin/products/prod_fixture',{status:'published',metadata:{floway_visible:true}}]]);
 run("role='catalog_reader';calls=[]");await assert.rejects(run("setListVisibility(fixture,'',0)"),/Только чтение/);assert.equal(run('calls.length'),0);
 assert.match(ADMIN_CSS,/#2A3125/);assert.match(ADMIN_CSS,/#E2C6D6/);assert.match(ADMIN_HTML,/id="sidebar"/);
});

test('staff login is email-only, fragment is removed before explicit exchange',()=>{
  assert.match(ADMIN_JS,/\/floway\/staff-auth\/request/);
  assert.match(ADMIN_JS,/\/floway\/staff-auth\/consume/);
  assert.match(ADMIN_JS,/history\.replaceState/);
  assert.match(ADMIN_JS,/magic-confirm/);
  assert.doesNotMatch(ADMIN_JS,/\/auth\/mfa|\/auth\/user\/emailpass|current-password/);
});


test('hash cleanup always precedes deferred confirmation, including busy and authenticated states',async()=>{
 const {createContext,runInContext}=await import('node:vm');
 const raw='a'.repeat(43),location={hash:'',pathname:'/floway/catalog-admin',search:''},events=[];
 const ctx=createContext({document:{getElementById:()=>({})},location,history:{replaceState(){events.push('clean');location.hash=''}}});
 runInContext(ADMIN_JS,ctx);const run=s=>runInContext(s,ctx);
 run('globalThis.seen=[];presentPendingMagic=()=>{seen.push({busy,role,clean:location.hash==="",pending:!!pendingMagic.raw})}');
 for(const [busy,role] of [[false,''],[true,''],[false,'owner'],[true,'owner']]){
   location.hash='#staff-link='+raw;run('busy='+busy+';role='+JSON.stringify(role));assert.equal(run('handleMagicFragment()'),true);assert.equal(location.hash,'');
 }
 assert.deepEqual(events,['clean','clean','clean','clean']);assert.deepEqual(JSON.parse(run('JSON.stringify(seen)')),[{busy:false,role:'',clean:true,pending:true},{busy:true,role:'',clean:true,pending:true},{busy:false,role:'owner',clean:true,pending:true},{busy:true,role:'owner',clean:true,pending:true}]);
 assert.ok(ADMIN_JS.includes("window.addEventListener('hashchange',handleMagicFragment)"));
});
