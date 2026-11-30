// ============================================================
// reCAPTCHA v3 loader (optional)
// ============================================================

let loading = null;

function load(siteKey) {
  if (window.grecaptcha?.execute) return Promise.resolve();
  if (loading) return loading;

  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(siteKey)}`;
    script.async = true;
    script.defer = true;
    script.onerror = () => reject(new Error('Could not load the security check.'));

    const poll = () => {
      if (window.grecaptcha?.execute) {
        resolve();
        return;
      }
      setTimeout(poll, 50);
    };

    script.onload = poll;
    document.head.appendChild(script);
  });

  return loading;
}

/** Returns '' when reCAPTCHA is not configured, so the server skips it. */
export async function recaptchaToken(siteKey, action) {
  if (!siteKey) return '';
  await load(siteKey);
  return window.grecaptcha.execute(siteKey, { action });
}
