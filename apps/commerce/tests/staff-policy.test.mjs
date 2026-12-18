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
