import {test} from 'node:test';
import assert from 'node:assert/strict';
import {categoryParentAllowed} from '../src/lib/category-structure.ts';
const categories=[{id:'pcat_root',parent_category_id:null},{id:'pcat_child',parent_category_id:'pcat_root'},{id:'pcat_other',parent_category_id:null}];
test('new category may be root or child of a root only',()=>{
  assert.equal(categoryParentAllowed(categories,null,null),true);
  assert.equal(categoryParentAllowed(categories,null,'pcat_root'),true);
  for(const parent of ['pcat_child','pcat_missing','../pcat_root',42])assert.equal(categoryParentAllowed(categories,null,parent),false);
});
test('reparenting preserves depth, rejects self and descendants',()=>{
  assert.equal(categoryParentAllowed(categories,'pcat_child','pcat_other'),true);
  assert.equal(categoryParentAllowed(categories,'pcat_child',null),true);
  for(const parent of ['pcat_root','pcat_child','pcat_other'])assert.equal(categoryParentAllowed(categories,'pcat_root',parent),false);
  assert.equal(categoryParentAllowed(categories,'pcat_root',null),true);
  assert.equal(categoryParentAllowed(categories,'pcat_missing',null),false);
  assert.equal(categoryParentAllowed([...categories,categories[0]],null,null),false);
});
