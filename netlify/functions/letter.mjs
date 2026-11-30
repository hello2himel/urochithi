// ============================================================
// /:username — the public letter page
// ============================================================
// The public URL is rewritten to /l/:username by public/_redirects. App
// routes are rewritten to their HTML files first, so they never reach here.

import { sql } from '../lib/db.mjs';
import { renderError, renderLetterPage, renderNotFound } from '../lib/render.mjs';
import { HTML_SECURITY_HEADERS } from '../lib/security.mjs';
import { isValidUsername } from '../lib/validate.mjs';

// Netlify would not invoke a root-level "/:username" (or "/*") function on
// this site, so the function has a private prefix and public/_redirects
// rewrites "/:username" to "/l/:username". Static files shadow that rewrite,
// which keeps /dashboard, /login, /css/* etc. ahead of it.
export const config = {
  path: '/l/:username',
  method: ['GET']
};

function htmlResponse(html, status) {
  const headers = {
    ...HTML_SECURITY_HEADERS,
    'content-type': 'text/html; charset=utf-8',
    'x-robots-tag': 'noindex, follow'
  };

  if (status === 200) {
    headers['cache-control'] = 'public, max-age=0, must-revalidate';
    headers['netlify-cdn-cache-control'] =
      'public, durable, max-age=60, stale-while-revalidate=300';
  } else {
    headers['cache-control'] = 'no-store';
  }

  return new Response(html, { status, headers });
}

async function isAvailable(username) {
  const [taken, reserved] = await Promise.all([
    sql()`select 1 from users where username = ${username} limit 1`,
    sql()`
      select 1 from username_history
      where username = ${username}
        and released_at > now() - interval '30 days'
      limit 1
    `
  ]);
  return taken.length === 0 && reserved.length === 0;
}

export default async (req, context) => {
  const url = new URL(req.url);

  // Netlify supplies the named group. The fallback keeps local runners and
  // the integration tests working without the rewrite.
  let raw = '';
  if (context && context.params && typeof context.params.username === 'string') {
    raw = context.params.username;
  } else {
    const path = url.pathname;
    raw = path.startsWith('/l/') ? path.slice(3) : path.slice(1);
    try {
      raw = decodeURIComponent(raw);
    } catch {
      raw = '';
    }
  }

  const hadTrailingSlash = raw.length > 0 && raw.endsWith('/');
  raw = raw.replace(/\/+$/, '');

  if (!raw || raw.includes('/')) {
    const result = renderNotFound({ origin: url.origin, username: '', available: false });
    return htmlResponse(result.html, 404);
  }

  const username = raw.toLowerCase();

  if (hadTrailingSlash || username !== raw) {
    if (isValidUsername(username)) {
      return Response.redirect(`${url.origin}/${username}`, 301);
    }
  }

  if (!isValidUsername(username)) {
    const result = renderNotFound({
      origin: url.origin,
      username: raw,
      available: false
    });
    return htmlResponse(result.html, 404);
  }

  try {
    const rows = await sql()`
      select username, display_name, bio, avatar_emoji, accepting_messages
      from users
      where username = ${username} and is_active = true
      limit 1
    `;

    if (!rows[0]) {
      const available = await isAvailable(username);
      const result = renderNotFound({ origin: url.origin, username, available });
      return htmlResponse(result.html, 404);
    }

    const html = renderLetterPage(rows[0], {
      origin: url.origin,
      recaptchaSiteKey: process.env.RECAPTCHA_SITE_KEY || ''
    });

    return htmlResponse(html, 200);
  } catch (error) {
    console.error('Letter page failed:', error);
    return htmlResponse(renderError(url.origin), 500);
  }
};
