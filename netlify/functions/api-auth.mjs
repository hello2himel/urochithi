// ============================================================
// /api/auth/signup | login | logout | me
// ============================================================

import { createHash, randomUUID } from 'node:crypto';
import { sql } from '../lib/db.mjs';
import {
  HttpError,
  clientIp,
  handle,
  ipHash,
  json,
  methodNotAllowed,
  noContent,
  readJson
} from '../lib/http.mjs';
import {
  createSession,
  destroySession,
  publicUser,
  requireUser,
  clearCookie,
  sessionCookie
} from '../lib/auth.mjs';
import { hashPassword, verifyPassword, needsRehash, DUMMY_HASH } from '../lib/passwords.mjs';
import {
  charLength,
  normalizeEmail,
  normalizeUsername,
  validatePassword
} from '../lib/validate.mjs';
import { enforce, resetBucket } from '../lib/ratelimit.mjs';
import { verifyRecaptcha } from '../lib/recaptcha.mjs';

export const config = {
  path: ['/api/auth/signup', '/api/auth/login', '/api/auth/logout', '/api/auth/me']
};

function translateUnique(error) {
  const text = `${error?.constraint || ''} ${error?.message || ''}`;
  if (text.includes('users_username_uidx')) {
    return new HttpError(409, 'username_taken', 'That username is already taken.', {
      username: 'Someone already has this link.'
    });
  }
  if (text.includes('users_email_uidx')) {
    return new HttpError(409, 'email_taken', 'An account with that email already exists.', {
      email: 'Try logging in instead.'
    });
  }
  return error;
}

async function signup(req, context) {
  const ip = clientIp(req, context);
  const hashedIp = ipHash(ip);

  await enforce(`signup:${hashedIp}`, 5, 60 * 60);

  const body = await readJson(req, { maxBytes: 16_000 });
  const username = normalizeUsername(body.username);
  const email = normalizeEmail(body.email);
  const password = validatePassword(body.password, { username, email });

  const recaptcha = await verifyRecaptcha(body.recaptchaToken, 'signup', ip);
  if (!recaptcha.ok) {
    throw new HttpError(403, 'recaptcha_failed', recaptcha.error);
  }

  const recentlyReleased = await sql()`
    select 1 from username_history
    where username = ${username}
      and released_at > now() - interval '30 days'
    limit 1
  `;
  if (recentlyReleased.length) {
    throw new HttpError(
      409,
      'username_recently_used',
      'That username was used recently. Please choose another.',
      { username: 'Recently used — pick another.' }
    );
  }

  const passwordHash = await hashPassword(password);
  const userId = randomUUID();

  let user;
  try {
    const rows = await sql()`
      insert into users (id, username, email, password_hash)
      values (${userId}, ${username}, ${email}, ${passwordHash})
      returning id, username, email, display_name, bio, avatar_emoji,
                accepting_messages, created_at
    `;
    user = rows[0];
  } catch (error) {
    throw translateUnique(error);
  }

  await destroySession(req);
  const token = await createSession(userId, req, context);

  return json({ user: publicUser(user) }, 201, {
    'set-cookie': sessionCookie(req, token)
  });
}

async function login(req, context) {
  const body = await readJson(req, { maxBytes: 8_000 });
  const identifier = String(body.identifier ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  if (!identifier || identifier.length > 254 || !password || charLength(password) > 200) {
    throw new HttpError(400, 'invalid_login', 'Enter your email or username and password.');
  }

  const ip = clientIp(req, context);
  const hashedIp = ipHash(ip);
  const bucket = `login:${createHash('sha256')
    .update(`${identifier}|${hashedIp}`)
    .digest('hex')
    .slice(0, 32)}`;

  await enforce(bucket, 10, 15 * 60);

  const rows = await sql()`
    select id, username, email, password_hash, display_name, bio,
           avatar_emoji, accepting_messages, created_at, is_active
    from users
    where email = ${identifier} or username = ${identifier}
    order by case when username = ${identifier} then 0 else 1 end
    limit 1
  `;

  const user = rows[0];
  const storedHash = user?.password_hash || DUMMY_HASH;
  const passwordOk = await verifyPassword(password, storedHash);

  if (!user || !user.is_active || !passwordOk) {
    throw new HttpError(401, 'invalid_credentials', 'Invalid email/username or password.');
  }

  if (needsRehash(user.password_hash)) {
    const fresh = await hashPassword(password);
    await sql()`update users set password_hash = ${fresh} where id = ${user.id}`;
  }

  await resetBucket(bucket);

  // Rotate: do not keep a second session for the same browser.
  await destroySession(req);
  const token = await createSession(user.id, req, context);

  return json({ user: publicUser(user) }, 200, {
    'set-cookie': sessionCookie(req, token)
  });
}

async function logout(req) {
  await destroySession(req);
  return noContent({ 'set-cookie': clearCookie(req) });
}

async function me(req) {
  const { user } = await requireUser(req);
  return json({ user });
}

export default handle(async (req, context) => {
  const path = new URL(req.url).pathname;

  if (path === '/api/auth/signup') {
    if (req.method !== 'POST') return methodNotAllowed(['POST']);
    return signup(req, context);
  }

  if (path === '/api/auth/login') {
    if (req.method !== 'POST') return methodNotAllowed(['POST']);
    return login(req, context);
  }

  if (path === '/api/auth/logout') {
    if (req.method !== 'POST') return methodNotAllowed(['POST']);
    return logout(req);
  }

  if (path === '/api/auth/me') {
    if (req.method !== 'GET') return methodNotAllowed(['GET']);
    return me(req);
  }

  throw new HttpError(404, 'not_found', 'Not found.');
});
