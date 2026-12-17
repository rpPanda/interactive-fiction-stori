-- Signed-out edition reading is a separate owner-granted permission. Existing and new stories start without consent.
alter table world
  add column guest_edition_generation bigint not null default 0 check (guest_edition_generation >= 0);

alter table story
  add column guest_edition_consent_generation bigint check (guest_edition_consent_generation >= 0);

-- A change to any world-level eligibility must make all prior edition consents stale, including an archive or a
-- moderation withdrawal that is later reversed.
create function world_guest_edition_generation_on_update() returns trigger language plpgsql as $$
begin
  if old.visibility is distinct from new.visibility
    or old.removed_at is distinct from new.removed_at
    or old.archived_at is distinct from new.archived_at then
    new.guest_edition_generation := old.guest_edition_generation + 1;
  end if;
  return new;
end;
$$;

create trigger world_guest_edition_generation_on_update
  before update of visibility, removed_at, archived_at on world
  for each row execute function world_guest_edition_generation_on_update();

-- Rating and ready marks live in an append-only operation log; invalidate at that shared write boundary.
create function operation_guest_edition_generation_on_insert() returns trigger language plpgsql as $$
begin
  if new.kind in ('world.rating.set', 'world.ready', 'world.unready') then
    update world
      set guest_edition_generation = guest_edition_generation + 1
      where id = new.world_id;
  end if;
  return new;
end;
$$;

create trigger operation_guest_edition_generation_on_insert
  after insert on operation
  for each row execute function operation_guest_edition_generation_on_insert();

-- Any source membership or ordering change alters the basis on which an owner consented.
create function world_source_guest_edition_generation_on_change() returns trigger language plpgsql as $$
declare
  world_ids uuid[];
  target_world uuid;
begin
  if tg_op = 'INSERT' then
    world_ids := array[new.world_id];
  elsif tg_op = 'DELETE' then
    world_ids := array[old.world_id];
  else
    world_ids := array[old.world_id, new.world_id];
  end if;

  for target_world in
    select distinct id from unnest(world_ids) as ids(id) order by id
  loop
    update world
      set guest_edition_generation = guest_edition_generation + 1
      where id = target_world;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger world_source_guest_edition_generation_on_change
  after insert or update or delete on world_source
  for each row execute function world_source_guest_edition_generation_on_change();

-- A work can be used by several worlds, so rights changes invalidate every affected world in stable lock order.
create function work_guest_edition_generation_on_rights_change() returns trigger language plpgsql as $$
declare
  target_world uuid;
begin
  for target_world in
    select world_id from world_source where work_id = new.id order by world_id
  loop
    update world
      set guest_edition_generation = guest_edition_generation + 1
      where id = target_world;
  end loop;
  return new;
end;
$$;

create trigger work_guest_edition_generation_on_rights_change
  after update of rights_basis, rights_confirmed_by, rights_confirmed_at on work
  for each row
  when (
    old.rights_basis is distinct from new.rights_basis
    or old.rights_confirmed_by is distinct from new.rights_confirmed_by
    or old.rights_confirmed_at is distinct from new.rights_confirmed_at
  )
  execute function work_guest_edition_generation_on_rights_change();

-- Downgrading or removing an edition clears consent itself; restoring it never brings the old consent back.
create function story_clear_guest_edition_consent_on_withdrawal() returns trigger language plpgsql as $$
begin
  if old.reader_id is distinct from new.reader_id
    or (old.visibility = 'public' and new.visibility <> 'public')
    or (old.removed_at is null and new.removed_at is not null) then
    new.guest_edition_consent_generation := null;
  end if;
  return new;
end;
$$;

create trigger story_clear_guest_edition_consent_on_withdrawal
  before update of reader_id, visibility, removed_at on story
  for each row execute function story_clear_guest_edition_consent_on_withdrawal();
