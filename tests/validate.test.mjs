import test from 'node:test';
import assert from 'node:assert/strict';

import {
  charLength,
  isValidUsername,
  normalizeEmail,
  normalizeMessageBody,
  normalizeSessionId,
  normalizeTz,
  normalizeUsername,
  safeNext,
  validatePassword
} from '../netlify/lib/validate.mjs';

test('usernames are normalized and validated', () => {
  assert.equal(normalizeUsername('  Sam_in  '), 'sam_in');
  assert.equal(isValidUsername('sam_in'), true);

  assert.throws(() => normalizeUsername('ab'), (error) => error.code === 'invalid_username');
  assert.throws(() => normalizeUsername('_sam'), (error) => error.code === 'invalid_username');
  assert.throws(() => normalizeUsername('sam-'), (error) => error.code === 'invalid_username');
  assert.throws(() => normalizeUsername('12345'), (error) => error.code === 'invalid_username');
  assert.throws(() => normalizeUsername('dashboard'), (error) => error.code === 'username_reserved');
  assert.throws(() => normalizeUsername('a'.repeat(31)), (error) => error.code === 'invalid_username');
});

test('emails are normalized and sanity-checked', () => {
  assert.equal(normalizeEmail(' Owner@Example.COM '), 'owner@example.com');
  assert.throws(() => normalizeEmail('not-an-email'), (error) => error.code === 'invalid_email');
  assert.throws(() => normalizeEmail('a@b'), (error) => error.code === 'invalid_email');
});

test('passwords have a real minimum and obvious weak ones are rejected', () => {
  assert.equal(validatePassword('a long enough phrase'), 'a long enough phrase');
  assert.throws(() => validatePassword('short'), (error) => error.code === 'weak_password');
  assert.throws(() => validatePassword('password123'), (error) => error.code === 'weak_password');
  assert.throws(
    () => validatePassword('samin_rocks', { username: 'samin_rocks' }),
    (error) => error.code === 'weak_password'
  );
});

test('message bodies are trimmed, normalized, and bounded by code points', () => {
  assert.equal(normalizeMessageBody('  hello\r\nworld  '), 'hello\nworld');
  assert.equal(normalizeMessageBody('hello\u0000 world'), 'hello world');

  const emoji = '✉️'.repeat(1000); // each ✉️ is two code points (sign + variation selector)
  assert.equal(charLength(emoji), 2000);
  assert.equal(normalizeMessageBody(emoji), emoji);

  const letters = 'a'.repeat(1000);
  assert.equal(charLength(letters), 1000);

  assert.throws(() => normalizeMessageBody('   '), (error) => error.code === 'empty_message');
  assert.throws(
    () => normalizeMessageBody('a'.repeat(2001)),
    (error) => error.code === 'message_too_long'
  );
  assert.throws(
    () => normalizeMessageBody('✉️'.repeat(1001)),
    (error) => error.code === 'message_too_long'
  );
});

test('session ids are restricted to the generated alphabet', () => {
  assert.equal(normalizeSessionId('lq8x7k9m-a3b4c5d6e'), 'lq8x7k9m-a3b4c5d6e');
  assert.throws(() => normalizeSessionId('bad id!'), (error) => error.code === 'invalid_session');
  assert.throws(() => normalizeSessionId('x'.repeat(101)), (error) => error.code === 'invalid_session');
});

test('next redirects cannot leave the site', () => {
  assert.equal(safeNext('/dashboard'), '/dashboard');
  assert.equal(safeNext('//evil.com'), null);
  assert.equal(safeNext('https://evil.com'), null);
  assert.equal(safeNext('/\\evil'), null);
  assert.equal(safeNext('dashboard'), null);
});

test('timezones fall back to UTC', () => {
  assert.equal(normalizeTz('Asia/Dhaka'), 'Asia/Dhaka');
  assert.equal(normalizeTz('Not/AZone'), 'UTC');
  assert.equal(normalizeTz(''), 'UTC');
});
