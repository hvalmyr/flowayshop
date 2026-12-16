import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseProductDetails} from '../src/lib/product-details.ts';
test('composition and sale unit separate from description',()=>assert.deepEqual(parseProductDetails({composition:'Ель, хлопок',unit:'шт.',stemCount:5}),{composition:'Ель, хлопок',unit:'шт.',stemCount:5}));
test('reject empty, missing and unknown fields',()=>{for(const v of [null,{}, {composition:' ',unit:'шт.'},{composition:'x',unit:'шт.',sku:'x'},{composition:'x',unit:'шт.',stock:2}]) assert.throws(()=>parseProductDetails(v));});
test('reject invalid numerical values',()=>{for(const x of [0,-1,1.2,Infinity,'10',Number.MAX_SAFE_INTEGER+1])assert.throws(()=>parseProductDetails({composition:'x',unit:'шт.',oldPriceMinor:x}));});
test('reject oversized and control-character strings',()=>{assert.throws(()=>parseProductDetails({composition:'a'.repeat(10001),unit:'шт.'}));assert.throws(()=>parseProductDetails({composition:'a\u0000',unit:'шт.'}));});
