import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validRequestKey,catalogRequest} from '../src/lib/catalog-request.ts';
test('request key is canonical UUID v4 and digest binds path, epoch and payload',()=>{
  const key='12345678-1234-4234-8234-123456789abc';
  assert.equal(validRequestKey(key),true);
  for(const bad of [null,undefined,123,key+'\n',key.toUpperCase(),key.replace('4234','1234'),[key]])assert.equal(validRequestKey(bad),false);
  const a=catalogRequest(key,'/admin/products','0',{title:'A'});
  assert.equal(a.hash,catalogRequest(key,'/admin/products','0',{title:'A'}).hash);
  for(const b of [catalogRequest(key,'/admin/products','1',{title:'A'}),catalogRequest(key,'/admin/products','0',{title:'B'}),catalogRequest(key,'/admin/product-categories','0',{title:'A'})])assert.notEqual(a.hash,b.hash);
});
