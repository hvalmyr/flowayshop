import type {SubscriberArgs,SubscriberConfig} from '@medusajs/framework';
import {writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {digest,fixtureMailEnabled} from '../lib/customer-auth';
type Reset={actor_type:string;entity_id:string;token:string};
export default async function resetFixture({event:{data}}:SubscriberArgs<Reset>){
  if(!fixtureMailEnabled()||data.actor_type!=='user'||typeof data.token!=='string'||typeof data.entity_id!=='string')return;
  // Private fixture directory, separate from buyer mail. Never log the token.
  await writeFile(join(process.env.FLOWAY_TEST_MAIL_DIR!,'staff-reset-'+digest(data.token)+'.json'),JSON.stringify({staffEmail:data.entity_id,resetToken:data.token}),{mode:0o600,flag:'wx'});
}
export const config:SubscriberConfig={event:'auth.password_reset'};
