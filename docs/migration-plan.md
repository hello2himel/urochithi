# Urochithi → Netlify + Neon: one site, many letterboxes

**Status:** implemented in the repository as v3.0. This document remains the design record; §18 lists where the build deviated. The Netlify routing matrix in §11.1 still needs to be run on the first real deploy.
**Scope:** turn a single-recipient app with one shared PIN into one deployment where anyone can claim `domain.com/<username>`, and each owner logs in with their own credentials to see only their own letters.

---

## 0. TL;DR

| Decision | Choice |
|---|---|
| Hosting | Stay on Netlify (one site, one deploy, free tier is enough) |
| Database | Neon Postgres via `@neondatabase/serverless` over HTTP |
| UI | Keep vanilla HTML/CSS/JS. The paper aesthetic **is** the product; a framework rewrite would cost more than it returns |
| Accounts | Built-in email + password. `scrypt` hashes, DB-backed sessions, `HttpOnly` cookie. No third-party auth service |
| Sending | Still anonymous — senders never create an account |
| Links | `/` landing, `/signup`, `/login`, `/dashboard`, `/settings`, `/onboard`, `/:username` letter page, `/api/*` |
| Letter page | Server-rendered by one function for correct 404s + WhatsApp/Twitter previews, then CDN-cached |
| Legacy data | Import the existing Google Sheet into the `hello2himel` account |
| Effort | ~6 focused days, 8 phases, every phase independently deployable |

**The one-line architecture:** one Netlify site serves static shells from the CDN, one `/:username` function renders the public letter page, and a small set of `/api/*` functions talk to Neon using an `HttpOnly` session cookie. Every message row is owned by `recipient_id`; the client never gets to name whose inbox it is reading.

> **"Built-in auth" does not mean a new host.** The site still runs only on Netlify and the data still lives only in Neon. It means the login code lives in this repo, runs inside the same Netlify Functions, and stores users/sessions in the same Neon database — instead of calling Auth0, Clerk, or Neon Auth. There is nothing to deploy on a VPS.

---

## 1. What the project is today (read in full)

```
urochithi/
├── index.html              one letter form, hardcoded "to: @hello2himel"
├── dashboard.html          PIN login (2 steps) + letterbox
├── onboard.html            "fork the repo and deploy your own copy" guide
├── css/styles.css          paper/letter aesthetic
├── css/dashboard.css       letterbox aesthetic + auth cards
├── js/config.js            one global username, site URL, reCAPTCHA key
├── js/main.js              letter form + localStorage draft/session id
├── js/dashboard.js         PIN flow, message table, modal, share, PNG export
├── netlify/functions/
│   ├── submit.js           POST → Google Apps Script → Sheet
│   ├── get-messages.js     GET → Apps Script, guarded by shared PIN HMAC
│   ├── verify-static-pin.js  step 1 of login (shared PIN)
│   ├── verify-time-pin.js    step 2 (optional time formula) + signs token
│   ├── rate-limiter.js     in-memory Map
│   └── recaptcha-verify.js v3 score check (optional, skipped if unset)
└── readme.md               Google Sheets deployment manual
```

### 1.1 Why it cannot simply "add a users table"

| # | Current fact | Why it blocks multi-tenant |
|---|---|---|
| 1 | `js/config.js:8` — `username: "hello2himel"` is a build-time constant | Every visitor writes to the same inbox. There is no concept of "whose letterbox" |
| 2 | `verify-static-pin.js:64` — one `DASHBOARD_PIN` for the whole site | That is an *admin* password, not an account system. Two users cannot have different passwords |
| 3 | `get-messages.js:95` — returns **every** row in the Sheet to the PIN holder | No row ownership, so no isolation to enforce. A multi-user version of this leaks all inboxes |
| 4 | `rate-limiter.js:7` — `new Map()` in module scope | Resets on every cold start and is per-instance, so it is decorative at scale. Needs to be in Postgres |
| 5 | `js/dashboard.js:245` — auth token in `localStorage` | Any XSS reads it. A session must live in an `HttpOnly` cookie |
| 6 | `netlify/functions/verify-time-pin.js:217` — token signed with `DASHBOARD_PIN` | A single shared secret; no revocation, no per-device sessions, no logout-everywhere |
| 7 | `.gitignore:2` — `netlify.toml` is ignored | The build/redirect/header configuration cannot be committed or reviewed. Must be fixed |
| 8 | No `package.json`; publish directory is the repo root | Nothing to install, and the `netlify/` source directory can be fetched as static files. Needs `public/` + a lockfile |
| 9 | `index.html:19` hardcodes the recipient; `js/main.js:56` rewrites it after load | Flash of the wrong name, and social previews always say `@hello2himel` |
| 10 | `onboard.html` + `readme.md` tell visitors to fork their own deployment | The product is now the opposite: one site, many letterboxes |
| 11 | No 404 page, no clean URLs, no security headers, `html2canvas` from a public CDN | Needs routing, CSP, self-hosted vendor asset |
| 12 | Messages are loaded all at once and stats are computed in the browser (`dashboard.js:328`) | One busy inbox makes every dashboard slow. Needs server-side pagination + SQL aggregates |

### 1.2 What the previous migration branches got right and wrong

Four stale branches (`copilot/move-to-auth0-and-neon-db`, `fix-neon-auth-setup-error`, `fix-sign-up-json-error`, `remove-non-necessary-codes`) already attempted this. Useful lessons:

