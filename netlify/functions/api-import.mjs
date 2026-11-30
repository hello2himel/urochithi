// ============================================================
// /api/import — bring letters in from an old CSV / Google Sheet
// ============================================================

import { handle, json, methodNotAllowed, readJson } from '../lib/http.mjs';
import { requireUser } from '../lib/auth.mjs';
import { enforce } from '../lib/ratelimit.mjs';
import { insertImportRows, prepareImport } from '../lib/import.mjs';
import { HttpError } from '../lib/http.mjs';

export const config = {
  path: '/api/import'
};

export default handle(async (req) => {
  if (req.method !== 'POST') return methodNotAllowed(['POST']);

  const { user } = await requireUser(req);
  await enforce(`import:${user.id}`, 60, 60 * 60);

  const body = await readJson(req, { maxBytes: 4_000_000 });
  const prepared = prepareImport(body, user.id);

  if (prepared.rows.length === 0) {
    throw new HttpError(
      400,
      'no_valid_rows',
      prepared.errors[0]?.reason || 'No valid letters were found in that file.'
    );
  }

  const inserted = await insertImportRows(user.id, prepared.rows);

  return json({
    imported: inserted,
    duplicates: prepared.rows.length - inserted,
    skipped: prepared.skipped,
    invalid: prepared.invalid,
    total: prepared.total,
    errors: prepared.errors
  });
});
