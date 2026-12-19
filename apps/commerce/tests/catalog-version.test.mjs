import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validCatalogVersion} from '../src/lib/catalog-version.ts';
test('catalog epoch is an exact bounded canonical bigint string',()=>{
  for(const valid of ['0','1','9007199254740993','9223372036854775807'])assert.equal(validCatalogVersion(valid),true);
  for(const invalid of [0,null,undefined,[],['1'],'01','-1','1.0','1e2','1\n',' 1','9223372036854775808','99999999999999999999'])assert.equal(validCatalogVersion(invalid),false);
});
