#!/usr/bin/env node
// End-to-end smoke test against a running site.
//
//   node scripts/smoke.mjs --url http://localhost:8888
//
// Creates a throwaway account, sends one letter, reads it, deletes the account.

const argv = process.argv.slice(2);
const arg = (name) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};

const base = (arg('url') || 'http://localhost:8888').replace(/\/+$/, '');
const stamp = Date.now().toString(36);
const username = `smoke${stamp}`.slice(0, 30).toLowerCase();
const email = `smoke+${stamp}@example.com`;
const password = `Smoke-${stamp}-${Math.random().toString(36).slice(2, 8)}`;

let cookie = '';
let created = false;

function check(condition, label, extra = '') {
  if (!condition) throw new Error(`${label}${extra ? ` — ${extra}` : ''}`);
  console.log(`ok   ${label}`);
}

function rememberCookie(response) {
  const values =
    typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);
  if (values[0]) cookie = values[0].split(';')[0];
}

async function call(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;

  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual'
  });
  rememberCookie(response);

  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  return { response, data };
}

try {
  console.log(`Smoke test against ${base}\n`);

  const health = await call('/api/health');
  check(
    health.response.ok,
    'health endpoint',
    `status ${health.response.status} ${JSON.stringify(health.data)}`
  );

  const home = await call('/');
  check(home.response.status === 200, 'landing page');

  const missing = await call(`/nobody-${stamp}`);
  check(missing.response.status === 404, 'unknown link returns 404');

  const signup = await call('/api/auth/signup', {
    method: 'POST',
    body: { username, email, password }
  });
  if (signup.response.status === 403) {
    throw new Error(
      'Signup was rejected. If reCAPTCHA is configured, run the smoke test against a preview without RECAPTCHA_* env vars.'
    );
  }
  check(signup.response.status === 201, 'signup', `status ${signup.response.status}`);
  created = true;
  check(Boolean(cookie), 'session cookie set');

  const me = await call('/api/auth/me');
  check(me.response.ok && me.data.user?.username === username, 'session resolves');

  const letter = `Smoke letter ${stamp}`;
  const send = await call('/api/messages', {
    method: 'POST',
    body: { recipient: username, body: letter, sessionId: `smoke-${stamp}` }
  });
  check(send.response.status === 201, 'send letter', `status ${send.response.status}`);

  const page = await call(`/${username}`);
  check(page.response.status === 200, 'letter page renders');
  check(String(page.data).includes(username), 'letter page names the recipient');

  const inbox = await call('/api/messages?limit=10');
  check(inbox.response.ok && inbox.data.messages?.length >= 1, 'letter appears in inbox');
  check(
    inbox.data.messages.some((message) => message.body === letter),
    'inbox contains the sent letter'
  );

  const stats = await call('/api/stats');
  check(stats.response.ok && Number(stats.data.total) >= 1, 'stats count the letter');

  const other = await call(`/api/messages/00000000-0000-0000-0000-000000000000`, {
    method: 'DELETE'
  });
  check(other.response.status === 404, 'cannot touch a foreign/nonexistent letter');

  const remove = await call('/api/account', { method: 'DELETE', body: { password } });
  check(remove.response.status === 204, 'delete account', `status ${remove.response.status}`);
  created = false;

  const after = await call('/api/auth/me');
  check(after.response.status === 401, 'session is gone after delete');

  console.log('\nSmoke test passed.');
} catch (error) {
  console.error(`\nSmoke test failed: ${error.message}`);

  if (created) {
    try {
      await call('/api/account', { method: 'DELETE', body: { password } });
      console.error(`Cleaned up throwaway account @${username}.`);
    } catch {
      console.error(`Could not clean up @${username}; delete it from the database.`);
    }
  }

  process.exitCode = 1;
}
