import test from 'node:test';
import assert from 'node:assert/strict';

import { decodeCursor, encodeCursor } from '../netlify/lib/cursor.mjs';

const ID = '11111111-1111-4111-8111-111111111111';

test('cursor round-trips', () => {
  const cursor = encodeCursor({ created_at: '2024-01-02T03:04:05.000Z', id: ID });
  assert.deepEqual(decodeCursor(cursor), {
    createdAt: '2024-01-02T03:04:05.000Z',
    id: ID
  });
});

test('malformed cursors are rejected', () => {
  assert.equal(decodeCursor('not-a-cursor'), null);
  assert.equal(decodeCursor(''), null);
  assert.equal(decodeCursor(null), null);
  assert.equal(
    decodeCursor(Buffer.from('2024-01-02T03:04:05.000Z|not-a-uuid').toString('base64url')),
    null
  );
  assert.equal(
    decodeCursor(Buffer.from('not-a-date|' + ID).toString('base64url')),
    null
  );
});
