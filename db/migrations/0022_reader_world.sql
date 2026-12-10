-- A reader's own layer on a world (plan/book-engine/f-per-reader-world.md). The shared world stays as its author published
-- it; what the reader's stories establish is kept here, per reader and per world, and read as the world's base snapshot
-- with these operations replayed on top, through the same reducer.

-- One continuous world per reader per world (the partial unique index): "Start fresh" and "Update to the new edition" end
-- the current one and begin another, which keeps `parent_id` as the line it came from, so separate timelines can come later.
--   reader_id: an anonymous browser's id, or an account's, as for reader_key; the sign-in merge moves them.
--   base_seq: the seq of the world's log the layer sits on (an edition of the world).
--   dropped: for a world made by an update, what the new edition could not take, listed for the reader.
--   next_read: the title the reader's world suggests they read next (a premise and the people it features), or null.
create table reader_world (
  id uuid primary key,
  reader_id text not null check (length(reader_id) between 1 and 64),
  world_id uuid not null references world (id),
  base_seq bigint not null check (base_seq >= 0),
  parent_id uuid references reader_world (id),
  dropped jsonb not null default '[]',
  next_read jsonb,
  created_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz
);

create unique index reader_world_current_idx on reader_world (reader_id, world_id) where ended_at is null;
create index reader_world_world_idx on reader_world (world_id);

-- What the reader's stories changed, in order: append-only like the world's own log. The payload is an operation body of
-- src/world/operations.ts, of the few kinds a reader's layer takes (src/world/reader-world.ts). Each carries the story
-- and the chapter of it that caused it, and, for a belief, the events it was rebuilt from (event ids).
--   actor: chronicler (a story's text), reflection (between stories), or legacy (a finished story's hero).
create table reader_world_operation (
  reader_world_id uuid not null references reader_world (id),
  seq bigint not null check (seq > 0),
  kind text not null,
  payload jsonb not null,
  actor text not null check (actor in ('chronicler', 'reflection', 'legacy')),
  story_id uuid not null references story (id),
  chapter integer not null check (chapter > 0),
  cites jsonb not null default '[]',
  created_at timestamptz not null default now(),
  primary key (reader_world_id, seq)
);

create index reader_world_operation_story_idx on reader_world_operation (story_id);

create trigger reader_world_operation_append_only
  before update or delete on reader_world_operation
  for each row execute function operation_is_append_only();

create trigger reader_world_operation_no_truncate
  before truncate on reader_world_operation
  for each statement execute function operation_is_append_only();

-- Where a story stands in its reader's world: the world it was begun in (it writes to that one and no other), how far its
-- chapters have been chronicled (a chapter of the reader's own route), and when the characters last reflected on beginning it.
alter table story add column reader_world_id uuid references reader_world (id);
alter table story add column chronicled_through integer not null default 0 check (chronicled_through >= 0);
alter table story add column reflected_at timestamptz;

create index story_reader_world_idx on story (reader_world_id) where reader_world_id is not null;
