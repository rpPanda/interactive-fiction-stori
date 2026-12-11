-- Semantic search over a work's paragraphs (src/world/passage-index.ts). A work's text is embedded only after its owner has
-- opted it in: no row, or a revoked one, means no embedding is sent and none is read. Revoking deletes the
-- work's vectors in the same transaction. Depends only on tables from 0001 and 0013, so it applies after 0039 in any order.

create table work_embedding_consent (
  work_id uuid primary key references work (id) on delete cascade,
  granted_by text not null,
  granted_at timestamptz not null default now(),
  revoked_by text,
  revoked_at timestamptz
);

create table block_embedding (
  block_id uuid not null references block (id) on delete cascade,
  work_id uuid not null references work (id) on delete cascade,
  model text not null,
  sha256 text not null,
  embedding vector(1536) not null,
  created_at timestamptz not null default now(),
  primary key (block_id, model)
);

create index block_embedding_work_model_idx on block_embedding (work_id, model);

-- The site's money for index runs, reserved before each request and released only once its usage row is written. A row left
-- behind (a crash, or a usage write that failed) stays counted at its worst case. No foreign key to work: a reservation
-- outlives its book, so deleting the book cannot release money a request may have spent.
create table world_index_reservation (
  id uuid primary key,
  work_id uuid not null,
  usd numeric(10, 6) not null,
  site text,
  created_at timestamptz not null default now()
);

-- Failed index requests for a book in a row, with the last error. An index run stops at a limit, and only --retry-failed clears it.
create table world_index_failure (
  work_id uuid primary key references work (id) on delete cascade,
  failures integer not null default 0,
  last_error text,
  updated_at timestamptz not null default now()
);
