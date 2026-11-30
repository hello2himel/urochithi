#!/usr/bin/env node
// One-off: create the legacy owner account and import the old Google Sheet.
//
//   node scripts/import-sheets.mjs --username hello2himel \
//     --email owner@example.com --url "https://script.google.com/.../exec"
//
// or from a CSV exported from Google Sheets:
//
//   node scripts/import-sheets.mjs --username hello2himel \
//     --email owner@example.com --csv ~/Downloads/urochithi.csv
//
// Safe to re-run: messages are de-duplicated by a stable fingerprint.

import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { sql } from '../netlify/lib/db.mjs';
import { hashPassword } from '../netlify/lib/passwords.mjs';
import { prepareImport, insertImportRows } from '../netlify/lib/import.mjs';
import { parseCsv, mapImportRows } from '../public/js/csv.mjs';

try {
  process.loadEnvFile('.env');
} catch {
  // Optional.
}

const argv = process.argv.slice(2);
const arg = (name) => {
  const index = argv.indexOf(`--${name}`);
  return index >= 0 ? argv[index + 1] : undefined;
};

const username = (arg('username') || 'hello2himel').toLowerCase();
const email = (arg('email') || '').toLowerCase();
const sheetUrl = arg('url');
const csvPath = arg('csv');

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Pass a real owner email: --email owner@example.com');
  process.exit(1);
}
if (!sheetUrl && !csvPath) {
  console.error('Pass --url <Apps Script URL> or --csv <file.csv>.');
  process.exit(1);
}

function chunk(items, size) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

async function loadMessages() {
  if (csvPath) {
    const text = await readFile(csvPath, 'utf8');
    const mapped = mapImportRows(parseCsv(text));
    return mapped.rows.map((row) => ({
      timestamp: row.timestamp,
      message: row.message,
      sessionId: row.sessionId
    }));
  }

  const response = await fetch(sheetUrl, { method: 'GET' });
  if (!response.ok) throw new Error(`Apps Script returned ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.messages)) {
    throw new Error('The Apps Script response did not contain a messages array.');
  }
  return data.messages.map((row) => ({
    timestamp: row.timestamp,
    message: row.message,
    sessionId: row.sessionId
  }));
}

async function ensureOwner() {
  const existing = await sql()`
    select id, username from users where username = ${username} limit 1
  `;
  if (existing[0]) {
    console.log(`Using existing account @${existing[0].username}.`);
    return existing[0].id;
  }

  const password = randomBytes(12).toString('base64url');
  const hash = await hashPassword(password);
  const created = await sql()`
    insert into users (username, email, password_hash)
    values (${username}, ${email}, ${hash})
    returning id
  `;

  console.log(`Created @${username}.`);
  console.log('');
  console.log(`  Temporary password: ${password}`);
  console.log('  Change it from /settings after logging in.');
  console.log('');

  return created[0].id;
}

try {
  const userId = await ensureOwner();
  const messages = await loadMessages();

  console.log(`Loaded ${messages.length.toLocaleString()} row(s) from the old export.`);

  let imported = 0;
  let skipped = 0;
  let invalid = 0;
  let duplicates = 0;
  const errors = [];

  for (const part of chunk(messages, 1000)) {
    const prepared = prepareImport({ rows: part }, userId);
    const inserted = await insertImportRows(userId, prepared.rows);

    imported += inserted;
    duplicates += prepared.rows.length - inserted;
    skipped += prepared.skipped;
    invalid += prepared.invalid;
    errors.push(...prepared.errors);
  }

  console.log('');
  console.log(`  imported   ${imported}`);
  console.log(`  duplicates ${duplicates}`);
  console.log(`  skipped    ${skipped}`);
  console.log(`  invalid    ${invalid}`);

  if (errors.length) {
    console.log('');
    console.log('First problems:');
    for (const problem of errors.slice(0, 10)) {
      console.log(`  row ${problem.row}: ${problem.reason}`);
    }
  }

  console.log('');
  console.log(`Done. Open /${username} to check the public page.`);
} catch (error) {
  console.error('Import failed:', error.message);
  process.exitCode = 1;
}
