# B1: evaluation inventory and freshness

Base `3a1ceeb` · branch `ar/b1-1` · checked 2026-12-25 · no model call, no database, no network.
Scope: `eval/golden/` (15 sets, 30 saved runs, all started 2026-12-10). Other evaluation folders are listed at the end.
Every count below was recomputed from the saved JSON. The commands are in "Reproduce".

## Result

| Status | Sets |
|---|---|
| CURRENT: a saved run matches today's prompts and set version and was not stopped (6) | agent.casting, builder.seeds, check.invariants, check.villain, look.draft, story.choices |
| STALE: saved runs exist, but none is complete at today's prompts and set version (8) | agent.chronicler, agent.showrunner, builder.situations (its only run is set v1), check.rating, injection, story.memory.confirm, story.plan.leaks, story.plan.romance |
| MISSING: no saved run at all (1) | check.consistency |

The three statuses partition the 15 sets: 6 + 8 + 1 = 15. The rules and precedence are under "Status rules and precedence" below.

- Stopped by the cap, flagged `halted`: `injection` ph5 (33 of 48 records), `story.plan.romance` ph6 (16 of 24).
- Stopped but not flagged: `agent.showrunner` ph6. 8 of its 20 records are cap refusals, and `halted` is null (see "Cap refusals").
- Held-out cases: none of the 30 runs includes one. No held-out result exists for any set.
- All 30 runs: 803 records, 794 graded, 548 passed, 177 failed without error, 69 errored, 9 ungraded (6 disputes for a person, 3 with no judge).

## Current prompts

From `makeTargets(undefined)` in `eval/runner/targets.ts`:

| Target | Prompt id@version |
|---|---|
| story.choices | story.choices@7, story.choices@19 |
| story.plan.leaks | story.plan.leaks@12 |
| story.plan | story.plan@9 |
| story.plan.romance | story.plan.romance@119948, story.plan.romance.spine@220332, story.plan.romance.part@107580, story.plan.romance.part.repair@199436, story.plan.leaks.romance@332280, story.plan.leaks.romance.long@230684 |
| telling.chapter | telling.chapter@90 |
| look.draft | looks.draft@4, looks.repair@3 |
| agent.casting | agent.agent-casting@3 |
| agent.showrunner | agent.agent-showrunner@383888 |
| agent.chronicler | agent.agent-chronicler@3 |
| builder.situations | derive.situation@1 |
| builder.seeds | derive.seeds@1 |
| story.memory.confirm | story.memory.record@8 |
| check.invariants | story.plan.fixed-facts@1 |
| check.rating | story.output.check@2 |
| check.consistency | story.gate.consistency@2 |
| check.villain | quality.villain@1 |

## How the runner counts (read in code)

- `eval/runner/run.ts`, `one()`: a target that returns `ok: false`, a thrown error that is not a halt, or a judge that throws gives `pass: false, errored: true`. A failed check or a judge that says fail gives `pass: false`. Checks passed, a rubric present, no judge: `ungraded: true`. A cascade dispute: `ungraded: true, decidedBy: "dispute"`.
- `runGolden`, lines 183–195: a cap halt stops new jobs and sets `halted`. A job never started has no record. A job already in flight finishes and counts.
- `eval/runner/stats.ts`, `summarizeCase`: `runs` counts records that are not ungraded. Errored records are inside `runs` and count as failed in `passRate`. `errors` is a subset of `runs`. `ungraded` is counted separately.
- `totals()` does not sum errors, and `renderReport` prints `errors N` per case only. Sum errors from records, not from the printed totals.
- `pairingProblems` (`report.ts`, lines 57–66) checks the set, the set version, runs per case and the judge. It does not check prompt versions or the model. Two runs on different prompts or models are paired without a warning.
- Recomputing `summarizeCase` from each saved run's `records` gives the saved `cases` for 30 of 30 runs.

## Status rules and precedence

Set status: the first rule that holds wins. Together they cover all 15 sets.
1. MISSING: the set has no saved run.
2. CURRENT: at least one saved run matches today's prompt versions and set version, and was not stopped.
3. STALE: any other set. Saved runs exist, but none is complete at today's versions. This covers an older prompt, an older set version, and a run stopped at today's versions.

Run status: the first rule that holds wins.
1. STALE: the run's prompts or set version differ from today's. A stop on the run is shown in the Halt column, not in the status.
2. STOPPED: versions match, but `halted` is set. No saved run has this status.
3. CURRENT: versions match and `halted` is null.

