create extension if not exists vector;

-- Corpus: source text is input, not world state.

create table work (
  id uuid primary key,
  slug text not null unique,
  title text not null,
  author text,
  source_url text,
  file_sha256 text not null,
  rights_basis text not null check (rights_basis in ('public_domain_us', 'uploader_confirmed')),
  ingest_version integer not null default 1,
  report jsonb not null,
  created_at timestamptz not null default now()
);

create table division (
  id uuid primary key,
  work_id uuid not null references work (id),
  parent_id uuid references division (id),
  level integer not null check (level between 0 and 3),
  ordinal integer not null,
  position integer not null,
  label text not null,
  title text,
  address text not null,
  sha256 text not null,
  unique (work_id, address),
  unique (work_id, position)
);

create table block (
  id uuid primary key,
  work_id uuid not null references work (id),
  division_id uuid references division (id),
  position integer not null,
  kind text not null check (kind in ('paragraph', 'heading', 'caption', 'front_matter', 'back_matter')),
  address text,
  text text not null,
  sha256 text not null,
  scan_flags text[] not null default '{}',
  unique (work_id, position),
  unique (work_id, address)
);

create index block_division_idx on block (division_id, position);

-- Worlds: changed only by appending operations.

create table world (
  id uuid primary key,
  name text not null,
  created_at timestamptz not null default now()
);

create table world_source (
  world_id uuid not null references world (id),
  work_id uuid not null references work (id),
  publication_order integer not null,
  in_world_order integer not null,
  primary key (world_id, work_id)
);

create table builder_run (
  id uuid primary key,
  world_id uuid not null references world (id),
  stage text not null,
  params jsonb not null,
  report jsonb,
  created_at timestamptz not null default now()
);

create table model_call (
  id uuid primary key,
  run_id uuid references builder_run (id),
  stage text not null,
  unit text,
  prompt_id text not null,
  prompt_version integer not null,
  provider text not null,
  model text not null,
  settings jsonb not null,
  request_sha256 text not null,
  request jsonb not null,
  raw_output text,
  parsed jsonb,
  finish_reason text,
  input_tokens integer,
  cached_input_tokens integer,
  cache_write_tokens integer,
  output_tokens integer,
  reasoning_tokens integer,
  cost_usd numeric(12, 6),
  latency_ms integer not null,
  attempt integer not null,
  fallback_used boolean not null,
  error text,
  created_at timestamptz not null default now()
);

create index model_call_run_idx on model_call (run_id);

create table proposal (
  id uuid primary key,
  run_id uuid not null references builder_run (id),
  world_id uuid not null references world (id),
  stage text not null,
  unit text not null,
  model_call_id uuid references model_call (id),
  payload jsonb not null,
  status text not null check (status in ('pending', 'accepted', 'flagged', 'rejected')),
  reason text,
  created_at timestamptz not null default now()
);

create index proposal_run_idx on proposal (run_id);

create table operation (
  world_id uuid not null references world (id),
  seq bigint not null check (seq > 0),
  id uuid not null unique,
  kind text not null,
  schema_version integer not null,
  payload jsonb not null,
  layer text not null check (layer in ('extracted', 'curator')),
  actor text not null,
  proposal_id uuid references proposal (id),
  created_at timestamptz not null default now(),
  primary key (world_id, seq)
);

create function operation_is_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'operation is append-only: % rejected', tg_op;
end;
$$;

create trigger operation_append_only
  before update or delete on operation
  for each row execute function operation_is_append_only();

create trigger operation_no_truncate
  before truncate on operation
  for each statement execute function operation_is_append_only();

-- Projections: rebuilt from the log.

create table projection_state (
  world_id uuid primary key references world (id),
  seq bigint not null,
  state_sha256 text not null,
  updated_at timestamptz not null default now()
);

create table entity (
  world_id uuid not null references world (id),
  id uuid not null,
  kind text not null,
  name text not null,
  description text not null,
  status text not null check (status in ('active', 'merged', 'retired')),
  merged_into uuid,
  first_block_id uuid references block (id),
  mention_count integer not null,
  primary key (world_id, id)
);

create table entity_alias (
  world_id uuid not null,
  entity_id uuid not null,
  alias text not null,
  ambiguous boolean not null,
  mention_count integer not null,
  primary key (world_id, entity_id, alias),
  foreign key (world_id, entity_id) references entity (world_id, id)
);

create table entity_mention (
  world_id uuid not null,
  entity_id uuid not null,
  block_id uuid not null references block (id),
  count integer not null,
  primary key (world_id, entity_id, block_id),
  foreign key (world_id, entity_id) references entity (world_id, id)
);
