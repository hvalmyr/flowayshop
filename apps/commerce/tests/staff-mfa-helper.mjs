import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
export function totp(secret,time=Date.now()){
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let v=0,bits=0;const bytes=[];
  for(const c of secret.toUpperCase().replace(/=+$/,'')){const n=alphabet.indexOf(c);assert.ok(n>=0);v=(v<<5)|n;bits+=5;if(bits>=8){bits-=8;bytes.push((v>>bits)&255);}}
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(time/30000)));
  const hash=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=hash[hash.length-1]&15;
  return String((hash.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
export async function enroll(request,base,email,password){
  const login=async()=> (await request(base,'/auth/user/emailpass',{method:'POST',body:{email,password}})).data;
  const first=await login();
  await request(base,'/admin/products',{token:first.token,expected:[401,403]});
  const setup=(await request(base,'/auth/mfa/factors',{method:'POST',token:first.token,body:{provider:'totp',label:'Synthetic'}})).data;
  const verified=(await request(base,'/auth/mfa/factors/'+setup.mfa_factor.id+'/verify',{method:'POST',token:first.token,body:{code:totp(setup.secret,Date.now()-30000)}})).data;
  assert.equal(verified.mfa_factor.status,'enabled');assert.ok(verified.recovery_codes.length>1);
  const challenge=await login();assert.equal(challenge.mfa_required,true);
  await request(base,'/admin/products',{token:challenge.token,expected:[401,403]});
  const done=(await request(base,'/auth/mfa/challenges/'+challenge.mfa_challenge.id+'/verify',{method:'POST',token:challenge.token,body:{method:'totp',code:totp(setup.secret)}})).data;
  assert.ok(done.token);
  return {token:done.token,codes:verified.recovery_codes,totpSecret:setup.secret};
}
