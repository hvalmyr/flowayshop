import type { ExecArgs, ILockingModule } from '@medusajs/framework/types';
import { Modules } from '@medusajs/framework/utils';
import { writeFile, unlink, access } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

export default async function probe({container}: ExecArgs) {
  assert.equal(process.env.CI,'true');
  assert.equal(process.env.PAYMENT_MODE,'disabled');
  const dir=process.env.FLOWAY_LOCK_PROBE_DIR;
  const worker=process.env.FLOWAY_LOCK_PROBE_WORKER;
  assert.ok(dir && (worker==='a' || worker==='b'));
  const other=worker==='a'?'b':'a';
  const lock=container.resolve<ILockingModule>(Modules.LOCKING);
  const key='floway-ci:'+dir;
  await writeFile(join(dir,'ready-'+worker),'ready',{flag:'wx'});
  let ready=false;
  for(let i=0;i<200;i++){
    try { await access(join(dir,'ready-'+other)); ready=true; break; } catch { await sleep(100); }
  }
  assert.ok(ready,'Other independent Medusa worker must be ready');
  await lock.execute(key, async signal=>{
    const exclusive=join(dir,'critical');
    // Shared local filesystem is a witness, not the locking mechanism.
    // Two memory-only locks would both enter this critical section and fail.
    await writeFile(exclusive,worker,{flag:'wx'});
    try {
      await sleep(1500);
      assert.ok(!signal?.aborted);
      await writeFile(join(dir,'done-'+worker),'ok',{flag:'wx'});
    } finally { await unlink(exclusive); }
  },{timeout:15,expire:30});
  await assert.rejects(lock.execute(key+':failure:'+worker,async()=>{throw new Error('fixture failure');},{timeout:5,expire:30}));
  assert.equal(await lock.execute(key+':failure:'+worker,async()=>42,{timeout:5,expire:30}),42);
  console.log('PASS Redis mutual exclusion and release after failure: '+worker);
}
