-- The act-break work item's hold on an act, fenced (src/story/showrunner/work.ts). A run that takes an act's plan gets a token of its own and a deadline for its whole try;
-- every write that ends its hold (done, failed, released, settled) and every renewal of its lease says `lease_token = <mine>`, so a run whose lease ran out, and whose act another
-- run has since taken, writes nothing to the row. deadline_at is when the try must be over: the lease is renewed only before it.
alter table story_act_plan
  add column lease_token uuid,
  add column deadline_at timestamptz;
