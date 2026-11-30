// ============================================================
// Postgres-backed fixed-window rate limiting
// ============================================================
// One atomic upsert per check. Survives cold starts and is shared by every
// function instance, unlike the old in-memory Map.

import { sql } from './db.mjs';
import { HttpError } from './http.mjs';

/**
 * @returns {Promise<{allowed:boolean,count:number,remaining:number,retryAfter:number}>}
 */
export async function consume(bucket, limit, windowSeconds) {
  const window = `${Math.max(1, Math.floor(windowSeconds))} seconds`;

  const rows = await sql()`
    insert into rate_limits (bucket, count, reset_at)
    values (${bucket}, 1, now() + ${window}::interval)
    on conflict (bucket) do update set
      count = case
        when rate_limits.reset_at < now() then 1
        else rate_limits.count + 1
      end,
      reset_at = case
        when rate_limits.reset_at < now() then now() + ${window}::interval
        else rate_limits.reset_at
      end
    returning count, reset_at
  `;

  const row = rows[0];
  if (!row) {
    // Should never happen; fail closed rather than silently allowing.
    return { allowed: false, count: limit + 1, remaining: 0, retryAfter: 60 };
  }

  const count = Number(row.count);
  const resetAt = row.reset_at instanceof Date ? row.reset_at : new Date(row.reset_at);
  const retryAfter = Math.max(1, Math.ceil((resetAt.getTime() - Date.now()) / 1000));

  return {
    allowed: count <= limit,
    count,
    remaining: Math.max(0, limit - count),
    retryAfter
  };
}

/** Throws a 429 with Retry-After when the limit is exceeded. */
export async function enforce(bucket, limit, windowSeconds) {
  const result = await consume(bucket, limit, windowSeconds);
  if (!result.allowed) {
    const minutes = Math.max(1, Math.ceil(result.retryAfter / 60));
    throw new HttpError(
      429,
      'rate_limited',
      `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      undefined,
      { 'retry-after': String(result.retryAfter) }
    );
  }
  return result;
}

export async function resetBucket(bucket) {
  await sql()`delete from rate_limits where bucket = ${bucket}`;
}
