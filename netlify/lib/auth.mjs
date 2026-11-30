// ============================================================
// Sessions and cookies
// ============================================================

import { createHash, randomBytes } from 'node:crypto';
import { sql } from './db.mjs';
import { HttpError, clientIp, ipHash } from './http.mjs';

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // absolute: 30 days
export const IDLE_TTL_SECONDS = 14 * 24 * 60 * 60; // idle: 14 days

const SECURE_COOKIE = '__Host-uc_session';
const DEV_COOKIE = 'uc_session';

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

function isSecure(req) {
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return true;
  }
}

export function cookieName(req) {
  return isSecure(req) ? SECURE_COOKIE : DEV_COOKIE;
}

export function sessionCookie(req, token) {
  const parts = [
    `${cookieName(req)}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
    'Priority=High'
  ];
  if (isSecure(req)) parts.push('Secure');
  return parts.join('; ');
}

export function clearCookie(req) {
  const parts = [
    `${cookieName(req)}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ];
  if (isSecure(req)) parts.push('Secure');
  return parts.join('; ');
}

function readToken(req) {
  const cookies = parseCookies(req.headers.get('cookie'));
  return (
    cookies[SECURE_COOKIE] ||
    cookies[DEV_COOKIE] ||
    cookies[SECURE_COOKIE.replace('__Host-', '')] ||
    null
  );
}

export function toIso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Shape a user row for the client. Never includes the password hash. */
export function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name ?? null,
    bio: row.bio ?? null,
    avatarEmoji: row.avatar_emoji ?? '✉️',
    acceptingMessages: Boolean(row.accepting_messages),
    createdAt: toIso(row.created_at)
  };
}

/** Create a session and return the raw cookie token (only the hash is stored). */
export async function createSession(userId, req, context) {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  const ua = (req.headers.get('user-agent') || '').slice(0, 300);
  const hashedIp = ipHash(clientIp(req, context));

  await sql()`
    insert into sessions (user_id, token_hash, expires_at, ip_hash, user_agent)
    values (
      ${userId},
      ${tokenHash},
      now() + ${`${SESSION_TTL_SECONDS} seconds`}::interval,
      ${hashedIp},
      ${ua}
    )
  `;

  return token;
}

/**
 * Resolve the current session, or null. Touches last_seen_at at most hourly.
 */
export async function getSession(req) {
  const token = readToken(req);
  if (!token) return null;

  const rows = await sql()`
    select
      s.id as session_id,
      s.expires_at,
      s.last_seen_at,
      u.id,
      u.username,
      u.email,
      u.display_name,
      u.bio,
      u.avatar_emoji,
      u.accepting_messages,
      u.created_at
    from sessions s
    join users u on u.id = s.user_id
    where s.token_hash = ${hashToken(token)}
      and s.expires_at > now()
      and u.is_active = true
    limit 1
  `;

  const row = rows[0];
  if (!row) return null;

  const lastSeen = new Date(row.last_seen_at).getTime();
  if (Number.isFinite(lastSeen) && Date.now() - lastSeen > IDLE_TTL_SECONDS * 1000) {
    await sql()`delete from sessions where id = ${row.session_id}`;
    return null;
  }

  await sql()`
    update sessions
    set last_seen_at = now()
    where id = ${row.session_id}
      and last_seen_at < now() - interval '1 hour'
  `;

  return { user: publicUser(row), sessionId: row.session_id, token };
}

export async function requireUser(req) {
  const session = await getSession(req);
  if (!session) {
    throw new HttpError(401, 'unauthorized', 'Please log in to continue.');
  }
  return session;
}

export async function destroySession(req) {
  const token = readToken(req);
  if (token) {
    await sql()`delete from sessions where token_hash = ${hashToken(token)}`;
  }
}

export async function revokeOtherSessions(userId, currentSessionId) {
  await sql()`
    delete from sessions
    where user_id = ${userId} and id <> ${currentSessionId}
  `;
}

export async function revokeAllSessions(userId) {
  await sql()`delete from sessions where user_id = ${userId}`;
}