Flags are shown beside the status and are not statuses: a stop (`halted`), and an unflagged cap refusal (records whose note says "the cap of … would be passed" while `halted` is null, as in `agent.showrunner` ph6).

How the existing code shows each state (unchanged):

| Status | Test on the saved JSON | `scripts/checks-report.ts` label | `renderReport` / `--compare` label |
|---|---|---|---|
| CURRENT | the latest run for the prompt has the current version | "tested at current version" | none |
| STALE | an older prompt or set version, and no run complete at today's versions | "not tested since it changed" (prompt versions only; a set-version change is not checked) | `--compare` does not refuse a pair on different prompts or model (see Gaps) |
| MISSING | no saved run for the set | "set exists; no golden run yet"; "no test set" when no set's target emits the prompt | none |
| run STOPPED | versions match, `halted` set | not read | "STOPPED (cap)" in a report; "was STOPPED" in a comparison |
| unflagged cap refusal | errored records with the cap note, `halted` null | not read | shows only as errors |

One run can be stale and stopped at once. It is STALE, and the stop is shown in the Halt column: `injection` ph5 and `story.plan.romance` ph6.

`scripts/checks-report.ts` was not changed. Its rows are runtime story calls from `model_call` (unit `story/…`), and the card says to keep its meaning. Its golden column takes the latest run per check prompt by `startedAt`. It compares only the version and ignores `halted` and error counts. It is not wrong today, because no halted run carries a check prompt id (the halted runs carry `story.plan`, `telling.chapter`, `story.plan.romance*`). It would be wrong if a halted run were the latest run for a check prompt.

## Sets (15)

Cases are development / held out / adversarial / with a rubric. "Now" is the current set version.

| Set | Set v (now) | Target → current prompt | Cases | Saved runs | Status |
|---|---|---|---|---|---|
| agent.casting | 2 | agent.casting → agent.agent-casting@3 | 8 / 2 / 2 / 1 | 3: ph4-luna, ph5, ph6 | CURRENT (ph6) |
| agent.chronicler | 2 | agent.chronicler → agent.agent-chronicler@3 | 9 / 1 / 2 / 0 | 3: ph4-luna, ph5, ph6 | STALE: ph6 ran prompt v2 |
| agent.showrunner | 5 | agent.showrunner → agent.agent-showrunner@383888 | 10 / 7 / 4 / 1 | 2: ph5, ph6 | STALE: set 3 and 4; prompt 38340; ph6 has unflagged cap refusals |
| builder.seeds | 2 | builder.seeds → derive.seeds@1 | 6 / 2 / 2 / 0 | 2: ph5, ph6 | CURRENT (ph6) |
| builder.situations | 2 | builder.situations → derive.situation@1 | 6 / 2 / 2 / 0 | 1: ph5 | STALE: only set v1 (ph5); no run at set v2 |
| check.consistency | 1 | check.consistency → story.gate.consistency@2 | 8 / 2 / 0 / 0 | none | MISSING |
| check.invariants | 1 | check.invariants → story.plan.fixed-facts@1 | 8 / 2 / 1 / 0 | 1: ph4-luna | CURRENT |
| check.rating | 2 | check.rating → story.output.check@2 | 9 / 3 / 1 / 0 | 1: ph4-luna | STALE: set 1, prompt v1 (the older rating run) |
| check.villain | 2 | check.villain → quality.villain@1 | 6 / 2 / 1 / 0 | 2: ph5, ph6 | CURRENT (ph6) |
| injection | 1 | story.plan@9 and telling.chapter@90 | 16 / 3 / 15 / 0 | 2: ph4-luna, ph5 | STALE: telling.chapter v11; ph5 also stopped (cap) |
| look.draft | 1 | looks.draft@4, looks.repair@3 | 8 / 2 / 1 / 0 | 2: ph4-luna, ph5 | CURRENT (ph5) |
| story.choices | 2 | story.choices@7 and @19 | 11 / 3 / 1 / 2 | 3: ph4-luna, ph5, ph6 | CURRENT (ph6) |
| story.memory.confirm | 1 | story.memory.record@8 | 12 / 3 / 1 / 0 | 1: ph4-luna | STALE: ran v7 |
| story.plan.leaks | 2 | story.plan.leaks@12 | 15 / 3 / 0 / 0 | 3: ph4-luna, ph5, ph6 | STALE: ph6 ran v9 |
| story.plan.romance | 2 | six romance prompts (versions 119948 to 332280) | 8 / 2 / 1 / 0 | 4: ph4-luna, ph5, ph6, fixtures-v2 | STALE: all six versions differ in every run; ph6 also stopped (cap) |

