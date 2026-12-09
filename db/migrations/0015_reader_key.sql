-- A reader's own model key: one row per reader, the key encrypted so a copy of the database cannot read it.
-- Read only by src/keys/store.ts; nothing that feeds a page selects key_ciphertext or key_iv.
create table reader_key (
  -- The id from the reader's session: an anonymous browser's id, or an account's.
  reader_id text primary key check (length(reader_id) between 1 and 64),
  provider text not null check (provider in ('openai', 'anthropic', 'opencode')),
  -- AES-256-GCM output (the 16-byte tag is at its end) and the 12-byte IV used once for it.
  key_ciphertext bytea not null,
  key_iv bytea not null,
  -- Which master key sealed it (first 16 hex of its SHA-256), so a changed master key is noticed, not a crash.
  key_kid text not null,
  -- What the reader is shown to recognise the key: its known prefix, "…", and the last four characters.
  key_hint text not null,
  preset text not null check (preset in ('best', 'balanced', 'thrifty', 'custom')),
  -- The model id for each role: strong, prose and small.
  models jsonb not null,
  -- The reader's own monthly spend limit on this key; null means none.
  cap_usd numeric(8, 2) check (cap_usd > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
