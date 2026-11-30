import test from 'node:test';
import assert from 'node:assert/strict';

process.env.IP_HASH_SECRET = 'http-test-secret-that-is-long';

import {
  HttpError,
  assertSameOrigin,
  handle,
  ipHash,
  readJson
} from '../netlify/lib/http.mjs';

function post(body, headers = { 'content-type': 'application/json' }) {
  return new Request('https://urochithi.test/api/thing', {
    method: 'POST',
    headers,
    body
  });
}

test('readJson only accepts a JSON content type', async () => {
  await assert.rejects(
    () => readJson(post('{"a":1}', { 'content-type': 'text/plain' })),
    (error) => error.status === 415
  );
});

test('readJson rejects invalid and oversized bodies', async () => {
  await assert.rejects(
    () => readJson(post('{not json')),
    (error) => error.status === 400
  );

  await assert.rejects(
    () => readJson(post('{"a":"' + 'x'.repeat(100) + '"}'), { maxBytes: 20 }),
    (error) => error.status === 413
  );
});

test('readJson returns an object and rejects arrays', async () => {
  assert.deepEqual(await readJson(post('{"username":"samin"}')), { username: 'samin' });

  await assert.rejects(
    () => readJson(post('[1,2,3]')),
    (error) => error.status === 400
  );
});

test('same-origin requests pass and cross-origin requests are blocked', () => {
  assert.doesNotThrow(() =>
    assertSameOrigin(
      new Request('https://urochithi.test/api/messages', {
        headers: { origin: 'https://urochithi.test' }
      })
    )
  );

  assert.throws(
    () =>
      assertSameOrigin(
        new Request('https://urochithi.test/api/messages', {
          headers: { origin: 'https://evil.test' }
        })
      ),
    (error) => error.status === 403
  );

  // No Origin header (curl, smoke tests, server-to-server) is allowed.
  assert.doesNotThrow(() =>
    assertSameOrigin(new Request('https://urochithi.test/api/messages'))
  );
});

test('handle turns HttpError into a clean JSON response', async () => {
  const wrapped = handle(async () => {
    throw new HttpError(418, 'teapot', 'Short and stout.', { field: 'bad' }, { 'x-test': '1' });
  });

  const response = await wrapped(new Request('https://urochithi.test/api/thing'), {});
  assert.equal(response.status, 418);
  assert.equal(response.headers.get('x-test'), '1');
  assert.deepEqual(await response.json(), {
    error: { code: 'teapot', message: 'Short and stout.', fields: { field: 'bad' } }
  });
});

test('ipHash is deterministic and salted', () => {
  const first = ipHash('203.0.113.9');
  assert.equal(first, ipHash('203.0.113.9'));
  assert.equal(first.length, 32);
  assert.notEqual(first, ipHash('203.0.113.10'));
  assert.notEqual(first, '203.0.113.9');
});
