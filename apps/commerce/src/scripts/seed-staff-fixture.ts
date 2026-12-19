import type { ExecArgs,IUserModuleService,ICustomerModuleService,IAuthModuleService } from '@medusajs/framework/types';
import { Modules } from '@medusajs/framework/utils';
import { flowayDb,migrateFloway,rows } from '../lib/floway-db';
import { createHmac,randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
export default async function seed({container}:ExecArgs){
  assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');assert.notEqual(process.env.NODE_ENV,'production');
  const users=container.resolve<IUserModuleService>(Modules.USER),db=flowayDb(container);
  for(const [email,role] of [['staff@example.invalid','owner'],['reader@example.invalid','catalog_reader'],['recovery@example.invalid','settings_manager'],['second-owner@example.invalid','owner'],['settings-matrix@example.invalid','settings_manager'],['stale-owner@example.invalid','owner'],['auth-evidence@example.invalid','catalog_reader']]){
    const entries=await users.listUsers({email});assert.equal(entries.length,1);
    await db.raw('insert into floway_core.staff_role(actor_id,role,active) values(?,?,true) on conflict(actor_id) do update set role=excluded.role,active=true',[entries[0].id,role]);
  }
  const customers=container.resolve<ICustomerModuleService>(Modules.CUSTOMER);
  await customers.createCustomers({email:'unrelated@example.invalid',first_name:'Unrelated native fixture',has_account:true,metadata:{floway_account_id:'unrelated'}});
  // Construct the exact pre-v7 schema state in the isolated CI DB only, after
  // native users and prior roles exist. Refuse nonempty v7 tables. The genuine
  // migration implementation must recreate them, preserving native identity.
  assert.ok(process.env.FLOWAY_TEST_MAIL_DIR);
  const email='auth-evidence@example.invalid',auth=container.resolve<IAuthModuleService>(Modules.AUTH);
  const [user]=await users.listUsers({email});const [provider]=await auth.listProviderIdentities({provider:'emailpass',entity_id:email});
  assert.ok(user&&provider?.auth_identity_id);const native=await auth.retrieveAuthIdentity(provider.auth_identity_id);assert.equal(native.app_metadata?.user_id,user.id);
  const assignments=await rows(db,'select actor_id,role,active from floway_core.staff_role order by actor_id');
  await db.transaction(async trx=>{
    const [counts]=await rows<{links:number;sessions:number}>(trx,'select (select count(*)::int from floway_core.staff_magic_link) links,(select count(*)::int from floway_core.staff_session) sessions');
    assert.deepEqual(counts,{links:0,sessions:0});
    assert.equal((await rows<{n:number}>(trx,'select count(*)::int as n from floway_core.bulk_draft'))[0].n,0);
    await trx.raw('drop table floway_core.bulk_draft,floway_core.staff_magic_link,floway_core.staff_session; delete from floway_core.schema_version where version in (7,8)');
    const installed=await rows<{version:number}>(trx,'select version from floway_core.schema_version order by version');assert.deepEqual(installed.map(x=>x.version),[1,2,3,4,5,6]);
  });
  // Correctly signed legacy native-provider JWT using the pre-upgrade existing
  // identity; not a claim that the superseded HTTP endpoint is still available.
  const now=Math.floor(Date.now()/1000),encode=(v:unknown)=>Buffer.from(JSON.stringify(v)).toString('base64url');
  const message=encode({alg:'HS256',typ:'JWT'})+'.'+encode({actor_id:user.id,actor_type:'user',auth_identity_id:native.id,auth_provider:'emailpass',app_metadata:{user_id:user.id},iat:now,exp:now+3600,jti:randomUUID()});
  const legacy=message+'.'+createHmac('sha256',process.env.JWT_SECRET!).update(message).digest('base64url');
  await migrateFloway(db);await migrateFloway(db);
  assert.deepEqual(await rows(db,'select actor_id,role,active from floway_core.staff_role order by actor_id'),assignments);
  assert.equal((await auth.retrieveAuthIdentity(native.id)).app_metadata?.user_id,user.id);
  assert.deepEqual((await rows<{version:number}>(db,'select version from floway_core.schema_version order by version')).map(x=>x.version),[1,2,3,4,5,6,7,8]);
  await writeFile(join(process.env.FLOWAY_TEST_MAIL_DIR,'legacy-staff-fixture.json'),JSON.stringify({email,legacy,identity:native.id,actor:user.id}),{mode:0o600,flag:'wx'});
  console.log('PASS actual Floway schema v6 to v7 upgrade preserving existing seeded native staff and roles; legacy signed bearer prepared');
  console.log('PASS synthetic staff role seed and unrelated native customer fixture');
}

