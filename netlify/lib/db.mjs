// ============================================================
// Neon connection (HTTP driver)
// ============================================================
// One module-level client per function instance. The HTTP driver is
// stateless, so there is nothing to pool or close.

import { neon } from '@neondatabase/serverless';

let client = null;

/**
 * Tagged-template query function: sql`select ... where id = ${id}`
 * Also exposes sql.query(text, params) for dynamically built SQL.
 */
export function sql() {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is not set. Add it in Netlify env vars or .env');
    }
    client = neon(url);
  }
  return client;
}

/**
 * Test seam: replace the Neon client with an in-process Postgres.
 * Never called by request handlers.
 */
export function setDbClient(queryFunction) {
  client = queryFunction;
}
