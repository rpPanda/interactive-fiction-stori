-- The reader's world a plan was made from, and how many of its operations the planner, the casting and the showrunner read: one
-- pin for the whole of planning, though the reader's stories add to the world while it is made (a plan takes minutes). A story begun
-- from the plan reads that same world at that same cutoff, so it is consistent with its plan however the reader's world has been updated
-- or started fresh since; what it goes on to write is written to the reader's world as it is then (story.reader_world_id).
--   plan_world_id: null for a plan made from the book alone (the reader's world was ended or built on another edition).
--   reader_world_id (0023) says whose the title is; plan_world_id says what it was made from.
alter table story_plan_pool add column plan_world_id uuid references reader_world (id);
alter table story_plan_pool add column plan_world_ops integer check (plan_world_ops >= 0);

-- Titles planned before this: the world they were asked in, as it stands.
update story_plan_pool
   set plan_world_id = reader_world_id,
       plan_world_ops = coalesce((select max(o.seq) from reader_world_operation o where o.reader_world_id = story_plan_pool.reader_world_id), 0)
 where reader_world_id is not null and not (plan ? 'ask');
