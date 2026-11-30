// ============================================================
// /api/health — uptime check + schema diagnosis
// ============================================================

import { sql } from '../lib/db.mjs';
import { handle, json, methodNotAllowed } from '../lib/http.mjs';

export const config = {
  path: '/api/health'
};

const REQUIRED_TABLES = [
  'users',
  'sessions',
  'messages',
  'rate_limits',
  'username_history',
  'password_resets'
];

const REQUIRED_USER_COLUMNS = [
  'id',
  'username',
  'email',
  'password_hash',
  'display_name',
  'bio',
  'avatar_emoji',
  'accepting_messages',
  'is_active',
  'created_at'
];

export default handle(async (req) => {
  if (req.method !== 'GET') return methodNotAllowed(['GET']);

  try {
    const tables = await sql()`
      select
        to_regclass('public.users')::text            as users,
        to_regclass('public.sessions')::text         as sessions,
        to_regclass('public.messages')::text         as messages,
        to_regclass('public.rate_limits')::text      as rate_limits,
        to_regclass('public.username_history')::text as username_history,
        to_regclass('public.password_resets')::text  as password_resets
    `;

    const present = tables[0] || {};
    const missingTables = REQUIRED_TABLES.filter((table) => !present[table]);

    let missingColumns = [];
    if (!missingTables.includes('users')) {
      const columns = await sql()`
        select column_name
        from information_schema.columns
        where table_schema = 'public' and table_name = 'users'
      `;
      const names = new Set(columns.map((row) => row.column_name));
      missingColumns = REQUIRED_USER_COLUMNS.filter((column) => !names.has(column));
    }

    const schemaOk = missingTables.length === 0 && missingColumns.length === 0;
    const config = {
      databaseUrl: Boolean(process.env.DATABASE_URL),
      ipHashSecret: Boolean(process.env.IP_HASH_SECRET)
    };
    const configOk = config.databaseUrl && config.ipHashSecret;
    const ok = schemaOk && configOk;

    return json(
      {
        ok,
        db: true,
        schema: schemaOk,
        config,
        missingTables,
        missingColumns,
        time: new Date().toISOString()
      },
      ok ? 200 : 503
    );
  } catch (error) {
    console.error('Health check failed:', error);
    return json({ ok: false, db: false, schema: false, config: { databaseUrl: Boolean(process.env.DATABASE_URL), ipHashSecret: Boolean(process.env.IP_HASH_SECRET) } }, 503);
  }
});
