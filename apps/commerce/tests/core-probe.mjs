// Disposable DB only. Exercises real Medusa HTTP APIs on two workers sharing PostgreSQL/Redis.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { minorToRub, rubToMinor } from '../src/lib/rub.ts';
assert.equal(process.env.CI, 'true', 'Fixture must run only in disposable CI');
assert.equal(process.env.PAYMENT_MODE, 'disabled');
const a = 'http://127.0.0.1:9000', b = 'http://127.0.0.1:9001';
const email = 'staff@example.invalid', password = process.env.FLOWAY_TEST_PASSWORD;
assert.ok(password);
const suffix = randomUUID();
async function request(base, path, { method = 'GET', body, token, key, expected = [200] } = {}) {
  const response = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(key ? { 'x-publishable-api-key': key } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  assert.ok(expected.includes(response.status), method + ' ' + path + ' unexpected HTTP ' + response.status);
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}
const login = async (type, email, password) =>
  (await request(a, '/auth/' + type + '/emailpass', { method:'POST', body:{email,password} })).data.token;
const staff = await login('user', email, password);
assert.ok(staff);
const admin = async (path, body) => (await request(a, path, { method:body === undefined ? 'GET' : 'POST', body, token:staff })).data;
await request(a, '/admin/products', {expected:[401,403]});
const channel = (await admin('/admin/sales-channels', {name:'CI '+suffix})).sales_channel;
const apiKey = (await admin('/admin/api-keys', {title:'CI '+suffix,type:'publishable'})).api_key;
await admin('/admin/api-keys/'+apiKey.id+'/sales-channels', {add:[channel.id]});
const key = apiKey.token;
assert.ok(key);
const customerEmail = 'customer-'+suffix+'@example.invalid';
const register = await request(a,'/auth/customer/emailpass/register',{method:'POST',body:{email:customerEmail,password}});
await request(a,'/store/customers',{method:'POST',token:register.data.token,key,body:{email:customerEmail,first_name:'Fixture',phone:'+70000000000'}});
const customer = await login('customer',customerEmail,password);
assert.ok(customer);
await request(a,'/store/customers/me',{token:customer,key});
await request(a,'/store/customers/me',{token:staff,key,expected:[401,403]});
await request(a,'/admin/products',{token:customer,key,expected:[401,403]});
await request(a,'/admin/products',{method:'POST',token:customer,key,body:{title:'Forbidden'},expected:[401,403]});
await request(a,'/admin/products',{key,expected:[401,403]});
console.log('PASS native customer/staff actor separation (not granular RBAC)');
const region = (await admin('/admin/regions',{name:'RUB CI '+suffix,currency_code:'rub',countries:['ru'],automatic_taxes:false,payment_providers:['pp_floway-disabled_disabled']})).region;
assert.equal(region.currency_code,'rub');
const productBody = (status) => ({
  title:'Fixture '+suffix+' '+status,status,handle:suffix+'-'+status,
  options:[{title:'Default',values:['Default']}],
  variants:[{title:'Default',manage_inventory:false,options:{Default:'Default'},prices:[{currency_code:'rub',amount:JSON.rawJSON(minorToRub(399999))}]}],
  sales_channels:[{id:channel.id}]
});
const product=(await admin('/admin/products',productBody('published'))).product;
const draft=(await admin('/admin/products',productBody('draft'))).product;
assert.ok(product.id && draft.id);
const queried=(await request(a,'/store/products?region_id='+region.id+'&fields=id,*variants.calculated_price',{key})).data.products;
const visible=queried.find(p=>p.id===product.id);
assert.ok(visible);
assert.ok(!queried.some(p=>p.id===draft.id));
const calculated=visible.variants[0].calculated_price;
assert.equal(calculated.currency_code,'rub');
assert.equal(rubToMinor(String(calculated.calculated_amount)),399999);
console.log('PASS published-only Store API and RUB major/minor boundary');
const location=(await admin('/admin/stock-locations',{name:'CI '+suffix})).stock_location;
const item=(await admin('/admin/inventory-items',{sku:'CI-'+suffix,location_levels:[{location_id:location.id,stocked_quantity:1}]})).inventory_item;
const reserve={inventory_item_id:item.id,location_id:location.id,quantity:1};
const results=await Promise.all([a,b].map(origin=>request(origin,'/admin/reservations',{method:'POST',token:staff,body:reserve,expected:[200,400,403,409,422]})));
assert.equal(results.filter(r=>r.status===200).length,1,'exactly one reservation succeeds');
const reservations=await admin('/admin/reservations?inventory_item_id='+item.id);
assert.equal(reservations.count,1);
const levels=await admin('/admin/inventory-items/'+item.id+'/location-levels');
assert.equal(levels.inventory_levels.length,1);
assert.equal(String(levels.inventory_levels[0].stocked_quantity),'1');
assert.equal(String(levels.inventory_levels[0].reserved_quantity),'1');
console.log('PASS two-server last-unit reservation race');
const storefront=spawn(process.execPath,['build'],{
  cwd:new URL('../../storefront/',import.meta.url),
  env:{...process.env,HOST:'127.0.0.1',PORT:'5173',MEDUSA_BACKEND_URL:a,MEDUSA_PUBLISHABLE_KEY:key},
  stdio:'ignore'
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
} finally {storefront.kill();}
