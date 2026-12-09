-- A build job: one run of the builder over one work, from "start reading" to a world stories can be told in.
-- The stages' own records stay in builder_run, proposal and model_call; this row holds what the runner needs to chain
-- them, resume after a lost process, and keep to the author's cap.
create table build_job (
  id uuid primary key,
  work_id uuid not null references work (id),
  -- Made when the job first runs, so a job that never starts leaves no world behind.
  world_id uuid references world (id),
  -- queued: not started; running: a runner holds the lease or died holding it; paused: the cap was reached;
  -- failed: a stage still failed after its retry; stopped: the author ended it; done: every stage finished.
  status text not null check (status in ('queued', 'running', 'paused', 'failed', 'done', 'stopped')),
  -- The stage being run, or the last one reached.
  stage text,
  -- Per stage: state, attempts, when it started and ended, and the units it could not read.
  progress jsonb not null default '{}',
  cap_usd numeric(8, 2) not null default 2.00 check (cap_usd > 0),
  -- As the author answered on screen. work.rights_basis keeps only the two values the corpus knows.
  rights_answer text not null check (rights_answer in ('wrote_it', 'permission', 'public_domain_us')),
  -- A plain sentence for a job that paused, failed, or finished with something it could not read.
  error text,
  -- A runner works the job until this time and extends it as it works; an expired lease means the runner died.
  lease_until timestamptz,
  -- What stages produce that has no table: the drafted looks.
  report jsonb not null default '{}',
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create index build_job_world_idx on build_job (world_id);
create index build_job_work_idx on build_job (work_id);
