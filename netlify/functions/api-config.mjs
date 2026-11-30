// ============================================================
// /api/config — public, non-secret runtime config
// ============================================================

import { handle, json, methodNotAllowed } from '../lib/http.mjs';
import { MAX_MESSAGE } from '../lib/validate.mjs';

export const config = {
  path: '/api/config'
};

export default handle(async (req) => {
  if (req.method !== 'GET') return methodNotAllowed(['GET']);

  return json(
    {
      recaptchaSiteKey: process.env.RECAPTCHA_SITE_KEY || '',
      maxMessageLength: MAX_MESSAGE
    },
    200,
    { 'cache-control': 'public, max-age=300' }
  );
});
