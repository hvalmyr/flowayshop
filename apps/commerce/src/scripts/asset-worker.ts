import type {ExecArgs} from '@medusajs/framework/types';
import {setTimeout as sleep} from 'node:timers/promises';
import {flowayDb} from '../lib/floway-db';
import {claimAsset,processAsset} from '../lib/core-assets';
import {localS3} from '../lib/asset-store';
export default async function worker({container}:ExecArgs){
  const db=flowayDb(container),store=localS3();
  const crash=process.env.CI==='true'&&process.env.PAYMENT_MODE==='disabled'&&process.env.FLOWAY_CI_CRASH_ASSET==='1';
  const continuous=process.env.FLOWAY_ASSET_WORKER_MODE==='continuous';
  let stopping=false;const stop=()=>{stopping=true;};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{
    do{
      const job=await claimAsset(db,crash?2:60);
      // Intentional isolated process crash after durable claim; no cleanup/ack.
      if(job&&crash)process.exit(17);
      if(job){
        console.info('asset worker claimed job',job.id,'attempt',job.attempts);
        await processAsset(db,store,job);
        console.info('asset worker processed job',job.id);
      }
      if(continuous&&!stopping&&!job)await sleep(1000);
    }while(continuous&&!stopping);
  }finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
}
