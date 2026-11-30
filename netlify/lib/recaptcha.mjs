// ============================================================
// reCAPTCHA v3 — optional
// ============================================================
// When RECAPTCHA_SECRET_KEY is unset, verification is skipped cleanly.
// When it is set, a missing or failing token is a rejection.

export async function verifyRecaptcha(token, expectedAction, ip) {
  const secret = process.env.RECAPTCHA_SECRET_KEY;
  const siteKey = process.env.RECAPTCHA_SITE_KEY;
  if (!secret || !siteKey) return { ok: true, skipped: true };

  if (!token || typeof token !== 'string' || token.length > 4096) {
    return { ok: false, error: 'Security check missing. Refresh and try again.' };
  }

  try {
    const form = new URLSearchParams({ secret, response: token });
    if (ip) form.set('remoteip', ip);

    const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form
    });

    if (!response.ok) {
      console.error('reCAPTCHA HTTP error:', response.status);
      return { ok: false, error: 'Security check failed. Try again.' };
    }

    const data = await response.json();
    if (!data.success) {
      console.warn('reCAPTCHA rejected:', data['error-codes']);
      return { ok: false, error: 'Security check failed. Try again.' };
    }
    if (expectedAction && data.action && data.action !== expectedAction) {
      return { ok: false, error: 'Security check failed. Try again.' };
    }
    if (typeof data.score === 'number' && data.score < 0.5) {
      return { ok: false, error: 'Suspicious activity detected. Try again.' };
    }

    return { ok: true, score: data.score };
  } catch (error) {
    console.error('reCAPTCHA verification error:', error);
    return { ok: false, error: 'Security check failed. Try again.' };
  }
}

export function recaptchaSiteKey() {
  return process.env.RECAPTCHA_SITE_KEY || '';
}
