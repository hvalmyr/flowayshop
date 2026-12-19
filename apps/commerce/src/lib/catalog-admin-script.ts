export const ADMIN_JS = String.raw`
'use strict';
const main=document.getElementById('main'),nav=document.getElementById('nav'),account=document.getElementById('account'),notice=document.getElementById('notice'),replay=document.getElementById('replay');
const base='/floway/staff/catalog';
let pendingMagic=null;
let bulkFlush=async()=>{};
let listMode='table',gallerySelected=0,categoryFilter='';
const collapsedCategories=new Set();
let token='',role='',actor='',recoveryKey=null,busy=false,view='login',query='',page=0,edit=null,photoIds=[],savedPhotoIds=[],photoURLs=[],pendingUpload=null,pendingRequest=null,recoveredDraft=null,appliedDraft=false,keyConflict=false,draftWrites=Promise.resolve(),draftWriteError=null,draftWriteCount=0,stateWriteCount=0,formDirty=false,galleryDirty=false,epoch=null,categories=[],refreshCurrent=null,formBaseline={},conflictDraft=null,currentId=null;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n};
function append(parent,...children){for(const c of children)if(c)parent.append(c);return parent}
function say(text,err=false){notice.textContent=text;notice.classList.toggle('error',err)}
function clearPhotos(){for(const url of photoURLs)URL.revokeObjectURL(url);photoURLs=[]}
function resetView(name){if(name!=='products-bulk')bulkFlush=async()=>{};clearPhotos();main.replaceChildren();view=name;main.dataset.view=name;gallerySelected=0;refreshCurrent=null;formBaseline={};conflictDraft=null;appliedDraft=false;currentId=null;edit=null;photoIds=[];savedPhotoIds=[];pendingUpload=null;formDirty=false;galleryDirty=false}
function button(text,action,cls='',id=''){const b=el('button',text,cls);b.type='button';if(id)b.id=id;b.addEventListener('click',()=>run(action));return b}
function submit(text,id){const b=el('button',text,'primary');b.type='submit';b.id=id;return b}
function panel(title,cls=''){const p=el('section',undefined,'panel '+cls);if(title)p.append(el('h2',title));return p}
function field(parent,id,label,value='',type='text',opts={}){const l=el('label',label,'field');l.htmlFor=id;const n=el(type==='textarea'?'textarea':type==='select'?'select':'input');n.id=id;n.name=id;if(n.tagName==='INPUT')n.type=type;if(type!=='select')n.value=value??'';for(const [k,v] of Object.entries(opts)){if(k==='className')l.className+=' '+v;else if(v!==undefined)n[k]=v}append(l,n);parent.append(l);return n}
function opt(select,value,label,selected=false){const n=el('option',label);n.value=value;n.selected=selected;select.append(n)}
function check(parent,id,label,checked=false,disabled=false){const l=el('label',undefined,'check'),n=el('input');n.type='checkbox';n.id=id;n.checked=checked;n.disabled=disabled;append(l,n,el('span',label));parent.append(l);return n}
function formSubmit(form,action){form.addEventListener('submit',e=>{e.preventDefault();run(action)})}
function owner(){return role==='owner'}
function confirmLeave(){return (!formDirty&&!galleryDirty&&!pendingUpload&&!conflictDraft)||window.confirm('Есть несохранённые изменения или загрузка. Перейти без сохранения?')}
function menu(open,restoreFocus=false){
 const side=document.getElementById('sidebar'),toggle=document.getElementById('menu-toggle'),overlay=document.getElementById('menu-overlay');
 if(!role)open=false;
 side.toggleAttribute('data-open',open);toggle.setAttribute('aria-expanded',String(open));overlay.hidden=!open;
 if(open)document.getElementById('menu-close').focus();
 else if(restoreFocus&&role&&toggle.getClientRects().length)toggle.focus();
}
function header(){
 account.replaceChildren();nav.replaceChildren();nav.hidden=!role;
 document.body.toggleAttribute('data-authenticated',!!role);
 document.getElementById('sidebar').hidden=!role;
 document.getElementById('menu-toggle').hidden=!role;
 document.getElementById('menu-close').hidden=!role;
 const categorySection=view==='categories'||view==='category-detail';
 const label=document.getElementById('route-label');label.hidden=!role;label.textContent='Администрирование / '+(categorySection?'Категории':'Товары');
 menu(false);
 if(!role)return;
 append(account,el('span',owner()?'Владелец':'Только чтение','tag'),button('Выйти',async()=>{if(confirmLeave()){await api('/floway/staff-auth/logout','POST',{});logout();say('Вы вышли из аккаунта.')}}));
 const products=button('Товары',async()=>{if(confirmLeave())await productsView('',0,'')},'', 'nav-products');
 const cats=button('Категории',async()=>{if(confirmLeave())await categoriesView()},'', 'nav-categories');
 products.setAttribute('aria-current',view.startsWith('product')?'page':'false');cats.setAttribute('aria-current',categorySection?'page':'false');
 function deferred(label){const b=el('button',label);b.type='button';b.disabled=true;b.title='Раздел пока недоступен';return b}
 append(nav,deferred('Заказы'),products,cats,deferred('Покупатели'),deferred('Оформление'),deferred('Настройки'));
}
function logout(){const incoming=document.getElementById('magic-incoming');incoming.replaceChildren();incoming.hidden=true;token='';role='';actor='';listMode='table';categoryFilter='';collapsedCategories.clear();recoveryKey=null;pendingRequest=null;recoveredDraft=null;keyConflict=false;draftWriteError=null;replay.replaceChildren();resetView('login');header();loginView()}
class HttpError extends Error{constructor(status,data){super(data?.message||('HTTP '+status));this.status=status;this.data=data}}
async function api(path,method='GET',body,auth=token,headers={}){
 const r=await fetch(path,{method,headers:{...(auth?{Authorization:'Bearer '+auth}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(25000)});
 const data=await r.json().catch(()=>null);
 if(!r.ok)throw new HttpError(r.status,data);
 if(!data||typeof data!=='object')throw Error('Некорректный ответ сервера');
 return {data,version:r.headers.get('x-floway-catalog-version')};
}
function version(v){if(typeof v!=='string'||!/^(0|[1-9][0-9]*)$/.test(v))throw Error('Версия каталога недоступна');return v}
// A tab-local encrypted outbox survives reload and Magic Link reauthentication. The
// only persisted bytes are ciphertext/IV; no auth token or credential is stored.
const storageName=()=> 'floway.catalog.outbox.v1:'+actor;
const encode=b=>btoa(Array.from(new Uint8Array(b),x=>String.fromCharCode(x)).join(''));
const decode=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
// One atomic encrypted envelope, but independent pending and recovered states.
 // Keeping both in one storage write prevents a crash between receipt completion
 // and preservation of the submitted draft. No credential/key is persisted.
async function saveState(p,d,render=true){
 if(!actor||!recoveryKey)throw Error('Восстановление операции недоступно');
 stateWriteCount++;try{
 if(p||d){
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(actor)},recoveryKey,new TextEncoder().encode(JSON.stringify({schema:2,actor,pending:p,recovered:d})));
   sessionStorage.setItem(storageName(),JSON.stringify({iv:encode(iv),ciphertext:encode(ciphertext)}));
 }else sessionStorage.removeItem(storageName());
 pendingRequest=p;recoveredDraft=d;if(render)drawReplay();
 }finally{stateWriteCount--}
}
async function savePending(p){await saveState(p,recoveredDraft)}
async function loadPending(session){
 actor=session.actor;pendingRequest=null;recoveredDraft=null;appliedDraft=false;keyConflict=false;
 if(typeof actor!=='string'||!actor)throw Error('Сотрудник не определён');
 if(!owner())return;
 recoveryKey=await crypto.subtle.importKey('raw',decode(session.recoveryKey),'AES-GCM',false,['encrypt','decrypt']);
 const raw=sessionStorage.getItem(storageName());
 if(raw){
   try{
     const item=JSON.parse(raw),params={name:'AES-GCM',iv:decode(item.iv),additionalData:new TextEncoder().encode(actor)};
     let state,prior=false;
     try{state=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(params,recoveryKey,decode(item.ciphertext))))}
     catch{
       for(const old of session.previousRecoveryKeys||[]){
         try{const k=await crypto.subtle.importKey('raw',decode(old),'AES-GCM',false,['decrypt']);state=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(params,k,decode(item.ciphertext))));prior=true;break}catch{}
       }
     }
     if(!state||state.actor!==actor)throw Error();
     const legacy=state.schema!==2,p=legacy?state:state.pending,d=legacy?null:state.recovered;
     if(p&&(p.actor!==actor||typeof p.key!=='string'||typeof p.path!=='string'||!p.path.startsWith('/')))throw Error();
     if(d&&(!['product-detail','category-detail'].includes(d.view)||typeof d.sourceKey!=='string'||!d.fields||typeof d.fields!=='object'))throw Error();
     pendingRequest=p;recoveredDraft=d;
     // Rewrap only after authenticated decryption; retain original bytes on failure.
     if(prior)await saveState(p,d,false);
   }catch{recoveryKey=null;throw Error('Сохранённая операция недоступна. Данные не удалены. Обратитесь к администратору для восстановления предыдущего ключа и войдите снова.')}
 }
 drawReplay();
}
function sameEditor(d){return d&&d.view===view&&d.id===currentId}
function persistDraftChanges(){
 if(!appliedDraft||!sameEditor(recoveredDraft))return;
 const d={...recoveredDraft,...draft(),phase:'applied'},id=actor;
 // Serialized writes; navigation, submit and logout await the last write.
 // A browser close while encryption is outstanding asks for confirmation.
 draftWriteCount++;
 draftWrites=draftWrites.then(async()=>{if(actor!==id)throw Error('Сотрудник изменился');await saveState(pendingRequest,d,false);draftWriteError=null}).catch(e=>{draftWriteError=e;say('Не удалось сохранить восстановленный черновик. Не закрывайте страницу.',true)}).finally(()=>{draftWriteCount--});
}
if(typeof window!=='undefined')window.addEventListener('beforeunload',e=>{if(draftWriteCount||stateWriteCount||draftWriteError||(view==='products-bulk'&&formDirty)){e.preventDefault();e.returnValue=''}});
async function flushDraft(){await draftWrites;if(draftWriteError)throw draftWriteError}
function formChanged(){formDirty=true;persistDraftChanges()}
function values(){return Object.fromEntries([...main.querySelectorAll('input[id]:not(:disabled):not([type=file]),textarea[id]:not(:disabled),select[id]:not(:disabled)')].filter(n=>n.closest('form')||n.closest('fieldset')).map(n=>[n.id,n.type==='checkbox'?n.checked:n.value]))}
function draft(){
 if(!formDirty&&!galleryDirty&&!appliedDraft)return null;
 const fields=Object.fromEntries(Object.entries(values()).filter(([k,v])=>v!==formBaseline[k]||(appliedDraft&&Object.hasOwn(recoveredDraft?.fields||{},k))));
 return {view,id:currentId,fields,gallery:galleryDirty?[...photoIds]:null};
}
async function loadDraftView(d){if(d.view==='product-detail')await productView(d.id);else if(d.view==='category-detail')await categoryView(d.id);else throw Error('Редактор недоступен')}
// Pull fresh server values first. Never auto-apply old form data or gallery order.
// Compare changed fields with current values; only explicit application updates
// the editor, and the next save uses the newly read epoch.
async function compareDraft(d){
 await loadDraftView(d);
 if(d.view!==view||d.id!==currentId||!main.querySelector('form.grid'))throw Error('Не удалось перечитать редактор');
 conflictDraft=d;
 const p=panel('Проверьте изменения перед повторным сохранением');p.id='conflict-panel';
 p.append(el('p','Каталог перечитан. Сравните текущие данные с вашими изменениями. Запись не повторялась.'));
 const current=values();
 for(const [k,v] of Object.entries(d.fields)){
   const n=document.getElementById(k),l=n?.closest('label'),label=l?.querySelector('span')?.textContent||l?.firstChild?.textContent||k;
   p.append(el('p',label+': '+String(current[k]??'недоступно')+' → '+String(v),'conflict-values'));
 }
 if(d.gallery){
   for(const [caption,ids] of [['Текущие фотографии',savedPhotoIds],['Ваш порядок',d.gallery]]){
     const group=el('div',undefined,'gallery');p.append(el('h3',caption),group);
     if(!ids.length)group.append(el('p','Нет фотографий','muted'));
     ids.forEach((photo,i)=>{const tile=el('div',undefined,'photo'),img=el('img');img.alt=i===0?'Основная фотография':'Фото '+(i+1);tile.append(img,el('p',img.alt,'muted'));group.append(tile);loadPreview(img,savedPhotoIds.includes(photo)?'/floway/staff/assets/product/'+d.id+'/'+photo+'/preview':'/floway/staff/assets/'+photo+'/preview')});
   }
 }
 const apply=button('Применить мои изменения',async()=>{
   for(const [k,v] of Object.entries(d.fields)){
     const n=document.getElementById(k);
     if(!n||n.disabled||(n.tagName==='SELECT'&&![...n.options].some(o=>o.value===v)))throw Error('Поле больше недоступно. Ваши изменения сохранены в сравнении.');
   }
   for(const [k,v] of Object.entries(d.fields)){const n=document.getElementById(k);if(n.type==='checkbox')n.checked=v;else n.value=v}
   formDirty=Object.keys(d.fields).length>0;
   if(d.gallery){photoIds=[...d.gallery];galleryDirty=true;main.querySelector('form.grid').inert=true;renderGallery(document.getElementById('gallery-panel'),d.id)}
   await saveState(pendingRequest,{...d,phase:'applied'});appliedDraft=true;conflictDraft=null;p.remove();say('Изменения перенесены в редактор. Проверьте и сохраните вручную.');
 },'primary','apply-conflict');
 p.append(apply,button('Отменить мои изменения',async()=>{if(confirm('Отказаться от несохранённых изменений?')){await saveState(null,null);conflictDraft=null;appliedDraft=false;p.remove()}},'','discard-conflict'));
 main.prepend(p);p.scrollIntoView({block:'start'});
}
async function recoverView(p,result){
 const isProduct=p.path.includes('/products')||p.path.includes('/assets/product/');
 const removed=p.path.endsWith('/remove');
 if(result.result==='success'){
   if(removed)await categoriesView();else if(isProduct&&result.entity?.startsWith('prod_'))await productView(result.entity);else if(result.entity?.startsWith('pcat_'))await categoryView(result.entity);else await productsView('',0);
   return;
 }
 if(result.result==='reconciled'){
   // A reconciliation closes the fence, not proof of success or rollback.
   // Read the current catalog first; a new create must be a conscious choice.
   if(isProduct)await productsView('',0);else await categoriesView();
   if(recoveredDraft){const d=recoveredDraft;conflictDraft=d;const panelNode=panel('Данные предыдущей операции');panelNode.id='conflict-panel';panelNode.append(el('p',Object.entries(d.fields).map(([k,v])=>k+': '+String(v)).join('\n')+(d.gallery?'\nФото: '+d.gallery.join(', '):''),'conflict-values'),button('Сравнить с текущим редактором',async()=>{if(confirm('Вы проверили каталог и результат предыдущей операции?'))await compareDraft(d)},'','review-reconciled'));main.prepend(panelNode)}
   return;
 }
 if(recoveredDraft)await compareDraft(recoveredDraft);
 else if(p.path.includes('/products/')||p.path.includes('/assets/product/')){const id=p.path.match(/prod_[A-Za-z0-9]+/)?.[0];if(id)await productView(id)}
 else if(p.path.includes('categor'))await categoriesView();
}
async function inspect(p,seal=false){
 if(p.actor!==actor||!owner())throw Error('Операция принадлежит другому сотруднику');
 try{return (await api(base+'/receipt','POST',{actor,key:p.key,version:p.version,path:p.path,payload:p.body,seal})).data}
 catch(e){if(isKeyConflict(e)){keyConflict=true;drawReplay()}if(isUnverifiable(e))throw Error('Идентичность старой записи не подтверждена. Данные сохранены; требуется операторская сверка.');throw e}
}
const isUnverifiable=e=>e instanceof HttpError&&e.status===409&&e.data?.code==='request_identity_unverifiable';
const isKeyConflict=e=>e instanceof HttpError&&e.status===409&&e.data?.code==='request_key_conflict';
const terminal=r=>['success','rolled_back','not_applied','reconciled'].includes(r.result);
function drawReplay(){
 replay.replaceChildren();if(!owner())return;
 if(pendingRequest){
   replay.append(button('Проверить предыдущую операцию',async()=>{
     const p=pendingRequest;let r=await inspect(p);
     if(r.result==='unrecorded'){
       try{const result=await sendMutation(p);await finishRecovery(p,{result:'success',entity:result.entity});return}catch(e){if(e instanceof ResolvedError){await finishRecovery(p,e.result);return}throw e}
     }
     await finishRecovery(p,r);
   },'','retry-operation'));
   replay.append(button('Закрыть незаписанную операцию',async()=>{
     if(!confirm('Закрыть только операцию, для которой сервер докажет отсутствие записи?'))return;
     const p=pendingRequest;await finishRecovery(p,await inspect(p,true));
   },'','close-operation'));
   if(keyConflict)replay.append(button('Сохранить конфликт как черновик',async()=>{
     const p=pendingRequest;
     // Re-query actual server, never clear based solely on a local error.
     try{await inspect(p);throw Error('Конфликт ключа не подтверждён')}catch(e){if(!isKeyConflict(e))throw e}
     if(!confirm('Ключ относится к другой операции. Сохранить только ваши данные без повторения запроса?'))return;
     if(!p.draft)throw Error('Нет редактируемого черновика. Требуется операторская сверка.');
     const d={...p.draft,sourceKey:p.key,phase:'compare'};keyConflict=false;
     await saveState(null,d);await compareDraft(d);say('Конфликт ключа: запись не повторялась. Сравните черновик.',true);
   },'','resolve-key-conflict'));
   replay.append(el('p','Не повторяйте создание с новым ключом, пока результат предыдущей операции неизвестен.','muted'));
 }
 if(recoveredDraft&&!pendingRequest){
   replay.append(button('Восстановленный черновик',async()=>{
     if(!confirmLeave())return;await compareDraft(recoveredDraft);say('Черновик сохранён. Сравните с актуальным каталогом.');
   },'','resume-draft'));
   replay.append(button('Отказаться от черновика',async()=>{
     if(!confirm('Безвозвратно отказаться от восстановленных изменений?'))return;
     const d=recoveredDraft;await saveState(null,null);appliedDraft=false;conflictDraft=null;
     if(sameEditor(d))await loadDraftView(d);else document.getElementById('conflict-panel')?.remove();
     say('Восстановленный черновик удалён по вашему решению.');
   },'','discard-draft'));
   replay.append(el('p','Черновик сохранён отдельно от результата записи. Сохраните изменения или явно откажитесь.','muted'));
 }
}
async function settle(p,r){
 if(!terminal(r))throw Error('Результат операции требует сверки. Повторная запись заблокирована.');
 // Save the proposal atomically BEFORE removing the pending receipt or reading
 // a fresh editor (which may fail with 401/network error).
 const d=r.result==='success'?null:p.draft?{...p.draft,sourceKey:p.key,phase:'compare'}:recoveredDraft;
 await saveState(null,d);keyConflict=false;
}
async function finishRecovery(p,r){
 await settle(p,r);await recoverView(p,r);
 if(r.result==='success')say('Операция уже выполнена; результат перечитан.');
 else if(r.result==='reconciled')say('Сверка завершена. Итог записи не определён; проверьте текущий каталог.');
 else say('Запись не выполнена. Каталог перечитан; проверьте ваши изменения.',true);
}
class ResolvedError extends Error{constructor(result,cause){super(cause?.message||'Операция завершена без подтверждённого успеха');this.result=result;this.cause=cause}}
async function sendMutation(p){
 if(p.actor!==actor)throw Error('Операция принадлежит другому сотруднику');
 let response,problem;
 try{response=await api(p.path,'POST',p.body,token,{'X-Floway-Catalog-Version':p.version,'X-Floway-Request-Key':p.key})}
 catch(e){problem=e;if(isKeyConflict(e)){keyConflict=true;drawReplay();throw e}if(isUnverifiable(e))throw Error('Идентичность старой записи не подтверждена. Данные сохранены; требуется операторская сверка.');if(e instanceof HttpError&&[401,403].includes(e.status))throw e}
 // Status alone never settles a receipt, including HTTP 4xx after native entry.
 let r=await inspect(p);
 for(let i=0;i<20&&response&&!terminal(r);i++){await new Promise(resolve=>setTimeout(resolve,100));r=await inspect(p)}
 if(r.result==='success')return {...response?.data,replayed:!response,entity:r.entity};
 if(terminal(r))throw new ResolvedError(r,problem);
 if(problem)throw problem;
 throw Error('Результат операции требует сверки. Повторная запись заблокирована.');
}
async function mutate(path,body,v=epoch){
 if(!owner()||!recoveryKey)throw Error('Только чтение или восстановление недоступно');
 if(pendingRequest)throw Error('Сначала проверьте предыдущую операцию');
 if(conflictDraft)throw Error('Сначала проверьте и примените или отмените изменения');
 if(recoveredDraft){
   const target=recoveredDraft.view==='product-detail'?(recoveredDraft.gallery!==null?'/floway/staff/assets/product/'+recoveredDraft.id:'/admin/products'+(recoveredDraft.id?'/'+recoveredDraft.id:'')):'/admin/product-categories'+(recoveredDraft.id?'/'+recoveredDraft.id:'');
   if(!appliedDraft||!sameEditor(recoveredDraft)||path!==target)throw Error('Сначала сохраните или явно отмените восстановленный черновик');
 }
 const p={actor,path,body,version:version(v),key:crypto.randomUUID(),draft:draft()};
 await savePending(p);
 try{const r=await sendMutation(p);await settle(p,{result:'success'});return r}
 catch(e){if(e instanceof ResolvedError){await settle(p,e.result);await recoverView(p,e.result);if(e.result.result==='reconciled')throw Error('Сверка завершена. Итог записи не определён; проверьте текущий каталог.');throw e.cause||e}throw e}
}
async function run(action){
 if(busy)return;busy=true;main.setAttribute('aria-busy','true');main.inert=true;say('');
 const disabled=[...document.querySelectorAll('button:not(:disabled)')];disabled.forEach(b=>b.disabled=true);
 try{await flushDraft();await bulkFlush();await action()}catch(e){
   if(e instanceof HttpError&&e.status===401&&role){logout();say('Сессия истекла. Войдите снова.',true)}
   else if(e instanceof HttpError&&e.status===409)say('Конфликт или операция отклонена. '+(e.data?.message||e.data?.code||'Обновите данные.'),true);
   else if(e instanceof HttpError&&e.status===503)say('Каталог временно недоступен. Повторите чтение.',true);
   else say(e instanceof HttpError&&e.status>=500?'Сервер временно недоступен. Не повторяйте запись с новым ключом.':(e?.message||'Ошибка операции'),true);
 }finally{busy=false;main.inert=false;main.removeAttribute('aria-busy');disabled.forEach(b=>{if(b.isConnected)b.disabled=false});presentPendingMagic()}
}
function loginView(){
 resetView('login');header();const p=panel('Вход сотрудника','narrow');p.append(el('p','Введите рабочий email, чтобы получить одноразовую ссылку для входа.','muted'));
 const f=el('form'),email=field(f,'email','Email','','email',{required:true,autocomplete:'email'});
 const actions=el('div',undefined,'actions');actions.append(submit('Получить ссылку','login-submit'));f.append(actions);p.append(f);
 formSubmit(f,async()=>{
   try{await api('/floway/staff-auth/request','POST',{email:email.value},'')}
   catch(e){if(e instanceof HttpError&&e.status===503){say('Отправка писем временно недоступна.',true);return}throw e}
   say('Если для этого адреса есть доступ, на почту отправлена ссылка. Она действует 10 минут.');
 });
 main.append(p);
}
async function exchangeMagic(raw,previous,active){
 let result;try{result=(await api('/floway/staff-auth/consume','POST',{token:raw},previous)).data}
 catch(e){if(e instanceof HttpError&&e.status===401){if(!active)loginView();say('Ссылка недействительна или истекла. Запросите новую.',true);return false}throw e}
 if(typeof result.token!=='string')throw Error('Вход не подтверждён');
 // The old editor/session survive cancellation and failed exchange. Only after
 // a successful explicit exchange replace the authenticated actor and view.
 token=result.token;role='';actor='';recoveryKey=null;
 try{
   const session=(await api(base+'/session')).data;role=session.role;
   if(role!=='owner'&&role!=='catalog_reader')throw Error('Доступ к каталогу запрещён');
   await loadPending(session);await productsView('',0);return true;
 }catch(e){try{await api('/floway/staff-auth/logout','POST',{})}finally{logout()}throw e}
}
function confirmLink(raw){
 resetView('confirm-link');header();const p=panel('Подтвердите вход','narrow');
 p.append(el('p','Нажмите кнопку, чтобы войти в панель сотрудника. Ссылка одноразовая.','muted'));
 p.append(button('Войти',async()=>{await exchangeMagic(raw,'',false);raw=''},'primary','magic-confirm'));
 p.append(button('Отмена',async()=>{raw='';loginView()}));main.append(p);
}
function presentPendingMagic(){
 if(busy||!pendingMagic)return;
 const incoming=pendingMagic;pendingMagic=null;
 const host=document.getElementById('magic-incoming');host.replaceChildren();host.hidden=true;
 if(!role){if(incoming.raw)confirmLink(incoming.raw);else{loginView();say('Ссылка недействительна. Запросите новую.',true)}return}
 if(!incoming.raw){say('Ссылка недействительна. Запросите новую.',true);return}
 // Do not navigate or consume while the editor is active. The new link is
 // held only in this closure; dismissing it leaves the editor and session intact.
 const row=el('div',undefined,'actions');host.hidden=false;host.append(el('p','Получена новая ссылка для входа. Продолжить работу или войти заново?'));
 const dismiss=()=>{incoming.raw='';host.replaceChildren();host.hidden=true};
 row.append(button('Войти заново',async()=>{if(!confirmLeave())return;await exchangeMagic(incoming.raw,token,true);dismiss()},'primary','magic-switch'),button('Продолжить работу',async()=>dismiss(),'','magic-dismiss'));host.append(row);
}
async function getCategories(){
 let rows=[],v=null,count=null;
 for(let offset=0;offset<10000;offset+=100){
   const r=await api('/admin/product-categories?limit=100&offset='+offset+'&fields=id,name,rank,parent_category_id,is_active,is_internal');
   if(v===null){v=version(r.version);count=r.data.count}else if(r.version!==v||r.data.count!==count)throw new HttpError(503,{message:'Каталог изменился'});
   if(!Array.isArray(r.data.product_categories)||!Number.isSafeInteger(count)||count>10000)throw Error('Список категорий недоступен');
   rows.push(...r.data.product_categories);
   if(rows.length>=count){if(rows.length!==count||new Set(rows.map(c=>c.id)).size!==rows.length)throw Error('Неполный список категорий');return {rows,version:v}}
   if(r.data.product_categories.length!==100)throw Error('Неполный список категорий');
 }
 throw Error('Превышен размер каталога');
}
function sortedCats(rows){return [...rows].sort((a,b)=>(a.rank??0)-(b.rank??0)||String(a.name).localeCompare(String(b.name),'ru'))}
function effective(c,rows){return c.is_active===true&&c.is_internal===false&&(!c.parent_category_id||rows.some(p=>p.id===c.parent_category_id&&!p.parent_category_id&&p.is_active===true&&p.is_internal===false))}
function catLabel(c,rows){const p=rows.find(x=>x.id===c.parent_category_id);return (p?p.name+' / ':'')+c.name}
const listFields='id,title,status,metadata,categories.id,variants.id,*variants.prices,variants.prices.price_rules.value,variants.prices.price_rules.attribute';
function listPrice(item){
 if(!Array.isArray(item.variants)||item.variants.length!==1)return '—';
 const prices=item.variants[0]?.prices;
 if(!Array.isArray(prices)||prices.length!==1)return prices?.length?'Несколько цен':'—';
 const p=prices[0];
 if(p.currency_code!=='rub'||p.min_quantity!=null||p.max_quantity!=null||p.price_list_id!=null||Object.keys(p.rules||{}).length||p.price_rules?.length)return '—';
 try{const [r,k]=major(minor(String(p.amount))).split('.');return r.replace(/\B(?=(\d{3})+(?!\d))/g,' ')+(k==='00'?'':','+k)+' ₽'}catch{return '—'}
}
function visibleSwitch(active,label,action,disabled){
 const b=button('',action,'switch');b.setAttribute('role','switch');b.setAttribute('aria-label',label);b.setAttribute('aria-checked',String(active));b.disabled=disabled;return b
}
function availabilityLabel(item,rows){
 if(item.status==='draft')return 'Черновик';
 if(item.status!=='published'||item.metadata?.floway_visible!==true)return 'Скрыт';
 const ids=(item.categories||[]).map(c=>c.id);
 if(!ids.length||!ids.some(id=>rows.some(c=>c.id===id&&effective(c,rows))))return 'Включён · скрыт категорией';
 return 'Включён';
}
async function setListVisibility(item,q,p){
 if(!owner())throw Error('Только чтение');
 const on=item.status==='published'&&item.metadata?.floway_visible===true;
 if(!['draft','published'].includes(item.status))throw Error('Недоступный статус товара');
 if(!confirm(on?'Скрыть товар с витрины?':item.status==='draft'?'Опубликовать товар и включить видимость?':'Включить видимость товара?'))return;
 // Native publication validates the complete persisted product, ready primary
 // photo and exact RUB. Do not retry, optimistically flip or bypass receipts.
 await mutate('/admin/products/'+item.id,{...(item.status==='draft'?{status:'published'}:{}),metadata:{floway_visible:!on}});
 await productsView(q,p);say(on?'Видимость изменена':item.status==='draft'?'Товар опубликован':'Видимость изменена');
}
function actionMenu(){
 const details=el('details',undefined,'action-menu'),summary=el('summary','⋯');summary.setAttribute('aria-label','Действия');
 const actions=el('div',undefined,'row-actions');append(details,summary,actions);return {details,actions}
}
function productListTile(item,q,p,primary,rows,grid){
 const title=button(item.title||'Без названия',async()=>productView(item.id),'title');
 title.dataset.productId=item.id;
 const thumb=el('div',undefined,'product-thumb');
 if(primary){const img=el('img');img.alt='Фотография товара';thumb.append(img);loadPreview(img,'/floway/staff/assets/product/'+item.id+'/'+primary+'/preview')}
 else thumb.append(el('span','Нет фото'));
 const names=(item.categories||[]).map(c=>{const cat=rows.find(x=>x.id===c.id);return cat?catLabel(cat,rows):'Категория недоступна'});
 const category=el('span',names.join(', ')||'Без категории','muted');
 const price=el('span',listPrice(item),'price');
 const active=item.status==='published'&&item.metadata?.floway_visible===true;
 const vis=el('div',undefined,'visibility');
 const sw=visibleSwitch(active,'Изменить видимость: '+(item.title||'Без названия'),async()=>setListVisibility(item,q,p),!owner()||!['draft','published'].includes(item.status));
 sw.dataset.visibilityProduct=item.id;
 append(vis,sw,el('span',availabilityLabel(item,rows),'tag'+(item.status==='draft'?' draft':'')));
 const {details,actions}=actionMenu();
 const open=button('Изменить',async()=>productView(item.id),'edit-link');if(!owner())open.textContent='Открыть';actions.append(open);
 if(owner()){const duplicate=button('Дублировать',async()=>{
   if(!confirm('Создать отдельный черновик товара?'))return;
   const r=await mutate(base+'/products/'+item.id+'/duplicate',{});const nextId=r.product?.id||r.entity;
   await productView(nextId);say('Создан отдельный черновик.'+(r.skippedPhotos?' Часть фото нужно выбрать заново.':''));
 },'duplicate-link');actions.append(duplicate)}
 if(grid){const card=el('article',undefined,'product-card'),body=el('div',undefined,'product-card-body');append(body,category,title,price,vis,details);append(card,thumb,body);return card}
 const row=el('tr');for(const child of [thumb,title,category,price,vis,details]){const td=el('td');td.append(child);row.append(td)}return row
}
async function productsView(q=query,p=page,filter=categoryFilter){
 resetView('products');header();query=q;page=p;categoryFilter=filter;
 const heading=el('div',undefined,'heading-row'),headingActions=el('div',undefined,'actions');heading.append(el('h1','Товары'),headingActions);
 if(owner())headingActions.append(button('Новый товар',async()=>productView(null),'primary','new-product'),button('Массовая загрузка',bulkView,'','bulk-open'));main.append(heading);
 const toolbar=el('form',undefined,'toolbar'),search=field(toolbar,'search','Поиск товаров',q,'search',{maxLength:120});
 toolbar.append(submit('Найти','search-submit'));
 const categorySelect=field(toolbar,'search-category','Категория','','select');opt(categorySelect,'','Все категории',!filter);
 append(toolbar,button('Обновить',async()=>productsView(query,page),'','refresh-products'));
 const modes=el('div',undefined,'mode');
 for(const [key,label] of [['table','Таблица'],['grid','Сетка']]){const b=button(label,async()=>{listMode=key;await productsView(query,page)},'', 'mode-'+key);b.setAttribute('aria-pressed',String(listMode===key));modes.append(b)}toolbar.append(modes);
 main.append(toolbar);formSubmit(toolbar,async()=>productsView(search.value.trim(),0,categorySelect.value));
 const pBox=panel('','list-panel');pBox.append(el('p','Загрузка товаров…','muted'));main.append(pBox);
 refreshCurrent=()=>productsView(query,page);
 try{
   const r=await api('/admin/products?limit=24&offset='+p*24+'&fields='+encodeURIComponent(listFields)+(q?'&q='+encodeURIComponent(q):'')+(filter?'&category_id='+encodeURIComponent(filter):''));
   epoch=version(r.version);
   if(!Array.isArray(r.data.products)||!Number.isSafeInteger(r.data.count)||r.data.products.length>24)throw Error('Список товаров недоступен');
   const c=await getCategories();if(c.version!==epoch)throw new HttpError(503,{message:'Каталог изменился'});
   categories=c.rows;
   for(const c of sortedCats(categories))opt(categorySelect,c.id,catLabel(c,categories),c.id===filter);
   if(filter&&!categories.some(c=>c.id===filter))opt(categorySelect,filter,'Категория больше недоступна',true);
   const products=r.data.products,previews=new Map();
   if(filter&&products.some(item=>!item.categories?.some(c=>c.id===filter)))throw Error('Фильтр категории недоступен');
   // Bounded parallel reads of linked READY derivatives only; reject mixed
   // catalog snapshots. Never use Medusa thumbnail URLs or private S3 keys.
   for(let i=0;i<products.length;i+=4)await Promise.all(products.slice(i,i+4).map(async item=>{
     if(!/^prod_[A-Za-z0-9]+$/.test(item.id))throw Error('Некорректный товар');
     const g=(await api('/floway/staff/assets/product/'+item.id)).data;
     if(g.version!==epoch)throw new HttpError(503,{message:'Каталог изменился'});
     if(!Array.isArray(g.ids)||g.primary!==(g.ids[0]??null))throw Error('Галерея недоступна');
     previews.set(item.id,g.primary);
   }));
   pBox.replaceChildren(el('p','Всего: '+r.data.count,'muted'));
   const grid=listMode==='grid',rows=el(grid?'div':'table',undefined,grid?'product-grid':'list');
   let body=rows;
   if(!grid){
     const thead=el('thead'),tr=el('tr');for(const label of ['Фотография','Название','Категория','Цена','Видимость','Действия']){const th=el('th',label);th.scope='col';tr.append(th)}thead.append(tr);body=el('tbody');rows.append(thead,body)
   }
   pBox.append(rows);
   for(const item of products){body.append(productListTile(item,q,p,previews.get(item.id),categories,grid))}
   if(!products.length)pBox.append(el('p','Товары не найдены.','muted'));
   const actions=el('div',undefined,'actions'),prev=button('Назад',async()=>productsView(q,p-1)),next=button('Далее',async()=>productsView(q,p+1));
   prev.disabled=p===0;next.disabled=(p+1)*24>=r.data.count;append(actions,prev,el('span','Страница '+(p+1),'muted'),next);pBox.append(actions);
 }catch(e){pBox.replaceChildren(el('p','Не удалось загрузить список.','error'),button('Повторить',async()=>productsView(q,p),'','retry-list'));throw e}
}
function minor(value){
 const s=String(value).trim().replace(',','.');
 if(!/^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$/.test(s)||s.length>19)throw Error('Введите цену в рублях, не более двух знаков после запятой.');
 const parts=s.split('.'),n=BigInt(parts[0])*100n+BigInt((parts[1]||'').padEnd(2,'0'));
 if(n<=0n||n>BigInt(Number.MAX_SAFE_INTEGER))throw Error('Недопустимая цена');
 return Number(n);
}
function major(n){const k=BigInt(n);return String(k/100n)+'.'+String(k%100n).padStart(2,'0')}
function nativeAmount(n){const value=Number(major(n));if(minor(String(value))!==n)throw Error('Цена не представима точно');return value}
function optionalInt(input,max){const s=input.value.trim();if(!s)return undefined;if(!/^[1-9][0-9]*$/.test(s)||!Number.isSafeInteger(Number(s))||Number(s)>max)throw Error('Недопустимое числовое поле');return Number(s)}
const productFields='id,title,status,description,metadata,origin_country,collection_id,categories.id,variants.id,variants.title,variants.manage_inventory,*variants.prices,variants.prices.price_rules.value,variants.prices.price_rules.attribute,sales_channels.id';
async function productView(id){
 resetView('product-detail');currentId=id;header();main.append(el('h1',id?'Карточка товара':'Новый товар'));
 refreshCurrent=()=>productView(id);
 const actions=el('div',undefined,'editor-toolbar');append(actions,button('К списку',async()=>{if(confirmLeave())await productsView(query,page)}),button('Обновить карточку',async()=>{if(confirmLeave())await productView(id)},'','refresh-product'));main.append(actions);
 const layout=el('div',undefined,'editor-layout'),p=panel('','editor-card'),side=el('div',undefined,'editor-side');p.append(el('p','Загрузка карточки…','muted'));layout.append(p,side);main.append(layout);
 try{
   const c=await getCategories();categories=c.rows;epoch=c.version;
   let product=null,gallery={ids:[],version:c.version},channels=[];
   if(id){
     const r=await api('/admin/products/'+encodeURIComponent(id)+'?fields='+encodeURIComponent(productFields));
     gallery=(await api('/floway/staff/assets/product/'+encodeURIComponent(id))).data;
     if(r.version!==epoch||gallery.version!==epoch)throw new HttpError(503,{message:'Каталог изменился'});
     product=r.data.product;if(!product||product.id!==id||!Array.isArray(gallery.ids))throw Error('Карточка недоступна');
   }else{
     const r=await api('/admin/sales-channels?limit=100&fields=id,name');
     if(!Array.isArray(r.data.sales_channels)||r.data.count>100)throw Error('Каналы продаж недоступны');
     channels=r.data.sales_channels;
   }
   edit=product;photoIds=[...gallery.ids];savedPhotoIds=[...gallery.ids];
   const d=product?.metadata?.floway_details||{},v=product?.variants?.[0],prices=v?.prices||[];
   const complex=!!product&&((product.variants||[]).length!==1||prices.length>1||prices.some(x=>x.currency_code!=='rub'||x.min_quantity!=null||x.max_quantity!=null||Object.keys(x.rules||{}).length));
   const readonly=!owner()||complex;
   p.replaceChildren(el('p',id?availabilityLabel(product,categories):'Сначала сохраните черновик, затем добавьте фотографии.','tag'+(product?.status==='draft'?' draft':'')));
   if(complex)p.append(el('p','Историческая карточка со сложными ценами или вариантами: обычное редактирование отключено, чтобы не потерять данные.','muted'));
   if(!owner())p.append(el('p','У вас доступ только к просмотру.','muted'));
   const f=el('form',undefined,'grid');
   const title=field(f,'product-title','Название',product?.title||'','text',{required:true,maxLength:300,disabled:readonly,className:'full'});
   const price=field(f,'product-price','Цена, ₽',prices.length===1?String(prices[0].amount):'','text',{inputMode:'decimal',disabled:readonly});
   const old=field(f,'product-old-price','Старая цена, ₽',d.oldPriceMinor?major(d.oldPriceMinor):'','text',{inputMode:'decimal',disabled:readonly});
   const description=field(f,'product-description','Описание',product?.description||'','textarea',{maxLength:10000,disabled:readonly,className:'full'});
   const composition=field(f,'product-composition','Состав',d.composition||'','textarea',{maxLength:10000,disabled:readonly,className:'full'});
   const unit=field(f,'product-unit','Единица продажи',d.unit||'','text',{maxLength:80,disabled:readonly});
   const country=field(f,'product-country','Страна (код ISO, например RU)',product?.origin_country||'','text',{maxLength:2,disabled:readonly});
   const length=field(f,'product-length','Длина стебля, см',d.stemLengthCm??'','text',{inputMode:'numeric',disabled:readonly});
   const count=field(f,'product-count','Стеблей в пачке',d.stemCount??'','text',{inputMode:'numeric',disabled:readonly});
   const fs=el('fieldset',undefined,'full');fs.append(el('legend','Категории'));const picker=el('div',undefined,'category-picker');fs.append(picker);
   const currentIds=new Set((product?.categories||[]).map(x=>x.id)),checks=[];
   for(const cat of sortedCats(categories)){
     const n=check(picker,'cat-'+cat.id,catLabel(cat,categories)+(effective(cat,categories)?'':' · скрыта'),currentIds.has(cat.id),readonly);
     checks.push([cat.id,n]);
   }
   if(!categories.length)picker.append(el('p','Нет категорий. Создайте категорию.','muted'));f.append(fs);
   let channel=null;
   if(!id){channel=field(f,'product-channel','Канал продаж','','select',{required:true,disabled:readonly,className:'full'});opt(channel,'','Выберите канал');for(const c of channels)opt(channel,c.id,c.name,channels.length===1)}
   if(product?.collection_id)f.append(el('p','Коллекция сохранена: '+product.collection_id,'muted full'));
   else f.append(el('p','Выбор коллекций будет доступен в отдельном разделе управления.','muted full'));
   if(!readonly){f.id='product-form';const save=submit('Сохранить '+(id?'карточку':'черновик'),'save-product');save.setAttribute('form',f.id);actions.append(save)}
   function group(label,fields){
     const section=el('section',undefined,'form-section full'),groupGrid=el('div',undefined,'grid');
     section.append(el('h2',label),groupGrid);for(const n of fields){if(n)groupGrid.append(n.closest('label.field')||n)}f.append(section);
   }
   group('Основное',[title,price,old,fs,channel]);
   group('Описание и состав',[description,composition]);
   group('Характеристики',[unit,country,length,count]);
   p.append(f);formBaseline=values();
   f.addEventListener('input',formChanged);f.addEventListener('change',formChanged);
   formSubmit(f,async()=>{
     if(readonly)return;if(galleryDirty||pendingUpload)throw Error('Сначала сохраните или отмените изменения фотографий');
     const priceMinor=price.value.trim()?minor(price.value):null;
     const details={};
     if(composition.value.trim()||unit.value.trim()||old.value.trim()||length.value.trim()||count.value.trim()){
       if(!composition.value.trim()||!unit.value.trim())throw Error('Заполните состав и единицу продажи');
       details.composition=composition.value.trim();details.unit=unit.value.trim();
       if(old.value.trim()){details.oldPriceMinor=minor(old.value);if(priceMinor!==null&&details.oldPriceMinor<=priceMinor)throw Error('Старая цена должна быть выше текущей')}
       const l=optionalInt(length,1000),c=optionalInt(count,10000);if(l!==undefined)details.stemLengthCm=l;if(c!==undefined)details.stemCount=c;
     }else if(d.composition)throw Error('Состав и единицу нельзя очистить одновременно; заполните данные');
     const origin=country.value.trim().toLowerCase();if(origin&&!/^[a-z]{2}$/.test(origin))throw Error('Введите двухбуквенный код страны');
     const metadata=Object.keys(details).length?{floway_details:details}:{};
     const body={title:title.value.trim(),description:description.value.trim(),origin_country:origin||null,categories:checks.filter(x=>x[1].checked).map(x=>({id:x[0]})),metadata};
     if(!id){
       if(!channel?.value)throw Error('Выберите канал продаж');
       Object.assign(body,{status:'draft',handle:'floway-'+crypto.randomUUID(),sales_channels:[{id:channel.value}],options:[{title:'Default',values:['Default']}],variants:[{title:'Default',manage_inventory:false,options:{Default:'Default'},prices:priceMinor===null?[]:[{currency_code:'rub',amount:nativeAmount(priceMinor)}]}]});
     }else{
       const prior=prices.length===1?minor(String(prices[0].amount)):null;
       if(priceMinor!==prior)body.variants=[{id:v.id,title:v.title||'Default',manage_inventory:false,prices:priceMinor===null?[]:[{...(prices[0]?.id?{id:prices[0].id}:{}),currency_code:'rub',amount:nativeAmount(priceMinor)}]}];
     }
     const result=await mutate(id?'/admin/products/'+id:'/admin/products',body);
     const nextId=result.product?.id||result.entity;if(!nextId)throw Error('Не получен ID товара');
     formDirty=false;await productView(nextId);say('Карточка сохранена.');
   });
   if(id){
     const g=panel('Фотографии');g.id='gallery-panel';side.append(g);renderGallery(g,id);
     const visibility=panel('Видимость','product-visibility'),line=el('div',undefined,'visibility-line'),label=el('div');
     append(label,el('strong','Показывать на витрине'),el('p',availabilityLabel(product,categories),'muted'));
     const on=product.status==='published'&&product.metadata?.floway_visible===true;
     const clean=()=>{if(formDirty||galleryDirty||pendingUpload)throw Error('Сначала сохраните изменения карточки и фотографий')};
     if(owner()){
       // These are the original native publication and visibility mutations;
       // the UI switch only changes after the authoritative reread.
       const sw=visibleSwitch(on,'Изменить видимость товара',async()=>{
         clean();
         if(product.status==='draft'){
           if(!confirm('Опубликовать товар и включить видимость?'))return;
           await mutate('/admin/products/'+id,{status:'published',metadata:{floway_visible:true}});
           await productView(id);say('Товар опубликован.');
         }else{
           if(!confirm(on?'Скрыть товар с витрины?':'Включить видимость товара?'))return;
           await mutate('/admin/products/'+id,{metadata:{floway_visible:!on}});await productView(id);say('Видимость изменена.');
         }
       },false);
       sw.id=product.status==='draft'?'publish-product':'toggle-product';
       append(line,label,sw);visibility.append(line);
       if(product.status==='draft')visibility.append(el('p','Черновик станет видимым только после проверки сервером всех обязательных данных и явного подтверждения.','muted'));
       const controls=el('div',undefined,'actions');
       if(product.status!=='draft')controls.append(button('Перевести в черновик',async()=>{clean();if(!confirm('Перевести товар в черновик?'))return;await mutate('/admin/products/'+id,{status:'draft',metadata:{floway_visible:false}});await productView(id);say('Товар снят с публикации.')},'','unpublish-product'));
       controls.append(button('Дублировать в черновик',async()=>{clean();const r=await mutate(base+'/products/'+id+'/duplicate',{});const nextId=r.product?.id||r.entity;await productView(nextId);say('Создан отдельный черновик.'+(r.skippedPhotos?' Часть фото нужно выбрать заново.':''))},'','duplicate-product'));
       visibility.append(controls);
     }else append(visibility,line,el('p','У вас доступ только к просмотру.','muted'));
     if(!owner())append(line,label,visibleSwitch(on,'Видимость товара',async()=>{},true));
     side.append(visibility);
   }else {const g=panel('Фотографии','new-gallery');g.append(el('p','Сначала сохраните черновик, затем добавьте фотографии.','muted'));side.append(g)}
 }catch(e){actions.querySelector('#save-product')?.remove();p.replaceChildren(el('p','Не удалось загрузить карточку.','error'),button('Повторить',async()=>productView(id)));throw e}
}
function loadPreview(img,path){
 const activeToken=token;
 fetch(path,{headers:{Authorization:'Bearer '+activeToken},credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)}).then(async r=>{if(!r.ok||r.headers.get('content-type')!=='image/webp')throw Error();const url=URL.createObjectURL(await r.blob());if(!img.isConnected||activeToken!==token){URL.revokeObjectURL(url);return}photoURLs.push(url);img.src=url}).catch(()=>{if(img.isConnected){img.replaceWith(el('p','Фото недоступно. Обновите карточку.','muted'))}});
}
function renderGallery(g,id){
 clearPhotos();g.replaceChildren(el('h2','Фотографии'));
 gallerySelected=Math.max(0,Math.min(photoIds.length-1,gallerySelected));
 g.append(el('p','Первая фотография — основная. Только готовые обработанные изображения.','muted'));
 const preview=el('div',undefined,'gallery-preview');preview.id='gallery-preview';
 function previewSelected(){
   const prior=preview.querySelector('img')?.src;if(prior?.startsWith('blob:')){URL.revokeObjectURL(prior);photoURLs=photoURLs.filter(url=>url!==prior)}
   preview.replaceChildren();
   const selected=photoIds[gallerySelected];if(!selected)return;
   const img=el('img');img.alt=gallerySelected===0?'Основная фотография':'Фото '+(gallerySelected+1);
   const path=savedPhotoIds.includes(selected)?'/floway/staff/assets/product/'+id+'/'+selected+'/preview':'/floway/staff/assets/'+selected+'/preview';
   append(preview,img,el('span',img.alt,'gallery-label'));loadPreview(img,path);
 }
 g.append(preview);previewSelected();
 let dragPhoto=null;
 function move(i,to){
   if(formDirty)throw Error('Сначала сохраните карточку');
   if(i<0||to<0||i>=photoIds.length||to>=photoIds.length||i===to)return;
   const [p]=photoIds.splice(i,1);photoIds.splice(to,0,p);gallerySelected=to;galleryDirty=true;persistDraftChanges();renderGallery(g,id)
 }

 const list=el('div',undefined,'gallery');list.id='photo-list';
 photoIds.forEach((photo,i)=>{
   const tile=el('div',undefined,'photo'+(gallerySelected===i?' selected':'')),img=el('img');img.alt=i===0?'Основная фотография':'Фото '+(i+1);
   const path=savedPhotoIds.includes(photo)?'/floway/staff/assets/product/'+id+'/'+photo+'/preview':'/floway/staff/assets/'+photo+'/preview';
   loadPreview(img,path);
   tile.append(el('p',i===0?'Основная':'Дополнительная '+i,'muted'));
   if(owner()){
     const a=el('div',undefined,'actions');
     const up=button('↑',async()=>move(i,i-1));up.setAttribute('aria-label','Переместить фото '+(i+1)+' выше');up.disabled=i===0;
     const down=button('↓',async()=>move(i,i+1));down.setAttribute('aria-label','Переместить фото '+(i+1)+' ниже');down.disabled=i===photoIds.length-1;
     append(a,up,down,button('Основная',async()=>move(i,0)),button('Убрать',async()=>{if(formDirty)throw Error('Сначала сохраните карточку');photoIds.splice(i,1);gallerySelected=Math.min(gallerySelected,photoIds.length-1);galleryDirty=true;persistDraftChanges();renderGallery(g,id)}));tile.append(a);
     tile.draggable=true;tile.addEventListener('dragstart',e=>{dragPhoto=photo;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain','photo')});
     tile.addEventListener('dragover',e=>{if(dragPhoto)e.preventDefault()});
     tile.addEventListener('drop',e=>{e.preventDefault();const from=photoIds.indexOf(dragPhoto);dragPhoto=null;if(from>=0)run(async()=>move(from,i))});
     tile.addEventListener('dragend',()=>{dragPhoto=null});
   }
   const select=button('',async()=>{gallerySelected=i;for(const t of list.children)t.classList.toggle('selected',t===tile);previewSelected()},'thumb-preview');select.setAttribute('aria-label','Просмотреть фото '+(i+1));select.append(img);tile.prepend(select);
   list.append(tile);
 });
 if(!photoIds.length)list.append(el('p','Фотографий пока нет.','muted'));g.append(list);
 if(!owner())return;
 const f=el('form',undefined,'toolbar'),file=field(f,'photo-file','Добавить фото','','file',{accept:'image/jpeg,image/png,image/webp',required:true,disabled:!!pendingUpload});
 const upload=submit('Загрузить','upload-photo');upload.disabled=!!pendingUpload;f.append(upload);g.append(f);
 formSubmit(f,async()=>{
   if(recoveredDraft)throw Error('Сначала сохраните или отмените восстановленный черновик');if(formDirty)throw Error('Сначала сохраните карточку');if(photoIds.length>=50)throw Error('Галерея заполнена');
   const selected=file.files?.[0];if(!selected||selected.size>20*1024*1024)throw Error('Выберите JPEG, PNG или WebP до 20 МБ');
   const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(selected)});
   const r=(await api('/floway/staff/assets','POST',{data})).data;
   pendingUpload={id:r.id,state:r.state};renderGallery(g,id);await pollUpload(g,id);
 });
 if(pendingUpload){
   const state=el('p','Обработка: '+pendingUpload.state,'tag');state.id='upload-state';g.append(state);
   g.append(button('Проверить обработку',async()=>pollUpload(g,id),'','check-upload'));
   if(pendingUpload.state==='failed')g.append(button('Повторить обработку',async()=>{await api('/floway/staff/assets/'+pendingUpload.id+'/retry','POST',{});pendingUpload.state='staged';await pollUpload(g,id)},'','retry-upload'));
   g.append(button('Отменить выбор',async()=>{pendingUpload=null;renderGallery(g,id)}));
 }
 const actions=el('div',undefined,'actions'),save=button('Сохранить фотографии',async()=>{
   if(formDirty)throw Error('Сначала сохраните карточку');if(pendingUpload)throw Error('Дождитесь обработки или отмените выбор');
   await mutate('/floway/staff/assets/product/'+id,{ids:[...photoIds]});
   galleryDirty=false;await productView(id);say('Фотографии сохранены.');
 },'primary','save-gallery');
 save.disabled=!galleryDirty;append(actions,save,button('Отменить изменения фото',async()=>{if(recoveredDraft&&sameEditor(recoveredDraft))throw Error('Для отказа от восстановленного черновика используйте отдельную кнопку');photoIds=[...savedPhotoIds];galleryDirty=false;pendingUpload=null;renderGallery(g,id)}));g.append(actions);
}
async function pollUpload(g,id){
 if(!pendingUpload)return;
 for(let i=0;i<30;i++){
   const r=(await api('/floway/staff/assets/'+pendingUpload.id)).data;pendingUpload.state=r.state;
   if(r.state==='ready'){if(!photoIds.includes(r.id)){photoIds.push(r.id);galleryDirty=true}pendingUpload=null;renderGallery(g,id);say('Фото готово. Сохраните галерею.');return}
   if(r.state==='failed'){renderGallery(g,id);say('Обработка не завершена. Повторите только доступную операцию. ',true);return}
   const state=document.getElementById('upload-state');if(state)state.textContent='Обработка: '+r.state+' · попытки '+r.job?.attempts;
   await new Promise(resolve=>setTimeout(resolve,500));
 }
 renderGallery(g,id);say('Фото ещё обрабатывается. Проверьте статус позже.');
}
async function categoriesView(){
 resetView('categories');header();
 const heading=el('div',undefined,'heading-row'),a=el('div',undefined,'actions');
 append(a,button('Обновить',categoriesView,'','refresh-categories'));if(owner())a.append(button('Новая категория',async()=>categoryView(null),'primary','new-category'));
 heading.append(el('h1','Категории и подкатегории'),a);main.append(heading);
 const p=panel('','categories-panel');p.append(el('p','Загрузка категорий…','muted'));main.append(p);refreshCurrent=categoriesView;
 try{
   const r=await getCategories();categories=r.rows;epoch=r.version;p.replaceChildren();
   const roots=sortedCats(categories.filter(x=>!x.parent_category_id)),seen=new Set();
   const heading=el('div',undefined,'category-heading');for(const v of ['Название','Порядок','Видимость','Действия'])heading.append(el('span',v,v==='Порядок'?'category-order':''));p.append(heading);
   function row(c,child=false,toggle=null){
     seen.add(c.id);const r=el('div',undefined,'category-row'+(child?' child':'')),name=el('div',undefined,'category-name'),b=button(c.name,async()=>categoryView(c.id),'title');
     b.dataset.categoryId=c.id;append(name,toggle,b);
     const vis=el('div',undefined,'visibility'),sw=visibleSwitch(c.is_active===true,'Изменить видимость категории: '+c.name,async()=>{
       if(!owner())throw Error('Только чтение');
       if(!confirm(c.is_active?'Выключить категорию? Состояния подкатегорий сохранятся.':'Включить категорию?'))return;
       await mutate('/admin/product-categories/'+c.id,{is_active:!c.is_active});
       await categoriesView();say('Видимость категории изменена.');
     },!owner());sw.dataset.visibilityCategory=c.id;
     append(vis,sw,el('span',(c.is_active?'Включена':'Выключена')+(effective(c,categories)?'':' · скрыта на витрине'),'tag'));
     const {details,actions}=actionMenu();actions.append(button(owner()?'Изменить':'Открыть',async()=>categoryView(c.id),'edit-link'));
     if(owner())actions.append(button('Удалить',async()=>{if(!confirm('Удалить категорию? Связанные категории и товары защищены.'))return;await mutate(base+'/categories/'+c.id+'/remove',{});await categoriesView();say('Категория удалена.')},'danger'));
     append(r,name,el('span',String(c.rank??0),'muted category-order'),vis,details);return r
   }
   for(const root of roots){
     const children=el('div',undefined,'category-group'),open=!collapsedCategories.has(root.id);
     children.hidden=!open;
     const toggle=button(open?'−':'+',async()=>{const show=children.hidden;children.hidden=!show;toggle.textContent=show?'−':'+';toggle.setAttribute('aria-expanded',String(show));if(show)collapsedCategories.delete(root.id);else collapsedCategories.add(root.id)},'tree-toggle');
     toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label','Подкатегории: '+root.name);toggle.dataset.categoryTree=root.id;
     p.append(row(root,false,toggle),children);
     for(const child of sortedCats(categories.filter(x=>x.parent_category_id===root.id)))children.append(row(child,true));
     if(owner()){const add=el('div',undefined,'category-add');add.append(button('Добавить подкатегорию',async()=>categoryView(null,root.id)));children.append(add)}
   }
   for(const c of categories.filter(x=>!seen.has(x.id)))p.append(row(c,true));
   p.append(el('p',categories.length?categories.length+' категорий и подкатегорий':'Категорий пока нет.','muted category-summary'));
 }catch(e){p.replaceChildren(el('p','Не удалось загрузить категории.','error'),button('Повторить',categoriesView));throw e}
}
async function categoryView(id,parentId=null){
 resetView('category-detail');currentId=id;header();main.append(el('h1',id?'Категория':'Новая категория'));
 main.append(button('К категориям',async()=>{if(confirmLeave())await categoriesView()}));
 refreshCurrent=()=>categoryView(id);
 const r=await getCategories();categories=r.rows;epoch=r.version;
 const current=id?categories.find(c=>c.id===id):null;if(id&&!current)throw Error('Категория не найдена');
 const p=panel(),f=el('form',undefined,'grid'),readonly=!owner();
 const name=field(f,'category-name','Название',current?.name||'','text',{required:true,maxLength:300,disabled:readonly,className:'full'});
 const parent=field(f,'category-parent','Родитель','','select',{disabled:readonly});
 opt(parent,'','Нет (верхний уровень)',!(id?current?.parent_category_id:parentId));
 for(const c of sortedCats(categories.filter(c=>!c.parent_category_id&&c.id!==id)))opt(parent,c.id,c.name,c.id===(id?current?.parent_category_id:parentId));
 const rank=field(f,'category-rank','Порядок',String(current?.rank??0),'number',{min:0,step:1,required:true,disabled:readonly});
 const active=check(f,'category-active','Включена',current?.is_active??false,readonly);
 if(!readonly)f.append(submit('Сохранить категорию','save-category'));
 p.append(f);main.append(p);formBaseline=values();if(!id&&parentId){formBaseline['category-parent']='';formDirty=true}f.addEventListener('input',formChanged);f.addEventListener('change',formChanged);
 formSubmit(f,async()=>{
   const order=Number(rank.value);if(!Number.isSafeInteger(order)||order<0)throw Error('Порядок должен быть целым неотрицательным числом');
   const body={name:name.value.trim(),parent_category_id:parent.value||null,rank:order,is_active:active.checked,...(!id?{handle:'floway-'+crypto.randomUUID(),is_internal:false}:{})};
   const result=await mutate(id?'/admin/product-categories/'+id:'/admin/product-categories',body);
   formDirty=false;await categoryView(result.product_category?.id||result.entity);say('Категория сохранена.');
 });
 if(id&&owner())p.append(button('Удалить категорию',async()=>{if(formDirty)throw Error('Сначала сохраните изменения');if(!confirm('Удалить категорию? Связанные категории и товары защищены.'))return;await mutate(base+'/categories/'+id+'/remove',{});await categoriesView();say('Категория удалена.')},'danger','remove-category'));
}
function initMenu(){
 document.getElementById('menu-toggle').addEventListener('click',()=>menu(true));
 document.getElementById('menu-close').addEventListener('click',()=>menu(false,true));
 document.getElementById('menu-overlay').addEventListener('click',()=>menu(false,true));
 window.addEventListener('keydown',e=>{
   const sidebar=document.getElementById('sidebar');
   if(!sidebar.hasAttribute('data-open')||!window.matchMedia('(max-width:900px)').matches)return;
   if(e.key==='Escape'){e.preventDefault();menu(false,true);return}
   if(e.key==='Tab'){
     const nodes=[...sidebar.querySelectorAll('button:not(:disabled):not([hidden])')],first=nodes[0],last=nodes[nodes.length-1];
     if(!first)return;
     if(!sidebar.contains(document.activeElement)||(e.shiftKey&&document.activeElement===first)||(!e.shiftKey&&document.activeElement===last)){e.preventDefault();(e.shiftKey?last:first).focus()}
   }
 });
}
// A-02 increment: server-staged grouping and field editing only; never writes catalog.
async function bulkView(){
 if(!owner())throw Error('Только владелец');
 if(pendingRequest||recoveredDraft||conflictDraft)throw Error('Сначала завершите восстановление редактора');
 resetView('products-bulk');header();
 const path=base+'/bulk';
 const channelData=(await api('/admin/sales-channels?limit=100&fields=id,name')).data;
 if(!Array.isArray(channelData.sales_channels)||channelData.count>100)throw Error('Каналы продаж недоступны');
 let chosenChannel=channelData.sales_channels.length===1?channelData.sales_channels[0].id:'';
 let state=(await api(path)).data,selection=new Set(),selectedRows=new Set(),history=[],states=new Map(),files=[],panelOpen=true,tab='photos',size=104,sidebarWidth=30,saveQueue=Promise.resolve(),saveError=null;
 const host=el('section',undefined,'bulk-workspace');main.append(host);
 const status=el('p','','muted');main.append(status);
 const snapshot=()=>JSON.parse(JSON.stringify(state.draft));
 function report(text){status.textContent=text}
 async function statuses(){states.clear();for(let i=0;i<state.draft.photos.length;i+=4)await Promise.all(state.draft.photos.slice(i,i+4).map(async id=>states.set(id,(await api('/floway/staff/assets/'+id)).data)));}
 async function persist(d){
   if(saveError)throw saveError;
   const r=await api(path,'POST',{revision:state.revision,draft:d});state=r.data;report('Сохранено на сервере');
 }
 function queueEdit(d){
   report('Сохранение…');formDirty=true;
   saveQueue=saveQueue.then(async()=>{if(saveError)return;await persist(d);formDirty=false}).catch(e=>{saveError=e;report('Не сохранено: '+e.message+'. Не закрывайте страницу.');formDirty=true});
 }
 bulkFlush=async()=>{if(view!=='products-bulk')return;await saveQueue;if(saveError)throw saveError};
 async function update(d){await persist(d);await statuses();render()}
 async function recover(){state=(await api(path)).data;saveError=null;formDirty=false;await statuses();render()}
 async function upload(){
   while(files.length){
     const f=files[0];
     try{
       const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(f)});
       const r=await api(path+'/upload','POST',{revision:state.revision,data});state={revision:r.data.revision,draft:r.data.draft};files.shift();report('Загружено '+state.draft.photos.length+' / 50; осталось '+files.length);
     }catch(e){if(e instanceof HttpError&&[401,403].includes(e.status))throw e;report(e instanceof HttpError&&e.status===429?'Лимит загрузки: подождите минуту и нажмите «Повторить загрузку». Осталось '+files.length:'Не загружено: '+f.name+' · '+e.message+'. Повторите после устранения ошибки.');break}
   }
   await statuses();render();
 }
 function thumbnail(id,click,label,productId=null){
   const b=button('',click,'bulk-photo');b.dataset.asset=id;b.setAttribute('aria-label',label);
   if(productId||states.get(id)?.state==='ready'){
     const img=el('img');img.alt='';b.append(img);loadPreview(img,productId?'/floway/staff/assets/product/'+productId+'/'+id+'/preview':'/floway/staff/assets/'+id+'/preview');
   }else b.append(el('span',states.get(id)?.state==='failed'?'Ошибка обработки':'Обработка'));
   return b;
 }
 function select(id){if(selection.has(id))selection.delete(id);else if(selection.size<4)selection.add(id);else say('Максимум 4 фотографии',true);showSelection()}
 function showSelection(){for(const b of host.querySelectorAll('.bulk-pool .bulk-photo')){b.setAttribute('aria-pressed',String(selection.has(b.dataset.asset)));}const n=document.getElementById('bulk-selected');if(n)n.textContent='Выбрано '+selection.size+' / 4 · нажмите главное фото среди выбранных';}
 async function group(mainId){if(!selection.size||!selection.has(mainId))return;const d=snapshot();history.push(d.groups.map(g=>g.id));d.groups.push({id:crypto.randomUUID(),photos:[mainId,...d.photos.filter(id=>selection.has(id)&&id!==mainId)],fields:{title:'',price:'',category:'',description:'',composition:'',unit:'',visible:false}});selection.clear();await update(d)}
 async function undo(){if(!history.length)return;selection.clear();const d=snapshot(),prior=new Set(history.pop());d.groups=d.groups.filter(g=>prior.has(g.id));await update(d)}
 // Keyboard actions inside the workspace do not steal Ctrl+Z from text inputs.
 host.addEventListener('keydown',e=>{if(e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement)return;if(e.ctrlKey&&e.key.toLowerCase()==='z'&&state.draft.stage===1&&history.length){e.preventDefault();run(undo)}if(e.key==='Enter'&&state.draft.stage===1&&selection.size===1){e.preventDefault();run(()=>group([...selection][0]))}});
 function render(){
   clearPhotos();host.replaceChildren();
   const top=el('div',undefined,'heading-row'),reload=el('button','Перечитать черновик');reload.type='button';reload.addEventListener('click',()=>{if(busy)return;if(saveError&&!confirm('Отказаться от несохранённых изменений и перечитать серверный черновик?'))return;saveError=null;run(recover)});top.append(el('h1','Массовая загрузка'),button('К товарам',async()=>productsView('',0,'')),reload);host.append(top);
   host.append(el('p','Этап '+state.draft.stage+' из 2 · серверный черновик. Изменения каталога пока не применяются.','muted'));
   if(state.blocked){host.append(el('p','Применение ожидает сверки. Черновик сохранён; до сверки не создавайте товары повторно.','muted'));return;}
   const controls=el('div',undefined,'actions');controls.append(button('Отменить сессию',async()=>{if(!confirm('Удалить незавершённую сессию? Уже опубликованные товары не изменятся.'))return;await update({stage:1,photos:[],groups:[]});files=[];history=[];selection.clear();render()}));host.append(controls);
   if(state.draft.stage===2){renderTable();return}
   const existing=panel('Существующие товары'),search=field(existing,'bulk-search','Поиск товара','','search');
   const choices=el('div',undefined,'actions');existing.append(choices);
   const targetGroup=field(existing,'bulk-target-group','Группа фотографий','','select');
   opt(targetGroup,'','Только редактирование полей / порядка');for(const [i,g] of state.draft.groups.entries())if(!g.target)opt(targetGroup,g.id,'Группа '+(i+1));
   const mode=field(existing,'bulk-target-mode','Галерея','','select');opt(mode,'append','Добавить фото');opt(mode,'replace','Заменить фото');
   existing.append(button('Найти',async()=>{
     const found=(await api('/admin/products?limit=20&fields=id,title&q='+encodeURIComponent(search.value))).data;
     choices.replaceChildren();for(const product of found.products??[]){
       const add=button(product.title,async()=>{
         const loaded=(await api(path+'/products/'+product.id)).data;
         const next=snapshot();if(next.groups.some(g=>g.target?.id===product.id))throw Error('Товар уже добавлен');
         const group=next.groups.find(g=>g.id===targetGroup.value);
         const target=loaded.target;
         if(group){
           target.mode=mode.value;target.gallery=target.mode==='append'?[...target.originalPhotos,...group.photos]:group.photos.slice();
           if(target.gallery.length>4||new Set(target.gallery).size!==target.gallery.length)throw Error('Итоговая галерея должна содержать не более четырёх разных фотографий');
           group.target=target;group.fields=loaded.fields;
         }else next.groups.push({id:crypto.randomUUID(),photos:[],fields:loaded.fields,target});
         history=[];await update(next);
       });choices.append(add);
     }
     if(!choices.childElementCount)choices.append(el('p','Товары не найдены'));
   }));host.append(existing);
   const picker=el('input');picker.type='file';picker.multiple=true;picker.accept='image/jpeg,image/png,image/webp';picker.setAttribute('aria-label','Выберите фотографии');picker.addEventListener('change',()=>{files.push(...picker.files);picker.value='';run(upload)});controls.append(picker,button('Проверить обработку',async()=>{await statuses();render()}));
   if(files.length)controls.append(el('span','Незагруженные файлы останутся только в этой вкладке.','muted'),button('Повторить загрузку ('+files.length+')',upload),button('Убрать очередь',async()=>{if(confirm('Убрать ещё не загруженные файлы?')){files=[];render()}}));
   const range=el('input');range.type='range';range.min='64';range.max='160';range.value=String(size);range.setAttribute('aria-label','Размер миниатюр');range.addEventListener('input',()=>{size=Number(range.value);host.style.setProperty('--bulk-size',size+'px')});controls.append(range,button(panelOpen?'Свернуть группы':'Показать группы',async()=>{panelOpen=!panelOpen;render()}));
   host.style.setProperty('--bulk-size',size+'px');
   const width=el('input');width.type='range';width.min='20';width.max='55';width.value=String(sidebarWidth);width.setAttribute('aria-label','Ширина панели групп');width.addEventListener('input',()=>{sidebarWidth=Number(width.value);host.style.setProperty('--bulk-side',sidebarWidth+'%')});controls.append(width);host.style.setProperty('--bulk-side',sidebarWidth+'%');
   const assigned=new Set(state.draft.groups.flatMap(g=>g.photos));
   const mobile=el('div',undefined,'bulk-tabs actions');mobile.append(button('Фото ('+(state.draft.photos.length-assigned.size)+')',async()=>{tab='photos';render()}),button('Группы ('+state.draft.groups.length+')',async()=>{tab='groups';render()}));host.append(mobile);
   const layout=el('div',undefined,'bulk-layout'+(panelOpen?'':' bulk-collapsed'));layout.dataset.tab=tab;host.append(layout);
   const pool=panel('Нераспределённые');pool.classList.add('bulk-pool');layout.append(pool);
   const count=el('p');count.id='bulk-selected';pool.append(count);
   const grid=el('div',undefined,'bulk-grid');pool.append(grid);
   for(const id of state.draft.photos.filter(id=>!assigned.has(id))){
     const holder=el('div',undefined,'bulk-tile');
     const ready=states.get(id)?.state==='ready';
     const photo=thumbnail(id,async()=>{if(!ready)return;if(selection.has(id))await group(id);else select(id)},'Фото '+(state.draft.photos.indexOf(id)+1));
     photo.addEventListener('click',e=>{if(e.ctrlKey||e.metaKey)e.stopImmediatePropagation()},true);
     photo.addEventListener('pointerup',e=>{if((e.ctrlKey||e.metaKey)&&ready)select(id)});
     photo.disabled=!ready;holder.append(photo);
     if(states.get(id)?.state==='failed'&&states.get(id)?.job?.state==='dead')holder.append(button('Повторить',async()=>{await api('/floway/staff/assets/'+id+'/retry','POST',{});await statuses();render()}));
     holder.append(button('Убрать',async()=>{const d=snapshot();d.photos=d.photos.filter(x=>x!==id);selection.delete(id);await update(d)}));grid.append(holder);
   }
   // Mouse marquee only starts in grid gaps, avoiding accidental thumbnail buttons.
   grid.addEventListener('pointerdown',e=>{
     if(e.pointerType!=='mouse'||e.button!==0||e.target!==grid)return;
     const x=e.clientX,y=e.clientY,rect=el('div',undefined,'bulk-marquee');document.body.append(rect);grid.setPointerCapture(e.pointerId);
     const move=ev=>{const left=Math.min(x,ev.clientX),top=Math.min(y,ev.clientY),right=Math.max(x,ev.clientX),bottom=Math.max(y,ev.clientY);Object.assign(rect.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});const hits=[...grid.querySelectorAll('.bulk-photo:not(:disabled)')].filter(b=>{const r=b.getBoundingClientRect();return r.left<right&&r.right>left&&r.top<bottom&&r.bottom>top});selection=new Set(hits.length<=4?hits.map(b=>b.dataset.asset):[]);showSelection();if(hits.length>4)say('Выберите не более 4 фотографий',true)};
     const end=()=>{rect.remove();grid.removeEventListener('pointermove',move);grid.removeEventListener('pointerup',end);grid.removeEventListener('pointercancel',end)};
     grid.addEventListener('pointermove',move);grid.addEventListener('pointerup',end);grid.addEventListener('pointercancel',end);
   });
   showSelection();
   const side=panel('Сформированные товары');side.classList.add('bulk-groups');layout.append(side);
   for(const [i,g] of state.draft.groups.entries()){
     const box=el('section',undefined,'bulk-group');box.append(el('strong',g.target?'Существующий: '+g.fields.title:'Товар '+(i+1)));const row=el('div',undefined,'bulk-group-photos');
     const finalGallery=g.target?.gallery??g.photos;
     if(g.target)box.append(el('p',g.target.mode==='append'?'Добавление фотографий':g.target.mode==='replace'?'Замена фотографий':'Существующая галерея','muted'));
     for(const [j,id] of finalGallery.entries()){
       const linked=g.target?.originalPhotos.includes(id)?g.target.id:null;
       const photo=thumbnail(id,async()=>{const d=snapshot(),target=d.groups[i],photos=target.target?.gallery??target.photos;const reordered=[id,...photos.filter(x=>x!==id)];if(target.target)target.target.gallery=reordered;else target.photos=reordered;await update(d)},j===0?'Главное фото':'Сделать главным',linked);if(j===0)photo.classList.add('bulk-main');row.append(photo);
       if(j>1)row.append(button('←',async()=>{const d=snapshot(),p=d.groups[i].target?.gallery??d.groups[i].photos;[p[j-1],p[j]]=[p[j],p[j-1]];await update(d)}));
     }
     box.append(row,button('Расформировать',async()=>{const d=snapshot();history=[];d.groups=d.groups.filter(x=>x.id!==g.id);await update(d)}));side.append(box);
   }
   const next=button('Подтвердить группы и продолжить',async()=>{if(!confirm('Подтвердить распределение фотографий?'))return;const d=snapshot();d.stage=2;await update(d)},'primary');
   next.disabled=!state.draft.groups.length||assigned.size!==state.draft.photos.length;host.append(next);
 }
 function renderTable(){
   const d=snapshot(),mass=panel('Массовое редактирование');host.append(mass,button('Назад к фотографиям',async()=>{const next=snapshot();next.stage=1;await update(next)}));
   const columns=[['title','Название'],['price','Цена, ₽'],['category','Категория'],['description','Описание'],['composition','Состав'],['unit','Единица'],['visible','Видимость']];
   const values=new Map();
   for(const [key,label] of columns.filter(c=>c[0]!=='title')){
     const wrap=el('div',undefined,'bulk-mass-field');const enabled=check(wrap,'bulk-enable-'+key,'Изменить '+label);const input=field(wrap,'bulk-mass-'+key,label,'',key==='visible'?'checkbox':key==='category'?'select':'text');if(key==='category'){opt(input,'','Без категории');for(const c of categories)opt(input,c.id,catLabel(c,categories))}values.set(key,{enabled,input});mass.append(wrap)
   }
   const value=(input,key)=>key==='visible'?input.checked:input.value;
   mass.append(button('Применить к выбранным',async()=>{const next=snapshot();for(const g of next.groups)if(selectedRows.has(g.id))for(const [key,{enabled,input}] of values)if(enabled.checked)g.fields[key]=value(input,key);await update(next)}));
   const scroll=el('div',undefined,'bulk-table-scroll'),table=el('table',undefined,'bulk-table'),head=el('tr');
   const allCell=el('th');head.append(allCell);const all=check(allCell,'bulk-all','Все',d.groups.every(g=>selectedRows.has(g.id)));all.addEventListener('change',()=>{selectedRows=new Set(all.checked?d.groups.map(g=>g.id):[]);render()});head.append(el('th','Фото'));for(const [,label] of columns)head.append(el('th',label));const thead=el('thead');thead.append(head);table.append(thead);const body=el('tbody');table.append(body);scroll.append(table);host.append(scroll);
   // Each input edits an explicit field. Save on change and serialize snapshots.
   for(const g of d.groups){
     const tr=el('tr'),sel=el('td'),checked=check(sel,'bulk-row-'+g.id,'',selectedRows.has(g.id));checked.addEventListener('change',()=>{if(checked.checked)selectedRows.add(g.id);else selectedRows.delete(g.id)});tr.append(sel);
     const td=el('td');const first=(g.target?.gallery??g.photos)[0];if(first)td.append(thumbnail(first,async()=>{},'Главное фото',g.target?.originalPhotos.includes(first)?g.target.id:null));else td.append(el('span','Нет фото'));tr.append(td);
     for(const [key,label] of columns){
       const cell=el('td'),input=field(cell,'bulk-'+g.id+'-'+key,label,g.fields[key],key==='visible'?'checkbox':key==='category'?'select':key==='description'||key==='composition'?'textarea':'text');
       if(key==='visible')input.checked=g.fields.visible;if(key==='category'){opt(input,'','Без категории',!g.fields.category);for(const c of categories)opt(input,c.id,catLabel(c,categories),g.fields.category===c.id)}
       input.addEventListener('change',()=>{g.fields[key]=value(input,key);queueEdit(JSON.parse(JSON.stringify(d)))});
       if(key!=='title')cell.append(button('К выбранным',async()=>{const next=snapshot();for(const row of next.groups)if(selectedRows.has(row.id))row.fields[key]=value(input,key);await update(next)}));
       tr.append(cell);
     }
     body.append(tr);
   }
   const applyPanel=panel('Подтверждение');
   const channel=field(applyPanel,'bulk-channel','Канал продаж','','select');opt(channel,'','Выберите канал');for(const c of channelData.sales_channels)opt(channel,c.id,c.name,c.id===chosenChannel);
   channel.addEventListener('change',()=>{chosenChannel=channel.value});
   applyPanel.append(el('p','Будут созданы или изменены товары из всех строк. Скрытые новые товары останутся черновиками. При ошибке оставшиеся строки сохранятся.','muted'));
   applyPanel.append(button('Подтвердить и применить',async()=>{
     if(!channel.value&&state.draft.groups.some(g=>!g.target))throw Error('Выберите канал продаж');
     if(!confirm('Применить изменения для '+state.draft.groups.length+' товаров? Видимые товары будут опубликованы.'))return;
     let completed=0,activeId=null;const ids=state.draft.groups.map(g=>g.id);
     try{
       for(const id of ids){
         activeId=id;const r=await api(path+'/apply','POST',{revision:state.revision,groupId:id,channel:channel.value});
         state={revision:r.data.revision,draft:r.data.draft};completed++;activeId=null;report('Применено '+completed+' / '+ids.length);
       }
     }catch(e){
       if(e instanceof HttpError&&[401,403].includes(e.status))throw e;
       const receipt=activeId?await api(path+'/receipt/'+activeId).then(r=>r.data).catch(()=>null):null;
       if(receipt?.result==='success')completed++;
       await recover();report('Подтверждено обработанных: '+completed+'. '+(receipt?.result==='success'?'Последняя запись подтверждена сервером.':e.message)+'. Проверьте оставшиеся строки перед повтором.');
       if(receipt?.result!=='success')throw e;
       return;
     }
     await statuses();render();report('Обработано товаров: '+completed);
   },'primary','bulk-apply'));host.append(applyPanel);
 }
 const c=await getCategories();categories=c.rows;await statuses();render();report('Сохранено на сервере');
}

function handleMagicFragment(){
 if(!location.hash.startsWith('#staff-link='))return false;
 const raw=location.hash.slice('#staff-link='.length);
 history.replaceState(null,'',location.pathname+location.search);
 pendingMagic={raw:/^[A-Za-z0-9_-]{43}$/.test(raw)?raw:null};
 presentPendingMagic();return true;
}
if(typeof window!=='undefined'){
 initMenu();window.addEventListener('hashchange',handleMagicFragment);
 if(!handleMagicFragment())loginView();
}
`;
