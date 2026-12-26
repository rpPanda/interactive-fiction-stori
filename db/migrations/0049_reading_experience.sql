-- Reading presentation is kept outside story operations and plans. Existing rows
-- remain absent and resolve through the legacy fallback; there is no backfill.
-- Rollback: none; this migration is forward-only. Older code ignores the new column and tables.
-- Once applied, this file must stay in the repository: db:migrate fails with "previously executed migration ... is missing" without it.
set local lock_timeout = '3s';

alter table author_story
  add column experience jsonb,
  add column experience_revision integer not null default 0 check (experience_revision >= 0);

-- A title is addressed by the exact shelf row it was published as, not by its
-- mutable world or display text.
create table story_plan_pool_experience (
  pool_id uuid primary key references story_plan_pool (id) on delete cascade,
  experience jsonb not null
);

-- A begun edition keeps the presentation it started with, independent of any
-- later candidate or title changes.
create table story_reading_experience (
  story_id uuid primary key references story (id) on delete cascade,
  experience jsonb not null
);

create function reading_experience_is_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception 'reading experience is immutable: % rejected', tg_op;
end;
$$;

create trigger story_plan_pool_experience_immutable
  before update or delete on story_plan_pool_experience
  for each row execute function reading_experience_is_immutable();
create trigger story_plan_pool_experience_no_truncate
  before truncate on story_plan_pool_experience
  for each statement execute function reading_experience_is_immutable();
create trigger story_reading_experience_immutable
  before update or delete on story_reading_experience
  for each row execute function reading_experience_is_immutable();
create trigger story_reading_experience_no_truncate
  before truncate on story_reading_experience
  for each statement execute function reading_experience_is_immutable();