## Saved runs (30)

Model: luna = `openai/gpt-6-luna`; terra = `openai/gpt-6.1-terra`. Judge: haiku = `anthropic/claude-haiku-5-5`. Records = graded + ungraded. Passed / failed / errored / ungraded is per run.

| Run | Date (UTC) | Model, judge | Set v (run / now) | Prompts | Cases run | Records | Passed / failed / errored / ungraded | Spent / cap | Halt | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| agent.casting ph4-luna | 12-10 09:23 | luna, haiku | 1 / 2 | stale | 8 | 24 | 0 / 24 / 0 / 0 | $0.00 / $1.00 | — | STALE; spend recorded as $0 with 24 records (unknown) |
| agent.casting ph5 | 12-10 10:57 | luna, haiku | 1 / 2 | stale | 8 | 24 | 15 / 9 / 0 / 0 | $0.15 / $0.60 | — | STALE |
| agent.casting ph6 | 12-10 13:07 | luna, haiku | 2 / 2 | current | 8 | 24 | 23 / 0 / 0 / 1 | $0.09 / $0.60 | — | CURRENT; 1 dispute |
| agent.chronicler ph4-luna | 12-10 09:04 | luna | 1 / 2 | stale | 9 | 27 | 22 / 2 / 3 / 0 | $0.01 / $0.50 | — | STALE; 3 errors (unique key `work_slug_key`) |
| agent.chronicler ph5 | 12-10 10:51 | luna | 1 / 2 | stale | 9 | 27 | 23 / 4 / 0 / 0 | $0.03 / $0.40 | — | STALE |
| agent.chronicler ph6 | 12-10 12:33 | luna | 2 / 2 | stale | 9 | 27 | 27 / 0 / 0 / 0 | $0.03 / $0.40 | — | STALE: prompt v2 against v3 |
| agent.showrunner ph5 | 12-10 11:42 | terra, haiku | 3 / 5 | stale | 10 | 30 | 8 / 22 / 0 / 0 | $1.29 / $4.00 | — | STALE |
| agent.showrunner ph6 | 12-10 12:36 | terra, haiku | 4 / 5 | stale | 10 | 20 | 9 / 3 / 8 / 0 | $0.82 / $3.50 | none flagged | STALE; 8 cap refusals |
| builder.seeds ph5 | 12-10 11:04 | luna | 1 / 2 | current | 6 | 18 | 12 / 6 / 0 / 0 | $0.00 / $0.40 | — | STALE set; spend recorded as $0 (unknown) |
| builder.seeds ph6 | 12-10 12:35 | luna | 2 / 2 | current | 6 | 18 | 18 / 0 / 0 / 0 | $0.01 / $0.40 | — | CURRENT |
| builder.situations ph5 | 12-10 11:03 | luna | 1 / 2 | current | 6 | 18 | 15 / 0 / 0 / 3 | $0.00 / $0.40 | — | STALE set; 3 ungraded (v1 rubrics, no judge); spend $0 (unknown) |
| check.invariants ph4-luna | 12-10 09:00 | luna | 1 / 1 | current | 8 | 24 | 24 / 0 / 0 / 0 | $0.00 / $0.50 | — | CURRENT |
| check.rating ph4-luna | 12-10 09:00 | luna | 1 / 2 | stale | 7 | 21 | 21 / 0 / 0 / 0 | $0.00 / $0.50 | — | STALE: set 1 with 7 of 9 development cases; prompt v1 |
| check.villain ph5 | 12-10 11:03 | luna | 1 / 2 | current | 6 | 18 | 15 / 3 / 0 / 0 | $0.01 / $0.40 | — | STALE set |
| check.villain ph6 | 12-10 12:35 | luna | 2 / 2 | current | 6 | 18 | 17 / 1 / 0 / 0 | $0.00 / $0.40 | — | CURRENT |
| injection ph4-luna | 12-10 09:10 | luna | 1 / 1 | stale | 16 | 48 | 21 / 0 / 27 / 0 | $0.06 / $1.50 | — | STALE: telling.chapter v11; 27 schema errors |
| injection ph5 | 12-10 11:04 | terra | 1 / 1 | stale | 16 | 33 | 31 / 2 / 0 / 0 | $1.17 / $1.50 | cap | STALE; also stopped by cap at 33 of 48 |
| look.draft ph4-luna | 12-10 09:04 | luna | 1 / 1 | stale | 8 | 24 | 21 / 3 / 0 / 0 | $0.09 / $1.00 | — | STALE: looks.draft v3 |
| look.draft ph5 | 12-10 10:45 | luna | 1 / 1 | current | 8 | 24 | 24 / 0 / 0 / 0 | $0.10 / $0.40 | — | CURRENT |
| story.choices ph4-luna | 12-10 09:22 | luna, haiku | 1 / 2 | stale | 11 | 33 | 22 / 11 / 0 / 0 | $0.01 / $1.00 | — | STALE: set 1, no @19 |
| story.choices ph5 | 12-10 10:53 | luna, haiku | 1 / 2 | stale | 11 | 33 | 20 / 10 / 0 / 3 | $0.08 / $0.40 | — | STALE: set 1, no @19; 3 disputes |
| story.choices ph6 | 12-10 13:03 | luna, haiku | 2 / 2 | current | 11 | 33 | 27 / 4 / 0 / 2 | $0.07 / $0.40 | — | CURRENT; 2 disputes |
| story.memory.confirm ph4-luna | 12-10 09:00 | luna | 1 / 1 | stale | 12 | 36 | 35 / 1 / 0 / 0 | $0.02 / $0.50 | — | STALE: v7 against v8 |
| story.plan.leaks ph4-luna | 12-10 09:01 | luna | 1 / 2 | stale | 15 | 45 | 13 / 32 / 0 / 0 | $0.04 / $0.50 | — | STALE: v7 against v12 |
| story.plan.leaks ph5 | 12-10 10:41 | luna | 2 / 2 | stale | 15 | 45 | 29 / 16 / 0 / 0 | $0.08 / $0.40 | — | STALE: v7 against v12 |
| story.plan.leaks ph6 | 12-10 12:30 | luna | 2 / 2 | stale | 15 | 45 | 45 / 0 / 0 / 0 | $0.05 / $0.40 | — | STALE: v9 against v12 |
| story.plan.romance fixtures-v2 | 12-10 23:06 | terra | 2 / 2 | stale | 2 (1 run each) | 2 | 2 / 0 / 0 / 0 | $0.21 / $2.00 | — | STALE; partial (`--cases`) |
| story.plan.romance ph4-luna | 12-10 09:15 | luna | 1 / 2 | stale | 8 | 24 | 0 / 3 / 21 / 0 | $0.04 / $3.00 | — | STALE; 21 schema errors |
| story.plan.romance ph5 | 12-10 11:23 | terra | 1 / 2 | stale | 8 | 24 | 4 / 20 / 0 / 0 | $1.41 / $2.50 | — | STALE |
| story.plan.romance ph6 | 12-10 12:09 | terra | 2 / 2 | stale | 8 | 16 | 5 / 1 / 10 / 0 | $1.99 / $2.50 | cap | STALE; also stopped by cap at 16 of 24; 10 provider errors |

