# 📬 Urochithi

Anonymous letters, one letterbox per person.

Claim a link like `urochithi.com/yourname`, share it, and anyone can write to you
without an account, a name, or an email. Only the owner can open the dashboard.
The whole product is one Netlify site backed by Neon Postgres.

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/hello2himel/urochithi)

---

## How it is put together

| Layer | Choice |
|---|---|
| Hosting | Netlify (static files + Functions 2.0) |
| Database | Neon Postgres via `@neondatabase/serverless` over HTTP |
| Accounts | Built-in email + password. `scrypt` hashes, DB-backed sessions in an `HttpOnly` cookie |
| Frontend | Vanilla HTML/CSS/JS. No framework, no build step |
| Letter page | Server-rendered by a function for real 404s and per-user link previews, then CDN-cached |

```
Browser
  ├── /                    public/index.html                 (CDN)
  ├── /signup /login       public/*.html                     (CDN)
  ├── /dashboard /settings public/*.html + /api/auth/me      (CDN + API)
  ├── /:username           netlify/functions/letter.mjs      (SSR, cached 60s)
  └── /api/*               netlify/functions/api-*.mjs       (JSON)
                                   │
                          @neondatabase/serverless (HTTP)
                                   │
                              Neon Postgres
                    users / sessions / messages / rate_limits
```

### URLs

| URL | What it is |
|---|---|
| `/` | Landing page and the claim-a-link form |
| `/signup` | Create an account and claim a username |
| `/login` | Email **or** username + password |
| `/dashboard` | The owner's letterbox, search, filters, archive, delete |
| `/settings` | Profile, link change, password change, delete account |
| `/:username` | The public letter page people share |
| `/onboard` | User guide and privacy note |
| `/api/*` | JSON API |

`/:username` is rewritten by `public/_redirects` to `/l/:username`, which is the
letter function's private path. The app pages (`/dashboard`, `/login`, `/signup`,
`/settings`, `/onboard`) have explicit 200 rewrites **before** that rule, so they
always win. Keep those rules in that order.

### Theme

Every page has a light/dark theme. It follows the system preference by default,
the sun/moon toggle saves the choice in `localStorage`, and the public letter
page follows the same stored/system preference. The palette and the anti-slop
rules are documented in `docs/ui-direction.md`; colours live in
`public/css/tokens.css` and icons in `public/assets/icons.svg`.

---

## Local development

### 1. Requirements

- Node.js 22+ (`.nvmrc` is included)
- A Neon project (free plan is fine)

### 2. Install

```bash
npm install
cp .env.example .env
```

### 3. Create the database

In the Neon console, copy the **pooled** connection string (the host contains
`-pooler`) into `DATABASE_URL`.

```bash
npm run migrate
```

This applies `db/migrations/*.sql` once each and records versions in
`schema_migrations`. It is safe to run again.

> **Fresh-start note:** `001_init.sql` drops the legacy `users` / `messages`
> tables left by earlier Neon experiments, because that schema had no ownership
> columns. Old letters live in Google Sheets or a CSV export, so import them
> **after** migrating. Export anything you care about from Neon first.

### 4. Run the site

```bash
npm run dev          # npx netlify-cli dev
```

Open <http://localhost:8888>. Create an account, claim a username, then open
`http://localhost:8888/yourname` in a private window to send yourself a letter.

> `npm run dev` downloads the Netlify CLI on first use. You can also install it
> globally with `npm i -g netlify-cli`.

### 5. Tests

```bash
npm test             # unit + integration (PGlite, no database needed)
npm run check        # syntax-check every .mjs file
```

The integration suite boots an in-process Postgres (`@electric-sql/pglite`),
applies the real migration, and drives the real handlers: signup, login,
sessions, sending, owner isolation, pagination, CSV import, stats, account
deletion. It is dev-only and is not deployed.

---

## Deploying to Netlify

1. Push the repository to GitHub.
2. In Netlify: **Add new site → Import an existing project**.
3. Build settings come from `netlify.toml` (`publish = "public"`,
   `functions = "netlify/functions"`). There is no build command.
4. Add environment variables under **Site configuration → Environment
   variables**:

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | Neon **pooled** connection string |
| `IP_HASH_SECRET` | yes | 32+ random chars; salts IP hashes used only for rate limiting |
| `RECAPTCHA_SITE_KEY` | no | Enables reCAPTCHA v3 when paired with the secret |
| `RECAPTCHA_SECRET_KEY` | no | Server-side reCAPTCHA key |
| `SITE_URL` | no | Absolute site URL; defaults to the request origin |

