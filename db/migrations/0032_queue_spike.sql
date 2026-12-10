-- A7 spike (src/spike): the dummy queue job writes one row per step while it runs, so that after a deploy the rows show how long a
-- queue consumer was allowed to run. `attempt` is one run of the job (a redelivery after a cut-off is another attempt of the same
-- `run_id`); the row with `done` is written when the job ends on its own. Safe to drop once the limit is recorded in docs/DEPLOY.md.
create table queue_spike_beat (
  id bigint generated always as identity primary key,
  run_id uuid not null,
  attempt uuid not null,
  step integer not null,
  beat_at timestamptz not null default now(),
  requested_ms integer not null,
  step_ms integer not null,
  done boolean not null default false
);
create index queue_spike_beat_run on queue_spike_beat (run_id, beat_at);
