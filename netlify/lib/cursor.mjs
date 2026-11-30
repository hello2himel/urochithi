// ============================================================
// Keyset pagination cursors
// ============================================================

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** @param {{created_at: string|Date, id: string}} row */
export function encodeCursor(row) {
  const createdAt = new Date(row.created_at).toISOString();
  return Buffer.from(`${createdAt}|${row.id}`, 'utf8').toString('base64url');
}

/** Returns {createdAt, id} or null when the cursor is malformed. */
export function decodeCursor(cursor) {
  if (typeof cursor !== 'string' || !cursor || cursor.length > 200) return null;
  try {
    const raw = Buffer.from(cursor, 'base64url').toString('utf8');
    const separator = raw.indexOf('|');
    if (separator === -1) return null;

    const createdAt = raw.slice(0, separator);
    const id = raw.slice(separator + 1);
    if (!UUID_RE.test(id)) return null;

    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime())) return null;

    return { createdAt: date.toISOString(), id };
  } catch {
    return null;
  }
}