Generate the secret with:

```bash
openssl rand -base64 32
```

> **Deploy previews:** point preview builds at a Neon **dev branch**, or scope
> `DATABASE_URL` to the Production deploy context. Otherwise every pull request
> writes test accounts into the production database. Neon's free plan includes
> 10 branches, so this costs nothing.


5. Deploy.
6. Run the migration against the production database **once**, from your
   machine:

```bash
DATABASE_URL="postgresql://...-pooler..." npm run migrate
```

7. Add a custom domain if you have one, then set `SITE_URL` to it and redeploy.
8. Run the smoke test:

```bash
npm run smoke -- --url https://your-site.netlify.app
```

> The smoke test creates and deletes a throwaway account. It needs reCAPTCHA to
> be unset, or a token; easiest is to run it before enabling `RECAPTCHA_*`.

### Node version

`netlify.toml` pins `NODE_VERSION = "22"`. Netlify functions follow the build's
Node version. If you change it, keep it to a valid AWS Lambda runtime (20, 22,
24) and redeploy.

---

## Importing old letters (CSV / Google Sheets)

There are two ways in.

### From the dashboard

1. Export the old sheet: **File → Download → Comma-separated values (.csv)**.
2. Open `/dashboard` → **Import**.
3. Choose the file, check the preview, press **Import letters**.

Columns can be in any order and named `Timestamp`, `Message`, `Session ID`
(case-insensitive, underscores allowed). Headerless three-column files and
one-column message files also work. Rows are de-duplicated by a stable
fingerprint, so re-uploading the same file is a no-op. Large files are uploaded
in chunks; each request is capped at 4 MB / 1,000 rows.

### From the command line (initial migration)

For the very first import, when the owner account does not exist yet:

```bash
# Directly from the old Apps Script deployment
npm run import:sheet -- \
  --username hello2himel \
  --email owner@example.com \
  --url "https://script.google.com/macros/s/.../exec"

# Or from a CSV export
npm run import:sheet -- \
  --username hello2himel \
  --email owner@example.com \
  --csv ~/Downloads/urochithi.csv
```

The script creates the account if needed, prints a temporary password once, and
imports in batches. Re-running is safe.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Netlify dev server on port 8888 |
| `npm run migrate` | Apply pending SQL migrations |
| `npm test` | Unit + PGlite integration tests |
| `npm run check` | Syntax-check all hand-written JS |
| `npm run smoke -- --url <site>` | End-to-end smoke test against a running site |
| `npm run import:sheet -- ...` | One-off Google Sheet / CSV import |
| `npm run reset-password -- --username <name>` | Operator password reset, signs out every device |

`reset-password` prints a generated password. There is no automated
forgot-password email yet; this script is the supported recovery path.

---

## Data model

Six tables and one view (`db/migrations/001_init.sql`):

- **`users`** — username, email, `password_hash`, profile, `accepting_messages`.
  Usernames are lowercase, 3–30 chars, unique. Emails are unique.
- **`username_history`** — released usernames stay reserved for 30 days.
- **`sessions`** — only the SHA-256 hash of the cookie token is stored; absolute
  30-day expiry, 14-day idle expiry.
- **`messages`** — `recipient_id` foreign key, body (1–2,000 characters), sender
  session id, timestamps, soft delete, unique `legacy_ref` for imports.
- **`rate_limits`** — fixed-window counters for signup, login, username checks,
  sending, imports, and password operations.
- **`password_resets`** — reserved for the future email flow; unused in v1.
- **`inbox_stats`** — convenience view for admin queries.

Every inbox query filters by `recipient_id` taken from the session. The client
never names the inbox it is reading or writing to.

---

## Security and privacy

- Passwords: `scrypt` (N=32768, r=8, p=1), 64-byte key, per-password salt.
  Parameters are stored in the hash so they can be upgraded.
- Sessions: a 32-byte random token in a `__Host-` cookie (`HttpOnly`, `Secure`,
  `SameSite=Lax`). Only its SHA-256 hash is stored.
- CSRF: `SameSite=Lax`, a same-origin `Origin` check, and JSON-only mutations.
- Rate limits live in Postgres, not in process memory.
- Login always runs a scrypt comparison, even for unknown accounts, to avoid a
  timing oracle.
- Output is text, never HTML. The letter page escapes every user-controlled
  value; `Content-Security-Policy` is set in `public/_headers` and on SSR
  responses.
