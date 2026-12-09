-- Facts, events, knowledge, rules and the world's own link types: projections of the log, rewritten with the others.
-- Entities are resolved through merges; a record whose entity is retired, or that a merge turned onto one entity, is left out.

create table world_link (
  world_id uuid not null references world (id),
  name text not null,
  label text not null,
  from_kinds text[] not null,
  to_kinds text[] not null,
  holds text not null check (holds in ('one', 'many')),
  both_ways boolean not null,
  primary key (world_id, name)
);

create table world_fact (
  world_id uuid not null references world (id),
  id uuid not null,
  subject_id uuid not null,
  link text not null,
  object_id uuid not null,
  -- Null when the narrator says it; otherwise the character whose claim it is.
  says_id uuid,
  certainty text not null check (certainty in ('stated', 'implied')),
  status text not null check (status in ('accepted', 'disputed')),
  note text not null,
  division_id uuid not null references division (id),
  until_division_id uuid references division (id),
  block_id uuid references block (id),
  passages text[] not null,
  quote text not null,
  book_order integer not null,
  primary key (world_id, id),
  foreign key (world_id, subject_id) references entity (world_id, id),
  foreign key (world_id, object_id) references entity (world_id, id),
  foreign key (world_id, says_id) references entity (world_id, id)
);

create index world_fact_subject_idx on world_fact (world_id, subject_id);
create index world_fact_object_idx on world_fact (world_id, object_id);

create table world_event (
  world_id uuid not null references world (id),
  id uuid not null,
  division_id uuid not null references division (id),
  block_id uuid references block (id),
  summary text not null,
  participants uuid[] not null,
  place_id uuid,
  told text not null check (told in ('now', 'recalled')),
  after_id uuid,
  placed boolean not null,
  passages text[] not null,
  quote text not null,
  book_order integer not null,
  primary key (world_id, id),
  foreign key (world_id, place_id) references entity (world_id, id)
);

create table world_knowledge (
  world_id uuid not null references world (id),
  id uuid not null,
  who_id uuid not null,
  act text not null check (act in ('learns', 'reveals', 'conceals')),
  what text not null,
  other_id uuid,
  division_id uuid not null references division (id),
  block_id uuid references block (id),
  passages text[] not null,
  quote text not null,
  certainty text not null check (certainty in ('stated', 'implied')),
  book_order integer not null,
  primary key (world_id, id),
  foreign key (world_id, who_id) references entity (world_id, id),
  foreign key (world_id, other_id) references entity (world_id, id)
);

create table world_rule (
  world_id uuid not null references world (id),
  id uuid not null,
  text text not null,
  binding text not null check (binding in ('hard', 'lore')),
  passages text[] not null,
  primary key (world_id, id)
);

-- Moments get their stored book order too (decided 9 December 2026): the table is a projection, rewritten from the log.
-- Existing rows get 0 until their world's projections are rewritten (npm run rebuild); readers fall back to part and
-- paragraph order meanwhile.
alter table relationship_interaction add column book_order integer not null default 0;
