import assert from 'node:assert/strict';
import {readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
export async function freshStaffMail(email,before){
 for(let attempt=0;attempt<30;attempt++){
   for(const name of await readdir(process.env.FLOWAY_TEST_MAIL_DIR)){
     if(before.has(name)||!name.startsWith('staff-link-'))continue;
     const mail=JSON.parse(await readFile(join(process.env.FLOWAY_TEST_MAIL_DIR,name),'utf8'));
     if(mail.staffEmail===email){assert.match(mail.token,/^[A-Za-z0-9_-]{43}$/);return mail;}
   }
   await sleep(100);
 }
 throw Error('Staff link fixture was not delivered');
}
export async function requestStaffMail(request,base,email){
 const before=new Set(await readdir(process.env.FLOWAY_TEST_MAIL_DIR));
 await request(base,'/floway/staff-auth/request',{method:'POST',body:{email},expected:[202]});
 return freshStaffMail(email,before);
}
export async function signInStaff(request,base,email){
 const {token}=await requestStaffMail(request,base,email);
 const result=(await request(base,'/floway/staff-auth/consume',{method:'POST',body:{token}})).data;
 assert.ok(result.token);return result;
}
