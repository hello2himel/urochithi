// ============================================================
// /api/stats — counts for the logged-in owner
// ============================================================

import { sql } from '../lib/db.mjs';
import { handle, json, methodNotAllowed } from '../lib/http.mjs';
import { requireUser } from '../lib/auth.mjs';
import { normalizeTz } from '../lib/validate.mjs';

export const config = {
  path: '/api/stats'
};

export default handle(async (req) => {
  if (req.method !== 'GET') return methodNotAllowed(['GET']);

  const { user } = await requireUser(req);
  const tz = normalizeTz(new URL(req.url).searchParams.get('tz'));

  const rows = await sql()`
    select
      (count(*) filter (where deleted_at is null))::int as total,
      (count(*) filter (where deleted_at is null and read_at is null))::int as unread,
      (count(*) filter (
        where deleted_at is null
          and (created_at at time zone ${tz})::date = (now() at time zone ${tz})::date
      ))::int as today,
      (count(*) filter (
        where deleted_at is null and created_at >= now() - interval '7 days'
      ))::int as week,
      (count(distinct sender_session_id) filter (where deleted_at is null))::int as unique_writers
    from messages
    where recipient_id = ${user.id}
  `;

  const row = rows[0] || {};
  return json({
    total: Number(row.total || 0),
    unread: Number(row.unread || 0),
    today: Number(row.today || 0),
    week: Number(row.week || 0),
    uniqueWriters: Number(row.unique_writers || 0)
  });
});
