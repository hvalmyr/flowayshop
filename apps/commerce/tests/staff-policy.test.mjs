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
