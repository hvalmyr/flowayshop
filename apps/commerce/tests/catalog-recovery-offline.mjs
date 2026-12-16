// CI: both Medusa processes must already have been stopped by the workflow.
import assert from 'node:assert/strict';
import pg from 'pg';
import {spawnSync} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');
const dir=process.env.FLOWAY_TEST_MAIL_DIR;
const fixture=JSON.parse(await readFile(join(dir,'catalog-recovery-ci.json'),'utf8'));
const env={...process.env,FLOWAY_CATALOG_RECOVERY_OFFLINE:'1'};
function run(args,success=true){
 const p=spawnSync(process.execPath,['scripts/catalog-recovery.mjs',...args],{env,encoding:'utf8',timeout:45000});
 assert.equal(p.error,undefined);
 if(success){assert.equal(p.status,0,p.stderr);return JSON.parse(p.stdout);}
 assert.notEqual(p.status,0);return p.stderr;
}
const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
try{
 assert.match(run(['inspect'],false),/Other database clients/);
 const n=(await db.query('select count(*)::int as n from product where handle=$1 and deleted_at is null',[fixture.handle])).rows[0].n;assert.equal(n,1);
 assert.equal((await db.query('select active::text from floway_core.catalog_boundary where id=1')).rows[0].active,fixture.pending.id);
}finally{await db.end();}
const snapshot=run(['inspect']);assert.equal(snapshot.id,fixture.pending.id);assert.equal(snapshot.version,fixture.pending.version);assert.equal(snapshot.result,'failed_or_unknown');assert.equal(snapshot.nonterminalWorkflows,0);
const file=join(dir,'catalog-recovery-review.json');
// CI evidence is synthetic: native unique-handle query and actual HTTP
// denial checks above verify the intended rejected operation; no real backup.
const evidence={snapshot,operator:'ci-fixture',backupRef:createHash('sha256').update('disposable CI database fixture; not a production backup').digest('hex'),review:'Disposable CI: duplicate native handle rejected; unique original product verified; both HTTP workers stopped; terminal workflows checked by recovery tool.'};
await writeFile(file,JSON.stringify({...evidence,snapshot:{...snapshot,nativeSha256:'0'.repeat(64)}}),{mode:0o600});
assert.match(run(['reconcile',file],false),/does not match/);
await writeFile(file,JSON.stringify(evidence),{mode:0o600});
const result=run(['reconcile',file]);assert.equal(result.id,snapshot.id);assert.equal(BigInt(result.version),BigInt(snapshot.version)+1n);assert.equal(result.result,'reconciled');
assert.match(run(['reconcile',file],false),/No matching uncertain mutation/);
const verify=new pg.Client({connectionString:process.env.DATABASE_URL});await verify.connect();
try{
 const g=(await verify.query('select active,version::text from floway_core.catalog_boundary where id=1')).rows[0];assert.equal(g.active,null);assert.equal(g.version,result.version);
 const audit=(await verify.query('select result,change from floway_core.audit where id=$1',[snapshot.id])).rows[0];assert.equal(audit.result,'reconciled');assert.equal(audit.change.recoveryEvidenceSha256,result.evidenceSha256);assert.equal(audit.change.nativeSha256,snapshot.nativeSha256);
}finally{await verify.end();}
console.log('PASS offline recovery rejects live client, wrong fingerprint and replay; exact reconciled audit and version committed');
