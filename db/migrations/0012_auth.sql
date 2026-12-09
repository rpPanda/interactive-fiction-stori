-- Accounts, kept by Better Auth (src/auth/server.ts maps its model and field names onto these tables and columns).
-- Ids are text because Better Auth makes its own. Emails are stored lowercase, and the index on lower(email) holds
-- that even if a row is written some other way.
create table auth_user (
  id text primary key,
  name text not null,
  email text not null unique,
  email_verified boolean not null default false,
  image text,
  -- Rights live on the row and are set only by scripts (npm run auth:grant), never by sign-up input or an email match.
  -- user: a reader; admin: the owner. site_keys: may build and write on the site's own model keys.
  role text not null default 'user' check (role in ('user', 'admin')),
  site_keys boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index auth_user_email_lower_idx on auth_user (lower(email));

create table auth_session (
  id text primary key,
  user_id text not null references auth_user (id) on delete cascade,
  token text not null unique,
  expires_at timestamptz not null,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index auth_session_user_idx on auth_session (user_id);

-- One row per way of signing in: provider_id 'credential' holds a password hash, 'google' a linked Google account.
create table auth_account (
  id text primary key,
  user_id text not null references auth_user (id) on delete cascade,
  account_id text not null,
  provider_id text not null,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index auth_account_user_idx on auth_account (user_id);

create table auth_verification (
  id text primary key,
  identifier text not null,
  value text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index auth_verification_identifier_idx on auth_verification (identifier);

-- Sign-in and sign-up attempts per client and path; last_request is in milliseconds.
create table auth_rate_limit (
  id text primary key,
  key text not null unique,
  count integer not null,
  last_request bigint not null
);
