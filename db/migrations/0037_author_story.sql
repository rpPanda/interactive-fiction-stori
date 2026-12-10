-- A candidate story an author asks for from a premise of their own. A request is a row here, never a story_plan_pool row, so it
-- is not on the shelf, not counted, and not begun by a reader: a reader cannot reach it until its author publishes the story.
-- The pin is the world's version when the request was made; a plan that no longer fits it is refused, not kept. The request
-- key makes a repeated request the same request. genre is the one the author picked (the world offers it); tone is the author's
-- pick for this story, null for the world's own. claimed_until is the run holding the candidate, so one run at a time does its
-- paid work. state: planning, then writing once planned, then ready or failed. attempts
-- counts planning tries (bounded in the service), and problems says why a try failed. plan is the planned story (its placeholder
-- protagonist, as a shelf title's is) and story_id its template story, written once ready. published_at and pool_id are set
-- when the author puts the story on the shelf: the one story_plan_pool row that makes it a title readers can begin.
-- Rollback: drop table author_story; (additive only; nothing else refers to it, and no grants are made).
create table author_story (
  id uuid primary key,
  world_id uuid not null references world (id),
  author_id text references auth_user (id) on delete set null,
  request_key uuid not null,
  premise text not null check (char_length(premise) between 1 and 300 and premise !~ '[\r\n]'),
  genre text not null check (genre ~ '^[a-z][a-z0-9-]{0,39}$'),
  tone text check (tone in ('light', 'wry', 'tense', 'dark')),
  state text not null default 'planning' check (state in ('planning', 'writing', 'ready', 'failed')),
  world_seq bigint not null,
  plan jsonb,
  story_id uuid references story (id),
  attempts integer not null default 0 check (attempts between 0 and 2),
  claimed_until timestamptz,
  claim_token uuid,
  problems jsonb,
  published_at timestamptz,
  pool_id uuid references story_plan_pool (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (world_id, request_key),
  check ((published_at is null) = (pool_id is null))
);
create index author_story_active_idx on author_story (world_id) where state in ('planning', 'writing');
