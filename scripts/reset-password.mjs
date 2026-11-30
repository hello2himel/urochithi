#!/usr/bin/env node
// Emergency password reset for the operator.
//
//   node scripts/reset-password.mjs --username hello2himel
//   node scripts/reset-password.mjs --email owner@example.com --password "new one"
//
// Prints the generated password and signs out every device.

import { randomBytes } from 'node:crypto';
import { sql } from '../netlify/lib/db.mjs';
import { hashPassword } from '../netlify/lib/passwords.mjs';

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

const username = (arg('username') || '').toLowerCase();
const email = (arg('email') || '').toLowerCase();
const supplied = arg('password');

if (!username && !email) {
  console.error('Pass --username <name> or --email <address>.');
  process.exit(1);
}
if (supplied && supplied.length < 10) {
  console.error('The supplied password must be at least 10 characters.');
  process.exit(1);
}

try {
  const rows = await sql()`
    select id, username, email
    from users
    where (username = ${username} and ${username} <> '')
       or (email = ${email} and ${email} <> '')
    limit 1
  `;

  const user = rows[0];
  if (!user) {
    console.error('No account matched.');
    process.exit(1);
  }

  const password = supplied || randomBytes(12).toString('base64url');
  const hash = await hashPassword(password);

  await sql()`update users set password_hash = ${hash} where id = ${user.id}`;
  await sql()`delete from sessions where user_id = ${user.id}`;

  console.log(`Password reset for @${user.username} (${user.email}).`);
  if (!supplied) {
    console.log('');
    console.log(`  New password: ${password}`);
    console.log('');
  }
  console.log('All devices have been signed out.');
} catch (error) {
  console.error('Reset failed:', error.message);
  process.exitCode = 1;
}
