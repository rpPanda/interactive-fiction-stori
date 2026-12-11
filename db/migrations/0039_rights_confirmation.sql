-- Who confirmed a book's rights, and when. A book is a source of every world it is built into. Set only when an
-- authenticated author answers the rights question (bringing the book in, or confirming it again on the world's page).
-- Books brought in before this migration have no confirmation, and none is made up for them. This migration changes no
-- world's visibility and deletes nothing: a world that is open to others today stays so until someone decides otherwise
-- (db/rollout/0039-close-unconfirmed-worlds.sql lists them; it changes nothing).
--
-- A confirmer's account cannot be deleted while it is on a book: deleting it would silently leave the book unconfirmed.
alter table work
  add column rights_confirmed_by text references auth_user (id) on delete restrict,
  add column rights_confirmed_at timestamptz,
  add constraint work_rights_confirmation_pair check ((rights_confirmed_by is null) = (rights_confirmed_at is null));

-- Every writer, old app instances included, is held to the rule in the database. The world row is the lock. Both a join and a
-- visibility change take it FOR NO KEY UPDATE (the lock an UPDATE of visibility takes anyway), so they are serialized, and each
-- checks the world as the other left it. A REPEATABLE READ transaction keeps the snapshot it began with, so a lock alone is not
-- enough: a join also writes a new version of the world row, and a REPEATABLE READ change that began before it then cannot lock
-- or update that row (PostgreSQL raises a serialization failure), so it cannot go on past a book it never saw.
-- Confirmations only ever grow (no statement clears one; a confirmer cannot be deleted), so the check needs no lock on books.
create function world_source_rights_guard() returns trigger language plpgsql as $$
declare
  open_to_others boolean;
  confirmed boolean;
begin
  select visibility <> 'private' into open_to_others from world where id = new.world_id for no key update;
  update world set removed_by = removed_by where id = new.world_id;
  select rights_confirmed_by is not null and rights_confirmed_at is not null into confirmed from work where id = new.work_id;
  if open_to_others and not coalesce(confirmed, false) then
    raise exception 'a book whose rights are not confirmed cannot join a world that is open to others';
  end if;
  return new;
end;
$$;

create trigger world_source_rights_guard
  before insert on world_source
  for each row execute function world_source_rights_guard();

-- Opening a world, or changing it to unlisted or public, from any writer: every book in it must be confirmed. Only the
-- visibility column is checked, so taking a world down or bringing it back is never refused by this rule.
create function world_visibility_rights_guard() returns trigger language plpgsql as $$
begin
  -- Lock the world before the check, not after: a join holds this lock until it commits, so the check below sees its book. A
  -- REPEATABLE READ change cannot rely on a later re-check, and fails here instead if a join committed after its snapshot.
  perform 1 from world where id = new.id for no key update;
  if new.visibility <> 'private' and exists (
    select 1 from world_source
    join work on work.id = world_source.work_id
    where world_source.world_id = new.id
      and (work.rights_confirmed_by is null or work.rights_confirmed_at is null)
  ) then
    raise exception 'the rights to every book in a world must be confirmed before it is open to others';
  end if;
  return new;
end;
$$;

create trigger world_visibility_rights_guard
  before update of visibility on world
  for each row execute function world_visibility_rights_guard();

-- What a superadmin did to a report or a world, attributed to the account that did it. Written in the same transaction as
-- the change; the world and report columns (removed_by, resolved_by) say only the latest, this keeps each one. A row is never
-- deleted by a cascade: world_id and story_id are plain ids so the record outlives the world and the story, and a deleted
-- report leaves its row with the report id cleared. Attribution on the row (actor_id) is restricted from account deletion.
-- scope says what the change reached: 'world' (the whole world closed or opened again) or 'report' (only the report settled).
-- story_id is the edition a report named, when a world takedown came from one.
create table moderation_action (
  id uuid primary key default gen_random_uuid(),
  action text not null check (action in ('takedown', 'restore', 'dismiss')),
  scope text not null check (scope in ('world', 'report')),
  actor_id text not null references auth_user (id) on delete restrict,
  world_id uuid,
  story_id uuid,
  report_id uuid references report (id) on delete set null,
  created_at timestamptz not null default now(),
  check (world_id is not null or report_id is not null),
  check ((action = 'dismiss') = (scope = 'report'))
);

create index moderation_action_world_idx on moderation_action (world_id, created_at);
