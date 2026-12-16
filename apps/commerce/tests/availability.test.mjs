import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availabilityPolicy, initialCategories } from '../src/lib/availability.ts';
const root = { id: 'root', parentId: null, enabled: true };
const child = { id: 'child', parentId: 'root', enabled: true };
const product = { status: 'published', visible: true, categoryIds: ['child'] };
test('seven initial categories; only New Year enabled', () => {
  assert.equal(initialCategories.length, 7);
  assert.equal(new Set(initialCategories.map(c => c.handle)).size, 7);
  assert.deepEqual(initialCategories.filter(c => c.enabled).map(c => c.name), ['Новый год']);
});
test('published visible product in an active chain', () => assert.equal(availabilityPolicy([root, child]).visible(product), true));
test('disabled parent hides child without changing its state', () => {
  assert.equal(availabilityPolicy([{...root, enabled:false}, child]).visible(product), false);
  assert.equal(child.enabled, true);
  assert.equal(availabilityPolicy([root, child]).visible(product), true);
});
test('disabled child does not disable parent', () => {
  const p = availabilityPolicy([root, {...child, enabled:false}]);
  assert.equal(p.active('root'), true);
  assert.equal(p.visible(product), false);
});
test('draft and hidden products denied', () => {
  const p = availabilityPolicy([root, child]);
  assert.equal(p.visible({...product, status:'draft'}), false);
  assert.equal(p.visible({...product, visible:false}), false);
});
test('any active category chain suffices', () => {
  const p = availabilityPolicy([root, {...child, enabled:false}]);
  assert.equal(p.visible({...product, categoryIds:['child','root']}), true);
  assert.equal(p.visible({...product, categoryIds:[]}), false);
});
test('missing ancestors, cycles and depth greater than two denied', () => {
  assert.equal(availabilityPolicy([child]).visible(product), false);
  assert.equal(availabilityPolicy([{...child,parentId:'child'}]).visible(product), false);
  assert.equal(availabilityPolicy([{...root,parentId:'child'},child]).visible(product), false);
  assert.equal(availabilityPolicy([root,child,{id:'grandchild',parentId:'child',enabled:true}]).active('grandchild'), false);
});
test('ambiguous category IDs fail closed', () => assert.equal(availabilityPolicy([root, {...root,enabled:false},child]).visible(product), false));
test('policy captures a snapshot, not mutable input references', () => {
  const mutable = {...root};
  const p = availabilityPolicy([mutable,child]);
  mutable.enabled = false;
  assert.equal(p.visible(product), true);
  assert.equal(availabilityPolicy([mutable,child]).visible(product), false);
});
