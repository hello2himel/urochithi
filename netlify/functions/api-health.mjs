// ============================================================
// /api/health — for uptime checks and smoke tests
// ============================================================

import { sql } from '../lib/db.mjs';
import { handle, json, methodNotAllowed } from '../lib/http.mjs';

export const config = {
  path: '/api/health'
};

export default handle(async (req) => {
  if (req.method !== 'GET') return methodNotAllowed(['GET']);

  try {
    await sql()`select 1 as ok`;
    return json({ ok: true, db: true, time: new Date().toISOString() });
  } catch (error) {
    console.error('Health check failed:', error);
    return json({ ok: false, db: false }, 503);
  }
});
