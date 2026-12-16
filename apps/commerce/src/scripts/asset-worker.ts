import type {ExecArgs} from '@medusajs/framework/types';
import {flowayDb} from '../lib/floway-db';
import {claimAsset,processAsset} from '../lib/core-assets';
import {localS3} from '../lib/asset-store';
export default async function worker({container}:ExecArgs){
  const db=flowayDb(container);
  const crash=process.env.CI==='true'&&process.env.PAYMENT_MODE==='disabled'&&process.env.FLOWAY_CI_CRASH_ASSET==='1';
  const job=await claimAsset(db,crash?2:60);
  if(!job)return;
  // Intentional isolated process crash after durable claim; no cleanup/ack.
  if(crash)process.exit(17);
  await processAsset(db,localS3(),job);
}
