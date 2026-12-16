import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minorToRub, rubToMinor, merchandiseTotalMinor } from '../src/lib/rub.ts';
test('exact RUB round trip and threshold', () => {
  for (const n of [0, 1, 10, 99, 100, 399999, 400000, Number.MAX_SAFE_INTEGER]) {
    assert.equal(rubToMinor(minorToRub(n)), n);
  }
  assert.equal(minorToRub(399999), '3999.99');
  assert.equal(minorToRub(400000), '4000.00');
  assert.equal(merchandiseTotalMinor(200001, 2, 3), 399999);
  assert.equal(merchandiseTotalMinor(200001, 2, 2), 400000);
});
test('reject malformed, negative, fractional or overflow amounts', () => {
  for (const n of [-1, 0.1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => minorToRub(n));
  for (const n of ['-1', '1e3', '1.001', '01', ' 1', '1\n', '90071992547409.92', '1,00', '']) assert.throws(() => rubToMinor(n));
  for (const n of [0, -1, 1.5, Infinity]) assert.throws(() => merchandiseTotalMinor(100, n, 0));
  assert.throws(() => merchandiseTotalMinor(100, 1, 101));
  assert.throws(() => merchandiseTotalMinor(Number.MAX_SAFE_INTEGER, 2, 0));
});
