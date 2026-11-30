// ============================================================
// Server-rendered public pages: /:username, 404, error
// ============================================================

import { escapeHtml, jsonForScript } from './html.mjs';

const FONTS =
  'https://fonts.googleapis.com/css2?family=Amatic+SC:wght@400;700&family=Dancing+Script:wght@400;500&family=Caveat:wght@300;400;500&family=Special+Elite&family=Atma:wght@300;400;500&family=Newsreader:wght@300;400;500&display=swap';

function head({ title, description, canonical, image, noindex = true }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
${noindex ? '<meta name="robots" content="noindex, follow">' : ''}
<link rel="canonical" href="${escapeHtml(canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Urochithi">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(canonical)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(image)}">
<meta name="theme-color" content="#f4f1e8">
<script src="/js/theme.js"></script>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${FONTS}" rel="stylesheet">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/letter.css">
</head>`;
}

function stamp() {
  return `<a href="/" class="postage-stamp" aria-label="Create your own letterbox">
    <span class="stamp-border">
      <span class="stamp-content">
        <span class="stamp-icon" aria-hidden="true">✍️</span>
        <span class="stamp-text">CREATE<br>YOURS</span>
      </span>
    </span>
  </a>`;
}

function shell({ user, body, data, title, description, canonical, image, noindex }) {
  const owner = user && user.display_name
    ? `<div class="urochithi-subtext letterbox-owner">for ${escapeHtml(user.display_name)}</div>`
    : '';

  return `${head({ title, description, canonical, image, noindex })}
<body>
<div class="container">
  <div class="stain stain1"></div>
  <div class="stain stain2"></div>
  <div class="stain stain3"></div>

  <div class="urochithi-header">
    <div class="urochithi-title">UROCHITHI</div>
    <div class="urochithi-subtext">Send anonymous letters</div>
    <div class="urochithi-subtext" id="recipientLine">${user ? `${escapeHtml(user.avatar_emoji || '✉️')} to: @${escapeHtml(user.username)}` : 'to: nobody yet'}</div>
    ${owner}
    <div class="session-id" id="sessionIdDisplay"></div>
  </div>

  ${stamp()}

  <h1 class="sr-only">Urochithi — anonymous letters${user ? ` for @${escapeHtml(user.username)}` : ''}</h1>

  ${body}
</div>
<script id="page-data" type="application/json">${jsonForScript(data || {})}</script>
<script type="module" src="/js/letter.mjs"></script>
</body>
</html>`;
}

/** Public letter page for an existing, active letterbox. */
export function renderLetterPage(user, { origin, recaptchaSiteKey = '' }) {
  const username = user.username;
  const displayName = user.display_name || null;
  const accepting = Boolean(user.accepting_messages);
  const canonical = `${origin}/${username}`;
  const image = `${origin}/og-default.png`;
  const title = `Send @${username} an anonymous letter · Urochithi`;
  const description = accepting
    ? user.bio || `Write an anonymous letter to @${username}. No account, no name, no email.`
    : `@${username}'s letterbox is resting right now.`;

  const body = accepting
    ? `<form id="anonForm" novalidate>
    <div class="form-wrapper">
      <div class="textarea-wrapper">
        <textarea
          id="messageBox"
          name="message"
          placeholder=" ✍️ Write your thoughts here in any language..."
          required
          aria-label="Your anonymous letter"
        ></textarea>
      </div>
      <div class="char-counter" id="charCounter">0 / 2,000</div>
    </div>
    <input type="text" name="website" id="website" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button type="submit" id="submitBtn"><span id="btnText">Send Letter</span></button>
  </form>
  <div id="response" class="response" role="status" aria-live="polite"></div>
  <noscript><p class="noscript">This letterbox needs JavaScript to send a letter.</p></noscript>`
    : `<div class="closed-letterbox">
    <div class="closed-icon" aria-hidden="true">📭</div>
    <h2>This letterbox is resting</h2>
    <p>@${escapeHtml(username)} isn't accepting letters right now.</p>
    <a class="closed-cta" href="/">Create your own letterbox</a>
  </div>`;

  return shell({
    user,
    body,
    title,
    description,
    canonical,
    image,
    data: {
      username,
      displayName,
      avatarEmoji: user.avatar_emoji || '✉️',
      accepting,
      maxLength: 2000,
      recaptchaSiteKey: recaptchaSiteKey || ''
    }
  });
}

/** 404 for an unclaimed or unknown link. */
export function renderNotFound({ origin, username = '', available = false }) {
  const safeName = escapeHtml(username);
  const title = 'No letterbox at this address · Urochithi';
  const description = username
    ? `@${username} hasn't been claimed yet.`
    : 'That link is not a letterbox.';

  const claim = available && username
    ? `<a class="closed-cta" href="/signup?u=${encodeURIComponent(username)}">Claim @${safeName}</a>
       <a class="closed-link" href="/">Back home</a>`
    : `<a class="closed-cta" href="/">Go home</a>`;

  const note = !username
    ? 'That link is not a letterbox.'
    : available
      ? `<span class="mono">@${safeName}</span> is still up for grabs.`
      : `<span class="mono">@${safeName}</span> is not a letterbox.`;

  const body = `<div class="closed-letterbox">
    <div class="closed-icon" aria-hidden="true">🕳️</div>
    <h2>No letterbox here</h2>
    <p>${note}</p>
    ${claim}
  </div>`;

  return {
    html: shell({
      user: null,
      body,
      title,
      description,
      canonical: `${origin}/`,
      image: `${origin}/og-default.png`,
      data: { username, available }
    }),
    status: 404
  };
}

/** Last-resort HTML error page so a DB hiccup never returns JSON to a reader. */
export function renderError(origin) {
  const body = `<div class="closed-letterbox">
    <div class="closed-icon" aria-hidden="true">🪶</div>
    <h2>The ink spilled</h2>
    <p>Something went wrong on our side. Please try again in a moment.</p>
    <a class="closed-cta" href="/">Back home</a>
  </div>`;

  return shell({
    user: null,
    body,
    title: 'Something went wrong · Urochithi',
    description: 'Urochithi is having a moment. Please try again.',
    canonical: `${origin}/`,
    image: `${origin}/og-default.png`,
    noindex: true,
    data: null
  });
}
