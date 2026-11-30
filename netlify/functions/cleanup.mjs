// ============================================================
// Daily cleanup — scheduled function
// ============================================================

import { sql } from '../lib/db.mjs';

export const config = {
  schedule: '0 3 * * *'
};

export default async () => {
  const results = {};

  try {
    const sessions = await sql()`
      delete from sessions
      where expires_at < now() - interval '7 days'
      returning id
    `;
    results.sessions = sessions.length;
  } catch (error) {
    console.error('Session cleanup failed:', error);
    results.sessions = 'error';
  }

  try {
    const limits = await sql()`
      delete from rate_limits
      where reset_at < now() - interval '1 day'
      returning bucket
    `;
    results.rateLimits = limits.length;
  } catch (error) {
    console.error('Rate limit cleanup failed:', error);
    results.rateLimits = 'error';
  }

  try {
    const resets = await sql()`
      delete from password_resets
      where expires_at < now() - interval '7 days'
      returning id
    `;
    results.passwordResets = resets.length;
  } catch (error) {
    console.error('Password reset cleanup failed:', error);
    results.passwordResets = 'error';
  }

  console.log('Cleanup complete:', results);
  return new Response(JSON.stringify({ ok: true, ...results }), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
};
