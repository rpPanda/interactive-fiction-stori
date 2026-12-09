-- A story pins its world at one point in the world's log, so what it reads does not shift under it. The pin is the world's
-- latest published version, or its current seq when it was never published. Null for a story begun before pinning, which
-- keeps reading the live projection.
alter table story add column world_seq bigint;

-- The seq a plan was made against: the plan's story takes it, so planning, writing and grading read one world. Null for a plan
-- made before pinning, whose story pins when it is begun.
alter table story_plan_pool add column world_seq bigint;

-- The reducer's state at one seq, replayed once from the log and kept. state holds { state, mentions }: the world state, and
-- the mention counts the projection computes outside the reducer, from the corpus. Rebuilt from the log at any time.
create table world_snapshot (
  world_id uuid not null references world (id),
  seq bigint not null check (seq >= 0),
  state jsonb not null,
  created_at timestamptz not null default now(),
  primary key (world_id, seq)
);
