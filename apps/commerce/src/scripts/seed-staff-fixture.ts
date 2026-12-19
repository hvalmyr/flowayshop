import type { ExecArgs,IUserModuleService,ICustomerModuleService } from '@medusajs/framework/types';
import { Modules } from '@medusajs/framework/utils';
import { flowayDb } from '../lib/floway-db';
import assert from 'node:assert/strict';
export default async function seed({container}:ExecArgs){
  assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');assert.notEqual(process.env.NODE_ENV,'production');
  const users=container.resolve<IUserModuleService>(Modules.USER),db=flowayDb(container);
  for(const [email,role] of [['staff@example.invalid','owner'],['reader@example.invalid','catalog_reader'],['recovery@example.invalid','settings_manager'],['second-owner@example.invalid','owner'],['settings-matrix@example.invalid','settings_manager'],['stale-owner@example.invalid','owner']]){
    const entries=await users.listUsers({email});assert.equal(entries.length,1);
    await db.raw('insert into floway_core.staff_role(actor_id,role,active) values(?,?,true) on conflict(actor_id) do update set role=excluded.role,active=true',[entries[0].id,role]);
  }
  const customers=container.resolve<ICustomerModuleService>(Modules.CUSTOMER);
  await customers.createCustomers({email:'unrelated@example.invalid',first_name:'Unrelated native fixture',has_account:true,metadata:{floway_account_id:'unrelated'}});
  console.log('PASS synthetic staff role seed and unrelated native customer fixture');
}
