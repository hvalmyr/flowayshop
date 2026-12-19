import {createHmac} from 'node:crypto';

// Dedicated recovery secret can remain stable during COOKIE_SECRET rotation.
// Retain at most four prior secrets in the operator's secret store (including
// the former COOKIE_SECRET for legacy v1 envelopes); never persist them in JS.
export function catalogRecoveryKeys(actor:string,env:NodeJS.ProcessEnv):string[]|null{
  const current=env.FLOWAY_CATALOG_RECOVERY_SECRET??env.COOKIE_SECRET;
  if(!current||current.length<32)return null;
  let previous:unknown;
  try{previous=JSON.parse(env.FLOWAY_CATALOG_RECOVERY_PREVIOUS_SECRETS??'[]');}catch{return null;}
  if(!Array.isArray(previous)||previous.length>4||previous.some(v=>typeof v!=='string'||v.length<32))return null;
  const secrets=[...new Set([current,...previous as string[]])];
  return secrets.map(secret=>createHmac('sha256',secret).update('floway/catalog-recovery/v1:'+actor).digest('base64'));
}
