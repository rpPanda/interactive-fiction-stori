-- The world profile, voice and devices: a projection of the log, rewritten with the others.

create table world_profile (
  world_id uuid primary key references world (id),
  profile jsonb not null,
  voice jsonb not null,
  devices jsonb not null
);

-- An instruction run waits for its model call; its report is written when the call ends.
create index proposal_world_stage_idx on proposal (world_id, stage, created_at);
