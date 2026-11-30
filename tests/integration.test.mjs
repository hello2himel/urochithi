// ============================================================
// Integration: real handlers against an in-process Postgres
// ============================================================
// This exercises the actual SQL, sessions, ownership checks, rate limits,
// pagination, and CSV import — the parts unit tests cannot reach.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

process.env.DATABASE_URL = 'postgresql://test:test@localhost/test';
process.env.IP_HASH_SECRET = 'test-secret-that-is-long-enough';
process.env.SITE_URL = 'https://urochithi.test';
delete process.env.RECAPTCHA_SECRET_KEY;
delete process.env.RECAPTCHA_SITE_KEY;

const { db, sql } = await (await import('./support/pglite.mjs')).createTestDb();
const { setDbClient } = await import('../netlify/lib/db.mjs');
setDbClient(sql);

await db.exec(await readFile(new URL('../db/migrations/001_init.sql', import.meta.url), 'utf8'));

const auth = (await import('../netlify/functions/api-auth.mjs')).default;
const messages = (await import('../netlify/functions/api-messages.mjs')).default;
const stats = (await import('../netlify/functions/api-stats.mjs')).default;
const importer = (await import('../netlify/functions/api-import.mjs')).default;
const usernames = (await import('../netlify/functions/api-username.mjs')).default;
const account = (await import('../netlify/functions/api-account.mjs')).default;

const origin = 'https://urochithi.test';
const suffix = Date.now().toString(36).slice(-5);
const alice = `alice${suffix}`;
const bob = `bob${suffix}`;
const password = 'a-long-test-password';

