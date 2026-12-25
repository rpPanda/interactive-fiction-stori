-- Keep storage keys when a story (including one removed by the world cascade) is erased.
set local lock_timeout = '3s';

create table story_memory_art_cleanup (
  world_id uuid not null,
  piece_key uuid not null,
  style_id text not null check (style_id ~ '^[a-z][a-z0-9-]{0,39}$'),
  style_version integer not null check (style_version > 0),
  queued_at timestamptz not null default now(),
  primary key (world_id, piece_key)
);

create or replace function queue_story_memory_art_cleanup() returns trigger language plpgsql as $$
begin
  insert into story_memory_art_cleanup (world_id, piece_key, style_id, style_version)
  select old.world_id, art.piece_key, art.style_id, art.style_version
  from story_memory_art art
  where art.story_id = old.id
  on conflict (world_id, piece_key) do nothing;
  return old;
end;
$$;

create trigger story_memory_art_cleanup_before_story_delete
before delete on story
for each row execute function queue_story_memory_art_cleanup();
