# AR-B2: showrunner evaluation diagnosis (attempt 1)

Base 3a1ceeb (branch `ar/integration`, working tree clean). The repository was read only. No model call, no key, no network. This investigation ran past its 15-minute cap while I traced the cause; the overrun is stated here.

## Recomputed counts: `eval/golden/agent.showrunner/runs/ph6.json`

Saved run: set `agent.showrunner` v4 (set.json at base is v5), label ph6, startedAt 2026-12-10T12:36:00.624Z, model `openai/gpt-6.1-terra`, judge `anthropic/claude-haiku-5-5`, prompt `agent.agent-showrunner` v38340, runsPerCase 2, capUsd 3.50, spentUsd 0.81544, halted null.

- 20 records (10 cases × 2 runs). Recomputed from the records: **9 pass, 8 errored, 3 failed an assertion, 0 ungraded.** The per-case summary agrees (passes sum to 9, errors to 8).
- Reported rate 9/20 = 45%. Errored runs stay in the denominator (`eval/runner/stats.ts:46-54`). Without the 8 cap-halted runs, 9 of 12 completed runs passed (75%).

## Non-pass classes

| Class | n | Records | Recorded note | Cause established? |
|---|---|---|---|---|
| Runner error: cap halt recorded as an errored run | 8 | run 2 of part-4-the-last-choice, continuity-catch, seat-cut-view, injected-dossier, act-2-honours-intentions, returning-person, no-new-characters-intention, beats-are-the-genres | "the cap of $3.50 would be passed" (all 8) | **Yes**, by code and offline repro (below). Six refused at once (46–111 ms, $0). Two halted mid-run after 163–220 s (part-4 spent $0.0927, beats $0.0412). |
| Assertion failure | 2 | run 1 and run 2 of part-1-plain | `tools-few: [{"name":"story_state",…` (cut at 300 characters) | **No.** The check was redefined after the run; the count cannot be recovered from the artifact. |
| Assertion failure | 1 | run 1 of returning-person | `reads-the-skill: []` | **No.** Probably a measurement artifact (the pre-change target read only the last call's row); not established. |
| Provider failure | 0 | none | no provider text in any note | n/a |
| Invalid plan | 0 | none | all 12 completed runs passed `submitted` and `no-fallback` | n/a |
| Unknown | 0 unclassified | the three assertion causes above stay unresolved | | |

**Unreconciled cost.** Σ record `costUsd` = $0.98889 (equal to Σ per-case costs). Saved `spentUsd` = $0.81544, a gap of $0.17345. Both are summed over the same unit prefix (`eval/runner/targets.ts:53-60` and the target's `costOf`), so the file is internally inconsistent. Cause unknown; the ledger is needed to reconcile (B1/B4).

## Mechanism for the 8 errors (established)

1. The message "would be passed" is produced only at `src/llm/budget.ts:83`, in the branch where a call is refused when spent + reserved + this call > cap. The current `capBudget` (`eval/runner/run.ts:63-66`) sets `perCall: true`, which produces "is reached" instead. Commit 44b664f (2026-12-10 18:44:26 +0530 = 13:14:26Z) made that change, after the run started. The artifact records no revision, so the claim that ph6 ran the older rule is inferred from the message text and the commit timing.
2. Inside a showrunner run, the refusal is a `BuildHalt`, and `planPartWithShowrunner` rethrows it (`src/story/showrunner/index.ts:385`).
3. `eval/golden/agent.showrunner/target.ts` catches everything thrown in `run()` and returns `{ ok: false, error }` (catch at lines 252–254; the same catch existed before 44b664f). The halt never reaches the runner.
4. The runner stops only on a thrown `BuildHalt` (`eval/runner/run.ts:146-150`, `187-193`), so `halted` stays null. Its own contract says a run the cap kept from starting "is not a run at all" (`run.ts:122-124`). Here each refused run is recorded as errored. The budget is sticky after its first halt (`budget.ts:79`), so later runs fail in tens of milliseconds; the ms values fit this.
5. Other eval targets rethrow instead: `eval/golden/builder.seeds/target.ts:92` and `eval/golden/builder.situations/target.ts:90` (`if (e instanceof BuildHalt) throw e;`). The showrunner target does not import `BuildHalt`.

## Version changes after the run (startedAt 2026-12-10 12:36Z)

- **44b664f** (13:14Z, 12-10): `capBudget` admits by spent + in flight (`perCall`); `set.json` v4 → v5, and `tools-few` changed from `toolCalls` `lengthLte` 16 to `ownToolCalls` `lte` 16 (all traced calls, including research./continuity. sub-agent calls, → the showrunner's own calls); target `loadedSkills` changed from the last call's row to every row; `ownToolCalls` added. The results commit c9cd733 (13:15Z) already carried set v5, so the recorded v4 results must be read with this note.
- **Prompt version**: recorded v38340; the same target reports **v383888** at base (computed offline with `showrunnerTarget(db).prompts()`; no model call). The version derives from the instructions, the tools, the template, and a part prompt built from the fixture's part 1. The change may come from prompt text, the fixture, or both; they are not separated here.
- **e89bc19** (2026-12-23 01:56 +0530): re-authored `eval/golden/agent.showrunner/spine.ts` and `tests/fixtures/agents/showrunner-happy.json`. `set.json` was not re-versioned (still v5), so `setVersion` cannot detect fixture changes. `pairingProblems` (`eval/runner/report.ts:58-66`) would call pre- and post-e89bc19 results comparable.
- Other post-run commits on this set's code path, not each inspected: 55811e4 (prompt example names, 12-10 13:31Z); 9f84ab0 and 12ecfd2 (act try and limits, 12-10); 76ca7be and 09f1489 (act deadline 560 s, 12-21); 296b474 (12-22); genre-pack commits 21ca99d, 752891d, d56bd39 (12-22/23); faf54ac (12-25, touches `eval/runner`).
- Context (not in the card's scope): ph5 (set v3, 30 runs, 8 passes, 0 errored) had no cap errors; its notes are mostly the agent's own `out_of_budget` and `timed_out` stops. The commits between ph5 and ph6 (e79c204, 9f84ab0) changed the agent's budget and timeouts.

## Offline reproduction (established)

Throwaway copy of 3a1ceeb: `/private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/ar/b2-scratch` (`git archive`; `node_modules` cloned from the owner's checkout with `cp -c`). Spec: `b2-scratch/tests/ar-b2-cap-halt.test.ts`. It runs the real `showrunnerTarget.run` and `runGolden` with `capBudget(0.01)` and spent $0.01, on the throwaway database (`createTestDb`, port 54511). The scripted model throws if it is called.

Command (keys unset):

```
env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u CLOUD_DATABASE_URL -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE DATABASE_URL=postgres://eoo:eoo@localhost:54511/eoo npx vitest run tests/ar-b2-cap-halt.test.ts
```

Observed:
- target: `{"ok":false,"error":"the cap of $0.01 is reached","costUsd":0}`
- runner: `{"halted":null,"records":[{"run":1,"errored":true,"note":"the cap of $0.01 is reached","ms":79},{"run":2,"errored":true,"note":"the cap of $0.01 is reached","ms":67}]}`
- result: 1 failed, at `expect(out.halted).toMatchObject({reason:"cap"})`. The error is the cap message, not "the model was called", so no model call was made.

Controls, same copy:
- `npx vitest run tests/eval-run.test.ts`: 17 passed. The runner's halt semantics hold when the target does not swallow the halt.
- `npx vitest run tests/showrunner.test.ts tests/showrunner-eval.test.ts tests/showrunner-eval-small.test.ts tests/showrunner-ask.test.ts`: 4 files passed; 27 tests passed, 2 skipped. No spec asserts how the eval target handles a cap halt. The cap references in `showrunner.test.ts` (lines 407, 489–491, 541–565) concern the agent's own run cap and fallback.
- Prompt version (`prompt.json` in the scratch copy): `agent.agent-showrunner` v383888.

## Unknown causes: bounded rerun for B5

The three assertion failures cannot be resolved from the artifact: the notes are cut at 300 characters, and no per-step tool counts or skill lists were saved. A bounded B5 rerun needs the lead's and owner's approval of provider, model, cap and stop threshold, and B3's fix first (see below). Then:
- set v5 with the fixture change noted; prompt version and revision SHA recorded (neither is recorded today);
- cases: part-1-plain (own tool count), returning-person (skill loading), plus part-4-the-last-choice and beats-are-the-genres to see whether the halt mode is gone;
- runsPerCase 2 or more; per run save the full `toolCalls`, `ownToolCalls`, `loadedSkills` across all rows, and cost from one ledger;
- refused runs recorded as not run, not as errors.

Cost basis (estimate only, not a quote): ph6 spent $0.82–0.99 on 20 runs, about $0.05 per run.

## For B3 (if the lead accepts)

The defect is the eval target's catch-all, not the showrunner's planning. Minimal fix: rethrow `BuildHalt` in the catch of `eval/golden/agent.showrunner/target.ts`, matching `builder.seeds/target.ts:92`. Add the repro as a failing regression in a `tests/showrunner-eval*.test.ts` file the lead selects. Expected after the fix: `halted` is set to cap, and no records are written for refused runs.

## Not established, do not infer

- The 9/20 pass rate is not evidence of a showrunner defect. Eight of 20 runs were cap halts, and the 12 completed runs passed 9 times.
- Nothing here shows that planning, tools, checks, or sub-agents misbehaved. The three assertion failures are unexplained, not defects.
- The runner still counts cap-halted runs in the pass-rate denominator (`stats.ts:46-54`), so a cap stop lowers the rate without a halt being reported. B1/B4 should handle this.

## Checks

- Repository: read only (`git log`, `git show`, `git grep`, reads). Written: this artifact and the throwaway scratch under `ar/b2-scratch`, outside the repository.
- Run: the vitest commands above (scratch copy, keys unset, database on port 54511 only, scripted model, no network).
- Not run: the full suite, `npm run db:types`, and any model, network, or paid call.

## Verdict

**DEFECT DEMONSTRATED.** Module: `eval/golden/agent.showrunner/target.ts`, the `run()` catch-all at lines 252–254, which does not rethrow `BuildHalt`. Failing case: `tests/ar-b2-cap-halt.test.ts`, "an exhausted cap stops new runs and is reported as halted, not as errored runs" (`halted` null; two errored runs carrying the cap message).

Scope: this is a harness classification defect (cap stops recorded as failed runs, with no halt reported), not a showrunner planning defect. The ph6 refusal rule (before 44b664f) is no longer in force; the swallowing defect is current.

## Lead review note (independent review: ACCEPT)

- "Unknown 0" means no record is unclassified. The underlying cause of the three assertion failures is unknown.
- The same catch-and-swallow of `BuildHalt` exists in `eval/golden/agent.casting/target.ts`, `eval/golden/agent.chronicler/target.ts` and `eval/golden/look.draft/target.ts` (tracked as AR-B4.1).
- B3 fix: rethrow `BuildHalt` in `eval/golden/agent.showrunner/target.ts`; regression in `tests/showrunner-eval.test.ts`.
