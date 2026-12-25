-- One private, idempotently admitted illustration request per selector identity.
set local lock_timeout = '3s';

create table story_memory_art (
  request_key text primary key check (request_key ~ '^[0-9a-f]{64}$'),
  story_id uuid not null references story (id) on delete cascade,
  chapter integer not null check (chapter > 0),
  state text not null check (state in ('queued', 'drawing', 'ready', 'failed', 'held')),
  style_id text not null check (style_id ~ '^[a-z][a-z0-9-]{0,39}$'),
  style_version integer not null check (style_version > 0),
  rating text not null check (rating in ('everyone', 'teens', 'adults')),
  piece_key uuid not null unique,
  claim_token uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint story_memory_art_claim_matches_state
    check ((state = 'drawing') = (claim_token is not null))
);

create index story_memory_art_story_chapter_idx
  on story_memory_art (story_id, chapter);
create index story_memory_art_queued_idx
  on story_memory_art (created_at, request_key)
  where state = 'queued';
create index story_memory_art_drawing_idx
  on story_memory_art (updated_at)
  where state = 'drawing';
