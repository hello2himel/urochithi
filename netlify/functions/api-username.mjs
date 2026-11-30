// ============================================================
// /api/username  — availability check for signup
// /api/u/:username — public profile
// ============================================================

import { sql } from '../lib/db.mjs';
import {
  HttpError,
  clientIp,
  handle,
  ipHash,
  json,
  methodNotAllowed
} from '../lib/http.mjs';
import { enforce } from '../lib/ratelimit.mjs';
import { isValidUsername, normalizeUsername } from '../lib/validate.mjs';

export const config = {
  path: ['/api/username', '/api/u/:username']
};

async function availability(req, context) {
  const ip = clientIp(req, context);
  await enforce(`uname:${ipHash(ip)}`, 120, 60 * 60);

  const raw = new URL(req.url).searchParams.get('u') || '';

  let username;
  try {
    username = normalizeUsername(raw);
  } catch (error) {
    if (error instanceof HttpError) {
      return json({
        available: false,
        reason: error.code === 'username_reserved' ? 'reserved' : 'invalid'
      });
    }
    throw error;
  }

  const [taken, archived] = await Promise.all([
    sql()`select 1 from users where username = ${username} limit 1`,
    sql()`select 1 from username_history
         where username = ${username}
           and released_at > now() - interval '30 days'
         limit 1`
  ]);

  if (taken.length) return json({ available: false, reason: 'taken' });
  if (archived.length) return json({ available: false, reason: 'recently_used' });

  return json({ available: true });
}

async function profile(username) {
  if (!isValidUsername(username)) {
    throw new HttpError(404, 'not_found', 'No letterbox at this address.');
  }

  const rows = await sql()`
    select username, display_name, bio, avatar_emoji, accepting_messages
    from users
    where username = ${username} and is_active = true
    limit 1
  `;

  const user = rows[0];
  if (!user) {
    throw new HttpError(404, 'not_found', 'No letterbox at this address.');
  }

  return json(
    {
      username: user.username,
      displayName: user.display_name ?? null,
      bio: user.bio ?? null,
      avatarEmoji: user.avatar_emoji ?? '✉️',
      acceptingMessages: Boolean(user.accepting_messages)
    },
    200,
    { 'cache-control': 'public, max-age=30, s-maxage=30' }
  );
}

export default handle(async (req, context) => {
  if (req.method !== 'GET') return methodNotAllowed(['GET']);

  const url = new URL(req.url);

  if (url.pathname === '/api/username') {
    return availability(req, context);
  }

  const paramUser = context?.params?.username;
  if (paramUser !== undefined || url.pathname.startsWith('/api/u/')) {
    let username = paramUser;
    if (username === undefined) {
      try {
        username = decodeURIComponent(url.pathname.slice('/api/u/'.length));
      } catch {
        throw new HttpError(404, 'not_found', 'No letterbox at this address.');
      }
    }
    return profile(String(username).toLowerCase());
  }

  throw new HttpError(404, 'not_found', 'Not found.');
});
