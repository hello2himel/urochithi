// ============================================================
// CSV import (shared by the browser and the import function)
// ============================================================
// Accepts the CSV that Google Sheets produces (quoted fields, embedded
// newlines, CRLF) and the headerless three-column export.

export class CsvError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CsvError';
  }
}

const TIMESTAMP_NAMES = [
  'timestamp',
  'date',
  'time',
  'created at',
  'created',
  'sent at',
  'sent'
];
const MESSAGE_NAMES = ['message', 'letter', 'text', 'content', 'body', 'msg'];
const SESSION_NAMES = [
  'session id',
  'sessionid',
  'session',
  'sender id',
  'sender session id',
  'sender'
];

/**
 * RFC 4180-ish parser: quoted fields, doubled quotes, embedded newlines,
 * CRLF or LF, optional UTF-8 BOM.
 */
export function parseCsv(text, { maxChars = 4_000_000, maxRows = 12_000 } = {}) {
  if (typeof text !== 'string') throw new CsvError('CSV must be text.');
  if (text.length > maxChars) {
    throw new CsvError('That file is too large. Import it in smaller chunks.');
  }

  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < source.length) {
    const char = source[i];

    if (inQuotes) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += char;
      i += 1;
      continue;
    }

    if (char === '"') {
      if (field.length === 0) {
        inQuotes = true;
      } else {
        field += char;
      }
      i += 1;
      continue;
    }

    if (char === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }

    if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 1;
      if (rows.length > maxRows) {
        throw new CsvError(`That file has more than ${maxRows.toLocaleString()} rows.`);
      }
      continue;
    }

    field += char;
    i += 1;
  }

  if (inQuotes) throw new CsvError('The file ends inside a quoted field.');

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((candidate) => candidate.some((cell) => String(cell).trim() !== ''));
}

function normalizeHeader(cell) {
  return String(cell)
    .replace(/^\ufeff/, '')
    .toLowerCase()
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function findColumn(row, names) {
  const cells = row.map(normalizeHeader);
  for (const name of names) {
    const index = cells.indexOf(name);
    if (index !== -1) return index;
  }
  return -1;
}

function parseTimestamp(raw) {
  const value = String(raw).trim();
  if (!value) return null;

  // Excel/Sheets serial date (days since 1899-12-30).
  if (/^\d{5}(\.\d+)?$/.test(value)) {
    const serial = Number(value);
    const date = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
    return validDate(date);
  }

  let date = new Date(value);
  if (Number.isNaN(date.getTime()) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(value)) {
    date = new Date(value.replace(' ', 'T'));
  }
  return validDate(date);
}

function validDate(date) {
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  if (year < 2000 || year > 2100) return null;
  return date.toISOString();
}

/**
 * Turn parsed CSV rows into clean import rows.
 * @returns {{rows: Array<{message:string,timestamp:string,sessionId:string|null}>,
 *            skipped:number, total:number, errors:Array<{row:number,reason:string}>}}
 */
export function mapImportRows(rows, { now = new Date() } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new CsvError('The file is empty.');
  }

  const first = rows[0];
  const headerTimestamp = findColumn(first, TIMESTAMP_NAMES);
  const headerMessage = findColumn(first, MESSAGE_NAMES);
  const headerSession = findColumn(first, SESSION_NAMES);
  const hasHeader = headerMessage !== -1 || headerTimestamp !== -1;

  let timestampIndex = 0;
  let messageIndex = 1;
  let sessionIndex = 2;
  let data = rows;

  if (hasHeader) {
    timestampIndex = headerTimestamp;
    messageIndex = headerMessage;
    sessionIndex = headerSession;
    data = rows.slice(1);
    if (messageIndex === -1) {
      throw new CsvError(
        'Could not find a message column. Expected headers like Timestamp, Message, Session ID.'
      );
    }
  } else if (first.length === 1) {
    timestampIndex = -1;
    messageIndex = 0;
    sessionIndex = -1;
  }

  if (data.length === 0) {
    throw new CsvError('The file only contains a header row.');
  }

  const out = [];
  const errors = [];
  let skipped = 0;

  data.forEach((row, index) => {
    const line = index + (hasHeader ? 2 : 1);
    const rawMessage = String(row[messageIndex] ?? '').trim();

    if (!rawMessage) {
      skipped += 1;
      return;
    }
    if ([...rawMessage].length > 2000) {
      skipped += 1;
      if (errors.length < 20) {
        errors.push({ row: line, reason: 'Message is longer than 2,000 characters.' });
      }
      return;
    }

    let timestamp = now.toISOString();
    if (timestampIndex >= 0 && row[timestampIndex]) {
      const parsed = parseTimestamp(row[timestampIndex]);
      if (!parsed) {
        skipped += 1;
        if (errors.length < 20) {
          errors.push({
            row: line,
            reason: `Unrecognised date: ${String(row[timestampIndex]).slice(0, 40)}`
          });
        }
        return;
      }
      timestamp = parsed;
    }

    const rawSession = sessionIndex >= 0 ? String(row[sessionIndex] ?? '').trim() : '';
    const sessionId = /^[A-Za-z0-9_-]{1,100}$/.test(rawSession) ? rawSession : null;

    out.push({ message: rawMessage, timestamp, sessionId });
  });

  return { rows: out, skipped, total: data.length, errors };
}

export const IMPORT_LIMITS = {
  maxChars: 4_000_000,
  maxRows: 12_000
};
