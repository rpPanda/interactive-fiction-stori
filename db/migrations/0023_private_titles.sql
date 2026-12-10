-- A title planned from a reader's own world (src/world/reader-world.ts) is that reader's alone: it holds names and turns that
-- reader's stories made, so only they may open it by its slug or begin a story from it. The row records which reader's world
-- it was planned in; the owner is that world's reader (reader_world.reader_id), who stays the same when a world is updated, started
-- again or moved to an account at sign-in. Null for every other title.
alter table story_plan_pool add column reader_world_id uuid references reader_world (id);

create index story_plan_pool_reader_world_idx on story_plan_pool (reader_world_id) where reader_world_id is not null;
