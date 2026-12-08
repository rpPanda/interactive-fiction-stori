-- Story plans made ahead in the background, so a reader does not wait minutes for one. The protagonist's name is a
-- placeholder until a reader takes the plan.

create table story_plan_pool (
  id uuid primary key,
  world_id uuid not null references world (id),
  plan jsonb not null,
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  story_id uuid references story (id),
  -- The reader's browser sends one key per edition, so beginning twice (two tabs, a retry) gives the same story.
  begin_key text unique
);

create index story_plan_pool_free_idx on story_plan_pool (world_id, created_at) where taken_at is null;