function request(path, { method = 'GET', body, cookie, ip = '203.0.113.10' } = {}) {
  const headers = { 'x-nf-client-connection-ip': ip };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return new Request(`${origin}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

const context = (ip) => ({ ip });

async function call(handler, path, options = {}) {
  const response = await handler(request(path, options), context(options.ip || '203.0.113.10'));
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  return { response, data };
}

function cookieFrom(response) {
  const header = response.headers.get('set-cookie') || '';
  return header.split(';')[0];
}

test('signup, login, isolation, import, and deletion', async () => {
  // --- signup -------------------------------------------------------
  const aliceSignup = await call(auth, '/api/auth/signup', {
    method: 'POST',
    body: { username: alice, email: `${alice}@example.com`, password },
    ip: '203.0.113.10'
  });
  assert.equal(aliceSignup.response.status, 201, JSON.stringify(aliceSignup.data));
  assert.equal(aliceSignup.data.user.username, alice);
  assert.equal(aliceSignup.data.user.email, `${alice}@example.com`);
  assert.ok(!('password_hash' in aliceSignup.data.user));
  const aliceCookie = cookieFrom(aliceSignup.response);
  assert.match(aliceCookie, /^__Host-uc_session=|^uc_session=/);

  const bobSignup = await call(auth, '/api/auth/signup', {
    method: 'POST',
    body: { username: bob, email: `${bob}@example.com`, password },
    ip: '203.0.113.11'
  });
  assert.equal(bobSignup.response.status, 201, JSON.stringify(bobSignup.data));
  const bobCookie = cookieFrom(bobSignup.response);

  // Duplicate username must conflict.
  const duplicate = await call(auth, '/api/auth/signup', {
    method: 'POST',
    body: { username: alice, email: `other-${alice}@example.com`, password },
    ip: '203.0.113.12'
  });
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.data.error.fields.username !== undefined, true);

  // --- session ------------------------------------------------------
  const me = await call(auth, '/api/auth/me', { cookie: aliceCookie });
  assert.equal(me.response.status, 200);
  assert.equal(me.data.user.username, alice);

  // Bad password.
  const badLogin = await call(auth, '/api/auth/login', {
    method: 'POST',
    body: { identifier: alice, password: 'definitely-wrong-password' },
    ip: '203.0.113.20'
  });
  assert.equal(badLogin.response.status, 401);
  assert.equal(badLogin.data.error.code, 'invalid_credentials');

  // Good login by email.
  const login = await call(auth, '/api/auth/login', {
    method: 'POST',
    body: { identifier: `${alice}@example.com`, password },
    ip: '203.0.113.21'
  });
  assert.equal(login.response.status, 200);
  const aliceCookie2 = cookieFrom(login.response);

  // --- send ---------------------------------------------------------
  const sent = await call(messages, '/api/messages', {
    method: 'POST',
    body: {
      recipient: bob,
      body: 'hello bob, this is anonymous',
      sessionId: 'sess-abc-123'
    },
    ip: '203.0.113.30'
  });
  assert.equal(sent.response.status, 201, JSON.stringify(sent.data));

  // Honeypot looks successful but stores nothing.
  const honeypot = await call(messages, '/api/messages', {
    method: 'POST',
    body: {
      recipient: bob,
      body: 'spam',
      sessionId: 'sess-bot',
      website: 'http://spam.example'
    },
    ip: '203.0.113.31'
  });
  assert.equal(honeypot.response.status, 201);

  const bobInbox = await call(messages, '/api/messages?limit=10', { cookie: bobCookie });
  assert.equal(bobInbox.response.status, 200);
  assert.equal(bobInbox.data.messages.length, 1);
  assert.equal(bobInbox.data.messages[0].body, 'hello bob, this is anonymous');
  assert.equal(bobInbox.data.messages[0].sessionId, 'sess-abc-123');

  // Alice must not see or touch Bob's letter.
  const aliceInbox = await call(messages, '/api/messages?limit=10', { cookie: aliceCookie });
  assert.equal(aliceInbox.data.messages.length, 0);

  const foreignPatch = await call(messages, `/api/messages/${bobInbox.data.messages[0].id}`, {
    method: 'PATCH',
    body: { read: true },
    cookie: aliceCookie
  });
  assert.equal(foreignPatch.response.status, 404);

  const foreignDelete = await call(messages, `/api/messages/${bobInbox.data.messages[0].id}`, {
    method: 'DELETE',
    cookie: aliceCookie
  });
  assert.equal(foreignDelete.response.status, 404);

  // Owner can mark it read.
  const patch = await call(messages, `/api/messages/${bobInbox.data.messages[0].id}`, {
    method: 'PATCH',
    body: { read: true },
    cookie: bobCookie
  });
  assert.equal(patch.response.status, 200);
  assert.ok(patch.data.message.readAt);

  // Archive hides it from "all" and shows it under "archived".
  const archive = await call(messages, `/api/messages/${bobInbox.data.messages[0].id}`, {
    method: 'PATCH',
    body: { archived: true },
    cookie: bobCookie
  });
  assert.equal(archive.response.status, 200);
  assert.equal(archive.data.message.isArchived, true);

  const visible = await call(messages, '/api/messages?filter=all', { cookie: bobCookie });
  assert.equal(visible.data.messages.length, 0);

  const archived = await call(messages, '/api/messages?filter=archived', { cookie: bobCookie });
  assert.equal(archived.data.messages.length, 1);

  // --- import -------------------------------------------------------
  const importBody = {
    rows: [
      { timestamp: '2024-01-01T10:00:00.000Z', message: 'old one', sessionId: 'legacy-1' },
      { timestamp: '2024-01-02T10:00:00.000Z', message: 'old two', sessionId: 'legacy-2' },
      { timestamp: '2024-01-03T10:00:00.000Z', message: 'old three', sessionId: null }
    ]
  };

  const firstImport = await call(importer, '/api/import', {
    method: 'POST',
    body: importBody,
    cookie: aliceCookie
  });
  assert.equal(firstImport.response.status, 200, JSON.stringify(firstImport.data));
  assert.equal(firstImport.data.imported, 3);

  const secondImport = await call(importer, '/api/import', {
    method: 'POST',
    body: importBody,
    cookie: aliceCookie
  });
  assert.equal(secondImport.response.status, 200);
  assert.equal(secondImport.data.imported, 0);
  assert.equal(secondImport.data.duplicates, 3);

  // CSV form works too.
  const csvImport = await call(importer, '/api/import', {
    method: 'POST',
    body: { csv: 'Timestamp,Message,Session ID\n2024-02-01T10:00:00.000Z,"quoted, comma",csv-1\n' },
    cookie: aliceCookie2
  });
  assert.equal(csvImport.response.status, 200, JSON.stringify(csvImport.data));
  assert.equal(csvImport.data.imported, 1);

  // --- stats --------------------------------------------------------
  const aliceStats = await call(stats, '/api/stats?tz=Asia/Dhaka', { cookie: aliceCookie });
  assert.equal(aliceStats.response.status, 200);
  assert.equal(aliceStats.data.total, 4);
  assert.equal(aliceStats.data.unread, 4);

  // --- username availability ---------------------------------------
  const taken = await call(usernames, `/api/username?u=${bob}`, { ip: '203.0.113.40' });
  assert.equal(taken.data.available, false);

  const free = await call(usernames, `/api/username?u=freename${suffix}`, { ip: '203.0.113.41' });
  assert.equal(free.data.available, true);

  // --- pagination ---------------------------------------------------
  const page1 = await call(messages, '/api/messages?limit=2', { cookie: aliceCookie });
  assert.equal(page1.data.messages.length, 2);
  assert.ok(page1.data.nextCursor);

  const page2 = await call(
    messages,
    `/api/messages?limit=2&cursor=${encodeURIComponent(page1.data.nextCursor)}`,
    { cookie: aliceCookie }
  );
  assert.equal(page2.data.messages.length, 2);
  const ids = new Set([...page1.data.messages, ...page2.data.messages].map((m) => m.id));
  assert.equal(ids.size, 4);

  // --- account ------------------------------------------------------
  const profile = await call(account, '/api/account', {
    method: 'PATCH',
    body: { displayName: 'Alice A.', bio: 'Letters welcome.', acceptingMessages: false },
    cookie: aliceCookie
  });
  assert.equal(profile.response.status, 200);
  assert.equal(profile.data.user.displayName, 'Alice A.');
  assert.equal(profile.data.user.acceptingMessages, false);

  const closedSend = await call(messages, '/api/messages', {
    method: 'POST',
    body: { recipient: alice, body: 'are you open?', sessionId: 'sess-closed' },
    ip: '203.0.113.50'
  });
  assert.equal(closedSend.response.status, 403);
  assert.equal(closedSend.data.error.code, 'letterbox_closed');

  // --- logout -------------------------------------------------------
  const logout = await call(auth, '/api/auth/logout', { method: 'POST', cookie: aliceCookie });
  assert.equal(logout.response.status, 204);

  const afterLogout = await call(auth, '/api/auth/me', { cookie: aliceCookie });
  assert.equal(afterLogout.response.status, 401);

  // --- delete -------------------------------------------------------
  const deletion = await call(account, '/api/account', {
    method: 'DELETE',
    body: { password },
    cookie: bobCookie
  });
  assert.equal(deletion.response.status, 204);

  const bobAfter = await call(auth, '/api/auth/me', { cookie: bobCookie });
  assert.equal(bobAfter.response.status, 401);

  const bobRow = await sql`select 1 from users where username = ${bob}`;
  assert.equal(bobRow.length, 0);

  const messagesLeft = await sql`select count(*)::int as count from messages m
    join users u on u.id = m.recipient_id where u.username = ${bob}`;
  assert.equal(messagesLeft[0].count, 0);
});

test('password and username changes stay consistent', async () => {
  const carol = `carol${suffix}`;
  const carolNew = `carol2${suffix}`;
  const oldPassword = 'carol-old-password';
  const newPassword = 'carol-new-password';

  const signup = await call(auth, '/api/auth/signup', {
    method: 'POST',
    body: { username: carol, email: `${carol}@example.com`, password: oldPassword },
    ip: '203.0.113.70'
  });
  assert.equal(signup.response.status, 201, JSON.stringify(signup.data));
  const cookie = cookieFrom(signup.response);

  const changed = await call(account, '/api/account/password', {
    method: 'POST',
    body: { currentPassword: oldPassword, newPassword },
    cookie,
    ip: '203.0.113.70'
  });
  assert.equal(changed.response.status, 204, JSON.stringify(changed.data));

  const staleLogin = await call(auth, '/api/auth/login', {
    method: 'POST',
    body: { identifier: carol, password: oldPassword },
    ip: '203.0.113.71'
  });
  assert.equal(staleLogin.response.status, 401);

  const freshLogin = await call(auth, '/api/auth/login', {
    method: 'POST',
    body: { identifier: carol, password: newPassword },
    ip: '203.0.113.72'
  });
  assert.equal(freshLogin.response.status, 200);

  const renamed = await call(account, '/api/account/username', {
    method: 'POST',
    body: { username: carolNew, password: newPassword },
    cookie,
    ip: '203.0.113.70'
  });
  assert.equal(renamed.response.status, 200, JSON.stringify(renamed.data));
  assert.equal(renamed.data.user.username, carolNew);

  const oldLink = await call(usernames, `/api/u/${carol}`);
  assert.equal(oldLink.response.status, 404);

  const newLink = await call(usernames, `/api/u/${carolNew}`);
  assert.equal(newLink.response.status, 200);
  assert.equal(newLink.data.username, carolNew);
});

test('repeated failed logins are rate limited', async () => {
  const ip = '203.0.113.99';
  const identifier = `ghost-${suffix}@example.com`;

  for (let attempt = 1; attempt <= 10; attempt += 1) {
    const result = await call(auth, '/api/auth/login', {
      method: 'POST',
      body: { identifier, password: 'definitely-wrong-password' },
      ip
    });
    assert.equal(result.response.status, 401, `attempt ${attempt}`);
  }

  const blocked = await call(auth, '/api/auth/login', {
    method: 'POST',
    body: { identifier, password: 'definitely-wrong-password' },
    ip
  });
  assert.equal(blocked.response.status, 429);
  assert.equal(blocked.data.error.code, 'rate_limited');
  assert.ok(Number(blocked.response.headers.get('retry-after')) > 0);
});

test('health reports a migrated schema', async () => {
  const health = (await import('../netlify/functions/api-health.mjs')).default;
  const response = await health(new Request(`${origin}/api/health`), {});
  const body = await response.json();

  assert.equal(response.status, 200, JSON.stringify(body));
  assert.equal(body.ok, true);
  assert.equal(body.schema, true);
  assert.deepEqual(body.missingTables, []);
  assert.deepEqual(body.missingColumns, []);
});

test('letter page rendering reads the profile from Postgres', async () => {
  const letter = (await import('../netlify/functions/letter.mjs')).default;

  const response = await letter(
    new Request(`${origin}/${alice}`, { headers: { 'x-nf-client-connection-ip': '203.0.113.60' } }),
    context('203.0.113.60')
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, new RegExp(`@${alice}`));
  assert.match(html, /Alice A\./);
  assert.match(html, /resting/); // acceptingMessages was turned off above

  // Netlify rewrites /:username to /l/:username and supplies context.params.
  const rewritten = await letter(
    new Request(`${origin}/l/${alice}`, { headers: { 'x-nf-client-connection-ip': '203.0.113.62' } }),
    { ...context('203.0.113.62'), params: { username: alice } }
  );
  assert.equal(rewritten.status, 200);
  assert.match(await rewritten.text(), new RegExp(`@${alice}`));
});

test('unknown username returns a 404 page', async () => {
  const letter = (await import('../netlify/functions/letter.mjs')).default;
  const response = await letter(
    new Request(`${origin}/nobody${suffix}`, { headers: { 'x-nf-client-connection-ip': '203.0.113.61' } }),
    context('203.0.113.61')
  );
  const html = await response.text();

  assert.equal(response.status, 404);
  assert.match(html, /No letterbox here/);
});
