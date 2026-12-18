import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validRequestKey,catalogRequest,receiptIdentity,REQUEST_HASH_SCHEME} from '../src/lib/catalog-request.ts';
test('request key is canonical UUID v4 and digest binds path, epoch and payload',()=>{
  const key='12345678-1234-4234-8234-123456789abc';
  assert.equal(validRequestKey(key),true);
  for(const bad of [null,undefined,123,key+'\n',key.toUpperCase(),key.replace('4234','1234'),[key]])assert.equal(validRequestKey(bad),false);
  const a=catalogRequest(key,'/admin/products','0',{title:'A'});
  assert.equal(a.hash,catalogRequest(key,'/admin/products','0',{title:'A'}).hash);
  for(const b of [catalogRequest(key,'/admin/products','1',{title:'A'}),catalogRequest(key,'/admin/products','0',{title:'B'}),catalogRequest(key,'/admin/product-categories','0',{title:'A'})])assert.notEqual(a.hash,b.hash);
});

test('canonical wire identity ignores object order but preserves nested fields and ordered arrays',()=>{
 const key='12345678-1234-4234-8234-123456789abc',path='/admin/products',v='9';
 const a=catalogRequest(key,path,v,{title:'A',metadata:{a:1,b:2},categories:[{id:'one'},{id:'two'}]});
 assert.equal(a.hash,catalogRequest(key,path,v,{categories:[{id:'one'},{id:'two'}],metadata:{b:2,a:1},title:'A'}).hash);
 assert.notEqual(a.hash,catalogRequest(key,path,v,{title:'A',metadata:{a:1,b:2},categories:[{id:'two'},{id:'one'}]}).hash);
});

test('legacy validated-body digests fail closed; matching canonical version and hash required',()=>{
 const a=catalogRequest('12345678-1234-4234-8234-123456789abc','/admin/products','0',{title:'A'});
 assert.equal(receiptIdentity(null,a.hash,a),'request_identity_unverifiable');
 assert.equal(receiptIdentity(REQUEST_HASH_SCHEME,'different',a),'request_key_conflict');
 assert.equal(receiptIdentity(REQUEST_HASH_SCHEME,a.hash,a),null);
});
