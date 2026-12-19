import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {isAbsolute,join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';

type Env=Record<string,string|undefined>;
export type StaffSmtpConfig={user:string;passwordFile:string;origin:string;port:'465'|'587'};
// Conservative mailbox subset, no SMTP commands, CRLF or MIME header syntax.
export function smtpMailbox(value:unknown):value is string{
  return typeof value==='string'&&value.length<=254&&/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value);
}
export function staffSmtpConfig(env:Env):StaffSmtpConfig|null{
  // Never send actual mail from CI or a production runtime.
  if(env.FLOWAY_STAFF_SMTP_ENABLED!=='1'||env.CI==='true'||env.NODE_ENV!=='development'||env.PAYMENT_MODE!=='disabled')return null;
  const user=env.FLOWAY_STAFF_SMTP_USER,passwordFile=env.FLOWAY_STAFF_SMTP_PASSWORD_FILE,port=env.FLOWAY_STAFF_SMTP_PORT??'587';
  const origin=env.FLOWAY_STAFF_LINK_ORIGIN;
  if(!smtpMailbox(user)||!passwordFile||!isAbsolute(passwordFile)||/[\x00-\x1f\x7f]/.test(passwordFile)||!origin||(port!=='465'&&port!=='587'))return null;
  // This milestone is a loopback-only preview. Cross-device links and
  // production domains need a separately authorized deployment.
  if(!['http://localhost:9000','http://127.0.0.1:9000'].includes(origin)||!(env.ADMIN_CORS??'').split(',').map(s=>s.trim()).includes(origin))return null;
  return {user,passwordFile,origin,port};
}
function quoted(value:string):string{
  if(/[\x00-\x1f\x7f]/.test(value))throw Error('Invalid SMTP configuration');
  return '"'+value.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
}
export function smtpCurlConfig(config:StaffSmtpConfig,recipient:string,password:string,mailPath:string):string{
  if(!smtpMailbox(config.user)||!smtpMailbox(recipient)||!password||password.length>512||!['465','587'].includes(config.port))throw Error('Invalid SMTP configuration');
  const protocol=config.port==='465'?'smtps':'smtp';
  return [
    'url = '+quoted(protocol+'://smtp.yandex.ru:'+config.port),
    'proto = '+quoted('='+protocol),
    'ssl-reqd', 'tlsv1.2','noproxy = "*"','connect-timeout = 10','max-time = 25',
    'user = '+quoted(config.user+':'+password),'mail-from = '+quoted(config.user),
    'mail-rcpt = '+quoted(recipient),'upload-file = '+quoted(mailPath),'silent'
  ].join('\n')+'\n';
}
export function smtpMessage(config:StaffSmtpConfig,email:string,link:string):string{
  if(!smtpMailbox(config.user)||!smtpMailbox(email)||!link.startsWith(config.origin+'/floway/catalog-admin#staff-link=')||
    !/^[A-Za-z0-9_-]{43}$/.test(link.slice((config.origin+'/floway/catalog-admin#staff-link=').length)))throw Error('Invalid mail message');
  const subject=Buffer.from('ФлоВей — ссылка для входа','utf8').toString('base64');
  const body=['Вход в панель сотрудников ФлоВей.','Откройте ссылку на том же компьютере, где запущена панель:',link,'Ссылка действует 10 минут и используется один раз.','Если вы не запрашивали вход, проигнорируйте это письмо.'].join('\r\n');
  const encoded=Buffer.from(body,'utf8').toString('base64').match(/.{1,76}/g)!.join('\r\n');
  return ['From: '+config.user,'To: '+email,'Subject: =?UTF-8?B?'+subject+'?=','Date: '+new Date().toUTCString(),
    'Message-ID: <'+randomUUID()+'@floway.local>','MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',encoded,''].join('\r\n');
}
async function curlSend(config:string):Promise<void>{
  // No shell, credentials in argv, .curlrc, proxy or verbose output; TLS
  // peer verification remains enabled. Environment is deliberately minimal.
  await new Promise<void>((resolve,reject)=>{
    const child=spawn('/usr/bin/curl',['--disable','--config','-'],{stdio:['pipe','ignore','ignore'],env:{PATH:'/usr/bin:/bin'},timeout:30000,killSignal:'SIGKILL'});
    const fail=()=>reject(Error('SMTP delivery failed'));
    child.once('error',fail);child.stdin.on('error',fail);
    child.once('close',code=>{if(code===0)resolve();else fail()});
    child.stdin.end(config);
  });
}
export async function deliverStaffSmtp(config:StaffSmtpConfig,recipient:string,link:string):Promise<void>{
  const file=await stat(config.passwordFile);
  if(!file.isFile()||(file.mode&0o077)!==0||file.size<1||file.size>512)throw Error('SMTP password file must be private');
  const password=(await readFile(config.passwordFile,'utf8')).replace(/\r?\n$/,'');
  const dir=await mkdtemp(join(tmpdir(),'floway-mail-'));
  const mailPath=join(dir,'message.eml');
  try{
    await writeFile(mailPath,smtpMessage(config,recipient,link),{mode:0o600,flag:'wx'});
    await curlSend(smtpCurlConfig(config,recipient,password,mailPath));
  }finally{await rm(dir,{recursive:true,force:true});}
}
