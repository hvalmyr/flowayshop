import type { ExecArgs,IUserModuleService } from '@medusajs/framework/types';
import { Modules } from '@medusajs/framework/utils';
import { flowayDb } from '../lib/floway-db';
import assert from 'node:assert/strict';
export default async function seed({container}:ExecArgs){
  assert.equal(process.env.CI,'true');assert.equal(process.env.PAYMENT_MODE,'disabled');assert.notEqual(process.env.NODE_ENV,'production');
  const users=container.resolve<IUserModuleService>(Modules.USER),db=flowayDb(container);
  for(const [email,role] of [['staff@example.invalid','owner'],['reader@example.invalid','catalog_reader'],['recovery@example.invalid','catalog_reader']]){
    const entries=await users.listUsers({email});assert.equal(entries.length,1);
    await db.raw('insert into floway_core.staff_role(actor_id,role,active) values(?,?,true) on conflict(actor_id) do update set role=excluded.role,active=true',[entries[0].id,role]);
  }
  console.log('PASS synthetic staff role seed');
}
