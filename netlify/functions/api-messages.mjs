// ============================================================
// /api/messages        GET list (owner only), POST send (public)
// /api/messages/:id    PATCH read/archive, DELETE soft delete
// ============================================================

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
import { requireUser, toIso } from '../lib/auth.mjs';
import { encodeCursor, decodeCursor } from '../lib/cursor.mjs';
import { enforce } from '../lib/ratelimit.mjs';
import { verifyRecaptcha } from '../lib/recaptcha.mjs';
import {
  normalizeMessageBody,
  normalizeSessionId,
  normalizeUsername
} from '../lib/validate.mjs';

export const config = {
  path: ['/api/messages', '/api/messages/:id']
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function shape(row) {
  return {
    id: row.id,
    body: row.body,
    sessionId: row.sender_session_id || null,
    createdAt: toIso(row.created_at),
    readAt: toIso(row.read_at),
    isArchived: Boolean(row.is_archived)
  };
}

function parseId(url, context) {
  const fromParams = context?.params?.id;
  const raw = fromParams !== undefined ? fromParams : url.pathname.slice('/api/messages/'.length);
  if (!UUID_RE.test(raw)) {
    throw new HttpError(404, 'not_found', 'Letter not found.');
  }
  return raw;
}

async function list(req) {
  const { user } = await requireUser(req);
  const url = new URL(req.url);

  const requestedLimit = Number.parseInt(url.searchParams.get('limit') || '30', 10);
  const limit = Number.isFinite(requestedLimit)
    ? Math.min(100, Math.max(1, requestedLimit))
    : 30;

  const filterParam = url.searchParams.get('filter');
  const filter = ['all', 'unread', 'archived'].includes(filterParam)
    ? filterParam
    : 'all';
  const sort = url.searchParams.get('sort') === 'oldest' ? 'oldest' : 'newest';
  const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
  const cursorRaw = url.searchParams.get('cursor');

  let cursor = null;
  if (cursorRaw) {
    cursor = decodeCursor(cursorRaw);
    if (!cursor) {
      throw new HttpError(400, 'invalid_cursor', 'That page link is invalid. Refresh the dashboard.');
    }
  }

  const params = [user.id];
  const clauses = ['recipient_id = $1', 'deleted_at is null'];

  if (filter === 'unread') clauses.push('read_at is null');
  if (filter === 'archived') {
    clauses.push('is_archived = true');
  } else {
    clauses.push('is_archived = false');
  }

  if (q) {
    params.push(`%${q}%`);
    clauses.push(`body ilike $${params.length}`);
  }

  if (cursor) {
    const operator = sort === 'oldest' ? '>' : '<';
    params.push(cursor.createdAt, cursor.id);
    clauses.push(
      `(created_at, id) ${operator} ($${params.length - 1}::timestamptz, $${params.length}::uuid)`
    );
  }

  params.push(limit + 1);
  const direction = sort === 'oldest' ? 'asc' : 'desc';

  const text = `
    select id, body, sender_session_id, created_at, read_at, is_archived
    from messages
    where ${clauses.join(' and ')}
    order by created_at ${direction}, id ${direction}
    limit $${params.length}
  `;

  const rows = await sql().query(text, params);
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;

  return json({
    messages: items.map(shape),
    nextCursor: hasMore ? encodeCursor(items[items.length - 1]) : null
  });
}

async function send(req, context) {
  const body = await readJson(req, { maxBytes: 20_000 });

  // Honeypot: answer exactly like success, store nothing.
  if (body.website) {
    return json({ ok: true }, 201);
  }

  const ip = clientIp(req, context);
  const hashedIp = ipHash(ip);

  let recipient;
  try {
    recipient = normalizeUsername(body.recipient);
  } catch {
    throw new HttpError(404, 'no_letterbox', 'That letterbox does not exist.');
  }
  const sessionId = normalizeSessionId(body.sessionId);
  const message = normalizeMessageBody(body.body ?? body.message);

  await enforce(`send:ip:${hashedIp}`, 30, 60 * 60);
  await enforce(`send:sess:${sessionId}`, 12, 10 * 60);

  const recaptcha = await verifyRecaptcha(body.recaptchaToken, 'send', ip);
  if (!recaptcha.ok) {
    throw new HttpError(403, 'recaptcha_failed', recaptcha.error);
  }

  const rows = await sql()`
    select id, accepting_messages
    from users
    where username = ${recipient} and is_active = true
    limit 1
  `;

  const owner = rows[0];
  if (!owner) {
    throw new HttpError(404, 'no_letterbox', 'That letterbox does not exist.');
  }
  if (!owner.accepting_messages) {
    throw new HttpError(403, 'letterbox_closed', 'This letterbox is not accepting letters right now.');
  }

  const inserted = await sql()`
    insert into messages (recipient_id, body, sender_session_id)
    values (${owner.id}, ${message}, ${sessionId})
    returning id
  `;

  return json({ ok: true, id: inserted[0].id }, 201);
}

async function update(req, context) {
  const { user } = await requireUser(req);
  const url = new URL(req.url);
  const id = parseId(url, context);
  const body = await readJson(req, { maxBytes: 4_000 });

  const hasRead = Object.prototype.hasOwnProperty.call(body, 'read');
  const hasArchived = Object.prototype.hasOwnProperty.call(body, 'archived');
  if (!hasRead && !hasArchived) {
    throw new HttpError(400, 'nothing_to_update', 'Nothing to update.');
  }
  if (hasRead && typeof body.read !== 'boolean') {
    throw new HttpError(400, 'invalid_read', '`read` must be true or false.');
  }
  if (hasArchived && typeof body.archived !== 'boolean') {
    throw new HttpError(400, 'invalid_archived', '`archived` must be true or false.');
  }

  const rows = await sql()`
    update messages set
      read_at = case
        when ${hasRead ? (body.read ? true : false) : null}::boolean is null then read_at
        when ${hasRead ? (body.read ? true : false) : null}::boolean then coalesce(read_at, now())
        else null
      end,
      is_archived = coalesce(${hasArchived ? (body.archived ? true : false) : null}::boolean, is_archived)
    where id = ${id}::uuid
      and recipient_id = ${user.id}::uuid
      and deleted_at is null
    returning id, body, sender_session_id, created_at, read_at, is_archived
  `;

  if (!rows[0]) {
    throw new HttpError(404, 'not_found', 'Letter not found.');
  }

  return json({ message: shape(rows[0]) });
}

async function remove(req, context) {
  const { user } = await requireUser(req);
  const id = parseId(new URL(req.url), context);

  const rows = await sql()`
    update messages
    set deleted_at = now()
    where id = ${id}::uuid
      and recipient_id = ${user.id}::uuid
      and deleted_at is null
    returning id
  `;

  if (!rows[0]) {
    throw new HttpError(404, 'not_found', 'Letter not found.');
  }

  return noContent();
}

export default handle(async (req, context) => {
  const url = new URL(req.url);
  const isCollection = url.pathname === '/api/messages';

  if (isCollection) {
    if (req.method === 'GET') return list(req);
    if (req.method === 'POST') return send(req, context);
    return methodNotAllowed(['GET', 'POST']);
  }

  if (req.method === 'PATCH') return update(req, context);
  if (req.method === 'DELETE') return remove(req, context);
  return methodNotAllowed(['PATCH', 'DELETE']);
});
