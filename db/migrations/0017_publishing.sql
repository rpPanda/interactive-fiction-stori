-- Who can open a world or a story. Metadata, like world.archived_at and owner_id: not world or story state, so not in
-- the operation logs, and changing it deletes nothing.
alter table world
  add column visibility text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  add column share_key text unique,           -- 22 characters of base64url (128 random bits), made on first opening
  add column removed_at timestamptz,          -- taken down by an admin
  add column removed_by text references auth_user (id) on delete set null;

-- story.reader_id (who began it: auth_user.id or anon_<hex>; null before it) comes with the BYOK work.
alter table story
  add column visibility text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  add column public_id text unique,           -- the /e/ address, 22 characters of base64url, made on first opening
  add column published_at timestamptz,        -- last made public, for "newest first"
  add column removed_at timestamptz,
  add column removed_by text references auth_user (id) on delete set null;
create index story_public_idx on story (world_id, published_at) where visibility = 'public' and removed_at is null;

create table report (
  id uuid primary key,
  world_id uuid references world (id),
  story_id uuid references story (id),
  reason text not null check (reason in ('rating', 'harmful', 'rights', 'other')),
  note text check (char_length(note) <= 1000),
  reporter_id text references auth_user (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text references auth_user (id) on delete set null,
  resolution text check (resolution in ('taken_down', 'dismissed')),
  check ((world_id is null) <> (story_id is null)),
  check ((resolved_at is null) = (resolution is null))
);
-- One open report per reader per item: reporting again updates nothing.
create unique index report_open_once_idx on report (reporter_id, coalesce(world_id, story_id)) where resolved_at is null;
create index report_open_idx on report (created_at) where resolved_at is null;

-- Today's shelf stays as it is: a ready world built only from public-domain books becomes public; every other world,
-- and every story, starts private. A world is ready when a rating is set and the latest of world.ready / world.unready
-- is world.ready (src/world/ready.ts). The share key is 22 characters of [A-Za-z0-9_-]: 32 bytes of a hash over two
-- random UUIDs (no extension needed), base64url, cut to 22 characters (the first 22 of 44 never include padding).
update world
set visibility = 'public',
    share_key = substr(translate(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'base64'), '+/', '-_'), 1, 22)
where archived_at is null
  and exists (select 1 from operation o where o.world_id = world.id and o.kind = 'world.rating.set')
  and (select o.kind from operation o where o.world_id = world.id and o.kind in ('world.ready', 'world.unready') order by o.seq desc limit 1) = 'world.ready'
  and exists (select 1 from world_source where world_source.world_id = world.id)
  and not exists (select 1 from world_source join work on work.id = world_source.work_id
                  where world_source.world_id = world.id and work.rights_basis <> 'public_domain_us');
