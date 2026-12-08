-- Stories: a reader's story in a published world, changed only by appending operations, like a world.

create table story (
  id uuid primary key,
  world_id uuid not null references world (id),
  created_at timestamptz not null default now()
);

create table story_operation (
  story_id uuid not null references story (id),
  seq bigint not null check (seq > 0),
  id uuid not null unique,
  kind text not null,
  schema_version integer not null,
  payload jsonb not null,
  actor text not null,
  created_at timestamptz not null default now(),
  primary key (story_id, seq)
);

create trigger story_operation_append_only
  before update or delete on story_operation
  for each row execute function operation_is_append_only();

create trigger story_operation_no_truncate
  before truncate on story_operation
  for each statement execute function operation_is_append_only();

-- Prose is output, not state: the chapter written for each offered choice, paragraph by paragraph.
-- branch is the action that leads to the chapter ('' for the first chapter). Unchosen branches are kept for cost audit.
create table story_chapter (
  story_id uuid not null references story (id),
  number integer not null check (number > 0),
  branch text not null,
  brief jsonb not null,
  title text not null,
  paragraphs jsonb not null default '[]',
  complete boolean not null default false,
  error text,
  -- A writer holds the chapter until this time and extends it as it writes; an expired lease means the writer died.
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  primary key (story_id, number, branch)
);
