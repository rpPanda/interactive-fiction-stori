-- W3's derived material: sheets, entry seats, tensions, what events depend on, invariants, and disguises. A projection of the log,
-- rewritten with the others; one row per world, like world_profile.
create table world_derived (
  world_id uuid primary key references world (id),
  sheets jsonb not null,
  seats jsonb not null,
  tensions jsonb not null,
  dependencies jsonb not null,
  invariants jsonb not null,
  -- Disguises: persona entity ID to the ID of the character who wears it.
  personas jsonb not null,
  -- The look the builder chose, with where it came from; null until one is chosen.
  look jsonb
);
