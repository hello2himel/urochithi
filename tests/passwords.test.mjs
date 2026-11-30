import test from 'node:test';
import assert from 'node:assert/strict';

import {
  hashPassword,
  needsRehash,
  verifyPassword
} from '../netlify/lib/passwords.mjs';

test('scrypt hashes verify and reject correctly', async () => {
  const hash = await hashPassword('correct horse battery staple');
  assert.match(hash, /^scrypt\$32768\$8\$1\$/);
  assert.equal(needsRehash(hash), false);

  assert.equal(await verifyPassword('correct horse battery staple', hash), true);
  assert.equal(await verifyPassword('wrong password entirely', hash), false);
});

test('malformed stored hashes fail closed', async () => {
  assert.equal(await verifyPassword('anything', 'not-a-hash'), false);
  assert.equal(await verifyPassword('anything', 'scrypt$1$2$3$bad$bad'), false);
  assert.equal(await verifyPassword('anything', null), false);
});
