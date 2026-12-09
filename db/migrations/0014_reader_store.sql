-- A signed-in reader's library, kept so it follows them between browsers (docs/AUTH.md section 4B). One row per
-- localStorage key the browser syncs; `value` is the string the browser keeps. The server validates every write
-- (src/library/schema.ts); these checks are the last line.
create table reader_store (
  user_id text not null references auth_user (id) on delete cascade,
  key text not null check (char_length(key) <= 200),
  value text not null check (octet_length(value) <= 16384),
  -- An edition's readAt (ms since 1970), kept apart so the newer edition wins without parsing the JSON; null for other keys.
  read_at bigint,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);
