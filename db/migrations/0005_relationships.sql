-- Relationships: interactions between characters, a projection of the log rewritten with the others.
-- Parties are resolved through merges; an interaction whose party is retired, or that a merge turned onto one character, is left out.

create table relationship_interaction (
  world_id uuid not null references world (id),
  id uuid not null,
  from_id uuid not null,
  toward_id uuid not null,
  -- The part of the book it happens in, and its first passage, for ordering.
  division_id uuid not null references division (id),
  block_id uuid references block (id),
  summary text not null,
  standings jsonb not null,
  passages text[] not null,
  quote text not null,
  certainty text not null check (certainty in ('stated', 'implied')),
  primary key (world_id, id),
  foreign key (world_id, from_id) references entity (world_id, id),
  foreign key (world_id, toward_id) references entity (world_id, id)
);

create index relationship_interaction_from_idx on relationship_interaction (world_id, from_id);
create index relationship_interaction_toward_idx on relationship_interaction (world_id, toward_id);

-- A person's verdict on a sampled item, for the quality report's precision. Not world state.
create table sample_check (
  world_id uuid not null references world (id),
  item_kind text not null,
  item_id uuid not null,
  -- The item as it was when checked; a later revision makes the verdict stale.
  snapshot jsonb not null,
  holds boolean not null,
  note text,
  checked_at timestamptz not null default now(),
  primary key (world_id, item_kind, item_id)
);
