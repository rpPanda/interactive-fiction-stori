-- The act-break work of a story planned at each act break (src/story/showrunner/acts.ts, plan/book-engine/e-director-and-longer-books.md, E5):
-- one row for each (story, act) that has to be planned when the reader comes to it, which is what makes the work idempotent (a second trigger finds
-- the row), resumable (the lease says whether a run is alive), bounded (attempts, with a cap in the code) and measurable (the timing columns, which the
-- gates script reads). The plan itself is an `act.plan` operation of the story's log; this row is only the work and its times.
--   act: the act to plan, from 2 (the first is planned with the story).
--   status: queued (trigger fired, nothing started), running (a run holds the lease), done (the act.plan operation is in the log), failed (every try is spent).
--   queued_at: the reader chose their way into the last chapter of the act before; started_at: the latest run began; planned_at: the act.plan landed.
--   chosen_at: the reader chose at the break; opened_at: the opening chapter first had a paragraph the reader's page could show.
--   by/role/effort/model/outcome/steps/cost_usd: who planned it and how the agent run ended, for the gate on cost and latency per act break.
create table story_act_plan (
  story_id uuid not null references story (id),
  act integer not null check (act >= 2),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  planned_at timestamptz,
  chosen_at timestamptz,
  opened_at timestamptz,
  lease_until timestamptz,
  by text check (by in ('showrunner', 'planner')),
  role text,
  effort text,
  model text,
  outcome text,
  steps integer,
  cost_usd numeric,
  error text,
  primary key (story_id, act)
);
