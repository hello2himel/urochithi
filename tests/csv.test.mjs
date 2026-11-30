import test from 'node:test';
import assert from 'node:assert/strict';

import { CsvError, mapImportRows, parseCsv } from '../public/js/csv.mjs';

test('parses quoted fields, embedded newlines, and doubled quotes', () => {
  const rows = parseCsv('a,b\r\n"x,y","line one\nline two"\r\n"he said ""hi""",z');
  assert.deepEqual(rows, [
    ['a', 'b'],
    ['x,y', 'line one\nline two'],
    ['he said "hi"', 'z']
  ]);
});

test('strips a UTF-8 BOM and ignores blank lines', () => {
  const rows = parseCsv('\ufeffTimestamp,Message\n2024-01-01,hi\n\n');
  assert.deepEqual(rows, [
    ['Timestamp', 'Message'],
    ['2024-01-01', 'hi']
  ]);
});

test('unterminated quotes are an error', () => {
  assert.throws(() => parseCsv('"never closed'), CsvError);
});

test('maps a Google Sheets header in any column order', () => {
  const result = mapImportRows([
    ['Session ID', 'Timestamp', 'Message'],
    ['abc-123', '2024-03-01T10:00:00.000Z', 'first letter'],
    ['', '2024-03-02T10:00:00.000Z', 'second letter']
  ]);

  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rows[0], {
    message: 'first letter',
    timestamp: '2024-03-01T10:00:00.000Z',
    sessionId: 'abc-123'
  });
  assert.equal(result.rows[1].sessionId, null);
});

test('maps a headerless three-column export', () => {
  const result = mapImportRows([
    ['2024-04-01T09:30:00.000Z', 'hello there', 'sess-1']
  ]);

  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].message, 'hello there');
  assert.equal(result.rows[0].sessionId, 'sess-1');
});

test('accepts a single message column', () => {
  const result = mapImportRows([['just the words']]);
  assert.equal(result.rows[0].message, 'just the words');
  assert.equal(result.rows[0].sessionId, null);
  assert.ok(result.rows[0].timestamp);
});

test('skips bad dates and over-long messages without failing the file', () => {
  const result = mapImportRows([
    ['Timestamp', 'Message', 'Session ID'],
    ['not a date', 'first', ''],
    ['2024-05-01T00:00:00.000Z', 'a'.repeat(2001), ''],
    ['2024-05-02T00:00:00.000Z', 'third', '']
  ]);

  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].message, 'third');
  assert.equal(result.skipped, 2);
  assert.equal(result.errors.length, 2);
});

test('reads Excel serial dates', () => {
  const result = mapImportRows([['45292', 'serial date letter', '']]);
  assert.match(result.rows[0].timestamp, /^2024-01-01/);
});

test('rejects empty files and header-only files', () => {
  assert.throws(() => mapImportRows([]), CsvError);
  assert.throws(
    () => mapImportRows([['Timestamp', 'Message', 'Session ID']]),
    CsvError
  );
});
