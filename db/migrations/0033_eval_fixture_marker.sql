-- An eval run marks the worlds and books it builds (eval_run: the unit of the run that built it), and removes only rows that
-- carry the mark, and only the ones it built (eval/runner/clean.ts). Nothing is removed by its name, so a world that is called
-- like a fixture but was not made by a run is never touched. Null for every world and book that is not an eval fixture.
alter table world add column eval_run text;
alter table work add column eval_run text;
create index world_eval_run_idx on world (eval_run) where eval_run is not null;
create index work_eval_run_idx on work (eval_run) where eval_run is not null;