- Senders stay anonymous: no account, name, email, or IP stored with a letter.
  A salted, non-reversible IP hash is kept up to 24 hours in the rate-limit table
  only.
- Letter pages are `noindex` so they are shared, not scraped.
- Deleted letters are soft-deleted; deleting an account cascades to its letters
  and releases the username into the 30-day reservation.

### Known limitations (v1)

- No email verification and no automated password reset. Accounts are usable
  immediately; recovery is the operator script.
- No global admin panel or moderation queue. Use Neon's SQL editor.
- No block-a-sender or report flow yet.
- One `users` row per person; no organizations or multiple letterboxes per
  account.

---

## Project structure

```
urochithi/
├── public/                     # published to the CDN
│   ├── index.html              # landing / claim
│   ├── signup.html  login.html
│   ├── dashboard.html  settings.html
│   ├── onboard.html             # user guide + privacy
│   ├── 404.html
│   ├── _redirects  _headers
│   ├── css/                     # tokens, app, auth, dashboard, letter, settings
│   ├── js/                      # api, auth, theme, letter, dashboard, settings, csv
│   ├── icons.svg                # local sprite (no emoji controls)
│   └── vendor/html2canvas.min.js
├── netlify/functions/           # Functions 2.0 entry points
│   ├── letter.mjs               # /:username
│   ├── api-auth.mjs             # /api/auth/*
│   ├── api-messages.mjs         # /api/messages
│   ├── api-account.mjs          # /api/account/*
│   ├── api-username.mjs         # /api/username, /api/u/:username
│   ├── api-stats.mjs  api-import.mjs  api-config.mjs  api-health.mjs
│   └── cleanup.mjs              # daily scheduled cleanup
├── netlify/lib/                 # shared server code (db, auth, validate, …)
├── db/migrations/001_init.sql
├── scripts/                     # migrate, import, reset, smoke, check
├── tests/                       # node:test unit + PGlite integration
├── docs/migration-plan.md       # the design record
├── netlify.toml
└── package.json
```

---

## Troubleshooting

**`DATABASE_URL is not set`** — add it to `.env` (local) or Netlify env vars
(deployed), then redeploy. Functions read env at runtime; changing a variable
does not affect an already-running deploy.

**`IP_HASH_SECRET is not set`** — same as above. Auth and sending refuse to run
without it rather than storing unsalted IP hashes.

**Migrations fail with a syntax error** — the migration runner uses a WebSocket
connection so a file can contain multiple statements, and it switches to the direct
(non-`-pooler`) host automatically so `BEGIN`/`COMMIT` stay on one backend. Make
sure you are running `npm run migrate` on Node 22+ and that `DATABASE_URL` is a
full `postgresql://` URL.

**`/dashboard` shows the letter page / 404** — check `public/_redirects`: the
five app-page `200` rewrites must come before `/:username → /l/:username`. Then
check that `/l/:username` reaches `netlify/functions/letter.mjs`. The full
routing matrix is in `docs/migration-plan.md` §11.1.

**Signup returns 500** — check function logs. The most common causes are a
missing `DATABASE_URL`, a missing `IP_HASH_SECRET`, or migrations not applied.

**`/api/health` returns 503 with `missingTables`** — the Neon database is
reachable but the schema has not been applied. Run `npm run migrate` with the
same `DATABASE_URL` the site uses, then reload the page.

**reCAPTCHA blocks signup** — `RECAPTCHA_SITE_KEY` and `RECAPTCHA_SECRET_KEY`
must be set together. Remove both to disable it cleanly.

**Imported letters are missing** — the CSV probably used unexpected headers.
The importer accepts `Timestamp`/`Date`/`Time`, `Message`/`Letter`/`Text`/`Body`,
and `Session ID`/`Session`/`Sender`. Check the skipped-row messages shown in the
import dialog.

---

## Limits and cost

Both free tiers cover a small launch:

- Netlify: 100 GB bandwidth, 125k function invocations, 300 build minutes per
  month.
- Neon: 100 CU-hours compute, 1 GB storage, 5 GB egress, 6-hour point-in-time
  restore per project.

The letter page is CDN-cached for 60 seconds with the `durable` directive, so
public page views do not each cost an invocation. The first things to outgrow are
function invocations and Neon storage.

---

## License

MIT. See the original project at
[github.com/hello2himel/urochithi](https://github.com/hello2himel/urochithi).