- **Wrong shape:** that schema stored `messages.recipient` as a free-text username with no foreign key (`db.js` on `remove-non-necessary-codes`). `submit.js` accepted any recipient string, so letters could be posted to inboxes that do not exist. Ours must key on `recipient_id uuid references users(id)`.
- **Brittle auth:** `auth.js` returned `null` on a failed token check while `get-messages.js` / `register.js` immediately did `payload.sub` → unhandled 500s. Our helper must throw a typed `Unauthorized` and every handler must return a clean 401.
- **Schema on every request:** the old `get-messages.js` called `ensureSchema()` (DDL) per invocation. Migrations must run at deploy time, never per request.
- **The actual reported bugs** ("Neon auth setup error", "sign-up JSON error") came from talking to a separate `NEON_AUTH_URL` and assuming every response was JSON. Both disappear if auth is our own and the client fetch wrapper checks `content-type` before parsing.
- **Salvage:** the SQL statistics view idea, the CSV import/export shape, and `selfhost.html`. Everything else should be rewritten, not cherry-picked.

---

## 2. Target architecture

```
                              Browser
                                 │
   ┌─────────────────────────────┼──────────────────────────────────┐
   │                             │                                  │
static (CDN)                 function                              function
   │                             │                                  │
/  /login  /signup          /:username                          /api/*
/dashboard  /settings       letter.mjs                          auth, messages,
   │                        (HTML + OG meta,                    account, stats,
   │                         404 page, 60s CDN cache)           health
   │                             │                                  │
   └──────────────┬──────────────┴──────────────┬───────────────────┘
                  │                             │
                  │                    @neondatabase/serverless (HTTP)
                  │                             │
                  │                       Neon Postgres
                  │             users / sessions / messages / rate_limits
                  │
            Google Fonts (kept), reCAPTCHA (optional)
```

### 2.1 Why the letter page is a function, not a static rewrite

A static `/:username → /letter.html 200` rewrite is cheaper, but it always returns HTTP 200 and always ships one generic `<title>`/OG image. Shared links are the growth loop, so the link must preview as "Send @samin an anonymous letter". The function:

- looks up the username (one indexed query),
- returns a real **404** for unknown/deactivated letterboxes,
- injects `og:title`, `og:description`, `og:url`, canonical URL,
- returns the closed-for-now state when `accepting_messages = false`,
- is CDN-cached for 60 s (`Netlify-CDN-Cache-Control`), so the invocation cost is paid roughly once per minute per active link, not per view.

The public URL is a rewrite, not a function path: `/:username → /l/:username 200`.
App routes are rewritten to their HTML files **before** that rule, and real
static files shadow it, so `/dashboard`, `/login`, `/css/*` and the API never
reach the letter function. The function itself lives at `/l/:username`. This
ordering is the riskiest assumption in the plan, so it gets its own test matrix
in §11.

---

## 3. URL map and routing

| URL | Served by | Notes |
|---|---|---|
| `/` | `public/index.html` | Landing: what it is, claim-a-link form, log in |
| `/signup` | `public/signup.html` | Accepts `?u=` prefill from the landing page |
| `/login` | `public/login.html` | Accepts safe `?next=/dashboard` |
| `/dashboard` | `public/dashboard.html` | Shell loads instantly; JS checks session via `/api/auth/me` |
| `/settings` | `public/settings.html` | Profile, username, password, delete |
| `/onboard` | `public/onboard.html` | Rewritten as a user guide, no more "fork the repo" |
| `/:username` | `netlify/functions/letter.mjs` | Public letter page, SSR shell |
| `/api/*` | functions in `netlify/functions/api-*.mjs` | JSON only |
| `/index.html`, `/dashboard.html`, … | 301 redirects | Canonicalize to clean URLs |
| anything else | `public/404.html` | Paper-styled 404 |

Rules in `public/_redirects` (top to bottom, first match wins):

```
/index.html       /           301!
/dashboard.html   /dashboard  301!
/login.html       /login      301!
/signup.html      /signup     301!
/settings.html    /settings   301!
/onboard.html     /onboard    301!
/favicon.ico      /assets/favicon.svg 301

/dashboard        /dashboard.html  200
/login            /login.html      200
/signup           /signup.html     200
/settings         /settings.html   200
/onboard          /onboard.html    200

/:username        /l/:username     200
/*                /404.html         404
```

The `/:username` rule comes after the app-page rewrites, so an app page always
wins. Static files also shadow the rule by default.

### 3.1 Reserved usernames

Block at signup and in the DB check. At minimum:

```
admin api app assets auth blog css dashboard favicon.ico help home images js
login logout netlify onboard privacy robots.txt settings signup sitemap.xml
static support terms u www 404 api-docs
```

Also reserve anything containing a dot (`john.doe`) so links can never look like files, and reject all-numeric names so they are not confused with IDs.

### 3.2 Username rules

- `^[a-z0-9](?:[a-z0-9_]{1,28})[a-z0-9]$` → 3–30 chars, lowercase, starts/ends alphanumeric.
- Stored lowercase; uniqueness is exact (no `citext` extension dependency).
- `/JohnDoe` → 301 to `/johndoe`.
- Display with `@` everywhere, but the URL never includes `@`.

---

## 4. Data model

`db/migrations/001_init.sql` (applied by a tiny runner, never at request time):

