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
