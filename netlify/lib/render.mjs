// ============================================================
// Server-rendered public pages: /:username, 404, error
// ============================================================

import { escapeHtml, jsonForScript } from './html.mjs';

const FONTS =
  'https://fonts.googleapis.com/css2?family=Amatic+SC:wght@400;700&family=Caveat:wght@300;400;500&family=Special+Elite&family=Atma:wght@300;400&family=Newsreader:ital,opsz,wght@0,6..72,300..500;1,6..72,300..400&display=swap';

function icon(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true" focusable="false"><use href="/assets/icons.svg#${name}"></use></svg>`;
}

function head({ title, description, canonical, image, noindex = true }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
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
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${FONTS}" rel="stylesheet">
<link rel="stylesheet" href="/css/tokens.css">
<link rel="stylesheet" href="/css/letter.css">
<link rel="stylesheet" href="/css/sent-modal.css">
</head>`;
}

function stamp() {
  return `<a href="/signup" class="postage-stamp" aria-label="Create your own letterbox">
    <span class="stamp-inner">
      ${icon('pen', 'icon stamp-glyph')}
      <span class="stamp-text">CREATE<br>YOURS</span>
    </span>
  </a>`;
}

function sentModalHtml(user) {
  const username = escapeHtml(user.username);
  return `<div class="sent-modal" id="sentModal" role="dialog" aria-modal="true" aria-labelledby="sentTitle" aria-describedby="sentNote" aria-hidden="true" hidden>
  <div class="sent-card">
    <button type="button" class="sent-close" id="sentClose" aria-label="Close confirmation">
      ${icon('x')}
    </button>

    <p class="sent-kicker">${icon('seal', 'icon sent-kicker-icon')}<span>Delivered</span></p>
    <h2 class="sent-title" id="sentTitle">Letter sent.</h2>
    <p class="sent-note" id="sentNote">It's on its way to the letterbox.</p>

    <dl class="sent-meta">
      <div class="sent-meta-row">
        <dt>To</dt>
        <dd id="sentRecipient">to @${username}</dd>
      </div>
      <div class="sent-meta-row">
        <dt>Delivered</dt>
        <dd id="sentTime">—</dd>
      </div>
      <div class="sent-meta-row">
        <dt>Session</dt>
        <dd class="sent-session" id="sentSession">—</dd>
      </div>
    </dl>

    <p class="sent-reassurance">Only @${username} can open it. No account, no name, no email.</p>

    <div class="sent-invite">
      <p class="sent-invite-title">Want a letterbox like this?</p>
      <p class="sent-invite-copy">Claim your own link and let people write to you.</p>
      <a class="sent-primary" href="/signup">
        <span>Create yours</span>
        ${icon('arrow-right')}
      </a>
    </div>

    <button type="button" class="sent-secondary" id="sentAgain">
      ${icon('pen')}
      <span>Write another letter</span>
    </button>
  </div>
</div>`;
}

function comparableName(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function shell({ user, body, data, title, description, canonical, image, noindex, modal = '' }) {
  const recipient = user
    ? `<p class="to-line" id="recipientLine">to: @${escapeHtml(user.username)}</p>`
    : '';
  // "to: @samin / for Samin" is redundant. Only add the display name when it
  // says something the handle does not.
  const owner = user && user.display_name
    && comparableName(user.display_name) !== comparableName(user.username)
    ? `<p class="owner-line letterbox-owner">for ${escapeHtml(user.display_name)}</p>`
    : '';

  return `${head({ title, description, canonical, image, noindex })}
<body>
<div class="sheet-stage">
<main class="letter-sheet">
  <div class="letter-masthead">
    ${stamp()}
    <header class="letter-head">
      <h1 class="wordmark">UROCHITHI</h1>
      <p class="tagline">Send anonymous letters</p>
      ${recipient}
      ${owner}
    </header>
  </div>
  ${body}
</main>
</div>
${modal}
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
  const image = `${origin}/assets/og-default.png`;
  const title = `Send @${username} an anonymous letter · Urochithi`;
  const description = accepting
    ? user.bio || `Write an anonymous letter to @${username}. No account, no name, no email.`
    : `@${username}'s letterbox is resting right now.`;

  const body = accepting
    ? `<form id="anonForm" class="letter-form" novalidate>
    <div class="writing-area">
      <label class="sr-only" for="messageBox">Your anonymous letter</label>
      <textarea
        id="messageBox"
        name="message"
        placeholder="Write your thoughts here, in any language…"
        required
        aria-describedby="charCounter formNote"
      ></textarea>
    </div>
    <div class="form-meta">
      <span class="char-counter" id="charCounter">0 / 2,000</span>
      <p class="form-note" id="formNote">No account needed. Only @${escapeHtml(username)} can read it.</p>
    </div>
    <input type="text" name="website" id="website" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
    <div id="response" class="response" role="status" aria-live="polite"></div>
    <div class="form-actions">
      <button type="submit" id="submitBtn">
        <span id="btnText">Send Letter</span>
        ${icon('arrow-right')}
      </button>
    </div>
  </form>
  <noscript><p class="noscript">This letterbox needs JavaScript to send a letter.</p></noscript>`
    : `<section class="closed-letterbox">
    <span class="state-icon" aria-hidden="true">${icon('mail-open', 'icon state-glyph')}</span>
    <h2>This letterbox is resting</h2>
    <p>@${escapeHtml(username)} isn't accepting letters right now.</p>
    <a class="closed-cta" href="/">Create your own letterbox ${icon('arrow-right')}</a>
  </section>`;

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
      accepting,
      maxLength: 2000,
      recaptchaSiteKey: recaptchaSiteKey || ''
    },
    modal: accepting ? sentModalHtml(user) : ''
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
    ? `<a class="closed-cta" href="/signup?u=${encodeURIComponent(username)}">Claim @${safeName} ${icon('arrow-right')}</a>
       <a class="closed-link" href="/">Back home</a>`
    : `<a class="closed-cta" href="/">Go home ${icon('arrow-right')}</a>`;

  const note = !username
    ? 'That link is not a letterbox.'
    : available
      ? `<span class="mono">@${safeName}</span> is still up for grabs.`
      : `<span class="mono">@${safeName}</span> is not a letterbox.`;

  const body = `<section class="closed-letterbox">
    <span class="state-icon" aria-hidden="true">${icon('seal', 'icon state-glyph')}</span>
    <h2>No letterbox here</h2>
    <p>${note}</p>
    ${claim}
  </section>`;

  return {
    html: shell({
      user: null,
      body,
      title,
      description,
      canonical: `${origin}/`,
      image: `${origin}/assets/og-default.png`,
      data: { username, available }
    }),
    status: 404
  };
}

/** Last-resort HTML error page so a DB hiccup never returns JSON to a reader. */
export function renderError(origin) {
  const body = `<section class="closed-letterbox">
    <span class="state-icon" aria-hidden="true">${icon('x', 'icon state-glyph')}</span>
    <h2>The ink spilled</h2>
    <p>Something went wrong on our side. Please try again in a moment.</p>
    <a class="closed-cta" href="/">Back home ${icon('arrow-right')}</a>
  </section>`;

  return shell({
    user: null,
    body,
    title: 'Something went wrong · Urochithi',
    description: 'Urochithi is having a moment. Please try again.',
    canonical: `${origin}/`,
    image: `${origin}/assets/og-default.png`,
    noindex: true,
    data: null
  });
}
