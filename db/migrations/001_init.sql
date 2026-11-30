-- ============================================================
-- Urochithi 3.0 — initial schema
-- Run with `npm run migrate`. Never run DDL per request.
-- ============================================================

-- Fresh start: the earlier prototype stored messages in Google Sheets and a
-- later experiment created a different Neon schema (users + messages without
-- ownership columns). Letters are imported from CSV/Sheets *after* this
-- migration, so clear any legacy tables left behind. This only runs once,
-- because the migration runner records the version.
drop view if exists inbox_stats cascade;
drop table if exists password_resets cascade;
drop table if exists rate_limits cascade;
drop table if exists username_history cascade;
drop table if exists sessions cascade;
drop table if exists messages cascade;
drop table if exists users cascade;

-- One row per person who owns a letterbox.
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

-- Usernames stay unavailable for a while after release, so an old shared
-- link cannot be silently taken over by somebody else.
create table if not exists username_history (
  username    text primary key,
  user_id     uuid references users(id) on delete set null,
  released_at timestamptz not null default now()
);

create index if not exists username_history_released_idx
  on username_history (released_at);

-- Login sessions. Only the SHA-256 hash of the cookie token is stored.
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

-- Letters. Ownership is recipient_id, never a username string.
create table if not exists messages (
  id                uuid primary key default gen_random_uuid(),
  recipient_id      uuid not null references users(id) on delete cascade,
  body              text not null,
  sender_session_id text,
  created_at        timestamptz not null default now(),
  read_at           timestamptz,
  is_archived       boolean not null default false,
  deleted_at        timestamptz,
  -- Stable fingerprint for CSV / Google Sheet imports. Making it unique is
  -- what makes re-uploading the same file a no-op.
  legacy_ref        text unique,

  constraint messages_body_len
    check (char_length(body) between 1 and 2000)
);

create index if not exists messages_inbox_idx
  on messages (recipient_id, created_at desc) where deleted_at is null;
create index if not exists messages_unread_idx
  on messages (recipient_id) where read_at is null and deleted_at is null;

-- Fixed-window counters. Replaces the old in-memory Map, which reset on
-- every cold start and was per-instance only.
create table if not exists rate_limits (
  bucket   text primary key,
  count    integer not null default 1,
  reset_at timestamptz not null
);

create index if not exists rate_limits_reset_idx on rate_limits (reset_at);

-- Reserved for the optional password-reset flow. Unused in v1.
create table if not exists password_resets (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists password_resets_user_idx on password_resets (user_id);

-- Handy for admin queries. The API computes "today" with the viewer's
-- timezone instead of the database default.
create or replace view inbox_stats as
select
  recipient_id,
  count(*) filter (where deleted_at is null)                          as total,
  count(*) filter (where deleted_at is null and read_at is null)      as unread,
  count(*) filter (where deleted_at is null
                     and created_at >= date_trunc('day', now()))      as today_utc,
  count(*) filter (where deleted_at is null
                     and created_at >= now() - interval '7 days')     as week,
  count(distinct sender_session_id)
    filter (where deleted_at is null)                                 as unique_writers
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