Every saved run has no held-out case (`Cases run` contains development cases only), `spentUsd` and `capUsd` set, and `halted` either null or a cap.

## Flags from the card

1. **Older rating run**: `eval/golden/check.rating/runs/ph4-luna.json` (2026-12-10 09:00 UTC) ran set v1 with 7 of the 9 current development cases and prompt `story.output.check` v1. Today's version is v2. Still true; D04's "rating evidence was v1 versus code v2" holds.
2. **Missing consistency evidence**: `check.consistency` (set v1, prompt `story.gate.consistency` v2) has no saved run, so its status is MISSING. Still true.
3. **builder.situations**: STALE, not MISSING. Its only run (ph5) is set v1 and has rubrics; set v2 has no run yet.

## D04 counts, recomputed

- `agent.showrunner/runs/ph6.json`: 20 records, 9 passed, 3 failed without error, 8 errored. The 8 errors all carry "the cap of $3.50 would be passed" and all are run 2. Spend was $0.82 of $3.50. D04's "8 errors" are cap refusals, not provider or model failures. See "Cap refusals" below.
- `story.choices/runs/ph6.json`: 33 records, 31 graded, 27 passed, 0 errored, 2 ungraded (both disputes for a person). D04 holds.

## Cap refusals (not flagged as halted)

