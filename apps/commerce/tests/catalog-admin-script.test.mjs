import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Script} from 'node:vm';
import {ADMIN_JS} from '../src/lib/catalog-admin-script.ts';
import {ADMIN_HTML,ADMIN_CSS} from '../src/lib/catalog-admin-page.ts';
test('admin shell and script are static and parseable',()=>{
  assert.doesNotThrow(()=>new Script(ADMIN_JS));
  assert.match(ADMIN_HTML,/lang="ru"/);
  assert.match(ADMIN_HTML,/src="\/floway\/catalog-admin\/script"/);
  assert.match(ADMIN_CSS,/:focus-visible/);
  assert.match(ADMIN_CSS,/outline:none/);
  assert.match(ADMIN_JS,/crypto\.subtle\.encrypt/);
  assert.match(ADMIN_JS,/sessionStorage\.setItem\(storageName\(\),JSON\.stringify\(\{iv:encode\(iv\),ciphertext:encode\(ciphertext\)\}\)\)/);
  assert.doesNotMatch(ADMIN_JS,/sessionStorage\.setItem[^;]*(token|password|recoveryKey)/);
  assert.doesNotMatch(ADMIN_JS,/localStorage|innerHTML|document\.write/);
});
