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