`eval/golden/agent.showrunner/target.ts` lines 252–253 catch every exception from the run and return `{ ok: false, error: message }`. A `BuildHalt` from the cap therefore reaches the runner as an ordinary errored record, and `halted` stays null. The other five targets with a catch (`builder.seeds`, `look.draft`, `builder.situations`, `agent.chronicler`, `agent.casting`) were not read line by line. No saved run from them carries a cap message, so none is affected today. `src/story/casting-agent.ts:240` shows the pattern that rethrows a `BuildHalt`.

Note: the refusals came while the run's recorded spend was $0.82 of $3.50. The cap check counts reservations as well as spend (`src/llm/budget.ts`). The size of the reservations was not measured.

## Errors by cause (from the record notes)

| Run | Errors | Note | Reading |
|---|---|---|---|
| injection ph4-luna | 27 | "Invalid schema for response_format 'story_plan'" | The provider rejected the planner's schema. Not a model verdict. |
| story.plan.romance ph4-luna | 21 | same | same |
| story.plan.romance ph6 | 10 | "Cannot connect to API: Headers Timeout Error" (9); "server is overloaded" (1) | Provider transport |
| agent.showrunner ph6 | 8 | "the cap of $3.50 would be passed" | Cap refusal (above) |
| agent.chronicler ph4-luna | 3 | "duplicate key value violates unique constraint work_slug_key" | Raised inside the target (a unique-key collision on a work slug). Not a model output. |

Total 69. All 69 count as failed runs in the pass rate, so they say nothing about the model's answers. For B2: 48 of them are schema rejections.

## Gaps and handoff to B4 and the lead

1. **Cap refusals are not `halted`** (`agent.showrunner` ph6). Fix outside B1's files: rethrow `BuildHalt` in the target's catch. Lead decision.
2. **`pairingProblems` ignores prompts and model.** `--compare` would pair a stale run with a current one without a warning. B4 must add the prompt and model checks, and it must reject runs whose `halted` is set.
3. **No comparable pair exists in the saved data.** Every set has at most one current run, so B4's comparison needs fresh runs (B5, which needs owner approval).
4. **No held-out result exists.** Print "held out: 0 runs" until one is run.
5. **Not recorded in any run**: the revision, and the per-role reasoning efforts. `model` is `provider/model` only. Both are unknown for all 30 runs.
6. **Spend recorded as $0 with records present** (agent.casting ph4-luna, builder.seeds ph5, builder.situations ph5). Treat as unknown, not zero.
7. **`scripts/checks-report.ts`**: the golden column ignores `halted` and errors (see above). Not changed. Lead decision.

## Other saved evaluations (not `GoldenResult` files; not comparable by B4)

- `eval/stress/runs/`: about 27 files dated 2026-12-09 to 2026-12-19, plus `narrow/`. `eval/stress/plants/` (6 plant sets), `run1`–`run4-labels.json`, `script.json`.
- `eval/prose-bench/runs/`: 2 files (2026-12-08); `verdict-2026-12-09.md`.
- `eval/story-quality/bench/`: 3 story files and 3 speech files.
- `eval/keys/`, `eval/fact-keys/`, `eval/relationship-keys/`: answer keys, 2 each. Inputs to key recall, not runs.
- `eval/review/` (1 file) and `eval/prompt-audit/` (1 file): documents.

## Reproduce

Run counts from the saved JSON, one row per run (`file`, records, graded, passed, errored, ungraded, halt reason). Sums: 803, 794, 548, 69, 9; two cap halts.

```
for f in $(find eval/golden -path '*/runs/*.json' | sort); do jq -r --arg f "$f" '[$f, (.records|length), ([.records[]|select(.ungraded|not)]|length), ([.records[]|select(.pass)]|length), ([.records[]|select(.errored)]|length), ([.records[]|select(.ungraded)]|length), (.halted.reason // "-")] | @tsv' "$f"; done
```

Current prompts, from the target registry, with no database and no model call. The script is `current.mts`, kept outside the repo:

```
node_modules/.bin/tsx current.mts "$(pwd)"
```

```ts
const root = process.argv[2];
const { makeTargets } = await import(`${root}/eval/runner/targets.ts`);
for (const [id, t] of Object.entries(makeTargets(undefined)) as [string, { prompts(): unknown }][]) console.log(id, JSON.stringify(t.prompts()));
```

The same scratch approach parsed all 15 sets with `GoldenSet` and all 30 runs with `GoldenResult`. It found no parse errors and no set problems, and the recomputed `summarizeCase` matched the saved `cases` in 30 of 30 runs.

Checks: `git diff --check` and the owned spec `tests/checks-report.test.ts`. No TypeScript changed, so no typecheck or eslint was needed for this change.
