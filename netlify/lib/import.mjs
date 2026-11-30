// ============================================================
// Import letters from a previous CSV / Google Sheet export
// ============================================================

import { createHash } from 'node:crypto';
import { sql } from './db.mjs';
import { HttpError } from './http.mjs';
import {
  CsvError,
  IMPORT_LIMITS,
  mapImportRows,
  parseCsv
} from '../../public/js/csv.mjs';
import { MAX_IMPORT_ROWS, normalizeMessageBody } from './validate.mjs';

function toMatrix(rows) {
  const matrix = [['Timestamp', 'Message', 'Session ID']];
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      throw new HttpError(400, 'invalid_import', 'Every row must be an object.');
    }
    matrix.push([row.timestamp ?? '', row.message ?? '', row.sessionId ?? '']);
  }
  return matrix;
}

function fingerprint(recipientId, row) {
  return createHash('sha256')
    .update(`${recipientId}|${row.timestamp}|${row.sessionId ?? ''}|${row.message}`)
    .digest('hex');
}

/**
 * Validate and normalize an import payload.
 * Accepts either { csv: "..." } or { rows: [{timestamp,message,sessionId}] }.
 */
export function prepareImport(payload, recipientId) {
  let parsed;

  if (typeof payload.csv === 'string') {
    if (payload.csv.length > IMPORT_LIMITS.maxChars) {
      throw new HttpError(413, 'import_too_large', 'That file is too large to import at once.');
    }
    try {
      parsed = parseCsv(payload.csv, IMPORT_LIMITS);
    } catch (error) {
      if (error instanceof CsvError) throw new HttpError(400, 'invalid_csv', error.message);
      throw error;
    }
  } else if (Array.isArray(payload.rows)) {
    if (payload.rows.length === 0) {
      throw new HttpError(400, 'empty_import', 'There are no rows to import.');
    }
    if (payload.rows.length > MAX_IMPORT_ROWS) {
      throw new HttpError(
        413,
        'import_too_large',
        `Import at most ${MAX_IMPORT_ROWS} letters at a time.`
      );
    }
    parsed = toMatrix(payload.rows);
  } else {
    throw new HttpError(400, 'invalid_import', 'Send a CSV string or an array of rows.');
  }

  let mapped;
  try {
    mapped = mapImportRows(parsed);
  } catch (error) {
    if (error instanceof CsvError) throw new HttpError(400, 'invalid_csv', error.message);
    throw error;
  }

  if (mapped.rows.length > MAX_IMPORT_ROWS) {
    throw new HttpError(
      413,
      'import_too_large',
      `Import at most ${MAX_IMPORT_ROWS} letters at a time.`
    );
  }

  const rows = [];
  const errors = [...mapped.errors];
  let invalid = 0;

  for (const row of mapped.rows) {
    let message;
    try {
      message = normalizeMessageBody(row.message);
    } catch {
      invalid += 1;
      continue;
    }

    const clean = {
      message,
      timestamp: row.timestamp,
      sessionId: row.sessionId
    };
    clean.legacyRef = fingerprint(recipientId, clean);
    rows.push(clean);
  }

  return {
    rows,
    total: mapped.total,
    skipped: mapped.skipped,
    invalid,
    errors
  };
}

/** Insert rows in chunks; duplicates are ignored by legacy_ref. */
export async function insertImportRows(recipientId, rows) {
  let inserted = 0;
  const chunkSize = 250;

  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const params = [];
    const placeholders = chunk.map((row, index) => {
      const base = index * 5;
      params.push(
        recipientId,
        row.message,
        row.sessionId,
        row.timestamp,
        row.legacyRef
      );
      return `($${base + 1}::uuid, $${base + 2}::text, $${base + 3}::text, $${base + 4}::timestamptz, $${base + 5}::text)`;
    });

    const result = await sql().query(
      `insert into messages (recipient_id, body, sender_session_id, created_at, legacy_ref)
       values ${placeholders.join(', ')}
       on conflict (legacy_ref) do nothing
       returning id`,
      params
    );

    inserted += result.length;
  }

  return inserted;
}
