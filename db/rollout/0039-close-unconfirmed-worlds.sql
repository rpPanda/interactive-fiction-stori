-- READ-ONLY list for migration 0039. It changes nothing, and the migrator never runs it (only db/migrations/*.sql are run).
--
-- What the migration already does, for every writer (old and new app instances alike): a book with no recorded rights
-- confirmation cannot join a world open to others, and a world cannot be changed to unlisted or public while one of its books
-- is unconfirmed (world_visibility_rights_guard). Taking a world down and bringing it back are not affected.
--
-- What it does NOT do: change any world that is already open to others. The worlds listed below are open today and hold a
-- book with no recorded confirmation. Whether to close them is a decision for the operator, with the owners told first.
-- Nothing here is made up: no confirmation is backfilled, and confirming a book does not reopen a world, and closing one does
-- not undo anything. Closing a world loses its readers and the stories in it until its owner opens it again.
--
-- If the operator decides to close some of them, that is an explicit manual change to the listed world ids, done in
-- a transaction after the owners were told, outside this file. Setting a world to private is always allowed by the trigger.
--
-- Step A: the worlds open to others that hold an unconfirmed book, with the owner to tell.
select w.id, w.name, w.owner_id, w.visibility, w.removed_at
from world w
where w.visibility <> 'private'
  and exists (
    select 1 from world_source ws
    join work on work.id = ws.work_id
    where ws.world_id = w.id
      and (work.rights_confirmed_by is null or work.rights_confirmed_at is null)
  )
order by w.created_at;
