// ============================================================
// Input validation and normalization
// ============================================================

import { HttpError } from './http.mjs';
import { RESERVED_USERNAMES } from './reserved.mjs';

export const USERNAME_RE = /^[a-z0-9](?:[a-z0-9_]{1,28})[a-z0-9]$/;
export const MAX_MESSAGE = 2000;
export const MAX_IMPORT_ROWS = 1000;

// Deliberately short: length 10 is the real defence. This catches the
// passwords people still type out of habit.
const COMMON_PASSWORDS = new Set([
  '1234567890',
  '12345678910',
  'qwertyuiop',
  'qwerty12345',
  'password123',
  'password1234',
  'password12345',
  'iloveyou123',
  'welcome12345',
  'letmein12345',
  'admin12345',
  'administrator',
  'changeme123',
  'football123',
  'baseball123',
  'sunshine123',
  'princess123',
  'superman123',
  'trustno1',
  'monkey12345',
  'dragon12345',
  'abc12345678',
  'aa123456789',
  'passwordpassword',
  'qwertyqwerty',
  '11111111111',
  '00000000000',
  'asdfghjkl1',
  'zxcvbnm123',
  'urochithi123'
]);

export function charLength(value) {
  return [...String(value)].length;
}

function stripControl(value, { keepNewlines = false } = {}) {
  const re = keepNewlines
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
    : /[\u0000-\u001F\u007F]/g;
  return String(value).replace(re, '');
}

/** Throws HttpError(400) if the username cannot be registered. */
export function normalizeUsername(raw) {
  const value = String(raw ?? '').trim().toLowerCase();

  if (!USERNAME_RE.test(value)) {
    throw new HttpError(
      400,
      'invalid_username',
      'Username must be 3–30 characters using letters, numbers, and underscores, and must start and end with a letter or number.',
      { username: 'Use 3–30 letters, numbers, or underscores.' }
    );
  }
  if (/^[0-9]+$/.test(value)) {
    throw new HttpError(400, 'invalid_username', 'Username cannot be only numbers.', {
      username: 'Add at least one letter.'
    });
  }
  if (RESERVED_USERNAMES.has(value)) {
    throw new HttpError(409, 'username_reserved', 'That username is reserved.', {
      username: 'That one is reserved. Try another.'
    });
  }
  return value;
}

/** Non-throwing variant used by the public letter route. */
export function isValidUsername(raw) {
  const value = String(raw ?? '');
  return (
    USERNAME_RE.test(value) &&
    !/^[0-9]+$/.test(value) &&
    !RESERVED_USERNAMES.has(value)
  );
}

export function normalizeEmail(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
    throw new HttpError(400, 'invalid_email', 'Enter a valid email address.', {
      email: 'That email address does not look right.'
    });
  }
  return value;
}

export function validatePassword(raw, { username, email } = {}) {
  const value = String(raw ?? '');
  if (charLength(value) < 10) {
    throw new HttpError(400, 'weak_password', 'Password must be at least 10 characters.', {
      password: 'Use at least 10 characters.'
    });
  }
  if (charLength(value) > 200) {
    throw new HttpError(400, 'weak_password', 'Password must be 200 characters or fewer.', {
      password: 'Keep it under 200 characters.'
    });
  }
  if (COMMON_PASSWORDS.has(value.toLowerCase())) {
    throw new HttpError(400, 'weak_password', 'That password is too common.', {
      password: 'Choose something less predictable.'
    });
  }
  if (username && value.toLowerCase() === username) {
    throw new HttpError(400, 'weak_password', 'Password cannot be your username.', {
      password: 'Do not reuse your username.'
    });
  }
  if (email && value.toLowerCase() === email.split('@')[0]) {
    throw new HttpError(400, 'weak_password', 'Password cannot be your email name.', {
      password: 'Choose something less predictable.'
    });
  }
  return value;
}

/** Returns the cleaned name, or null when blank. */
export function normalizeDisplayName(raw) {
  if (raw === undefined || raw === null) return null;
  const value = stripControl(raw).replace(/\s+/g, ' ').trim();
  if (!value) return null;
  if (charLength(value) > 40) {
    throw new HttpError(400, 'invalid_display_name', 'Display name must be 40 characters or fewer.', {
      displayName: 'Keep it to 40 characters.'
    });
  }
  return value;
}

/** Returns the cleaned bio, or null when blank. */
export function normalizeBio(raw) {
  if (raw === undefined || raw === null) return null;
  const value = stripControl(raw, { keepNewlines: true })
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!value) return null;
  if (charLength(value) > 160) {
    throw new HttpError(400, 'invalid_bio', 'Bio must be 160 characters or fewer.', {
      bio: 'Keep it to 160 characters.'
    });
  }
  return value;
}

export function normalizeAvatar(raw) {
  if (raw === undefined || raw === null) return '✉️';
  const value = stripControl(raw).replace(/[<>&]/g, '').trim();
  if (!value) return '✉️';
  return [...value].slice(0, 4).join('');
}

export function normalizeMessageBody(raw) {
  const value = stripControl(raw, { keepNewlines: true })
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();

  if (!value) {
    throw new HttpError(400, 'empty_message', 'Write something first.', {
      message: 'Your letter is empty.'
    });
  }
  if (charLength(value) > MAX_MESSAGE) {
    throw new HttpError(
      400,
      'message_too_long',
      `Letters can be at most ${MAX_MESSAGE} characters.`,
      { message: `Too long — ${MAX_MESSAGE} characters max.` }
    );
  }
  return value;
}

export function normalizeSessionId(raw) {
  const value = String(raw ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(value)) {
    throw new HttpError(400, 'invalid_session', 'Invalid session id.');
  }
  return value;
}

/** Only allow same-site, relative redirects. */
export function safeNext(raw) {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  if (/[\\\u0000-\u001F]/.test(raw)) return null;
  return raw;
}

export function isReservedUsername(value) {
  return RESERVED_USERNAMES.has(String(value).toLowerCase());
}

export function normalizeTz(raw) {
  const value = String(raw ?? 'UTC').trim();
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(value)) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return value;
  } catch {
    return 'UTC';
  }
}
