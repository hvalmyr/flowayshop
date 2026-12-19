import {test} from 'node:test';
import assert from 'node:assert/strict';
import {permitted} from '../src/lib/staff-policy.ts';
test('reader cannot mutate catalog or reach settings or users',()=>{
  assert.equal(permitted('catalog_reader','GET','/admin/products'),true);
  for(const [method,path] of [['POST','/admin/products'],['GET','/admin/users'],['GET','/floway/staff/settings/season'],['GET','/admin/products/prod_abc/variants']])assert.equal(permitted('catalog_reader',method,path),false);
});
test('all roles deny unimplemented and native bypass routes',()=>{
  for(const role of ['owner','catalog_reader','settings_manager'])
    for(const path of ['/admin/products/batch','/admin/products/import','/admin/products/prod_abc/variants','/rbac/roles','/admin/customers','/admin/products/prod_abc/'])assert.equal(permitted(role,'POST',path),false);
});
test('settings manager confined to typed settings',()=>{
  assert.equal(permitted('settings_manager','POST','/floway/staff/settings/season'),true);
  assert.equal(permitted('settings_manager','POST','/admin/products'),false);
  assert.equal(permitted('settings_manager','POST','/floway/staff/settings/unknown'),false);
});

test('A-01 staff image reads are method and role scoped',()=>{
  const id='12345678-1234-1234-1234-123456789abc';
  const own='/floway/staff/assets/'+id+'/preview';
  const gallery='/floway/staff/assets/product/prod_abc';
  const linked=gallery+'/'+id+'/preview';
  for(const path of [own,gallery,linked]){
    assert.equal(permitted('owner','GET',path),true);
    assert.equal(permitted('settings_manager','GET',path),false);
    assert.equal(permitted('catalog_reader','POST',path),false);
    assert.equal(permitted('owner','DELETE',path),false);
    assert.equal(permitted('owner','GET',path+'/'),false);
  }
  assert.equal(permitted('catalog_reader','GET',own),false);
  assert.equal(permitted('catalog_reader','GET',gallery),true);
  assert.equal(permitted('catalog_reader','GET',linked),true);
  assert.equal(permitted('owner','POST',own),false);
  assert.equal(permitted('owner','POST',linked),false);
  assert.equal(permitted('owner','GET',gallery+'/not-a-uuid/preview'),false);
});

test('catalog epoch read is not a write or settings grant',()=>{
  const path='/floway/staff/catalog/version';
  assert.equal(permitted('owner','GET',path),true);
  assert.equal(permitted('catalog_reader','GET',path),true);
  assert.equal(permitted('settings_manager','GET',path),false);
  for(const role of ['owner','catalog_reader','settings_manager'])assert.equal(permitted(role,'POST',path),false);
});

test('Yandex SMTP is explicit, loopback-only and disabled in CI/production; fixed verified TLS',async()=>{
 const {staffSmtpConfig,smtpCurlConfig,smtpMessage}=await import('../src/lib/staff-smtp.ts');
 const env={FLOWAY_STAFF_SMTP_ENABLED:'1',NODE_ENV:'development',PAYMENT_MODE:'disabled',FLOWAY_STAFF_SMTP_USER:'sender@example.invalid',FLOWAY_STAFF_SMTP_PASSWORD_FILE:'/run/secrets/staff_smtp',FLOWAY_STAFF_LINK_ORIGIN:'http://localhost:9000',ADMIN_CORS:'http://localhost:9000'};
 const config=staffSmtpConfig(env);assert.ok(config);
 for(const overrides of [{CI:'true'},{NODE_ENV:'production'},{FLOWAY_STAFF_SMTP_ENABLED:'0'},{FLOWAY_STAFF_LINK_ORIGIN:'https://evil.example.invalid'},{FLOWAY_STAFF_SMTP_PORT:'25'},{FLOWAY_STAFF_SMTP_USER:'a@example.invalid\r\nBcc: other@example.invalid'}])assert.equal(staffSmtpConfig({...env,...overrides}),null);
 const args=smtpCurlConfig(config,'owner@example.invalid','synthetic-password','/tmp/private/mail.eml');
 assert.match(args,/smtp:\/\/smtp\.yandex\.ru:587/);assert.match(args,/ssl-reqd/);assert.match(args,/tlsv1\.2/);assert.match(args,/noproxy = "\*"/);assert.doesNotMatch(args,/insecure|verbose/);
 assert.throws(()=>smtpCurlConfig(config,'owner@example.invalid\r\nRCPT TO: attacker@example.invalid','synthetic-password','/tmp/private/mail.eml'));
 assert.throws(()=>smtpCurlConfig(config,'owner@example.invalid','bad\nurl = "evil"','/tmp/mail.eml'));
 const link=config.origin+'/floway/catalog-admin#staff-link='+'a'.repeat(43),mime=smtpMessage(config,'owner@example.invalid',link);
 assert.match(mime,/To: owner@example.invalid\r\n/);const payload=mime.split('\r\n\r\n')[1];assert.ok(Buffer.from(payload,'base64').toString().includes(link));
 assert.throws(()=>smtpMessage(config,'owner@example.invalid','https://evil.example.invalid/#staff-link='+'a'.repeat(43)));
});

test('SMTP rejects a non-private password file before accessing the network',async()=>{
 const {deliverStaffSmtp}=await import('../src/lib/staff-smtp.ts');
 const {mkdtemp,writeFile,chmod,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'staff-smtp-fixture-'));
 try{
   const passwordFile=join(dir,'password');await writeFile(passwordFile,'synthetic-only');await chmod(passwordFile,0o644);
   const config={user:'sender@example.invalid',passwordFile,origin:'http://localhost:9000',port:'587'};
   await assert.rejects(deliverStaffSmtp(config,'owner@example.invalid',config.origin+'/floway/catalog-admin#staff-link='+'a'.repeat(43)),/private/);
 }finally{await rm(dir,{recursive:true,force:true})}
});


test('all staff mail dispatches defer eligibility and bound admission without a public result',async()=>{
 const {boundedStaffDispatch}=await import('../src/lib/staff-link-dispatch.ts');
 const turn=()=>new Promise(resolve=>setImmediate(resolve));
 let release,active=0,max=0,started=[],errors=0;
 const hold=new Promise(resolve=>{release=resolve});
 const dispatch=boundedStaffDispatch(2,3,()=>errors++);
 for(const name of ['known','unknown','inactive','overflow'])assert.equal(dispatch(async()=>{started.push(name);active++;max=Math.max(max,active);await hold;active--;if(name==='unknown')throw Error('fixture')}),undefined);
 assert.deepEqual(started,[],'no eligibility work in request turn');await turn();
 assert.deepEqual(started,['known','unknown']);assert.equal(max,2);
 release();await turn();await turn();assert.deepEqual(started,['known','unknown','inactive']);assert.equal(errors,1);assert.equal(max,2);
});
