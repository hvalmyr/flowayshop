// Disposable DB only. Exercises real Medusa HTTP APIs on two workers sharing PostgreSQL/Redis.
import assert from 'node:assert/strict';
import { randomUUID,randomBytes,createHash } from 'node:crypto';
import { spawn,spawnSync } from 'node:child_process';
import sharp from 'sharp';
import pg from 'pg';
import {S3Client,ListObjectsV2Command,GetObjectCommand} from '@aws-sdk/client-s3';
import {writeFile,readFile,unlink,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {signInStaff,requestStaffMail} from './staff-magic-helper.mjs';
import { setTimeout as sleep } from 'node:timers/promises';
import { minorToRub, rubToMinor } from '../src/lib/rub.ts';
assert.equal(process.env.CI, 'true', 'Fixture must run only in disposable CI');
assert.equal(process.env.PAYMENT_MODE, 'disabled');
const a = 'http://127.0.0.1:9000', b = 'http://127.0.0.1:9001';
const email = 'staff@example.invalid', password = process.env.FLOWAY_TEST_PASSWORD;
assert.ok(password);
const suffix = randomUUID();
async function request(base, path, { method = 'GET', body, token, key, version, requestKey, expected = [200] } = {}) {
  // Adapt existing HTTP fixtures to the mandatory preconditions, not a bypass.
  // Never automatically replay a mutation. Explicit null exercises missing headers.
  const mutation=method==='POST'&&(/^\/admin\/(products|product-categories)(\/[A-Za-z0-9_]+)?$/.test(path)||/^\/floway\/staff\/assets\/product\/prod_[A-Za-z0-9]+$/.test(path)||/^\/floway\/staff\/catalog\/(products\/prod_[A-Za-z0-9]+\/duplicate|categories\/pcat_[A-Za-z0-9]+\/remove)$/.test(path));
  if(mutation&&token&&!expected.includes(403)){
    if(version===undefined){
      const epoch=await request(base,'/floway/staff/catalog/version',{token,expected:[200,503]});
      if(epoch.status===503){assert.ok(expected.includes(409),'Unexpected busy catalog');version='0';}
      else version=epoch.data.version;
    }
    if(requestKey===undefined)requestKey=randomUUID();
  }
  const response = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json', origin: 'http://127.0.0.1:9000' }),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(key ? { 'x-publishable-api-key': key } : {}),
      ...(version==null?{}:{'x-floway-catalog-version':version}),
      ...(requestKey==null?{}:{'x-floway-request-key':requestKey})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  assert.ok(expected.includes(response.status), method + ' ' + path + ' unexpected HTTP ' + response.status);
  const data = await response.json().catch(() => null);
  return { status: response.status, data, version:response.headers.get('x-floway-catalog-version') };
}
const staffEnrollment=await signInStaff(request,a,email),readerEnrollment=await signInStaff(request,a,'reader@example.invalid');
const staff=staffEnrollment.token,reader=readerEnrollment.token;
console.log('PASS staff magic-link login and native authorization');
await request(a,'/admin/products',{token:reader});
await request(a,'/admin/products',{method:'POST',token:reader,body:{title:'Forbidden'},expected:[403]});
await request(a,'/admin/users',{token:reader,expected:[403]});
await request(a,'/floway/staff/settings/season',{token:reader,expected:[403]});
const settingsBefore=(await request(a,'/floway/staff/settings/season',{token:staff})).data.setting;
const settingValue={mode:'off',startsAt:null,endsAt:null};
const expectedVersion=settingsBefore?.version??0;
const edits=await Promise.all([request(a,'/floway/staff/settings/season',{method:'POST',token:staff,body:{value:settingValue,expectedVersion},expected:[200,409]}),request(b,'/floway/staff/settings/season',{method:'POST',token:staff,body:{value:settingValue,expectedVersion},expected:[200,409]})]);
assert.deepEqual(edits.map(e=>e.status).sort(),[200,409]);
console.log('PASS server-side role allowlist and settings HTTP optimistic concurrency');
const additionalSettings=[
  ['delivery',{enabled:true,minimumOrderMinor:400000,zones:[{id:'fixture',name:'Fixture',feeMinor:null,quoteRequired:true}]},{enabled:true,minimumOrderMinor:0.1,zones:[]}],
  ['pickup',{enabled:true,address:'Synthetic pickup',instructions:'Fixture'},{enabled:true,address:'',instructions:''}],
  ['promotions',{enabled:false,promotionIds:[]},{enabled:true,promotionIds:['not-a-promotion']}],
  ['banners',{items:[{id:'fixture',title:'Fixture',text:'Plain text',assetId:null,enabled:false}]},{items:[{id:'fixture',title:'Fixture',text:'',assetId:'../../secret',enabled:true}]}],
  ['collections',{items:[]},{items:[{collectionId:'bad',enabled:true}]}],
  ['contacts',{name:'Fixture',email:'fixture@example.invalid',phone:'+70000000000',address:'Fixture'},{name:'Fixture',email:'fixture@example.invalid',phone:'+70000000000',address:'Fixture',secret:'no'}],
  ['delivery_payment_page',{text:'Fixture'},{text:42}],
];
for(const [setting,valid,invalid] of additionalSettings){
  const path='/floway/staff/settings/'+setting;
  await request(a,path,{token:reader,expected:[403]});
  const before=(await request(a,path,{token:staff})).data.setting,expectedVersion=before?.version??0;
  await request(a,path,{method:'POST',token:staff,body:{value:invalid,expectedVersion},expected:[400]});
  const saved=(await request(a,path,{method:'POST',token:staff,body:{value:valid,expectedVersion}})).data.setting;
  assert.equal(saved.version,expectedVersion+1);
  assert.deepEqual((await request(b,path,{token:staff})).data.setting,saved);
  await request(b,path,{method:'POST',token:staff,body:{value:valid,expectedVersion},expected:[409]});
}
console.log('PASS typed delivery, pickup, promotion references, banner, collection and page settings with cross-worker version conflicts');
const admin = async (path, body) => (await request(a, path, { method:body === undefined ? 'GET' : 'POST', body, token:staff })).data;
await request(a, '/admin/products', {expected:[401,403]});
const channel = (await admin('/admin/sales-channels', {name:'CI '+suffix})).sales_channel;
const apiKey = (await admin('/admin/api-keys', {title:'CI '+suffix,type:'publishable'})).api_key;
await admin('/admin/api-keys/'+apiKey.id+'/sales-channels', {add:[channel.id]});
const key = apiKey.token;
assert.ok(key);
await request(a,'/auth/customer/emailpass/register',{method:'POST',body:{email:'fixture@example.invalid',password},expected:[404]});
await request(a,'/auth/customer/emailpass',{method:'POST',body:{email:'fixture@example.invalid',password},expected:[404]});
await request(a,'/store/customers/me',{token:staff,key,expected:[404]});
await request(a,'/admin/products',{key,expected:[401,403]});
console.log('PASS native customer password and unfinished customer routes denied');
const region = (await admin('/admin/regions',{name:'RUB CI '+suffix,currency_code:'rub',countries:['ru'],automatic_taxes:false,payment_providers:['pp_floway-disabled_disabled']})).region;
assert.equal(region.currency_code,'rub');
const initial=(await admin('/admin/product-categories?limit=100&fields=id,name,handle,is_active')).product_categories;
const expectedInitial=['new-year','flowers-in-packs','flower-sets','interior-bouquets','arrangements','kenzan-sets','accessories'];
assert.equal(initial.length,7);
assert.deepEqual(initial.map(c=>c.handle).sort(),expectedInitial.sort());
assert.deepEqual(initial.filter(c=>c.is_active).map(c=>c.handle),['new-year']);
const publicInitial=(await request(a,'/store/product-categories?fields=id,handle',{key})).data.product_categories;
assert.deepEqual(publicInitial.map(c=>c.handle),['new-year']);
console.log('PASS persisted initial categories and repeated seed');
const root=(await admin('/admin/product-categories',{name:'Enabled '+suffix,handle:'enabled-'+suffix,is_active:true,is_internal:false})).product_category;
const child=(await admin('/admin/product-categories',{name:'Child '+suffix,handle:'child-'+suffix,parent_category_id:root.id,is_active:true,is_internal:false})).product_category;
const other=(await admin('/admin/product-categories',{name:'Disabled '+suffix,handle:'disabled-'+suffix,is_active:false,is_internal:false})).product_category;
// A-01: structural rejection is pre-native and must not strand the gate.
await request(a,'/admin/product-categories',{method:'POST',token:staff,body:{name:'Forbidden third level '+suffix,parent_category_id:child.id},expected:[400]});
await request(b,'/admin/product-categories/'+root.id,{method:'POST',token:staff,body:{parent_category_id:other.id},expected:[400]});
await request(a,'/admin/product-categories/'+child.id,{method:'POST',token:staff,body:{parent_category_id:child.id},expected:[400]});
await request(b,'/admin/product-categories/'+root.id,{method:'POST',token:staff,body:{parent_category_id:child.id},expected:[400]});
await admin('/admin/product-categories/'+child.id,{name:child.name});
console.log('PASS A-01 native category depth and cycle rejection');
const productBody = (status, visible=true, categoryId=child.id, label=status) => ({
  title:'Fixture '+suffix+' '+label,status,handle:suffix+'-'+label,
  description:'Синтетическое описание',
  metadata:{floway_visible:visible,floway_details:{composition:'Ель, хлопок',unit:'шт.',stemCount:5},private_fixture:'not public'},categories:[{id:categoryId}],
  options:[{title:'Default',values:['Default']}],
  variants:[{title:'Default',manage_inventory:false,options:{Default:'Default'},prices:[{currency_code:'rub',amount:JSON.rawJSON(minorToRub(399999))}]}],
  sales_channels:[{id:channel.id}]
});
// Old read-side invariants intentionally include malformed historical data.
 // Use a disposable CLI native workflow, not an HTTP exception to publication.
async function legacyProduct(body){
  const file=join(process.env.FLOWAY_TEST_MAIL_DIR,randomUUID()+'.legacy-catalog.json');
  await writeFile(file,JSON.stringify(body),{mode:0o600,flag:'wx'});
  try{
    const childProcess=spawn('npm',['exec','--','medusa','exec','./src/scripts/seed-legacy-catalog-fixture.ts'],{env:{...process.env,FLOWAY_CI_LEGACY_FILE:file},stdio:'inherit',timeout:45000});
    const code=await new Promise((resolve,reject)=>{childProcess.once('error',reject);childProcess.once('close',resolve)});
    assert.equal(code,0,'legacy catalog fixture native workflow');
    const {id}=JSON.parse(await readFile(file+'.result','utf8'));
    return (await admin('/admin/products/'+id)).product;
  }finally{await unlink(file).catch(()=>{});await unlink(file+'.result').catch(()=>{});}
}
const oldBody=productBody('published');
delete oldBody.description;
oldBody.thumbnail='https://example.invalid/fixture-native-thumbnail';
oldBody.images=[{url:'https://example.invalid/fixture-native-image'}];
const product=await legacyProduct(oldBody);
const publishCandidate=productBody('published',true,child.id,'strict-publish');
await request(a,'/admin/products',{method:'POST',token:staff,body:publishCandidate,expected:[400]});
const strictDraft=(await admin('/admin/products',{...publishCandidate,status:'draft'})).product;
assert.equal(strictDraft.status,'draft');
await request(b,'/store/products/'+strictDraft.id+'?fields=id',{key,expected:[404]});
await request(b,'/admin/products/'+strictDraft.id,{method:'POST',token:staff,body:{status:'published',metadata:{floway_visible:true}},expected:[400]});
const invalidPrice=productBody('draft',false,child.id,'strict-invalid-price');
invalidPrice.variants[0].prices=[{currency_code:'rub',amount:1.001}];
await request(a,'/admin/products',{method:'POST',token:staff,body:invalidPrice,expected:[400]});
const invalidSku=productBody('draft',false,child.id,'strict-invalid-sku');
invalidSku.variants[0].sku='not-allowed';
await request(b,'/admin/products',{method:'POST',token:staff,body:invalidSku,expected:[400]});
const placeholderBytes=await sharp({create:{width:24,height:36,channels:3,background:'#567888'}}).png().toBuffer();
const placeholder=(await request(a,'/floway/staff/assets',{method:'POST',token:staff,body:{data:placeholderBytes.toString('base64')},expected:[202]})).data;
const placeholderWorker=spawnSync('npm',['exec','--','medusa','exec','./src/scripts/asset-worker.ts'],{env:process.env,stdio:'inherit',timeout:45000});
assert.equal(placeholderWorker.status,0);
assert.equal((await request(b,'/floway/staff/assets/'+placeholder.id,{token:staff})).data.state,'ready');
await request(a,'/floway/staff/assets/product/'+strictDraft.id,{method:'POST',token:staff,body:{ids:[placeholder.id]}});
const strictPublished=(await admin('/admin/products/'+strictDraft.id,{status:'published',metadata:{floway_visible:true}})).product;
assert.equal(strictPublished.status,'published');
await request(b,'/store/products/'+strictDraft.id+'?fields=id',{key});
await request(a,'/floway/staff/assets/product/'+strictDraft.id,{method:'POST',token:staff,body:{ids:[]},expected:[409]});
await request(b,'/admin/products/'+strictDraft.id,{method:'POST',token:staff,body:{description:''},expected:[400]});
await request(a,'/admin/products/'+strictDraft.id,{method:'POST',token:staff,body:{metadata:{floway_catalog_v1:false}},expected:[400]});
await admin('/admin/products/'+strictDraft.id,{status:'draft',metadata:{floway_visible:false}});
await request(b,'/store/products/'+strictDraft.id+'?fields=id',{key,expected:[404]});
console.log('PASS A-01 strict native draft, publication prerequisites, ready gallery and protected marker');
const duplicatePath='/floway/staff/catalog/products/'+strictDraft.id+'/duplicate';
await request(a,duplicatePath,{method:'POST',token:reader,body:{},expected:[403]});
await request(b,duplicatePath,{method:'POST',body:{},expected:[401,403]});
const duplicateEpoch=(await request(a,'/floway/staff/catalog/version',{token:staff})).data.version;
const duplicateKey=randomUUID();
const cloned=(await request(a,duplicatePath,{method:'POST',token:staff,version:duplicateEpoch,requestKey:duplicateKey,body:{}})).data;
assert.equal(cloned.product.status,'draft');assert.notEqual(cloned.product.id,strictDraft.id);
assert.equal(cloned.copiedPhotos,1);assert.equal(cloned.skippedPhotos,0);
const clonedRead=(await request(b,'/admin/products/'+cloned.product.id,{token:reader})).data.product;
assert.equal(clonedRead.metadata.floway_visible,false);assert.equal(clonedRead.metadata.floway_catalog_v1,true);
assert.deepEqual((await request(b,'/floway/staff/assets/product/'+cloned.product.id,{token:reader})).data.ids,[placeholder.id]);
assert.deepEqual((await request(a,'/floway/staff/assets/product/'+strictDraft.id,{token:staff})).data.ids,[placeholder.id]);
await request(b,'/store/products/'+cloned.product.id+'?fields=id',{key,expected:[404]});
const duplicateReplay=(await request(b,duplicatePath,{method:'POST',token:staff,version:duplicateEpoch,requestKey:duplicateKey,body:{},expected:[409]})).data;
assert.equal(duplicateReplay.entity,cloned.product.id);assert.equal(duplicateReplay.result,'success');
const leaf=(await admin('/admin/product-categories',{name:'Removable '+suffix,handle:'removable-'+suffix,is_active:false})).product_category;
await admin('/admin/product-categories/'+leaf.id,{name:'Renamed '+suffix,rank:0});
const removePath='/floway/staff/catalog/categories/'+leaf.id+'/remove';
await request(a,removePath,{method:'POST',token:reader,body:{},expected:[403]});
await request(a,'/floway/staff/catalog/categories/'+root.id+'/remove',{method:'POST',token:staff,body:{},expected:[409]});
await request(a,'/floway/staff/catalog/categories/'+child.id+'/remove',{method:'POST',token:staff,body:{},expected:[409]});
await request(a,removePath,{method:'POST',token:staff,body:{}});
await request(b,'/admin/product-categories/'+leaf.id,{token:staff,expected:[404]});
assert.equal((await request(a,'/floway/staff/catalog/session',{token:staff})).data.role,'owner');
assert.equal((await request(b,'/floway/staff/catalog/session',{token:reader})).data.role,'catalog_reader');
console.log('PASS A-01 protected duplicate draft, same-owner gallery links, replay, category reference refusal and safe removal');
async function readyProduct(body,photo=placeholder.id){
  const created=(await admin('/admin/products',{...body,status:'draft'})).product;
  await request(a,'/floway/staff/assets/product/'+created.id,{method:'POST',token:staff,body:{ids:[photo]}});
  return (await admin('/admin/products/'+created.id,{status:'published',metadata:{floway_visible:body.metadata.floway_visible}})).product;
}
// Real native pre-workflow validation failures must not strand the shared gate.
const missing='prod_'+randomUUID().replaceAll('-','');
await request(a,'/admin/products/'+missing,{method:'POST',token:staff,body:{title:'Missing fixture'},expected:[404]});
await request(b,'/store/products/'+product.id+'?fields=id',{key});
await request(b,'/admin/products/'+product.id,{method:'POST',token:staff,body:{title:product.title}});
await request(a,'/admin/products',{method:'POST',token:staff,body:{title:123},expected:[400]});
await request(b,'/store/products/'+product.id+'?fields=id',{key});
await request(b,'/admin/products/'+product.id,{method:'POST',token:staff,body:{title:product.title}});
const rejected=(await request(a,'/floway/staff/probes/audit',{token:staff})).data.audit;
assert.ok(rejected.some(x=>x.entity===missing&&x.result==='rolled_back'&&x.change.httpStatus===404));
const checkGate=new pg.Client({connectionString:process.env.DATABASE_URL});await checkGate.connect();
try{
  // Wait for the last ordinary success audit completion, then assert no marker.
  for(let i=0;i<30;i++){
    const row=(await checkGate.query('select active from floway_core.catalog_boundary where id=1')).rows[0];
    if(row.active===null)break;
    await sleep(50);
  }
  assert.equal((await checkGate.query('select active from floway_core.catalog_boundary where id=1')).rows[0].active,null);
}finally{await checkGate.end();}
console.log('PASS real HTTP missing product and native validation rejection leave catalog and writes available');
const versionPath='/floway/staff/catalog/version';
await request(a,versionPath,{expected:[401,403]});
const epoch=(await request(a,versionPath,{token:reader})).data.version;
assert.match(epoch,/^[0-9]+$/);
const readForEdit=await request(a,'/admin/products/'+product.id,{token:staff});
assert.equal(readForEdit.version,epoch);
const conflicting=await Promise.all([request(a,'/admin/products/'+product.id,{method:'POST',token:staff,version:epoch,body:{title:product.title},expected:[200,409]}),request(b,'/admin/products/'+product.id,{method:'POST',token:staff,version:epoch,body:{title:product.title+' stale'},expected:[200,409]})]);
assert.deepEqual(conflicting.map(x=>x.status).sort(),[200,409]);
const afterConflict=await request(b,'/admin/products/'+product.id,{token:staff});
assert.notEqual(afterConflict.version,epoch);
assert.equal(afterConflict.data.product.title,conflicting[0].status===200?product.title:product.title+' stale');
await request(a,'/admin/products/'+product.id,{method:'POST',token:staff,version:epoch,body:{title:'Forbidden replay'},expected:[409]});
await request(b,'/admin/products/'+product.id,{method:'POST',token:staff,version:'-1',body:{title:'Forbidden version'},expected:[400]});
await admin('/admin/products/'+product.id,{title:product.title});
console.log('PASS A-01 conditional native writes: two workers, one winner, stale replay and malformed epoch rejected');
const onceEpoch=(await request(a,versionPath,{token:staff})).data.version;
const onceKey=randomUUID(),onceBody={title:product.title};
await request(a,'/admin/products/'+product.id,{method:'POST',token:staff,version:null,body:onceBody,expected:[400]});
await request(b,'/admin/products/'+product.id,{method:'POST',token:staff,version:onceEpoch,requestKey:null,body:onceBody,expected:[400]});
const once=(await request(a,'/admin/products/'+product.id,{method:'POST',token:staff,version:onceEpoch,requestKey:onceKey,body:onceBody})).data;
assert.equal(once.product.id,product.id);
const afterOnce=(await request(b,versionPath,{token:staff})).data.version;
const replay=(await request(b,'/admin/products/'+product.id,{method:'POST',token:staff,version:onceEpoch,requestKey:onceKey,body:onceBody,expected:[409]})).data;
assert.deepEqual(replay,{code:'request_already_recorded',result:'success',entity:product.id});
const mismatch=(await request(a,'/admin/products/'+product.id,{method:'POST',token:staff,version:afterOnce,requestKey:onceKey,body:{title:'Forbidden reuse'},expected:[409]})).data;
assert.equal(mismatch.code,'request_key_conflict');
const onceActor=(await request(a,'/floway/staff/catalog/session',{token:staff})).data.actor;
const receiptA={actor:onceActor,key:onceKey,version:onceEpoch,path:'/admin/products/'+product.id,payload:onceBody,seal:false};
for(const base of [a,b]){
  assert.equal((await request(base,'/floway/staff/catalog/receipt',{method:'POST',token:staff,body:receiptA})).data.result,'success');
  for(const body of [{...receiptA,payload:{title:'Forbidden reuse'}},{...receiptA,version:afterOnce},{...receiptA,path:'/admin/products'},{...receiptA,payload:{title:'Forbidden reuse'},seal:true}]){
    const conflict=await request(base,'/floway/staff/catalog/receipt',{method:'POST',token:staff,body,expected:[409]});
    assert.deepEqual(conflict.data,{code:'request_key_conflict'});
  }
  assert.equal((await request(base,'/admin/products/'+product.id,{token:staff})).data.product.title,product.title);
}
console.log('PASS exact actor/key/path/epoch/payload receipt binding and no false B success');
assert.equal((await request(b,versionPath,{token:staff})).data.version,afterOnce);
console.log('PASS A-01 mandatory catalog epoch and durable request receipt, cross-worker replay and key mismatch');
const tracked=productBody('draft',true,child.id,'tracked');
tracked.variants[0].manage_inventory=true;
await request(a,'/admin/products',{method:'POST',token:staff,body:tracked,expected:[400]});
const omitted=productBody('draft',true,child.id,'omitted-tracking');
delete omitted.variants[0].manage_inventory;
const omittedProduct=(await admin('/admin/products',omitted)).product;
const omittedPersisted=(await request(b,'/admin/products/'+omittedProduct.id+'?fields=id,*variants',{token:staff})).data.product;
assert.equal(omittedPersisted.variants[0].manage_inventory,false);
await request(b,'/admin/products/'+product.id,{method:'POST',token:staff,body:{variants:[{id:product.variants[0].id,manage_inventory:true}]},expected:[400]});
console.log('PASS explicit tracking denied, omitted tracking normalized, persisted untracked variant');
const draft=(await admin('/admin/products',productBody('draft'))).product;
await admin('/admin/products/'+draft.id,{metadata:{floway_visible:true}});
assert.equal((await admin('/admin/products/'+draft.id)).product.metadata.floway_visible,true);
const hidden=await readyProduct(productBody('published',false,child.id,'hidden'));
const unavailable=await readyProduct(productBody('published',true,other.id,'disabled-category'));
assert.ok(product.id && draft.id && hidden.id && unavailable.id);
const queried=(await request(a,'/store/products?region_id='+region.id+'&fields=id,*variants.calculated_price',{key})).data.products;
const visible=queried.find(p=>p.id===product.id);
assert.ok(visible);
assert.deepEqual(visible.details,{composition:'Ель, хлопок',unit:'шт.',stemCount:5});
assert.ok(!('metadata' in visible));
assert.equal(visible.thumbnail,null);assert.deepEqual(visible.images,[]);
const detailBefore=(await request(a,'/store/products/'+product.id+'?fields=id,metadata',{key})).data.product;
assert.deepEqual(detailBefore.details,visible.details);
assert.ok(!('metadata' in detailBefore));
await request(a,'/admin/products/'+product.id,{method:'POST',token:staff,body:{metadata:{floway_details:{composition:' ',unit:'шт.'}}},expected:[400]});
await admin('/admin/products/'+product.id,{metadata:{floway_visible:true,floway_details:{composition:'Хвоя',unit:'пачка',stemCount:10}}});
const detailAfter=(await request(b,'/store/products/'+product.id+'?fields=id',{key})).data.product;
assert.deepEqual(detailAfter.details,{composition:'Хвоя',unit:'пачка',stemCount:10});
console.log('PASS product details persistence, validation and private metadata projection');
for(const denied of [draft,hidden,unavailable]) {
  assert.ok(!queried.some(p=>p.id===denied.id));
  await request(a,'/store/products/'+denied.id+'?fields=id',{key,expected:[404]});
  const filtered=(await request(a,'/store/products?id='+denied.id+'&fields=id',{key})).data.products;
  assert.equal(filtered.length,0);
}
await request(a,'/store/products/'+product.id+'?fields=id',{key});
const cats=(await request(a,'/store/product-categories?fields=id,name,*category_children,*products',{key})).data.product_categories;
assert.ok(cats.some(c=>c.id===child.id));
assert.ok(!cats.some(c=>c.id===other.id));
assert.ok(cats.every(c=>!('products' in c) && !('category_children' in c)));
await request(a,'/store/product-categories/'+other.id+'?fields=id',{key,expected:[404]});
await request(a,'/store/collections?fields=*products',{key,expected:[404]});
await request(a,'/store/search',{method:'POST',key,body:{},expected:[404]});
await request(a,'/store/carts',{method:'POST',key,body:{region_id:region.id},expected:[404]});
const proofPath='/floway/staff/probes/availability-intent';
await request(a,proofPath,{method:'POST',token:reader,body:{productId:product.id},expected:[403]});
async function availabilityEvidence(productId){
  // A just-completed HTTP native write may still be recording its durable
  // result; only retry explicitly busy, never unavailable or unexpected errors.
  for(let i=0;i<30;i++){
    const response=await request(b,proofPath,{method:'POST',token:staff,body:{productId},expected:[201,409]});
    if(response.data.status!=='busy')return response;
    await sleep(100);
  }
  throw new Error('Catalog boundary remained pending');
}
assert.equal((await availabilityEvidence(product.id)).status,201);
assert.equal((await availabilityEvidence(hidden.id)).data.status,'unavailable');
await admin('/admin/product-categories/'+root.id,{is_active:false});
assert.equal((await availabilityEvidence(product.id)).data.status,'unavailable');
await request(b,'/store/products/'+product.id+'?fields=id',{key,expected:[404]});
await request(b,'/store/product-categories/'+child.id+'?fields=id',{key,expected:[404]});
await admin('/admin/product-categories/'+root.id,{is_active:true});
await request(b,'/store/products/'+product.id+'?fields=id',{key});
const audit=(await request(a,'/floway/staff/probes/audit',{token:staff})).data.audit;
assert.ok(audit.some(x=>x.action==='products.write'&&x.entity===product.id&&x.result==='success'&&x.change.fields.includes('metadata')));
assert.ok(audit.some(x=>x.action==='product-categories.write'&&x.entity===root.id&&x.result==='success'));
assert.ok(!JSON.stringify(audit).includes('not public'));
console.log('PASS direct visibility, hidden parent, nested-field and unfinished-route denial');
console.log('PASS native catalog mutation audit and persisted availability evidence before/after disable');
// Private S3 upload and durable worker recovery: actual child process exits before ack.
const uploadBytes=await sharp({create:{width:32,height:48,channels:3,background:'#24553a'}}).jpeg().withMetadata().toBuffer();
const upload=(await request(a,'/floway/staff/assets',{method:'POST',token:staff,body:{data:uploadBytes.toString('base64')},expected:[202]})).data;
assert.equal(upload.state,'staged');
const previewPath='/floway/staff/assets/'+upload.id+'/preview';
const staffGalleryPath='/floway/staff/assets/product/'+product.id;
const linkedPreview=staffGalleryPath+'/'+upload.id+'/preview';
await request(a,previewPath,{token:staff,expected:[404]});
await request(a,previewPath,{expected:[401,403]});
await request(a,previewPath,{token:reader,expected:[403]});
assert.deepEqual((await request(a,staffGalleryPath,{token:reader})).data.ids,[]);
await request(a,linkedPreview,{token:reader,expected:[404]});
const actorId=JSON.parse(Buffer.from(staff.split('.')[1],'base64url').toString('utf8')).actor_id;
assert.equal(typeof actorId,'string');
const digest=x=>createHash('sha256').update(x).digest('hex');
const originalKey='original/'+digest(actorId)+'/'+digest(uploadBytes);
const unauthenticatedObject=await fetch('http://127.0.0.1:8333/floway-m1/'+originalKey,{signal:AbortSignal.timeout(10000)});
assert.ok([401,403].includes(unauthenticatedObject.status),'S3 must deny anonymous access to original');
await request(a,'/floway/staff/assets/'+upload.id+'/retry',{method:'POST',token:staff,body:{},expected:[409]});
await request(a,'/floway/staff/assets/'+upload.id+'/retry',{method:'POST',token:reader,body:{},expected:[403]});
assert.equal((await request(b,'/floway/staff/assets',{method:'POST',token:staff,body:{data:uploadBytes.toString('base64')},expected:[202]})).data.id,upload.id);
await request(a,'/floway/staff/assets',{method:'POST',token:reader,body:{data:uploadBytes.toString('base64')},expected:[403]});
await request(a,'/floway/staff/assets',{method:'POST',token:staff,body:{data:Buffer.from('<svg>malicious</svg>').toString('base64')},expected:[400]});
await request(a,'/floway/images/'+upload.id,{expected:[404]});
const crashed=spawnSync('npm',['exec','--','medusa','exec','./src/scripts/asset-worker.ts'],{env:{...process.env,FLOWAY_CI_CRASH_ASSET:'1'},stdio:'inherit',timeout:45000});
assert.equal(crashed.status,17);
await sleep(2500);
const resumed=spawnSync('npm',['exec','--','medusa','exec','./src/scripts/asset-worker.ts'],{env:process.env,stdio:'inherit',timeout:45000});
assert.equal(resumed.status,0);
assert.equal((await request(b,'/floway/staff/assets/'+upload.id,{token:staff})).data.state,'ready');
async function assertStaffPreview(base,path,token){
  const response=await fetch(base+path,{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'image/webp');
  assert.match(response.headers.get('cache-control')??'',/no-store/);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  const metadata=await sharp(Buffer.from(await response.arrayBuffer())).metadata();
  assert.equal(metadata.format,'webp');assert.equal(metadata.exif,undefined);
}
await assertStaffPreview(b,previewPath,staff);
await request(b,linkedPreview,{token:reader,expected:[404]});
await request(b,'/floway/images/'+upload.id,{expected:[404]});
const gallery=(await request(a,'/floway/staff/assets/product/'+product.id,{method:'POST',token:staff,body:{ids:[upload.id]}})).data;
assert.equal(gallery.primary,upload.id);
const staffGallery=(await request(b,staffGalleryPath,{token:reader})).data;
assert.deepEqual(staffGallery.ids,[upload.id]);assert.equal(staffGallery.primary,upload.id);
assert.deepEqual(Object.keys(staffGallery).sort(),['ids','primary','version']);
await assertStaffPreview(b,linkedPreview,reader);
await request(a,linkedPreview,{expected:[401,403]});
await request(a,'/floway/staff/assets/product/'+draft.id+'/'+upload.id+'/preview',{token:reader,expected:[404]});
await admin('/admin/product-categories/'+root.id,{is_active:false});
await assertStaffPreview(b,linkedPreview,reader);
await request(b,'/floway/images/'+upload.id,{expected:[404]});
await admin('/admin/product-categories/'+root.id,{is_active:true});
// Complete A-01 security matrix, using independent real staff identities and
// actual unlinked/linked ready assets. Every denied request is non-mutating.
const secondEnrollment=await signInStaff(request,b,'second-owner@example.invalid');
const secondOwner=secondEnrollment.token;
const matrixSettings=(await signInStaff(request,a,'settings-matrix@example.invalid')).token;
const staleEmail='stale-owner@example.invalid',staleEnrollment=await signInStaff(request,a,staleEmail),staleToken=staleEnrollment.token;
const staleSession=(await request(a,'/floway/staff/catalog/session',{token:staleToken})).data;
assert.equal(staleSession.role,'owner');assert.ok(staleSession.recoveryKey);
await request(b,'/admin/products/'+product.id,{token:staleToken});
await request(b,'/floway/staff-auth/logout',{method:'POST',token:staleToken,body:{}});
for(const base of [a,b])await request(base,'/floway/staff/catalog/session',{token:staleToken,expected:[401]});
console.log('PASS formerly valid owner token revoked across workers');
const unfinished=await requestStaffMail(request,a,'settings-matrix@example.invalid');
const invalidToken=staff.split('.').map((part,i)=>i===2?(part[0]==='A'?'B':'A')+part.slice(1):part).join('.');
const matrixDb=new pg.Client({connectionString:process.env.DATABASE_URL});await matrixDb.connect();
const privateObjectKeys=(await matrixDb.query('select original_key,derivative_key from floway_core.asset where id=any($1::uuid[])',[[upload.id,placeholder.id]])).rows.flatMap(r=>Object.values(r)).filter(Boolean);
assert.ok(privateObjectKeys.length>=2);
const matrixVersion='/floway/staff/catalog/version';
const matrixEpoch=(await request(a,matrixVersion,{token:staff})).data.version;
const sessionPath='/floway/staff/catalog/session',receiptPath='/floway/staff/catalog/receipt';
const secondSession=(await request(b,sessionPath,{token:secondOwner})).data;
const firstSession=(await request(a,sessionPath,{token:staff})).data;
assert.notEqual(firstSession.actor,secondSession.actor);assert.ok(firstSession.recoveryKey!==secondSession.recoveryKey);
const readOnlySession=(await request(a,sessionPath,{token:reader})).data;assert.equal(readOnlySession.recoveryKey,undefined);
const matrixKey=randomUUID(),matrixReceipt={actor:firstSession.actor,key:matrixKey,version:matrixEpoch,path:'/admin/products/'+product.id,payload:{title:'Denied matrix'},seal:false};
const matrixPaths=[
 ['GET',sessionPath],['GET',versionPath],['GET',previewPath],['GET',staffGalleryPath],['GET',linkedPreview],
 ['POST',staffGalleryPath,{ids:[upload.id]}],['POST',duplicatePath,{}],['POST',removePath,{}],['POST',receiptPath,matrixReceipt],['POST',receiptPath,{...matrixReceipt,seal:true}],
 ['GET','/admin/products'],['GET','/admin/products/'+product.id],['GET','/admin/product-categories'],['GET','/admin/product-categories/'+root.id],
 ['POST','/admin/products',{title:'Denied matrix'}],['POST','/admin/products/'+product.id,{title:'Denied matrix'}],['POST','/admin/product-categories',{name:'Denied matrix'}],['POST','/admin/product-categories/'+root.id,{name:'Denied matrix'}]
];
async function denied(method,path,token,body,expected=[401,403],base=b){
 const r=await fetch(base+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json'}),'x-floway-catalog-version':matrixEpoch,'x-floway-request-key':matrixKey},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 assert.ok(expected.includes(r.status),method+' '+path+' returned '+r.status);
 const text=await r.text();assert.ok(!privateObjectKeys.some(k=>text.includes(k))&&!text.includes(originalKey)&&!text.includes(firstSession.recoveryKey)&&!text.includes(staleSession.recoveryKey)&&!(staleSession.previousRecoveryKeys||[]).some(k=>text.includes(k))&&!text.includes('derivative_key')&&!text.includes('original_key'));
 assert.notEqual(r.headers.get('content-type'),'image/webp');
}
async function matrixSnapshot(){
 const names=(await matrixDb.query("select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' and (table_name like 'product%' or table_name like 'price%') order by table_name")).rows.map(r=>r.table_name);
 for(const required of ['product','product_category','product_variant','price','price_set'])assert.ok(names.includes(required),'Missing native table '+required);
 assert.ok(names.some(n=>n.includes('product_category')&&n!=='product_category'&&n.includes('product',n.indexOf('category')+8)),'Native category/product link table');
 assert.ok(names.some(n=>n.includes('product_variant')&&n.includes('price_set')),'Native variant/price-set link table');
 const result={};for(const table of [...names.map(n=>'"public"."'+n.replaceAll('"','""')+'"'),'floway_core.asset','floway_core.product_asset','floway_core.catalog_boundary','floway_core.audit']){
   result[table]=(await matrixDb.query("select md5(coalesce(string_agg(to_jsonb(t)::text,',' order by to_jsonb(t)::text),'')) as digest from "+table+' t')).rows[0].digest;
 }return result;
}
// Use the same signed SDK/credentials as the loopback server asset store,
// but only inside the disposable CI probe. Inventory is independent of DB keys.
assert.equal(process.env.FLOWAY_S3_ENDPOINT,'http://127.0.0.1:8333');
assert.equal(process.env.FLOWAY_S3_BUCKET,'floway-m1');
assert.notEqual(process.env.NODE_ENV,'production');
assert.ok(process.env.FLOWAY_S3_ACCESS_KEY&&process.env.FLOWAY_S3_SECRET_KEY);
const matrixS3=new S3Client({endpoint:process.env.FLOWAY_S3_ENDPOINT,region:'us-east-1',forcePathStyle:true,
 credentials:{accessKeyId:process.env.FLOWAY_S3_ACCESS_KEY,secretAccessKey:process.env.FLOWAY_S3_SECRET_KEY},
 requestChecksumCalculation:'WHEN_REQUIRED',responseChecksumValidation:'WHEN_REQUIRED',maxAttempts:2});
async function privateSnapshot(){
 const inventory=new Map();let cursor;const seen=new Set();
 do{
   const page=await matrixS3.send(new ListObjectsV2Command({Bucket:'floway-m1',ContinuationToken:cursor}),{abortSignal:AbortSignal.timeout(20000)});
   for(const object of page.Contents||[]){
     assert.ok(typeof object.Key==='string'&&!inventory.has(object.Key),'Unique private inventory entry');
     const r=await matrixS3.send(new GetObjectCommand({Bucket:'floway-m1',Key:object.Key}),{abortSignal:AbortSignal.timeout(20000)});
     assert.ok(r.Body&&Number.isSafeInteger(object.Size)&&r.ContentLength===object.Size,'Listed and read private size agree');
     const hash=createHash('sha256');let size=0;
     for await(const chunk of r.Body){size+=chunk.length;hash.update(chunk)}
     assert.equal(size,object.Size,'Private object read complete');
     inventory.set(object.Key,{size,sha256:hash.digest('hex'),etag:object.ETag,lastModified:object.LastModified?.toISOString()});
   }
   if(!page.IsTruncated)break;
   cursor=page.NextContinuationToken;assert.ok(cursor&&!seen.has(cursor),'S3 pagination advances');seen.add(cursor);
 }while(true);
 assert.ok(inventory.size>0&&privateObjectKeys.every(k=>inventory.has(k)),'Private fixture objects actually present in signed inventory');
 return [...inventory].sort(([a],[b])=>a<b?-1:a>b?1:0);
}
try{
 const before=await matrixSnapshot(),objectsBefore=await privateSnapshot();
 for(const [method,path,body] of matrixPaths){
   for(const base of [a,b])for(const t of [undefined,invalidToken,unfinished.token,matrixSettings])await denied(method,path,t,body,[401,403],base);
   for(const base of [a,b])await denied(method,path,staleToken,path===receiptPath?{...body,actor:staleSession.actor}:body,[401],base);
   if(method==='POST'||path===previewPath){for(const base of [a,b])await denied(method,path,reader,body,[401,403],base);}
   else if(path===linkedPreview)await assertStaffPreview(b,path,reader);
   else await request(b,path,{token:reader});
   // A registered alternate method must not bypass staffBoundary or fall
   // through to a native write. 404/405 are acceptable route-level denials.
   const allowedMethods=new Set(matrixPaths.filter(x=>x[1]===path).map(x=>x[0]));
   for(const method of ['GET','POST','PUT','PATCH','DELETE'])if(!allowedMethods.has(method)){
     const payload=['POST','PUT','PATCH'].includes(method)?{}:undefined;
     for(const base of [a,b])await denied(method,path,staff,payload,[403,404,405],base);
     for(const base of [a,b])await denied(method,path,staleToken,payload,[401,403,404,405],base);
   }
 }
 for(const path of ['/admin/products/batch','/admin/products/import','/admin/products/'+product.id+'/variants','/admin/product-categories/'+root.id+'/products','/floway/staff/assets/'+upload.id+'/original']){
   for(const base of [a,b])await denied('POST',path,staff,{},[403,404,405],base);
   for(const base of [a,b])await denied('POST',path,staleToken,{},[401,403,404,405],base);
 }
 for(const base of [a,b]){await denied('GET',previewPath,secondOwner,undefined,[404],base);
 await denied('POST',receiptPath,secondOwner,matrixReceipt,[400],base);}
 assert.deepEqual(await matrixSnapshot(),before,'Denied requests leave native catalog, asset ownership, epoch and audit unchanged');
 const objectsAfter=await privateSnapshot();
 // Compare inventory, size, content, and available replacement metadata without
 // exposing private object keys or content in assertion diagnostics.
 assert.ok(JSON.stringify(objectsAfter)===JSON.stringify(objectsBefore),'Denied matrix leaves all private S3 objects unchanged');
 console.log('PASS signed S3 inventory/size/SHA-256 before and after denied matrix on both workers ('+objectsBefore.length+' objects)');
 // The other owner may read linked derivatives but not the private original,
 // nor copy the first owner's gallery links when duplicating the product.
 await assertStaffPreview(b,linkedPreview,secondOwner);
 const beforeOwnership=(await matrixDb.query('select owner,original_key,derivative_key from floway_core.asset where id=$1',[placeholder.id])).rows;
 const secondDuplicate=(await request(b,duplicatePath,{method:'POST',token:secondOwner,body:{}})).data;
 assert.equal(secondDuplicate.copiedPhotos,0);assert.equal(secondDuplicate.skippedPhotos,1);
 assert.deepEqual((await request(a,'/floway/staff/assets/product/'+secondDuplicate.product.id,{token:secondOwner})).data.ids,[]);
 assert.deepEqual((await request(a,'/floway/staff/assets/product/'+strictDraft.id,{token:staff})).data.ids,[placeholder.id]);
 assert.deepEqual((await matrixDb.query('select owner,original_key,derivative_key from floway_core.asset where id=$1',[placeholder.id])).rows,beforeOwnership);
 const unattachedBytes=await sharp({create:{width:18,height:28,channels:3,background:'#124678'}}).png().toBuffer();
 const unattached=(await request(a,'/floway/staff/assets',{method:'POST',token:staff,body:{data:unattachedBytes.toString('base64')},expected:[202]})).data;
 const worker=spawnSync('npm',['exec','--','medusa','exec','./src/scripts/asset-worker.ts'],{env:process.env,stdio:'inherit',timeout:45000});assert.equal(worker.status,0);
 await assertStaffPreview(a,'/floway/staff/assets/'+unattached.id+'/preview',staff);
 await denied('GET','/floway/staff/assets/'+unattached.id+'/preview',secondOwner,undefined,[404]);
 assert.equal((await matrixDb.query('select count(*)::int as n from floway_core.product_asset where asset_id=$1',[unattached.id])).rows[0].n,0);
 const orig=(await matrixDb.query('select original_key,derivative_key from floway_core.asset where id=$1',[unattached.id])).rows[0];
 for(const k of Object.values(orig)){const r=await fetch('http://127.0.0.1:8333/floway-m1/'+k,{signal:AbortSignal.timeout(10000)});assert.ok([401,403].includes(r.status));}
 // Actor-scoped receipts and explicit abandonment fence a late arrival.
 const epoch=(await request(a,matrixVersion,{token:staff})).data.version,k=randomUUID(),p={actor:firstSession.actor,key:k,version:epoch,path:'/admin/products/'+product.id,payload:{title:'Late request must not execute'},seal:false};
 assert.equal((await request(b,receiptPath,{method:'POST',token:staff,body:p})).data.result,'unrecorded');
 assert.deepEqual((await request(b,receiptPath,{method:'POST',token:staff,body:{...p,seal:true}})).data,{result:'rolled_back',abandoned:true});
 assert.deepEqual((await request(a,receiptPath,{method:'POST',token:staff,body:p})).data,{result:'rolled_back',abandoned:true});
 const late=await request(a,'/admin/products/'+product.id,{method:'POST',token:staff,version:epoch,requestKey:k,body:{title:'Late request must not execute'},expected:[409]});assert.equal(late.data.code,'request_key_conflict');
 assert.equal((await request(b,'/admin/products/'+product.id,{token:staff})).data.product.title,product.title);
 // Native stale create/edit/gallery are non-mutating; each old operation is
 // provably absent and a fresh user-confirmed request uses a current epoch.
 const stale=(await request(a,matrixVersion,{token:staff})).data.version;
 const beforeGallery=(await request(a,staffGalleryPath,{token:staff})).data.ids;
 const beforeCategory=(await request(a,'/admin/product-categories/'+root.id,{token:staff})).data.product_category;
 await request(b,'/admin/product-categories/'+root.id,{method:'POST',token:secondOwner,body:{rank:beforeCategory.rank}});
 const writes=[['/admin/product-categories',{name:'Must not create '+suffix,handle:'stale-create-'+suffix}],['/admin/product-categories/'+root.id,{name:'Must not overwrite '+suffix}],[staffGalleryPath,{ids:[]}],['/admin/products/'+product.id,{title:'Must not overwrite '+suffix}]];
 for(const [path,body] of writes){
   const requestKey=randomUUID();await request(a,path,{method:'POST',token:staff,version:stale,requestKey,body,expected:[409]});
   assert.equal((await request(b,receiptPath,{method:'POST',token:staff,body:{actor:firstSession.actor,key:requestKey,version:stale,path,payload:body,seal:false}})).data.result,'not_applied');
 }
 assert.equal((await matrixDb.query('select count(*)::int as n from product_category where handle=$1 and deleted_at is null',['stale-create-'+suffix])).rows[0].n,0);
 assert.equal((await request(b,'/admin/product-categories/'+root.id,{token:staff})).data.product_category.name,beforeCategory.name);
 assert.equal((await request(b,'/admin/products/'+product.id,{token:staff})).data.product.title,product.title);
 assert.deepEqual((await request(b,staffGalleryPath,{token:staff})).data.ids,beforeGallery);
}finally{matrixS3.destroy();await matrixDb.end()}
console.log('PASS A-01 native security matrix: owner/second owner/reader/settings/anonymous/unconsumed link/invalid session/revoked authentic owner on both workers, denied methods, immutable DB and private objects');
console.log('PASS A-01 role-scoped ready derivative preview, linked hidden product and unlinked denial');
const images=(await request(b,'/floway/images/product/'+product.id)).data;assert.deepEqual(images.ids,[upload.id]);
const img=await fetch(b+'/floway/images/'+upload.id,{signal:AbortSignal.timeout(15000)});
assert.equal(img.status,200);assert.equal(img.headers.get('content-type'),'image/webp');
const galleryProjection=(await request(b,'/store/products/'+product.id+'?fields=id,thumbnail,*images',{key})).data.product;
assert.equal(galleryProjection.thumbnail,'/floway/images/'+upload.id);
assert.deepEqual(galleryProjection.images,[{id:upload.id,rank:0,url:'/floway/images/'+upload.id}]);
assert.equal((await sharp(Buffer.from(await img.arrayBuffer())).metadata()).exif,undefined);
await admin('/admin/product-categories/'+root.id,{is_active:false});
await request(a,'/floway/images/'+upload.id,{expected:[404]});
await admin('/admin/product-categories/'+root.id,{is_active:true});
console.log('PASS private S3 asset quarantine, duplicate upload, real worker crash/restart, gallery and visibility-gated derivative');
// Exhaust a separate asset through real isolated worker crashes, then requeue
// exactly once through the authorized API and process via the continuous worker.
const retryBytes=await sharp({create:{width:12,height:16,channels:3,background:'#345645'}}).png().toBuffer();
const retry=(await request(a,'/floway/staff/assets',{method:'POST',token:staff,body:{data:retryBytes.toString('base64')},expected:[202]})).data;
for(let attempt=1;attempt<=3;attempt++){
  const failure=spawnSync('npm',['exec','--','medusa','exec','./src/scripts/asset-worker.ts'],{env:{...process.env,FLOWAY_CI_CRASH_ASSET:'1'},stdio:'inherit',timeout:45000});
  assert.equal(failure.status,17);await sleep(2500);
}
const sweep=spawnSync('npm',['exec','--','medusa','exec','./src/scripts/asset-worker.ts'],{env:process.env,stdio:'inherit',timeout:45000});
assert.equal(sweep.status,0);
const exhausted=(await request(a,'/floway/staff/assets/'+retry.id,{token:staff})).data;
assert.equal(exhausted.state,'failed');assert.equal(exhausted.job.state,'dead');assert.equal(exhausted.job.attempts,3);
const retried=await Promise.all([request(a,'/floway/staff/assets/'+retry.id+'/retry',{method:'POST',token:staff,body:{},expected:[202,409]}),request(b,'/floway/staff/assets/'+retry.id+'/retry',{method:'POST',token:staff,body:{},expected:[202,409]})]);
assert.deepEqual(retried.map(r=>r.status).sort(),[202,409]);
const running=spawn('npm',['exec','--','medusa','exec','./src/scripts/asset-worker.ts'],{env:{...process.env,FLOWAY_ASSET_WORKER_MODE:'continuous'},stdio:'inherit',detached:true});
try{
  let ready=false;
  for(let i=0;i<30;i++){
    const status=(await request(b,'/floway/staff/assets/'+retry.id,{token:staff})).data;
    if(status.state==='ready'){assert.equal(status.job.attempts,1);ready=true;break;}
    assert.equal(running.exitCode,null);await sleep(1000);
  }
  assert.ok(ready,'Continuous worker must process manually retried asset');
}finally{try{process.kill(-running.pid,'SIGTERM');}catch{}}
await request(b,'/floway/staff/assets/'+retry.id+'/retry',{method:'POST',token:staff,body:{},expected:[409]});
const ordered=[retry.id,upload.id];
await request(a,'/floway/staff/assets/product/'+product.id,{method:'POST',token:staff,body:{ids:ordered}});
const staffReordered=(await request(b,staffGalleryPath,{token:reader})).data;
await request(a,staffGalleryPath,{method:'POST',token:staff,version:null,body:{ids:ordered},expected:[400]});
const galleryKey=randomUUID(),galleryBody={ids:ordered};
await request(a,staffGalleryPath,{method:'POST',token:staff,version:staffReordered.version,requestKey:galleryKey,body:galleryBody});
const galleryReplay=(await request(b,staffGalleryPath,{method:'POST',token:staff,version:staffReordered.version,requestKey:galleryKey,body:galleryBody,expected:[409]})).data;
assert.deepEqual(galleryReplay,{code:'request_already_recorded',result:'success',entity:product.id});
await request(a,staffGalleryPath,{method:'POST',token:staff,version:staffGallery.version,body:{ids:[upload.id]},expected:[409]});
await request(b,staffGalleryPath,{method:'POST',token:staff,version:'not-a-version',body:{ids:[upload.id]},expected:[400]});
assert.deepEqual(staffReordered.ids,ordered);assert.equal(staffReordered.primary,retry.id);
const reordered=(await request(b,'/store/products/'+product.id+'?fields=id,thumbnail,*images',{key})).data.product;
assert.equal(reordered.thumbnail,'/floway/images/'+retry.id);
assert.deepEqual(reordered.images,ordered.map((id,rank)=>({id,rank,url:'/floway/images/'+id})));
assert.ok(!JSON.stringify(reordered).includes('example.invalid'));
console.log('PASS sanitized Store gallery projection, main image, ordered additional images and native URL isolation');
 // Hold the gallery relation only in disposable CI. This forces an HTTP
 // reader to finish its visibility snapshot and then block before projection.
 // A second real Medusa server changes category/product state while it waits.
 const blocker=new pg.Client({connectionString:process.env.DATABASE_URL});
 const observer=new pg.Client({connectionString:process.env.DATABASE_URL});
 await blocker.connect();await observer.connect();
 const blockerPid=(await blocker.query('select pg_backend_pid() as pid')).rows[0].pid;
 async function interleavedRead(path,mutate){
   await blocker.query('begin');
   let pending;
   try{
     await blocker.query('lock table floway_core.product_asset in access exclusive mode');
     pending=fetch(a+path,{headers:{'x-publishable-api-key':key},redirect:'error',signal:AbortSignal.timeout(45000)});
     // Attach rejection handler immediately so an early HTTP/network failure is observed.
     pending.catch(()=>{});
     let waiting=false;
     for(let i=0;i<100;i++){
       const q=await observer.query("select exists(select 1 from pg_stat_activity where $1=any(pg_blocking_pids(pid)) and query ilike '%product_asset%') as waiting",[blockerPid]);
       if(q.rows[0].waiting){waiting=true;break;}
       await sleep(50);
     }
     assert.ok(waiting,'Reader must reach locked gallery query before writer runs');
     await mutate();
   }finally{await blocker.query('rollback');}
   const response=await pending;
   assert.equal(response.status,503,'Mixed-version public response must be discarded');
   assert.deepEqual(await response.json(),{message:'Catalog temporarily unavailable'});
 }
 const adminB=async(path,body)=>(await request(b,path,{method:'POST',token:staff,body})).data;
 let neverVisible;
 try{
   await interleavedRead('/store/products/'+product.id+'?fields=id,title',async()=>{
     await adminB('/admin/product-categories/'+root.id,{is_active:false});
     await adminB('/admin/products/'+product.id,{title:'Hidden revision '+suffix});
     const racingDraft=(await adminB('/admin/products',productBody('draft',true,child.id,'race-draft'))).product;
     assert.equal(racingDraft.status,'draft');
     neverVisible=await legacyProduct(productBody('published',true,child.id,'never-visible'));
   });
   await request(b,'/store/products/'+neverVisible.id+'?fields=id',{key,expected:[404]});
   await request(b,'/store/products/'+product.id+'?fields=id',{key,expected:[404]});
   await adminB('/admin/product-categories/'+root.id,{is_active:true});
   await adminB('/admin/products/'+neverVisible.id,{metadata:{floway_visible:false}});
   await interleavedRead('/floway/images/product/'+product.id,async()=>{
     await adminB('/admin/product-categories/'+root.id,{is_active:false});
   });
   await adminB('/admin/product-categories/'+root.id,{is_active:true});
   await interleavedRead('/floway/images/'+retry.id,async()=>{
     await adminB('/admin/product-categories/'+root.id,{is_active:false});
   });
   await adminB('/admin/product-categories/'+root.id,{is_active:true});
 }finally{await blocker.end();await observer.end();}
 console.log('PASS deterministic two-worker stale catalog, gallery and derivative responses rejected');

console.log('PASS anonymous S3 denial, exhausted lease observability, concurrent authorized retry and continuous worker');
const calculated=visible.variants[0].calculated_price;
assert.equal(calculated.currency_code,'rub');
assert.equal(rubToMinor(String(calculated.calculated_amount)),399999);
console.log('PASS published-only Store API and RUB major/minor boundary');
// Manual availability replaces last-unit reservation. Assert untracked variants and cross-worker visibility of persisted data.
const secondWorker=(await request(b,'/store/products?region_id='+region.id+'&fields=id,*variants.calculated_price',{key})).data.products;
assert.ok(secondWorker.some(p=>p.id===product.id));
assert.ok(!secondWorker.some(p=>[draft.id,hidden.id,unavailable.id].includes(p.id)));
const stored=(await admin('/admin/products/'+product.id+'?fields=id,*variants')).product;
assert.equal(stored.variants[0].manage_inventory,false);
console.log('PASS cross-worker catalog persistence and untracked variant (not Redis lock contention proof)');
// M2 synthetic read fixtures, using the same authorized native write path.
const searchTitle='Синтетический М2 '+suffix;
await admin('/admin/products/'+product.id,{title:searchTitle,description:'Описание <script>window.__flowayXss=1</script>'});
await admin('/admin/products/'+hidden.id,{title:searchTitle+' скрытый'});
const multiBody=productBody('published',true,child.id,'m2-multi');
multiBody.title=searchTitle+' несколько категорий % _ \\ —';
multiBody.variants[0].sku='private-sku-'+suffix;
multiBody.categories=[{id:child.id},{id:publicInitial[0].id},{id:other.id}];
const multi=await legacyProduct(multiBody);
const storefront=spawn(process.execPath,['build'],{
  cwd:new URL('../../storefront/',import.meta.url),
  env:{...process.env,HOST:'127.0.0.1',PORT:'5173',MEDUSA_BACKEND_URL:a,MEDUSA_PUBLISHABLE_KEY:key,MEDUSA_REGION_ID:region.id,FLOWAY_SITE_ORIGIN:'https://shop.example.invalid',FLOWAY_INDEXABLE:'0'},
  stdio:['ignore','inherit','inherit']
});
try {
  let passed=false;
  for(let i=0;i<30;i++){
    try {const response=await fetch('http://127.0.0.1:5173/health/commerce',{signal:AbortSignal.timeout(7000)});
      if(response.status===200 && await response.text()==='ok'){passed=true;break;}
    } catch {}
    if(storefront.exitCode!==null) break;
    await sleep(1000);
  }
  assert.ok(passed,'SvelteKit server must reach real Medusa Store API');
  console.log('PASS SvelteKit BFF Store API integration');
  const {checkStorefront}=await import('./m2-http-probe.mjs');
  await checkStorefront({a,b,request,admin,staff,key,region,root,child,other,product,hidden,draft,unavailable,multi,searchTitle,ordered});
  // A separate real fixture has exactly one photo; do not share the derivative
  // until the prior hidden-category/404 checks have finished.
  const oneBody=productBody('published',true,child.id,'m2-one-photo');
  oneBody.title='Одна фотография '+suffix;
  const onePhoto=await readyProduct(oneBody,ordered[0]);
  const browser=spawn(process.execPath,['tests/m2-browser-probe.mjs'],{env:{...process.env,FLOWAY_M2_PRODUCT:product.id,FLOWAY_M2_QUERY:searchTitle,FLOWAY_M2_CATEGORY:child.id,FLOWAY_M2_EMPTY_PRODUCT:multi.id,FLOWAY_M2_ONE_PRODUCT:onePhoto.id,FLOWAY_M2_IMAGES:JSON.stringify(ordered)},stdio:'inherit',timeout:120000});
  const browserStatus=await new Promise((resolve,reject)=>{browser.once('error',reject);browser.once('close',resolve)});
  assert.equal(browserStatus,0,'M2 actual browser probe');
  console.log('PASS M2 browser responsive, keyboard, gallery and screenshot evidence');
  const {checkM2Boundaries}=await import('./m2-boundary-probe.mjs');
  // Real native Store pagination with a distinct 25-product search group.
  const pagingTitle='Пагинация '+suffix,pagingIds=[];
  for(let i=0;i<25;i++){
    const body=productBody('published',true,child.id,'m2-page-'+i);
    body.title=pagingTitle+' '+i;
    const created=await readyProduct(body);pagingIds.push(created.id);
  }
  pagingIds.sort();
  for(let page=1;page<=2;page++){
    const r=await fetch('http://127.0.0.1:5173/catalog?category='+child.id+'&q='+encodeURIComponent(pagingTitle)+'&page='+page,{signal:AbortSignal.timeout(30000)});
    assert.equal(r.status,200);const html=await r.text();assert.ok(html.includes('25 товаров'));
    for(const [i,id] of pagingIds.entries())assert.equal(html.includes(id),page===1?i<24:i===24);
  }
  const past=await fetch('http://127.0.0.1:5173/catalog?category='+child.id+'&q='+encodeURIComponent(pagingTitle)+'&page=3',{signal:AbortSignal.timeout(30000)});
  assert.equal(past.status,404);assert.equal(past.headers.get('x-robots-tag'),'noindex, nofollow');assert.ok(!(await past.text()).includes('rel="canonical"'));
  console.log('PASS M2 real native category/search pagination 25 results and BFF 24/1 boundary');
  // Real independent RUB contexts with a distinct default on disposable CI DB.
  const secondRegion=(await admin('/admin/regions',{name:'RUB alternate '+suffix,currency_code:'rub',countries:[],automatic_taxes:false,payment_providers:['pp_floway-disabled_disabled']})).region;
  const priceBody=productBody('published',true,child.id,'m2-region-prices');
  priceBody.title='Контексты цены '+suffix;
  priceBody.variants[0].prices=[
    {currency_code:'rub',amount:JSON.rawJSON(minorToRub(399999))},
    {currency_code:'rub',amount:JSON.rawJSON(minorToRub(111111)),rules:{region_id:region.id}},
    {currency_code:'rub',amount:JSON.rawJSON(minorToRub(222222)),rules:{region_id:secondRegion.id}}
  ];
  const priceProduct=await legacyProduct(priceBody);
  const missingPriceBody=productBody('published',true,child.id,'m2-no-price');missingPriceBody.variants[0].prices=[];
  const noPriceProduct=await legacyProduct(missingPriceBody);
  const setupDb=new pg.Client({connectionString:process.env.DATABASE_URL});await setupDb.connect();
  let originalStore;
  try{
    // Test fixture only: production store settings mutation remains denied.
    const stores=(await setupDb.query('select id,default_region_id from store where deleted_at is null')).rows;assert.equal(stores.length,1);originalStore=stores[0];
    await setupDb.query('update store set default_region_id=$1 where id=$2',[secondRegion.id,originalStore.id]);
    await checkM2Boundaries({a,key,region,secondRegion,priceProduct,noPriceProduct,product,hidden,child,searchTitle,admin});
  }finally{
    try{if(originalStore)await setupDb.query('update store set default_region_id=$1 where id=$2',[originalStore.default_region_id,originalStore.id])}
    finally{await setupDb.end()}
  }
} finally {storefront.kill();}

// A-02 increment: real two-worker private staging, CAS and explicit product creation.
const bulkPath='/floway/staff/catalog/bulk';
const blankBulk={stage:1,photos:[],groups:[]};
const bulkEpoch=(await request(a,'/floway/staff/catalog/version',{token:staff})).data.version;
assert.deepEqual((await request(a,bulkPath,{token:staff})).data,{revision:'0',draft:blankBulk});
for(const worker of [a,b]){
 await request(worker,bulkPath,{token:reader,expected:[403]});
 await request(worker,bulkPath,{expected:[401,403]});
 await request(worker,bulkPath+'/upload',{method:'POST',token:reader,body:{revision:'0',data:placeholderBytes.toString('base64')},expected:[403]});
 await request(worker,bulkPath+'/apply',{method:'POST',token:staff,body:{},expected:[400]});
}
let bulk=(await request(a,bulkPath+'/upload',{method:'POST',token:staff,body:{revision:'0',data:placeholderBytes.toString('base64')},expected:[202]})).data;
assert.equal(bulk.asset.id,placeholder.id);assert.equal(bulk.revision,'1');
const duplicateBulk=(await request(b,bulkPath+'/upload',{method:'POST',token:staff,body:{revision:bulk.revision,data:placeholderBytes.toString('base64')}})).data;
assert.equal(duplicateBulk.revision,bulk.revision);assert.deepEqual(duplicateBulk.draft,bulk.draft);
await request(b,bulkPath+'/upload',{method:'POST',token:staff,body:{revision:'0',data:uploadBytes.toString('base64')},expected:[409]});
bulk=(await request(b,bulkPath+'/upload',{method:'POST',token:staff,body:{revision:bulk.revision,data:uploadBytes.toString('base64')},expected:[202]})).data;
assert.deepEqual(bulk.draft.photos,[placeholder.id,upload.id]);
assert.deepEqual((await request(a,bulkPath,{token:secondOwner})).data,{revision:'0',draft:blankBulk});
await request(b,bulkPath,{method:'POST',token:secondOwner,body:{revision:'0',draft:bulk.draft},expected:[400]});
const group={id:randomUUID(),photos:[upload.id,placeholder.id],fields:{title:'Bulk CI',price:'9000',category:root.id,description:'Fixture',composition:'Fixture',unit:'шт.',visible:true}};
const grouped={stage:2,photos:bulk.draft.photos,groups:[group]};
const competing=await Promise.all([a,b].map(worker=>request(worker,bulkPath,{method:'POST',token:staff,body:{revision:bulk.revision,draft:grouped},expected:[200,409]})));
assert.deepEqual(competing.map(x=>x.status).sort(),[200,409]);
const savedBulk=(await request(b,bulkPath,{token:staff})).data;
assert.deepEqual(savedBulk.draft,grouped);
assert.equal((await request(a,'/floway/staff/catalog/version',{token:staff})).data.version,bulkEpoch);
assert.deepEqual((await request(a,staffGalleryPath,{token:staff})).data.ids,ordered);
const applyPayload={revision:savedBulk.revision,groupId:group.id,channel:channel.id};
await request(a,bulkPath+'/apply',{method:'POST',token:reader,body:applyPayload,expected:[403]});
await request(b,bulkPath+'/apply',{method:'POST',token:secondOwner,body:applyPayload,expected:[409]});
const applied=await Promise.all([a,b].map(worker=>request(worker,bulkPath+'/apply',{method:'POST',token:staff,body:applyPayload,expected:[200,409]})));
assert.deepEqual(applied.map(x=>x.status).sort(),[200,409]);
const created=applied.find(x=>x.status===200).data;
assert.deepEqual(created.draft,blankBulk);
const bulkReceipt=bulkPath+'/receipt/'+group.id;
assert.deepEqual((await request(b,bulkReceipt,{token:staff})).data,{result:'success',productId:created.productId});
assert.deepEqual((await request(b,bulkReceipt,{token:secondOwner})).data,{result:'unrecorded',productId:null});
await request(a,bulkReceipt,{token:reader,expected:[403]});
const nativeBulk=(await request(a,'/admin/products/'+created.productId,{token:staff})).data.product;
assert.equal(nativeBulk.title,'Bulk CI');assert.equal(nativeBulk.status,'published');
assert.deepEqual((await request(b,'/floway/staff/assets/product/'+created.productId,{token:staff})).data.ids,group.photos);
await request(a,bulkPath+'/apply',{method:'POST',token:staff,body:applyPayload,expected:[409]});
// Existing product fields without a gallery change, server snapshot conflict,
 // and a confirmed gallery replacement using a registered staged photo.
const targetPath=bulkPath+'/products/'+created.productId;
await request(a,targetPath,{token:reader,expected:[403]});
const target=(await request(a,targetPath,{token:staff})).data;
assert.equal(target.fields.title,'Bulk CI');
assert.deepEqual(target.target.gallery,group.photos);
let existingGroup={id:randomUUID(),photos:[],fields:{...target.fields,title:'Bulk CI updated',price:'9001'},target:target.target};
let editing=(await request(a,bulkPath,{method:'POST',token:staff,body:{revision:created.revision,draft:{stage:2,photos:[],groups:[existingGroup]}}})).data;
const edited=(await request(b,bulkPath+'/apply',{method:'POST',token:staff,body:{revision:editing.revision,groupId:existingGroup.id,channel:''}})).data;
assert.equal(edited.productId,created.productId);
const editedTarget=(await request(b,targetPath,{token:staff})).data;
assert.equal(editedTarget.fields.title,'Bulk CI updated');assert.equal(editedTarget.fields.price,'9001.00');
assert.deepEqual(editedTarget.target.gallery,group.photos);
editing=(await request(a,bulkPath,{method:'POST',token:staff,body:{revision:edited.revision,draft:{stage:2,photos:[],groups:[{...existingGroup,id:randomUUID()}]}}})).data;
await request(b,bulkPath+'/apply',{method:'POST',token:staff,body:{revision:editing.revision,groupId:editing.draft.groups[0].id,channel:''},expected:[409]});
const cleared=(await request(a,bulkPath,{method:'POST',token:staff,body:{revision:editing.revision,draft:blankBulk}})).data;
let replacement=(await request(a,bulkPath+'/upload',{method:'POST',token:staff,body:{revision:cleared.revision,data:placeholderBytes.toString('base64')},expected:[202]})).data;
existingGroup={id:randomUUID(),photos:[placeholder.id],fields:editedTarget.fields,target:{...editedTarget.target,mode:'replace',gallery:[placeholder.id]}};
replacement=(await request(b,bulkPath,{method:'POST',token:staff,body:{revision:replacement.revision,draft:{stage:2,photos:replacement.draft.photos,groups:[existingGroup]}}})).data;
const replaced=(await request(a,bulkPath+'/apply',{method:'POST',token:staff,body:{revision:replacement.revision,groupId:existingGroup.id,channel:''}})).data;
assert.deepEqual((await request(b,targetPath,{token:staff})).data.target.gallery,[placeholder.id]);
// Restore the same staged pool for separate browser proof.
const appendTarget=(await request(a,targetPath,{token:staff})).data;
let addition=(await request(b,bulkPath+'/upload',{method:'POST',token:staff,body:{revision:replaced.revision,data:uploadBytes.toString('base64')},expected:[202]})).data;
const appendGroup={id:randomUUID(),photos:[upload.id],fields:appendTarget.fields,target:{...appendTarget.target,mode:'append',gallery:[upload.id,placeholder.id]}};
addition=(await request(a,bulkPath,{method:'POST',token:staff,body:{revision:addition.revision,draft:{stage:2,photos:addition.draft.photos,groups:[appendGroup]}}})).data;
const appended=(await request(b,bulkPath+'/apply',{method:'POST',token:staff,body:{revision:addition.revision,groupId:appendGroup.id,channel:''}})).data;
assert.deepEqual((await request(a,targetPath,{token:staff})).data.target.gallery,[upload.id,placeholder.id]);
let reloaded=appended;
for(const bytes of [placeholderBytes,uploadBytes]){
 reloaded=(await request(a,bulkPath+'/upload',{method:'POST',token:staff,body:{revision:reloaded.revision,data:bytes.toString('base64')},expected:[202]})).data;
}
const partialTarget=(await request(a,targetPath,{token:staff})).data;
const partialExisting={id:randomUUID(),photos:[],fields:{...partialTarget.fields,title:'Bulk partial first',visible:false},target:partialTarget.target};
const invalidGroup={id:randomUUID(),photos:reloaded.draft.photos,fields:{...group.fields,title:''}};
let partial=(await request(a,bulkPath,{method:'POST',token:staff,body:{revision:reloaded.revision,draft:{stage:2,photos:reloaded.draft.photos,groups:[partialExisting,invalidGroup]}}})).data;
partial=(await request(b,bulkPath+'/apply',{method:'POST',token:staff,body:{revision:partial.revision,groupId:partialExisting.id,channel:''}})).data;
assert.deepEqual(partial.draft.groups,[invalidGroup]);
assert.equal((await request(b,targetPath,{token:staff})).data.fields.visible,false);
const afterFirst=(await request(a,'/floway/staff/catalog/version',{token:staff})).data.version;
await request(a,bulkPath+'/apply',{method:'POST',token:staff,body:{revision:partial.revision,groupId:invalidGroup.id,channel:channel.id},expected:[400]});
assert.equal((await request(b,'/floway/staff/catalog/version',{token:staff})).data.version,afterFirst);
assert.deepEqual((await request(b,bulkPath,{token:staff})).data.draft,partial.draft);
await request(a,bulkPath,{method:'POST',token:staff,body:{revision:partial.revision,draft:{stage:1,photos:partial.draft.photos,groups:[]}}});
console.log('PASS A-02 partial batch keeps failed validation row and preserves successful edit');
console.log('PASS A-02 owner-scoped durable bulk draft, duplicate upload, cross-worker CAS, foreign photo refusal, zero pre-confirmation mutation, single publication and replay refusal');

// A-01: actual owner/reader browser UI with Magic Link reauthentication,
// live API writes and the same real private image worker, separate evidence.
const browserDuplicateHandle='floway-'+randomUUID();
const browserDuplicate=(await admin('/admin/products',{...productBody('draft'),handle:browserDuplicateHandle})).product;
assert.equal(browserDuplicate.handle,browserDuplicateHandle);
const m3Worker=spawn('npm',['exec','--','medusa','exec','./src/scripts/asset-worker.ts'],{env:{...process.env,FLOWAY_ASSET_WORKER_MODE:'continuous'},stdio:'inherit',detached:true});
try{
  // Fifty distinct real images, use the actual shared A-01 upload limit.
  // Never reset the rate table or bypass processing; wait out a 429.
  let large=(await request(a,bulkPath,{token:secondOwner})).data;
  for(let i=0;i<50;i++){
    const bytes=await sharp({create:{width:24,height:32,channels:3,background:{r:i*5,g:90,b:150}}}).png().toBuffer();
    let tries=0;
    for(;;){
      const uploaded=await request(i%2?a:b,bulkPath+'/upload',{method:'POST',token:secondOwner,body:{revision:large.revision,data:bytes.toString('base64')},expected:[202,429]});
      if(uploaded.status===202){large=uploaded.data;break;}
      assert.ok(++tries<=2,'Bulk rate recovery');await sleep(61000);
    }
  }
  assert.equal(large.draft.photos.length,50);assert.equal(new Set(large.draft.photos).size,50);
  const extra=await sharp({create:{width:24,height:32,channels:3,background:'#ffef00'}}).png().toBuffer();
  const limit=await request(a,bulkPath+'/upload',{method:'POST',token:secondOwner,body:{revision:large.revision,data:extra.toString('base64')},expected:[409,429]});
  if(limit.status===429){await sleep(61000);await request(a,bulkPath+'/upload',{method:'POST',token:secondOwner,body:{revision:large.revision,data:extra.toString('base64')},expected:[409]});}
  const photoDeadline=Date.now()+120000;
  for(;;){
    const status=await Promise.all(large.draft.photos.map(id=>request(b,'/floway/staff/assets/'+id,{token:secondOwner})));
    if(status.every(r=>r.data.state==='ready'))break;
    assert.ok(Date.now()<photoDeadline,'All 50 staged images become ready');await sleep(1500);
  }
  assert.deepEqual((await request(b,bulkPath,{token:secondOwner})).data.draft,large.draft);
  console.log('PASS real A-02 50 distinct private photos, 51st rejected, rate limit retained and cross-worker ready state');

  const m3Browser=spawn(process.execPath,['tests/m3-browser-probe.mjs'],{env:{...process.env,FLOWAY_M3_DUP_HANDLE:browserDuplicateHandle,FLOWAY_M3_TEST_TOKEN:staff,FLOWAY_M3_OTHER_TOKEN:secondOwner,FLOWAY_M3_CHANNEL:channel.id,FLOWAY_M3_STORE_KEY:key,FLOWAY_M3_REGION:region.id},stdio:'inherit',timeout:540000});
  const code=await new Promise((resolve,reject)=>{m3Browser.once('error',reject);m3Browser.once('close',resolve)});
  assert.equal(code,0,'M3 actual browser probe');
  assert.equal(m3Worker.exitCode,null,'M3 asset worker must remain active');
}finally{try{process.kill(-m3Worker.pid,'SIGTERM')}catch{}}
console.log('PASS M3 real admin browser, Magic Link, owner CRUD and reader-only interface');

// Trigger a real native workflow rejection (duplicate handle) after the
// guard admits a valid body. The wrapper has no authoritative rollback
// signal, so conservatively retain uncertainty until offline reconciliation.
const browserRecovery=JSON.parse(await readFile(join(process.env.FLOWAY_TEST_MAIL_DIR,'browser-recovery-ci.json'),'utf8'));
const {body:duplicate,version:failedEpoch,key:failedKey,status:failedStatus}=browserRecovery.record;
assert.equal(duplicate.handle,browserDuplicateHandle);assert.ok([400,409,422,500].includes(failedStatus));
const ownerSession=(await request(a,'/floway/staff/catalog/session',{token:staff})).data;
const recoveryReceipt=await request(b,'/floway/staff/catalog/receipt',{method:'POST',token:staff,body:{actor:ownerSession.actor,key:failedKey,version:failedEpoch,path:'/admin/products',payload:duplicate,seal:false}});assert.equal(recoveryReceipt.data.result,'failed_or_unknown');
const evidenceDb=new pg.Client({connectionString:process.env.DATABASE_URL});await evidenceDb.connect();
let pending;
try{
  for(let i=0;i<40;i++){
    pending=(await evidenceDb.query("select b.active::text as id,b.version::text,a.result,a.action,a.entity from floway_core.catalog_boundary b join floway_core.audit a on a.id=b.active where b.id=1")).rows[0];
    if(pending?.result==='failed_or_unknown')break;
    await sleep(50);
  }
  assert.equal(pending?.result,'failed_or_unknown');
  assert.equal(pending.action,'products.write');
  assert.equal((await evidenceDb.query('select count(*)::int as n from product where handle=$1 and deleted_at is null',[browserDuplicateHandle])).rows[0].n,1);
}finally{await evidenceDb.end();}
for(const base of [a,b]){
  await request(base,'/store/products/'+product.id+'?fields=id',{key,expected:[503]});
  await request(base,'/floway/images/'+retry.id,{expected:[503]});
  await request(base,'/admin/products/'+product.id,{method:'POST',token:staff,body:{title:product.title},expected:[409]});
  await request(base,proofPath,{method:'POST',token:staff,body:{productId:product.id},expected:[409]});
}
// The BFF must never emit a stale sitemap or product response while the
// authoritative catalog is blocked, even after earlier successful reads.
const blockedStorefront=spawn(process.execPath,['build'],{
  cwd:new URL('../../storefront/',import.meta.url),
  env:{...process.env,HOST:'127.0.0.1',PORT:'5174',MEDUSA_BACKEND_URL:a,MEDUSA_PUBLISHABLE_KEY:key,MEDUSA_REGION_ID:region.id,FLOWAY_SITE_ORIGIN:'https://shop.example.invalid',FLOWAY_INDEXABLE:'0'},
  stdio:['ignore','inherit','inherit']
});
try{
  let healthy=false;
  for(let i=0;i<30;i++){try{if((await fetch('http://127.0.0.1:5174/health',{signal:AbortSignal.timeout(2000)})).ok){healthy=true;break}}catch{}if(blockedStorefront.exitCode!==null)break;await sleep(250)}
  assert.ok(healthy);
  for(const path of ['/','/catalog','/product/'+product.id,'/sitemap.xml','/media/'+retry.id]){
    const response=await fetch('http://127.0.0.1:5174'+path,{signal:AbortSignal.timeout(15000)});
    assert.equal(response.status,503,path);assert.equal(response.headers.get('cache-control'),'no-store');
    const text=await response.text();assert.ok(!text.includes('<urlset'));assert.ok(!text.includes('Синтетический М2'));
  }
  console.log('PASS M2 BFF fails closed for pending catalog, detail, sitemap and derivative');
}finally{blockedStorefront.kill();await new Promise(resolve=>{if(blockedStorefront.exitCode!==null)resolve();else blockedStorefront.once('exit',resolve)})}
// A distinct owner retains a stage-two draft across the actual restart.
let bulkRestart=(await request(a,bulkPath,{token:secondOwner})).data;
assert.deepEqual(bulkRestart.draft,blankBulk);
const restartBytes=await sharp({create:{width:24,height:32,channels:3,background:{r:0,g:90,b:150}}}).png().toBuffer();
const restartUpload=(await request(b,bulkPath+'/upload',{method:'POST',token:secondOwner,body:{revision:bulkRestart.revision,data:restartBytes.toString('base64')},expected:[202]})).data;
assert.equal(restartUpload.asset.state,'ready');
const restartGroup={id:randomUUID(),photos:[restartUpload.asset.id],fields:{...group.fields,title:'Restart retained',visible:false}};
bulkRestart=(await request(a,bulkPath,{method:'POST',token:secondOwner,body:{revision:restartUpload.revision,draft:{stage:2,photos:restartUpload.draft.photos,groups:[restartGroup]}}})).data;
await writeFile(join(process.env.FLOWAY_TEST_MAIL_DIR,'catalog-recovery-ci.json'),JSON.stringify({bulkRestart,bulkReceiptKey:group.id,bulkProductId:created.productId,pending,productId:product.id,handle:product.handle,title:product.title,key,token:staff,successfulRequest:{path:'/admin/products/'+product.id,version:onceEpoch,key:onceKey,body:onceBody},uncertainRequest:{path:'/admin/products',version:failedEpoch,key:failedKey,body:duplicate},browser:{channel:channel.id,region:region.id,otherToken:secondOwner}}),{mode:0o600,flag:'wx'});
console.log('PASS actual native workflow failure retained across both HTTP workers; offline recovery required');
