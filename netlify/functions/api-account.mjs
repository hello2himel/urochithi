// ============================================================
// /api/account            PATCH profile, DELETE account
// /api/account/username   POST change link
// /api/account/password   POST change password
// ============================================================

import { sql } from '../lib/db.mjs';
import {
  HttpError,
  handle,
  json,
  methodNotAllowed,
  noContent,
  readJson
} from '../lib/http.mjs';
import {
  clearCookie,
  publicUser,
  requireUser,
  revokeOtherSessions
} from '../lib/auth.mjs';
import { hashPassword, verifyPassword } from '../lib/passwords.mjs';
import {
  normalizeAvatar,
  normalizeBio,
  normalizeDisplayName,
  normalizeUsername,
  validatePassword
} from '../lib/validate.mjs';
import { enforce } from '../lib/ratelimit.mjs';

export const config = {
  path: ['/api/account', '/api/account/username', '/api/account/password']
};

const USERNAME_COOLDOWN_DAYS = 30;

function translateUnique(error) {
  const text = `${error?.constraint || ''} ${error?.message || ''}`;
  if (text.includes('users_username_uidx')) {
    return new HttpError(409, 'username_taken', 'That username is already taken.', {
      username: 'Someone already has this link.'
    });
  }
  return error;
}

async function passwordHashFor(userId) {
  const rows = await sql()`select password_hash from users where id = ${userId} limit 1`;
  if (!rows[0]) throw new HttpError(401, 'unauthorized', 'Please log in again.');
  return rows[0].password_hash;
}

async function updateProfile(req) {
  const { user } = await requireUser(req);
  const body = await readJson(req, { maxBytes: 8_000 });
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

  if (!['displayName', 'bio', 'avatarEmoji', 'acceptingMessages'].some(has)) {
    throw new HttpError(400, 'nothing_to_update', 'Nothing to update.');
  }

  const displayName = has('displayName')
    ? normalizeDisplayName(body.displayName)
    : user.displayName;
  const bio = has('bio') ? normalizeBio(body.bio) : user.bio;
  const avatarEmoji = has('avatarEmoji') ? normalizeAvatar(body.avatarEmoji) : user.avatarEmoji;

  let acceptingMessages = user.acceptingMessages;
  if (has('acceptingMessages')) {
    if (typeof body.acceptingMessages !== 'boolean') {
      throw new HttpError(400, 'invalid_accepting', '`acceptingMessages` must be true or false.');
    }
    acceptingMessages = body.acceptingMessages;
  }

  const rows = await sql()`
    update users set
      display_name = ${displayName},
      bio = ${bio},
      avatar_emoji = ${avatarEmoji},
      accepting_messages = ${acceptingMessages}
    where id = ${user.id}
    returning id, username, email, display_name, bio, avatar_emoji,
              accepting_messages, created_at
  `;

  return json({ user: publicUser(rows[0]) });
}

async function changeUsername(req) {
  const { user } = await requireUser(req);
  const body = await readJson(req, { maxBytes: 4_000 });

  await enforce(`account:username:${user.id}`, 5, 60 * 60);

  const username = normalizeUsername(body.username);
  if (username === user.username) {
    throw new HttpError(400, 'same_username', 'That is already your username.');
  }

  const hash = await passwordHashFor(user.id);
  const ok = await verifyPassword(String(body.password ?? ''), hash);
  if (!ok) {
    throw new HttpError(401, 'invalid_password', 'That password is not correct.');
  }

  const rows = await sql()`
    select username_changed_at from users where id = ${user.id} limit 1
  `;
  const changedAt = rows[0]?.username_changed_at;
  if (changedAt) {
    const elapsed = Date.now() - new Date(changedAt).getTime();
    const cooldown = USERNAME_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
    if (elapsed < cooldown) {
      const next = new Date(new Date(changedAt).getTime() + cooldown);
      throw new HttpError(
        400,
        'username_cooldown',
        `You can change your username again on ${next.toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric'
        })}.`
      );
    }
  }

  const recent = await sql()`
    select 1 from username_history
    where username = ${username}
      and released_at > now() - ${`${USERNAME_COOLDOWN_DAYS} days`}::interval
    limit 1
  `;
  if (recent.length) {
    throw new HttpError(409, 'username_recently_used', 'That username was used recently.', {
      username: 'Recently used — pick another.'
    });
  }

  let updated;
  try {
    const result = await sql()`
      update users set
        username = ${username},
        username_changed_at = now()
      where id = ${user.id}
      returning id, username, email, display_name, bio, avatar_emoji,
                accepting_messages, created_at
    `;
    updated = result[0];
  } catch (error) {
    throw translateUnique(error);
  }

  await sql()`
    insert into username_history (username, user_id)
    values (${user.username}, ${user.id})
    on conflict (username) do update set
      released_at = now(),
      user_id = excluded.user_id
  `;

  return json({ user: publicUser(updated) });
}

async function changePassword(req) {
  const { user, sessionId } = await requireUser(req);
  const body = await readJson(req, { maxBytes: 4_000 });

  await enforce(`account:password:${user.id}`, 10, 60 * 60);

  const hash = await passwordHashFor(user.id);
  const ok = await verifyPassword(String(body.currentPassword ?? ''), hash);
  if (!ok) {
    throw new HttpError(401, 'invalid_password', 'Your current password is not correct.');
  }

  const next = validatePassword(body.newPassword, {
    username: user.username,
    email: user.email
  });

  const nextHash = await hashPassword(next);
  await sql()`update users set password_hash = ${nextHash} where id = ${user.id}`;
  await revokeOtherSessions(user.id, sessionId);

  return noContent();
}

async function deleteAccount(req) {
  const { user } = await requireUser(req);
  const body = await readJson(req, { maxBytes: 4_000 });

  await enforce(`account:delete:${user.id}`, 5, 60 * 60);

  const hash = await passwordHashFor(user.id);
  const ok = await verifyPassword(String(body.password ?? ''), hash);
  if (!ok) {
    throw new HttpError(401, 'invalid_password', 'That password is not correct.');
  }

  await sql()`
    insert into username_history (username, user_id)
    values (${user.username}, ${user.id})
    on conflict (username) do update set
      released_at = now(),
      user_id = excluded.user_id
  `;

  await sql()`delete from users where id = ${user.id}`;

  return noContent({ 'set-cookie': clearCookie(req) });
}

export default handle(async (req) => {
  const path = new URL(req.url).pathname;

  if (path === '/api/account') {
    if (req.method === 'PATCH') return updateProfile(req);
    if (req.method === 'DELETE') return deleteAccount(req);
    return methodNotAllowed(['PATCH', 'DELETE']);
  }

  if (path === '/api/account/username') {
    if (req.method !== 'POST') return methodNotAllowed(['POST']);
    return changeUsername(req);
  }

  if (path === '/api/account/password') {
    if (req.method !== 'POST') return methodNotAllowed(['POST']);
    return changePassword(req);
  }

  throw new HttpError(404, 'not_found', 'Not found.');
});
