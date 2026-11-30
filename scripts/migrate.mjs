#!/usr/bin/env node
// Apply db/migrations/*.sql in order, once each.
// Uses the WebSocket Pool so a file can contain multiple statements.

import { readdir, readFile } from 'node:fs/promises';
import { Pool } from '@neondatabase/serverless';

try {
  process.loadEnvFile('.env');
} catch {
  // .env is optional when the variables are already exported.
}

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

// PgBouncer (the -pooler host) uses transaction pooling, so BEGIN/COMMIT
// issued as separate queries can land on different backends. DDL migrations
// use the direct endpoint instead.
const migrationUrl = connectionString.replace(/(@[^/?]+)-pooler\./, '$1.');
const pool = new Pool({ connectionString: migrationUrl });
const directory = new URL('../db/migrations/', import.meta.url);

try {
  await pool.query(`
    create table if not exists schema_migrations (
      version    text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  const files = (await readdir(directory))
    .filter((name) => name.endsWith('.sql'))
    .sort();

  if (!files.length) {
    console.log('No migrations found.');
  }

  for (const file of files) {
    const applied = await pool.query(
      'select 1 from schema_migrations where version = $1',
      [file]
    );
    if (applied.rowCount) {
      console.log(`skip  ${file}`);
      continue;
    }

    const sqlText = await readFile(new URL(file, directory), 'utf8');
    console.log(`apply ${file}`);

    await pool.query('begin');
    try {
      await pool.query(sqlText);
      await pool.query('insert into schema_migrations (version) values ($1)', [file]);
      await pool.query('commit');
    } catch (error) {
      await pool.query('rollback');
      throw error;
    }
  }

  console.log('Migrations complete.');
} catch (error) {
  console.error('Migration failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
