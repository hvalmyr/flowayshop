// Deliberate legacy/incomplete data for read-side regressions only. Not an HTTP
// endpoint, not a production import path, no authorization exemption in middleware.
import type {ExecArgs} from '@medusajs/framework/types';
import {createProductsWorkflow} from '@medusajs/medusa/core-flows';
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join,basename} from 'node:path';
import {flowayDb} from '../lib/floway-db';
import {beginNativeMutation,finishNativeMutation} from '../lib/catalog-boundary';
export default async function seed({container}:ExecArgs){
  assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');assert.equal(process.env.NODE_ENV,'development');
  const database=new URL(process.env.DATABASE_URL??'');
  assert.equal(database.hostname,'127.0.0.1');assert.equal(database.pathname,'/floway');assert.equal(database.username,'floway');
  const dir=process.env.FLOWAY_TEST_MAIL_DIR,file=process.env.FLOWAY_CI_LEGACY_FILE;
  assert.ok(dir&&file&&/^[a-f0-9-]{36}\.legacy-catalog\.json$/.test(basename(file))&&join(dir,basename(file))===file);
  const body=JSON.parse(await readFile(file,'utf8'));
  assert.equal(body.status,'published');
  assert.match(body.handle,/^[a-f0-9-]{36}-(published|never-visible|m2-multi|m2-region-prices|m2-no-price)$/);
  assert.ok(typeof body.title==='string'&&body.title.length<300);
  assert.equal(body.metadata?.floway_catalog_v1,undefined);
  const db=flowayDb(container),operation=await beginNativeMutation(db,'ci-legacy-fixture','fixture.legacy.create','products',[],true);
  assert.ok(operation);
  // A failure is uncertain, just as a native HTTP mutation would be.
  try{
    const {result}=await createProductsWorkflow(container).run({input:{products:[body]}});
    assert.ok(result[0]?.id);
    await finishNativeMutation(db,operation,200,result[0].id);
    await writeFile(file+'.result',JSON.stringify({id:result[0].id}),{mode:0o600,flag:'wx'});
  }catch(error){throw error;}
}
