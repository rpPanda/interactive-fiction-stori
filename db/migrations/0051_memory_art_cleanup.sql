-- Keep storage keys when a story (including one removed by the world cascade) is erased.
-- Rollback must drop story_memory_art_cleanup_before_story_delete before dropping this queue table.
set local lock_timeout = '3s';

create table story_memory_art_cleanup (
  world_id uuid not null,
  piece_key uuid not null,
  style_id text not null check (style_id ~ '^[a-z][a-z0-9-]{0,39}$'),
  style_version integer not null check (style_version > 0),
  cleanup_batch uuid,
  queued_at timestamptz not null default now(),
  primary key (world_id, piece_key)
);

create or replace function queue_story_memory_art_cleanup() returns trigger language plpgsql as $$
declare
  cleanup_batch_value text := current_setting('eoo.memory_art_cleanup_batch', true);
begin
  insert into story_memory_art_cleanup (world_id, piece_key, style_id, style_version, cleanup_batch)
  select old.world_id, art.piece_key, art.style_id, art.style_version,
         case
           when cleanup_batch_value ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             then cleanup_batch_value::uuid
           else null
         end
  from story_memory_art art
  where art.story_id = old.id
  on conflict (world_id, piece_key) do update
  set cleanup_batch = coalesce(excluded.cleanup_batch, story_memory_art_cleanup.cleanup_batch);
  return old;
end;
$$;

create trigger story_memory_art_cleanup_before_story_delete
before delete on story
for each row execute function queue_story_memory_art_cleanup();
