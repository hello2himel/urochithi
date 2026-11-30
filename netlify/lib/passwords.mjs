// ============================================================
// Password hashing (scrypt, Node built-in)
// ============================================================
// Format: scrypt$N$r$p$<salt base64url>$<hash base64url>
// Parameters live in the string so they can be upgraded later without
// invalidating existing accounts.

import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

const CURRENT = { N: 32768, r: 8, p: 1, keylen: 64 };
// 128 * N * r bytes would be exactly 32 MiB for N=32768; give scrypt headroom.
const MAXMEM = 96 * 1024 * 1024;

/** Hash a password for storage. */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFKC'), salt, CURRENT.keylen, {
    N: CURRENT.N,
    r: CURRENT.r,
    p: CURRENT.p,
    maxmem: MAXMEM
  });
  return `scrypt$${CURRENT.N}$${CURRENT.r}$${CURRENT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/** Verify a password against a stored hash. Returns false on any malformed input. */
export async function verifyPassword(password, stored) {
  try {
    if (typeof stored !== 'string') return false;
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

    const N = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
    if (N < 1024 || N > 1048576 || r < 1 || r > 32 || p < 1 || p > 8) return false;

    const salt = Buffer.from(parts[4], 'base64url');
    const expected = Buffer.from(parts[5], 'base64url');
    if (salt.length < 8 || expected.length < 16) return false;

    const actual = await scrypt(password.normalize('NFKC'), salt, expected.length, {
      N,
      r,
      p,
      maxmem: MAXMEM
    });
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** True when a stored hash was made with weaker/older parameters. */
export function needsRehash(stored) {
  if (typeof stored !== 'string') return true;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return true;
  return (
    Number(parts[1]) !== CURRENT.N ||
    Number(parts[2]) !== CURRENT.r ||
    Number(parts[3]) !== CURRENT.p
  );
}

/**
 * A fixed hash verified against when the account does not exist, so a
 * failed login costs the same scrypt work either way. Generated once with
 * the current parameters; the plaintext is irrelevant.
 */
export const DUMMY_HASH =
  'scrypt$32768$8$1$a3mGQIM8zIE4_5uDF9TBQA$PE0-jreTOCiweV7HESEVAjJXxlyD9rdQiGet8TgDemc5Hz4p0NH_yflycYzYpDcl0sjtEH5b3LqdD6bjYa9IOQ';
