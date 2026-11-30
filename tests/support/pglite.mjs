// In-process Postgres for integration tests.
// Mimics the small surface of @neondatabase/serverless that we use:
// tagged-template queries and .query(text, params).

import { PGlite } from '@electric-sql/pglite';

export async function createTestDb() {
  const db = new PGlite();

  const run = async (text, params = []) => {
    const result = await db.query(text, params);
    return result.rows;
  };

  const sql = (strings, ...values) => {
    if (!strings) {
      console.error('sql() called without a template', new Error().stack);
      throw new Error('sql() must be used as a tagged template');
    }
    let text = strings[0];
    const params = [];
    for (let index = 0; index < values.length; index += 1) {
      params.push(values[index]);
      text += `$${params.length}${strings[index + 1]}`;
    }
    return run(text, params);
  };

  sql.query = run;

  return { db, sql };
}
