import type {ExecArgs,IUserModuleService,IAuthModuleService} from '@medusajs/framework/types';
import {Modules} from '@medusajs/framework/utils';
import {flowayDb,rows} from '../lib/floway-db';
import {smtpMailbox} from '../lib/staff-smtp';

// Operator-only: never an HTTP route. Native account must already exist,
// created by Medusa's supported user CLI. Never modify a prior role.
export default async function provision({container}:ExecArgs){
  if(process.env.NODE_ENV!=='development'||process.env.PAYMENT_MODE!=='disabled'||process.env.CI==='true')throw Error('Local preview provisioning only');
  const email=process.env.FLOWAY_STAFF_PROVISION_EMAIL,role=process.env.FLOWAY_STAFF_PROVISION_ROLE;
  if(!smtpMailbox(email)||!role||!['owner','catalog_reader','settings_manager'].includes(role))throw Error('Explicit authorized address and role required');
  const users=container.resolve<IUserModuleService>(Modules.USER),auth=container.resolve<IAuthModuleService>(Modules.AUTH);
  const candidates=await users.listUsers({email},{take:2});
  const providers=await auth.listProviderIdentities({provider:'emailpass',entity_id:email},{take:2});
  if(candidates.length!==1||providers.length!==1||!providers[0].auth_identity_id)throw Error('Native identity must already be uniquely provisioned');
  const native=await auth.retrieveAuthIdentity(providers[0].auth_identity_id);
  if(native.app_metadata?.user_id!==candidates[0].id)throw Error('Native user association mismatch');
  const db=flowayDb(container);
  await db.raw('insert into floway_core.staff_role(actor_id,role,active) values(?,?,true) on conflict(actor_id) do nothing',[candidates[0].id,role]);
  const [assignment]=await rows<{role:string;active:boolean}>(db,'select role,active from floway_core.staff_role where actor_id=?',[candidates[0].id]);
  if(assignment?.role!==role||!assignment.active)throw Error('Existing role differs or inactive: no modification performed');
  console.log('Staff preview role verified');
}
