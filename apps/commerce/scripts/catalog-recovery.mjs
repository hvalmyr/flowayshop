// Offline M1 operator tool, never an HTTP endpoint. No native writes.
import pg from 'pg';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const digest=value=>createHash('sha256').update(value).digest('hex');
const ident=v=>'"'+v.replaceAll('"','""')+'"';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha=/^[a-f0-9]{64}$/;
if(process.env.PAYMENT_MODE!=='disabled'||process.env.NODE_ENV==='production'||process.env.FLOWAY_CATALOG_RECOVERY_OFFLINE!=='1'||!process.env.DATABASE_URL)throw Error('Explicit isolated offline M1 environment required');
const [command,file]=process.argv.slice(2);
if(!['inspect','reconcile'].includes(command)||(command==='reconcile')!==!!file)throw Error('Usage: catalog-recovery.mjs inspect | reconcile REVIEW.json');
const db=new pg.Client({connectionString:process.env.DATABASE_URL});
async function alone(){
 const r=await db.query("select count(*)::int as n from pg_stat_activity where datname=current_database() and backend_type='client backend' and pid<>pg_backend_pid()");
 if(r.rows[0].n!==0)throw Error('Other database clients present; stop and isolate all workers');
}
await db.connect();
try{
 await db.query('begin');
 await db.query("set local lock_timeout='3s'");
 await alone();
 const gate=(await db.query("select b.active::text as id,b.version::text,a.result,a.action,a.entity from floway_core.catalog_boundary b join floway_core.audit a on a.id=b.active where b.id=1 for update of b,a")).rows[0];
 if(!gate||!uuid.test(gate.id)||!['pending','failed_or_unknown'].includes(gate.result))throw Error('No matching uncertain mutation');
 // Lock native tables against writes while obtaining a deterministic fingerprint.
 // M1 is an isolated small database; this deliberately fingerprints all public
 // base tables, not merely one product. No raw row content is printed.
 const names=(await db.query("select tablename from pg_tables where schemaname='public' order by tablename")).rows.map(r=>r.tablename);
 if(!names.includes('workflow_execution')||!names.includes('product'))throw Error('Expected native schema missing');
 for(const name of names)await db.query('lock table public.'+ident(name)+' in share mode');
 const open=(await db.query("select count(*)::int as n from public.workflow_execution where deleted_at is null and state not in ('done','failed','reverted')")).rows[0].n;
 if(open!==0)throw Error('Nonterminal native workflows remain; reconcile them first');
 const hash=createHash('sha256');
 for(const name of names){
   const q=await db.query("select encode(sha256(convert_to(coalesce(string_agg(to_jsonb(t)::text,E'\\n' order by to_jsonb(t)::text collate \"C\"),''),'UTF8')),'hex') as digest from public."+ident(name)+" t");
   hash.update(JSON.stringify([name,q.rows[0].digest]));
 }
 const snapshot={...gate,nativeSha256:hash.digest('hex'),nonterminalWorkflows:open};
 await alone();
 if(command==='inspect'){
   await db.query('rollback');console.log(JSON.stringify(snapshot)); 
 }else{
   const evidence=JSON.parse(await readFile(file,'utf8'));
   // Human review is required; digest binds the reviewed native state to the
   // exact active operation and version. This is not automatic rollback proof.
   if(!evidence||Object.keys(evidence).sort().join(',')!=='backupRef,operator,review,snapshot'||JSON.stringify(evidence.snapshot)!==JSON.stringify(snapshot)||
      typeof evidence.operator!=='string'||!/^[A-Za-z0-9_.-]{1,80}$/.test(evidence.operator)||
      typeof evidence.backupRef!=='string'||!sha.test(evidence.backupRef)||
      typeof evidence.review!=='string'||evidence.review.trim().length<40||evidence.review.length>10000)throw Error('Reviewed evidence does not match exact operation and native snapshot');
   const evidenceSha256=digest(JSON.stringify(evidence));
   const changed=await db.query("update floway_core.audit set result='reconciled',change=change||jsonb_build_object('recoveryEvidenceSha256',$1::text,'nativeSha256',$2::text,'backupSha256',$3::text,'operator',$4::text) where id=$5 and result=$6 returning id",[evidenceSha256,snapshot.nativeSha256,evidence.backupRef,evidence.operator,snapshot.id,snapshot.result]);
   if(changed.rowCount!==1)throw Error('Audit transition mismatch');
   const released=await db.query('update floway_core.catalog_boundary set active=null,version=version+1 where id=1 and active=$1 and version=$2::bigint returning version::text',[snapshot.id,snapshot.version]);
   if(released.rowCount!==1)throw Error('Gate transition mismatch');
   await alone();
   await db.query('commit');
   console.log(JSON.stringify({id:snapshot.id,version:released.rows[0].version,evidenceSha256,result:'reconciled'}));
 }
}catch(error){await db.query('rollback').catch(()=>{});throw error;}
finally{await db.end();}