```sql
create table if not exists schema_migrations (
  version    text primary key,
  applied_at timestamptz not null default now()
);

create table if not exists users (
  id                  uuid primary key default gen_random_uuid(),
  username            text not null,
  email               text not null,
  password_hash       text not null,
  display_name        text,
  bio                 text,
  avatar_emoji        text not null default '✉️',
  accepting_messages  boolean not null default true,
  is_active           boolean not null default true,
  email_verified_at   timestamptz,
  username_changed_at timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint users_username_fmt
    check (username ~ '^[a-z0-9](?:[a-z0-9_]{1,28})[a-z0-9]$'),
  constraint users_username_lower check (username = lower(username)),
  constraint users_username_not_numeric check (username !~ '^[0-9]+$'),
  constraint users_email_lower check (email = lower(email)),
  constraint users_display_len
    check (display_name is null or char_length(display_name) <= 40),
  constraint users_bio_len
    check (bio is null or char_length(bio) <= 160)
);

create unique index if not exists users_username_uidx on users (username);
create unique index if not exists users_email_uidx on users (email);

create table if not exists sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  token_hash   text not null unique,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  ip_hash      text,
  user_agent   text
);
create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists sessions_expires_idx on sessions (expires_at);

create table if not exists messages (
  id                uuid primary key default gen_random_uuid(),
  recipient_id      uuid not null references users(id) on delete cascade,
  body              text not null,
  sender_session_id text,
  created_at        timestamptz not null default now(),
  read_at           timestamptz,
  is_archived       boolean not null default false,
  deleted_at        timestamptz,
  legacy_ref        text unique,
  constraint messages_body_len
    check (char_length(body) between 1 and 2000)
);
create index if not exists messages_inbox_idx
  on messages (recipient_id, created_at desc) where deleted_at is null;
create index if not exists messages_unread_idx
  on messages (recipient_id) where read_at is null and deleted_at is null;

create table if not exists rate_limits (
  bucket        text primary key,
  count         integer not null default 1,
  reset_at      timestamptz not null,
  blocked_until timestamptz
);
create index if not exists rate_limits_reset_idx on rate_limits (reset_at);

create table if not exists password_resets (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

create or replace view inbox_stats as
select
  recipient_id,
  count(*) filter (where deleted_at is null)                              as total,
  count(*) filter (where deleted_at is null and read_at is null)          as unread,
  count(*) filter (where deleted_at is null
                     and created_at >= date_trunc('day', now()))          as today,
  count(*) filter (where deleted_at is null
                     and created_at >= now() - interval '7 days')         as week,
  count(distinct sender_session_id) filter (where deleted_at is null)     as unique_writers
from messages
group by recipient_id;

create or replace function touch_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end
$$ language plpgsql;

create or replace trigger users_touch_updated_at
  before update on users
  for each row execute function touch_updated_at();
```

Notes:

- `gen_random_uuid()` is core in Postgres 13+, so **no extensions are required** on Neon.
- `messages` keys on `recipient_id`, never on a username string. Renaming a user does not orphan letters.
- `legacy_ref` makes the Google Sheet import idempotent (it stores the original row identity/hash).
- `date_trunc('day', now())` runs in the database timezone (UTC on Neon). "Today" must be computed for the viewer, not UTC: the stats endpoint should take the browser's IANA zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`), validate it against `pg_timezone_names`, and use `created_at at time zone $tz`. Otherwise a Dhaka user's "today" resets at 6 a.m.
- `char_length` counts characters, not UTF-16 units — matches the intended 2,000-character limit for Bangla/emoji text. The browser counter must switch from `.length` to `[...text].length` to agree.

---

## 5. Accounts and sessions

### 5.1 Password storage

- `node:crypto.scrypt`, `N = 2^15`, `r = 8`, `p = 1`, 64-byte key, 16-byte random salt, `maxmem: 64 * 1024 * 1024`.
- Stored as `scrypt$32768$8$1$<salt-b64>$<hash-b64>` so parameters can be upgraded later.
- Verify with `crypto.timingSafeEqual`; re-hash on successful login if params changed.
- On unknown email/username, still run a **dummy scrypt** against a fixed hash so response time does not reveal whether the account exists.
- Rules: min 10 chars, max 200, not equal to the username/email, reject the 10k most common passwords (small bundled list, no dependency).

### 5.2 Sessions

- Login → 32 random bytes (`base64url`, 43 chars) as the cookie value; store only `sha256(token)` in `sessions.token_hash`.
- Cookie: `__Host-uc_session`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000` (30 days). Use the unprefixed `uc_session` name on `localhost` because `__Host-` requires HTTPS.
- Absolute expiry 30 days, idle expiry 14 days; `last_seen_at` updates at most once per hour (avoids a write per request).
- On login: create a new session and delete the presented one (fixation defence).
- On logout: delete that row + clear cookie. On password change: delete all other sessions.
- Auth helper resolves: cookie → hash → row join user → check `expires_at`, `is_active`, idle window → `{ user }` or throw `Unauthorized`.

### 5.3 Login attempts / abuse

Postgres-backed, atomic upsert (replaces the in-memory `Map`):

```sql
insert into rate_limits (bucket, count, reset_at)
values ($1, 1, now() + $2::interval)
on conflict (bucket) do update set
  count    = case when rate_limits.reset_at < now() then 1 else rate_limits.count + 1 end,
  reset_at = case when rate_limits.reset_at < now() then now() + $2::interval
                  else rate_limits.reset_at end
