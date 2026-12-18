import type { ExecArgs,IUserModuleService,ICustomerModuleService,IAuthModuleService } from '@medusajs/framework/types';
import { Modules } from '@medusajs/framework/utils';
import { flowayDb } from '../lib/floway-db';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
export default async function seed({container}:ExecArgs){
  assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');assert.notEqual(process.env.NODE_ENV,'production');
  const users=container.resolve<IUserModuleService>(Modules.USER),db=flowayDb(container);
  for(const [email,role] of [['staff@example.invalid','owner'],['reader@example.invalid','catalog_reader'],['recovery@example.invalid','settings_manager'],['second-owner@example.invalid','owner'],['settings-matrix@example.invalid','settings_manager'],['stale-owner@example.invalid','owner']]){
    const entries=await users.listUsers({email});assert.equal(entries.length,1);
    await db.raw('insert into floway_core.staff_role(actor_id,role,active) values(?,?,true) on conflict(actor_id) do update set role=excluded.role,active=true',[entries[0].id,role]);
  }
  const auth=container.resolve<IAuthModuleService>(Modules.AUTH);
  const expired=await auth.createPasswordResetToken({provider:'emailpass',entity_id:'recovery@example.invalid',ttl_seconds:1});
  await sleep(1200);
  await assert.rejects(auth.consumePasswordResetToken({provider:'emailpass',entity_id:'recovery@example.invalid',jti:expired.jti}));
  console.log('PASS expired native staff reset token rejected');
  const customers=container.resolve<ICustomerModuleService>(Modules.CUSTOMER);
  await customers.createCustomers({email:'unrelated@example.invalid',first_name:'Unrelated native fixture',has_account:true,metadata:{floway_account_id:'unrelated'}});
  console.log('PASS synthetic staff role seed and unrelated native customer fixture');
}
