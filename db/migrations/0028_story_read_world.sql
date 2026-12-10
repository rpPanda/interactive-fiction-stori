-- A story reads the reader's world as it stood when the story began, and writes to the reader's world as it is now. Updating the
-- reader's world to a new edition, or starting it fresh, replaces the layer that stories write to; a story already under way keeps
-- the context its chapters were begun in, or its continuity would change in the middle of the book.
--   read_world_id, read_world_ops: the layer a story reads (what its planning, its writer and its views of the reader's world see),
--     and how many of that layer's operations (by seq) it sees: those made before the story began. A layer's operations are never
--     changed, so this is the same world for as long as the story is read.
--   reader_world_id (0022): where the story's chronicle is written: the reader's current layer, which an update re-points for each
--     story not yet chronicled to its end.
--   chronicle_done: the story's end has been chronicled: it writes no more, so an update leaves its destination as it is.
alter table story add column read_world_id uuid references reader_world (id);
alter table story add column read_world_ops integer check (read_world_ops >= 0);
alter table story add column chronicle_done boolean not null default false;

-- Stories begun before the split read the layer they write to, as it stands.
update story
   set read_world_id = reader_world_id,
       read_world_ops = coalesce((select max(o.seq) from reader_world_operation o where o.reader_world_id = story.reader_world_id), 0)
 where reader_world_id is not null;