returning count, reset_at, blocked_until;
```

| Action | Bucket | Limit |
|---|---|---|
| Login | `login:<sha256(email-or-username \| ip_hash)>` | 10 / 15 min, then 30 min block |
| Signup | `signup:<ip_hash>` | 5 / hour |
| Username availability check | `uname:<ip_hash>` | 60 / hour |
| Send a letter | `send:<ip_hash>` and `send:<session_id>` | 20 / hour, 10 / 10 min |
| Password change | `pwd:<user_id>` | 5 / hour |

`ip_hash = hmac_sha256(IP_HASH_SECRET, ip)`. Raw IPs are never stored with messages and never leave this table.

### 5.4 Email, verification, recovery

- Email is required at signup (recovery path), but **verification is deferred to Phase 6/7** so the MVP needs no email provider.
- Schema already has `email_verified_at` and `password_resets`, so turning it on later is additive.
- Recommended provider when needed: Resend (free tier), one template for verify, one for reset. Reset tokens: 32 bytes, stored hashed, 30-minute expiry, single use, invalidate all sessions on use.
- Until then: no "forgot password" link, or a link that says "contact the operator". Do not ship a dead button.

### 5.5 Why not Neon Auth / Auth0 / Clerk

| Option | Verdict |
|---|---|
| **Built-in (chosen)** | Our own auth code runs in Netlify Functions and stores users/sessions in Neon. No external auth server, no extra host, no `NEON_AUTH_URL`-style misconfiguration. Full control of username-first signup, rate limits, and the exact cookie. ~400 lines of code we can test |
| Neon Auth (Managed Better Auth) | Good product, free to 60k MAU, but adds a hosted auth dependency, a client SDK, and a second source of truth for user IDs. It is also what the previous attempt tripped over. Keep as plan B if email verification/social login become a priority |
| Auth0 | Overkill, separate tenant config, and already abandoned once in this repo |
| Supabase/other BaaS | Replaces the Neon decision the user made |

---

## 6. API contract

All responses are JSON. Errors are `{ "error": { "code", "message", "fields"? } }`. All mutations require `Content-Type: application/json` and a same-origin `Origin` header.

| Method | Path | Auth | Request | Success | Notes |
|---|---|---|---|---|---|
| POST | `/api/auth/signup` | – | `{username,email,password}` | `201 {user}` + cookie | 409 on username/email taken; 400 with `fields` |
| POST | `/api/auth/login` | – | `{identifier,password}` | `200 {user}` + cookie | Generic `Invalid credentials`; 429 with `Retry-After` |
| POST | `/api/auth/logout` | session | – | `204` | Clears cookie |
| GET | `/api/auth/me` | session | – | `200 {user}` | 401 if none |
| GET | `/api/username?u=` | – | – | `200 {available,reason}` | Debounced from signup form |
| GET | `/api/u/:username` | – | – | `200 {username,displayName,bio,avatarEmoji,acceptingMessages}` | Public; never email |
| POST | `/api/messages` | – | `{recipient,body,sessionId,website,recaptchaToken?}` | `201 {id}` | Resolves recipient server-side; 404 unknown; 403 closed; honeypot → fake 201 |
| GET | `/api/messages?limit=50&cursor=&q=&filter=` | session | – | `200 {messages,nextCursor}` | Owner-scoped, keyset pagination |
| GET | `/api/stats` | session | – | `200 {total,unread,today,week,uniqueWriters}` | `inbox_stats` view |
| PATCH | `/api/messages/:id` | session | `{read?,archived?}` | `200 {message}` | 404 unless `recipient_id = user.id` |
| DELETE | `/api/messages/:id` | session | – | `204` | Soft delete (`deleted_at`) |
| PATCH | `/api/account` | session | `{displayName,bio,avatarEmoji,acceptingMessages}` | `200 {user}` | Validated lengths |
| POST | `/api/account/username` | session | `{username,password}` | `200 {user}` | 30-day cooldown; reserves old name 30 days |
| POST | `/api/account/password` | session | `{currentPassword,newPassword}` | `204` | Revokes other sessions |
| DELETE | `/api/account` | session | `{password}` | `204` | Cascades letters; releases username |
| GET | `/api/health` | – | – | `200 {ok,schema,db}` / `503` | Uptime + missing-table diagnosis |

Function files (Netlify Functions 2.0, `export default (req, context) => Response`):

```
netlify/functions/
├── letter.mjs        config.path = "/l/:username" (public /:username rewrites here)
├── api-auth.mjs      /api/auth/*  (signup, login, logout, me)
├── api-username.mjs  /api/username, /api/u/:username
├── api-messages.mjs  /api/messages, /api/messages/:id
├── api-account.mjs   /api/account, /api/account/username, /api/account/password
├── api-stats.mjs     /api/stats
├── api-health.mjs    /api/health
└── cleanup.mjs       scheduled daily: expired sessions, old rate-limit rows
```

Grouping by domain keeps the file count small while letting each function declare its own paths and methods. Shared code lives in `netlify/lib/` (`db.mjs`, `auth.mjs`, `http.mjs`, `validate.mjs`, `ratelimit.mjs`, `render-letter.mjs`) and is bundled into each function by esbuild.

### 6.1 Pagination and search

Keyset pagination on `(created_at, id)`:

```sql
select id, body, sender_session_id, created_at, read_at, is_archived
from messages
where recipient_id = $1
  and deleted_at is null
  and ($2::timestamptz is null or (created_at, id) < ($2, $3))
order by created_at desc, id desc
limit $4 + 1;
```

Return 51 rows internally, emit 50 + `nextCursor` (base64 of `created_at|id`). Search adds `body ilike '%' || $q || '%'`; at this scale a sequential scan is fine, and `pg_trgm` can be added later if needed.

### 6.2 Sending a letter

1. Honeypot `website` non-empty → return the same `201` as success, insert nothing (do not teach bots).
2. Validate body: NFC normalize, strip C0 controls except `\n`/`\t`, trim, 1–2,000 characters.
3. Rate limit by IP hash and by `sessionId`.
4. Look up `users` by `username`, `is_active`, `accepting_messages`; 404 / 403 accordingly.
5. Insert with `recipient_id`, `body`, `sender_session_id`. Never accept a `recipient_id` from the client.
6. Optional reCAPTCHA v3 when `RECAPTCHA_SECRET_KEY` is set; fail closed on a present-but-invalid token, skip when unset.

---

## 7. Frontend changes, file by file

New tree:

```
public/
├── index.html          landing + claim-a-link form
├── signup.html         account creation
├── login.html          credentials login
├── dashboard.html      letterbox (rewritten auth + data layer)
├── settings.html       profile / link / password / delete
├── onboard.html        user guide (rewritten)
├── 404.html            paper-styled not found
├── _redirects
├── _headers
├── css/
│   ├── tokens.css      :root palette extracted from dashboard.css
│   ├── letter.css      today's styles.css
│   ├── app.css         shared cards, buttons, forms, toasts
│   └── dashboard.css   letterbox (mostly unchanged)
├── js/
│   ├── api.mjs         fetch wrapper, content-type check, ApiError, field errors
│   ├── auth.mjs        signup/login/logout/me + redirect guard
│   ├── letter.mjs      letter form, draft, counter
│   ├── dashboard.mjs   letterbox (rewritten data layer)
│   ├── settings.mjs
│   └── share.mjs       Web Share + fallback modal
├── vendor/
│   └── html2canvas.min.js   self-hosted (CSP + reliability)
└── og-default.png
```

| File | Change |
|---|---|
| `index.html` | No hardcoded username. Hero explains the product; username field claims a link → `/signup?u=…`; "log in" link; sample letter; footer links to `/onboard`, privacy |
| `signup.html` | Username + live availability, email, password, confirm. Same `.auth-card` paper style from `dashboard.css` |
| `login.html` | One identifier field (email **or** username) + password. Honor safe `next` only (`^\/(?!\/)`) |
| `dashboard.html` | Remove step 1 / step 2 auth screens entirely. Header shows `@username`, copy-link button, settings, logout. Add "Load more" and a share-link empty state |
| `settings.html` | New. Display name, bio, avatar emoji, accepting-messages toggle, username change, password change, delete account |
| `onboard.html` | Rewrite: "How your letterbox works" (claim link, share it, read letters, privacy). Remove fork/deploy/Apps Script instructions; keep a short "run your own instance" link if desired |
| `js/dashboard.js` | Delete `AUTH_KEY`, PIN flow, localStorage token, `checkAuth` timer. `GET /api/auth/me` on boot; 401 → `/login?next=/dashboard`. Keep modal/share/PNG logic, move fetch calls behind `api.mjs`, use `textContent` (already safe) |
| `js/main.js` | Rename to `letter.mjs`. Read profile from the page (embedded JSON or `data-*`), namespace drafts `urochithi_draft:<username>`, count with `[...text].length`, POST to `/api/messages` |
| `js/config.js` | Delete. No build-time username, no hardcoded site URL (use `location.origin`), no public reCAPTCHA key in a global (inject via a tiny `/api/config` or a meta tag) |
| `css/*` | Extract tokens; no visual redesign. Remove inline `style=""` from HTML/JS (CSP), move the share modal's inline styles into `app.css` |

Accessibility and UX details that matter here:

- `autocomplete="username|email|current-password|new-password"`, real `<label>`s, `aria-live="polite"` error regions.
- Disable submit while pending; keep the current loading copy.
- Dashboard empty state includes the shareable link and a copy button — that is the main growth action.
- Toasts for copy/save/delete with undo where cheap (archive/delete are soft).

---

## 8. Configuration and infrastructure

### 8.1 `netlify.toml` (stop ignoring it)

```toml
[build]
  publish   = "public"
  functions = "netlify/functions"

[build.environment]
  NODE_VERSION = "22"

[functions]
  node_bundler = "esbuild"
```

- Publish only `public/`; `netlify/`, `db/`, `scripts/`, `docs/` stay out of the CDN.
- Node 22 locally and in CI (`.nvmrc`); Netlify falls back to Node 24 for functions if the build version is not a valid Lambda runtime. Verify the runtime in the first preview deploy.
- Add `netlify.toml`, `package.json`, `package-lock.json` back to git (remove the `.gitignore` entries).

### 8.2 `public/_headers`

```
/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Content-Security-Policy: default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self' https://www.google.com https://www.gstatic.com; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://www.google.com

/dashboard
  Cache-Control: no-store
/login
  Cache-Control: no-store
/signup
  Cache-Control: no-store
/settings
  Cache-Control: no-store
```

`html2canvas` is self-hosted, so `script-src 'self'` is enough for it. Google Fonts is the only style/font exception; self-hosting the woff2 files later would let the CSP tighten to `'self'` only.

### 8.3 Environment variables

| Variable | Required | Used by | Notes |
|---|---|---|---|
| `DATABASE_URL` | yes | all functions | Neon **pooled** connection string (`...-pooler...`) |
| `IP_HASH_SECRET` | yes | rate limiting | 32+ random chars; rotating it only resets rate limits |
| `RECAPTCHA_SECRET_KEY` | no | send + login | When unset, verification is skipped cleanly |
| `RESEND_API_KEY` | phase 6 | verification/reset | Not needed for the MVP |
| `SITE_URL` | no | emails/OG | Defaults to the request origin when absent |
| `AWS_LAMBDA_JS_RUNTIME` | only if pinning | Netlify | Set in UI, not `netlify.toml` |

Deleted/replaced: `DASHBOARD_PIN`, `GSCRIPT_URL`, `TIME_PIN_ALGORITHM`, `RECAPTCHA_SECRET_KEY` (replaced by same name, new meaning), `NEON_AUTH_URL`.

### 8.4 Neon setup

- One Neon project, two branches: `main` (production) and `dev` (local/staging). Deploy Previews use `dev` or a throwaway branch.
- Free plan is enough to start: 100 CU-hours/project/month, 1 GB storage, 5 GB egress, 6 h point-in-time restore, 10 branches.
- Use the pooled connection string. The HTTP driver opens no long-lived connections, so there is no pool sizing to tune.
- `npm run migrate` applies `db/migrations/*.sql` in lexical order and records each version in `schema_migrations`. It is safe to re-run.
- Enable a manual snapshot before the production import (free plan allows one).

### 8.5 Local development

```bash
npx netlify-cli@latest dev        # serves public/ + functions on http://localhost:8888
npm run migrate                   # against the Neon dev branch
npm test                          # node --test, no framework
```

`.env` (git-ignored) with the dev branch URL. `netlify dev` injects env vars into functions; no need for `dotenv`.

---

## 9. Migrating the existing Google Sheet

`scripts/import-sheets.mjs`:

1. `GET GSCRIPT_URL` (the Apps Script already returns `{messages:[{timestamp,message,sessionId}]}`) or accept a CSV export.
2. Create/ensure the owner account `hello2himel` (email from the operator) with a one-time random password printed to the console and a forced change on first login.
3. Insert rows in batches of 500, mapping `timestamp → created_at`, `message → body`, `sessionId → sender_session_id`, `recipient_id = owner.id`, and a deterministic `legacy_ref` (e.g. `sha256(timestamp|sessionId|message)`).
4. `on conflict (legacy_ref) do nothing` → re-runs are idempotent.
5. Verify: row count equals sheet count, min/max timestamps match, 10 random spot checks, no `legacy_ref` collisions.
6. Keep the Sheet read-only for 30 days as the rollback copy.

The import is a one-off script, not part of the deployed functions.

---

## 10. Security and privacy checklist

- [ ] Passwords hashed with scrypt; never logged; never returned by any API.
- [ ] Session tokens hashed at rest; `HttpOnly` + `Secure` + `SameSite=Lax` cookie; rotation on login; revoke on password change/delete.
- [ ] Every inbox query includes `recipient_id = session.user.id`; no endpoint accepts a recipient ID from the client.
- [ ] CSRF: `SameSite=Lax` + `Origin` check + JSON-only mutations.
- [ ] Rate limits persisted in Postgres, keyed by hashed IP/email, with cleanup.
- [ ] Constant-ish login timing (dummy scrypt on unknown user).
- [ ] Username/email enumeration: signup must reveal conflicts (UX), login must not; reset must always "succeed".
- [ ] Input validation server-side for every field, mirrored client-side for UX only.
- [ ] Output as text (`textContent` / `escapeHtml`), never `innerHTML` with user data.
- [ ] CSP, HSTS, `nosniff`, `frame-ancestors 'none'`, no inline scripts/styles.
- [ ] No secrets in `public/`; no `DASHBOARD_PIN` anywhere.
- [ ] Soft-delete messages; hard-delete account on request.
- [ ] Privacy copy rewritten honestly:
  - recipients now have accounts → email is collected;
  - senders stay anonymous → no account, no name, no email;
  - a **salted hash** of the sender IP is kept up to 24 h for abuse prevention, never linked to a letter;
  - existing claims of "no IP addresses at all" must be corrected.
- [ ] Data retention: rate-limit rows purged daily; sessions expired; deleted letters purged after 30 days (or immediately — pick one and state it).

Threats explicitly out of scope for v1: sophisticated sybil/spam at scale, CSAM/illegal-content workflow, court-order process, enterprise SSO. Note them in the readme so they are conscious deferrals, not surprises.

---

## 11. Testing strategy

### 11.1 Routing matrix (deploy preview, run before every release)

| Request | Expected |
|---|---|
| `GET /` | 200, landing |
| `GET /dashboard` | 200, dashboard shell (static wins over `/:username`) |
| `GET /hello2himel` | 200, letter page with that username in title + OG |
| `GET /no-such-user` | 404, paper 404 page |
| `GET /Hello2Himel` | 301 → `/hello2himel` |
| `GET /css/letter.css` | 200, CSS (static wins) |
| `GET /api/health` | 200 JSON |
| `POST /api/messages` | JSON, never HTML |
| `GET /dashboard.html` | 301 → `/dashboard` |
| `GET /some/deep/path` | 404 page |

This is the test that proves the `/:username → /l/:username` rewrite and the app-page rewrites behave as assumed. If a single-segment path reaches the letter function instead of the app, reorder `public/_redirects`; the app rewrites must come first.

### 11.2 Automated

- **Unit (`node --test`)**: username/email/password validators, cursor encode/decode, scrypt hash/verify/upgrade, rate-limit decision function, HTML escaping in the letter template, `safeNext` redirect validation.
- **Integration (Neon `dev` branch)**: signup → login → cookie → submit → dashboard; user A cannot read/patch/delete user B's messages; duplicate username/email; login lockout; closed letterbox; honeypot; pagination boundaries.
- **E2E (Playwright, optional)**: two browsers, two accounts, send from one, read from the other, share link, mobile viewport.
- **Smoke (`scripts/smoke.mjs`)**: hits `/api/health`, signs up a throwaway user with a timestamped name, sends a letter, reads it, deletes the account.

### 11.3 Manual checks

Cookie flags in DevTools, `Cache-Status` on the letter page, CSP violations console, OG preview via a share debugger, Lighthouse mobile, keyboard-only signup/login.

---

## 12. Phases, deliverables, acceptance

| Phase | Work | Effort | Acceptance |
|---|---|---|---|
| **0. Scaffold** | `public/` move, `netlify.toml`, `_redirects`, `_headers`, `package.json`, fix `.gitignore`, lockfile, `.nvmrc`, CI-free deploy preview | 0.5 d | Preview deploys; `/` and `/dashboard` still work; functions source not fetchable |
| **1. Data layer** | `db/migrations/001_init.sql`, `scripts/migrate.mjs`, `netlify/lib/db.mjs` | 0.5 d | `npm run migrate` twice → no errors; tables/indexes present on `dev` |
| **2. Accounts** | scrypt, sessions, signup/login/logout/me, rate limits, signup/login pages, username availability | 1.5 d | Two accounts; cookie is `HttpOnly`; 11th wrong password → 429; `/api/auth/me` 401 after logout |
| **3. Letter links** | `letter.mjs` SSR + 404 + closed state + OG, `POST /api/messages`, `letter.mjs` client | 1 d | `/newuser` sends to the right inbox; unknown 404; honeypot inserts nothing; cached response |
| **4. Dashboard + settings** | session auth, server pagination/search, stats, read/archive/delete, profile/username/password/delete | 1.5 d | Isolation tests pass; 500 letters paginate; stats match SQL; share link correct |
| **5. Legacy import** | `import-sheets.mjs`, owner account, verification report | 0.5 d | Counts/timestamps match; re-run is a no-op; owner can log in and read old letters |
| **6. Hardening** | CSP/headers, CSRF, reCAPTCHA, cleanup function, privacy page, readme/onboard rewrite, tests | 0.5 d | Checklist §10 done; no `DASHBOARD_PIN`/`GSCRIPT_URL`; `npm test` green |
| **7. Cutover** | prod env vars, smoke, custom domain, rollback drill | 0.5 d | Smoke green on the real domain; rollback to previous deploy proven |

Total ≈ 6.5 days. Phases 0–4 are the real product; 5–7 are safety.

---

## 13. Cutover and rollback

1. **Freeze writes** to the Sheet (or accept the last few rows and import them twice — the import is idempotent).
2. Deploy the new site to a preview with the `dev` branch; run the routing matrix + smoke.
3. Create the production Neon branch; run migrations; create the owner account; import; verify counts.
4. Set production env vars; deploy to production; run smoke on the `netlify.app` URL.
5. Point the custom domain; verify HTTPS, OG preview, and `/api/health`.
6. Keep the old deploy and the Sheet for 30 days.

**Rollback:** Netlify deploy rollback is instant and keeps the previous build; the old PIN/Sheets functions remain in git history. Database rollback uses Neon's 6-hour point-in-time restore (free plan) — take a manual snapshot before the import. Do not delete the Sheet until 30 days after cutover.

---

## 14. Cost and limits (as of Nov 2026)

| Resource | Free allowance | Expected at ~1k users / 20k views / 2k letters per month |
|---|---|---|
| Netlify bandwidth | 100 GB | < 5 GB |
| Netlify function invocations | 125,000 / month | ~25k uncached; far less with the 60 s letter-page cache |
| Netlify build minutes | 300 / month | a few minutes per deploy |
| Neon compute | 100 CU-hours / project | well under, scales to zero when idle |
| Neon storage | 1 GB / project | ~500k letters at 2 KB each |
| Neon egress | 5 GB / project | a few hundred MB |
| Neon PITR | 6 hours | enough for launch; upgrade if data becomes precious |

Both free tiers are sufficient for launch. The first things to outgrow are Netlify invocations (mitigated by caching) and Neon storage (1 GB).

---

## 15. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `/:username` rewrite shadows app routes | Broken dashboard/login | App-page 200 rewrites before `/:username`; static shadowing; §11.1 matrix on deploy |
| Function-rendered letter page burns invocations | Quota | `Netlify-CDN-Cache-Control: public, durable, max-age=60, stale-while-revalidate=300`; measure `Cache-Status` |
| Username squatting / impersonation | Trust | Reserved list, 3–30 chars, report/rename path, 30-day cooldown |
| No password reset at launch | Locked-out users | Launch with verification/reset in the same phase if the audience is public; otherwise state the limitation |
| Spam floods an inbox | Product death | Postgres rate limits, honeypot, optional reCAPTCHA, per-recipient blocking (phase 2) |
| Cold starts + Neon scale-to-zero | Slow first request | HTTP driver, 60 s page cache, small queries; acceptable at this scale |
| XSS via letters | Account takeover | Plain text only, `textContent`, CSP, no `innerHTML` with user data |
| Accidental cross-tenant read | Catastrophic | Every query filtered by `recipient_id` from the session; integration test asserts A≠B |
| `netlify.toml` still ignored / root publish | Source exposure, config drift | Phase 0 explicitly fixes `.gitignore` and sets `publish = "public"` |
| Stale branches confuse contributors | Wrong code reused | Delete the four `copilot/*` branches after this plan is accepted; note lessons in §1.2 |
| Vendor CDN compromise (html2canvas) | XSS on dashboard | Self-host the file |

---

## 16. Decisions needed

Defaults in **bold**; if you say "go", I will build the bold ones.

1. **Auth model:** **built-in email + password** (our code in Netlify Functions, users in Neon — no extra host) vs Neon Auth vs magic link only.
2. **Email at launch:** **required but unverified, no reset link yet** (fastest) vs wire Resend now and ship verification + reset in v1.
3. **Letter page:** **function-rendered for real 404s + per-user OG previews** (recommended) vs static rewrite (cheaper, generic previews).
4. **Legacy data:** **import the Sheet into `hello2himel`** vs start empty.
5. **Username changes:** **allowed with a 30-day cooldown** vs immutable.
6. **Search/SEO:** **`noindex` on letter pages** (less scraping, OG still works) vs indexable letterboxes.

---

## 17. What gets deleted

```
netlify/functions/verify-static-pin.js
netlify/functions/verify-time-pin.js
netlify/functions/get-messages.js
netlify/functions/submit.js          (replaced by api-messages.mjs)
netlify/functions/rate-limiter.js    (replaced by Postgres rate limits)
netlify/functions/recaptcha-verify.js (kept, rewritten as lib/recaptcha.mjs)
js/config.js                         (username/siteUrl/recaptcha key globals)
```

Plus: `DASHBOARD_PIN`, `GSCRIPT_URL`, `TIME_PIN_ALGORITHM` env vars, the Apps Script instructions in `readme.md` and `onboard.html`, and the four stale `copilot/*` branches.


---

## 18. Implementation notes and deviations

The build follows this plan closely. Where reality differed:

1. **Rate limiting is fixed-window only.** The plan's exponential backoff and
   `blocked_until` column were dropped; `rate_limits(bucket, count, reset_at)`
   with an atomic upsert is simpler, survives cold starts, and is enough at this
   size. Limits: signup 5/h, login 10/15m, send 30/h per IP and 12/10m per
   session, import 10/h, password/username changes 5–10/h.
2. **`username_history` is a table**, not just a cooldown column. Released names
   are reserved for 30 days so shared links cannot be silently taken over.
3. **Email verification and reset are deferred.** The `password_resets` table and
   `email_verified_at` column exist, but v1 ships an operator script
   (`scripts/reset-password.mjs`) instead of an email provider. The login page
   says so instead of showing a dead "forgot password" button.
4. **reCAPTCHA is optional in both directions.** Both `RECAPTCHA_SITE_KEY` and
   `RECAPTCHA_SECRET_KEY` must be set; `/api/config` gives the public key to
   static pages and the SSR letter page embeds it. With either missing, the
   server skips verification rather than blocking signups.
5. **Integration tests use PGlite**, an in-process Postgres, rather than a Neon
   branch. It applies the real migration and drives the real handlers, so SQL,
   ownership checks, pagination, and import are exercised on every `npm test`.
   The real Neon HTTP driver is only exercised by `scripts/smoke.mjs` and by the
   first deploy; the driver API used (`.query(text, params)`) is documented.
6. **CSV import is chunked on the client** (400 rows per request) and re-validated
   on the server (1,000 rows / 4 MB per request). The unique `legacy_ref` makes
   re-uploads idempotent.
7. **The letter page cache is 60 s durable + 300 s stale-while-revalidate.** This
   keeps the SSR 404/OG behaviour cheap without making profile edits feel broken.
8. **No global admin panel.** The operator uses Neon's SQL editor plus the
   scripts in `scripts/`. This is a conscious v1 deferral.
9. **Node is pinned to 22** (`netlify.toml`, `.nvmrc`, `engines`) and deploys use
   `NPM_FLAGS=--omit=dev` so the PGlite dev dependency is not installed in
   production.
10. **Routing changed twice after the first live deploy.** Neither
    `config.path = "/:username"` nor a root `/*` wildcard was invoked by Netlify
    on this site; single-segment requests fell through to the catch-all 404. The
    final shape is a private function path `/l/:username`, with
    `public/_redirects` rewriting the clean `/:username` URL to it. App routes
    are rewritten to their HTML files first, so they always win, and real static
    files shadow the username rule. The public URL stays `domain.com/name`.
11. **The first migration resets legacy tables.** The earlier Neon experiment
    created `users`/`messages` without ownership columns. Because migration
    `001_init.sql` uses `create table if not exists`, it would have silently
    kept an incompatible table. It now drops the legacy tables first; old
    letters are imported afterwards from CSV/Sheets.
