# C1: paired-route consequence rubric (offline)

Card C1 of the architecture review, base 3a1ceeb, branch `ar/c1-1`. Synthetic material only; no model, network or paid call. Consumers: F2 (blind evaluation packet, uses the paired routes) and C4 (writer context, traces one paired choice).

Checks: `tests/story-engine.test.ts` ("paired routes" block) and `tests/story-long.test.ts` ("paired routes on a bounded state graph" block). The two helper copies have identical code and comments; only the walks and the assertions differ. Together the two files pass: 36 tests. Command (test database on port 54511): `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u CLOUD_DATABASE_URL -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE DATABASE_URL=postgres://eoo:eoo@localhost:54511/eoo npm test -- tests/story-engine.test.ts tests/story-long.test.ts`

## Rubric

A **paired route** holds the opening constant and changes one legal choice at one chapter. Both sides then follow the same continuation: the first legal choice in plan order, one chapter at a time, to the ending.

Each side is read at every chapter of its continuation:

- **Scene**: the choice's own place, or the next chapter's place when it has none (a structured field, compared exactly).
- **Reader-visible record** (structure only): chapter, reveals found (as a sorted list), flags set, standings, costs paid (their text, in order), how each thread settles and whom the protagonist named, the choices still open (by action key), and the ending.
- **Writer's brief** (`briefFor`), in two parts:
  - *Wording*: the acknowledgment (`must[0]`: the choice's outcome, the first beat after it) and the callbacks in `should` and `may`. `should` also holds the director's bond lines.
  - *Structure*: every other field: the setting (place and time), who is on stage (`present`, which a choice changes through `Action.present`), the chapter and part, the pace, the other beats, and the rest of the brief.

| Verdict | Condition |
| --- | --- |
| **cosmetic** | Same scene, same record at every chapter, same structure of every brief, and the same wording. |
| **wording** | Same scene, record and structure; only the acknowledgment or a line of wording differs. Not cosmetic. |
| **consequential** | The scene, the record or any structural part of a brief differs at some chapter on the continuation, including who is on stage. |
| **unavailable** | The plan offers the choice after this chapter, but it is not legal there. The entry names each unmet requirement (`reveal …`, `flag …`), or `refused by a genre rule` when none is unmet. |
| **uncovered** | A state the walk did not visit because of its cap. Listed with the path that first reached it, its ending, and the choices it offers. |

A clue listed twice is recorded once, and the chosen action's key is not in these briefs (both shown by AR-C1-S4). Open choices are compared by key (Finding 7).

**Unknown, not clean.** A verdict is conditional on these checks from P3-03a (`plan/roadmap-next/phase2-3.md:192`), which the offline rubric does not inspect. The helper reports each one as `unknown`:

- the prose of the acknowledgment and callbacks: whether the consequence is observable to a reader;
- whether the people are known to the reader; names, amounts and viewpoint in prose;
- whether the ending resolves the central question once; that nothing from a later chapter appears before the choice that leads to it (P3-03a's own check);
- leaks, rating breaches and safety (the Q1 blocker). Dead ends (no options, no ending) are not counted; the simulation counts stranded runs instead (0 of 500).

## Method and bounds

- **Short plan** (`PLAN`, 3 chapters, 9 actions): walked exhaustively, distinct on the reader-visible record.
- **Longer plan** (`syntheticPlan("medium")`, 10 chapters, 27 actions): walked without a cap, and again with a cap of 25 to show cap exhaustion. Seeded playthroughs: `playthroughs`, 500 runs, seed 7, uniform choice.
- The walks dedupe on the reader-visible record, which is finer than the engine's `stateSignature` (Finding 2).
- The tests assert invariants, not totals: the capped walk stops at its cap and reports its frontier; the full walk completes and exercises every action; every unavailable entry names an unmet need; every tone is reached and every run is accounted for; the same seed gives the same runs. The observed counts below are kept here, not pinned in the tests.
- The product's bound is `MAX_STATES` = 50,000 (`src/story/headless.ts:50`); the cap of 25 is test-local.

## Results (observed)

| Walk | Visited | Exhausted | Exercised | Verdicts (pairs) | Unavailable (unique) |
| --- | --- | --- | --- | --- | --- |
| Short `PLAN`, exhaustive | 19 states | no | 9 of 9 actions | consequential 38; cosmetic 0; wording 0 | 1 (below) |
| Medium, cap 25 | 25 states | **yes**, 11 frontier states | not reported | consequential 37; cosmetic 0; wording 0 | 1 (below) |
| Medium, no cap | 4906 states | no | 27 of 27 actions | consequential 4680; cosmetic 0; wording 0 | 7 (below) |

Seeded simulation, medium plan, seed 7, 500 runs: hopeful 53 (10.6%), bittersweet 296 (59.2%), dark 151 (30.2%); 0 stranded; no action untaken.

**Unavailable choices, with unmet requirements**

- Short: chapter 2, `green-ink-to-holmes`, unmet `reveal green-ink`.
- Medium, cut at 25: chapter 8, `c8-gated`, unmet `flag part-3-lead`.
- Medium, no cap (7 entries, in walk order): chapter 8 `c8-gated` (`flag part-3-lead`); chapter 7 `c7-gated` (`reveal green-ink`); chapter 5 `c5-gated` (`flag part-2-lead`); chapter 6 `c6-gated` (`reveal debt-letter`); chapter 3 `c3-gated` (`reveal lisle-key`); chapter 2 `c2-gated` (`flag part-1-lead`); chapter 4 `c4-gated` (`reveal unbolted-door`).

**Uncovered paths at cap 25 (11 frontier states).** Each path is the choices from the opening; "unvisited" lists the choices the walk did not take from that state. None is an ending.

| # | Path | Unvisited |
| --- | --- | --- |
| 1 | c1-deed, c2-deed, c3-deed, c4-deed, c5-deed, c6-deed, c7-gated | c8-deed, c8-course |
| 2 | c1-deed, c2-deed, c3-deed, c4-deed, c5-deed, c6-course | c7-deed, c7-course, c7-gated |
| 3 | c1-deed, c2-deed, c3-deed, c4-deed, c5-course | c6-deed, c6-course, c6-gated |
| 4 | c1-deed, c2-deed, c3-deed, c4-deed, c5-gated | c6-deed, c6-course, c6-gated |
| 5 | c1-deed, c2-deed, c3-deed, c4-course | c5-deed, c5-course |
| 6 | c1-deed, c2-deed, c3-deed, c4-gated | c5-deed, c5-course |
| 7 | c1-deed, c2-deed, c3-course | c4-deed, c4-course, c4-gated |
| 8 | c1-deed, c2-course | c3-deed, c3-course |
| 9 | c1-deed, c2-gated | c3-deed, c3-course |
| 10 | c1-course | c2-deed, c2-course |
| 11 | c1-gated | c2-deed, c2-course |

## Synthetic cases

Narrative-evidence fields: case ID, world pin, chapter, allowed facts and knower, choice, expected effect and due point, actual evidence, verdict (pass | fail | unknown), uncertainty. "Pass" means the rubric gave the expected verdict; it is not a literary judgment.

| Case | World pin · chapter | Allowed facts · knower | Choice | Expected effect · due point | Actual evidence | Verdict | Uncertainty |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AR-C1-S1 | `fixtures/stories/settlement.ts` `PLAN` at 3a1ceeb · after ch. 1 | none · Hester Dunn | `search-room` vs `follow-ned` | consequential: different scenes, clues (`unbolted-door`, `debt-letter` vs `green-ink`, `unbolted-door`) and costs; due ch. 2 brief and ch. 3 callback | consequential | pass | prose not read; cost texts are fixture strings |
| AR-C1-S2 | same · after ch. 1 | none · Hester | `search-room` vs `ask-lisle` | consequential: `lisle-key` found, no cost; due ch. 2 offers | consequential | pass | as S1 |
| AR-C1-S3 | same · after ch. 2 via `search-room` | `unbolted-door`, `debt-letter` · Hester | `green-ink-to-holmes` | unavailable: needs `green-ink`; due ch. 2 offers | unavailable (`reveal green-ink`) | pass | none |
| AR-C1-S4 | constructed twin of `search-room`: key `search-again`, a clue listed twice; label, outcome, scene, cast on stage and cost the same · after ch. 1 | none · Hester | `search-room` vs `search-again` | cosmetic: same scene, record, brief structure and wording to the ending | cosmetic | pass | prose and the P3-03a checks listed above unknown |
| AR-C1-S5 | as S4, with another label and outcome · after ch. 1 | none · Hester | `search-room` vs `search-again` | wording: the acknowledgment (ch. 2 first beat) differs | wording | pass | the rubric does not judge which wording is better |
| AR-C1-S6 | as S4, cost "Mr. Hurd sees her at the copying-room door." · after ch. 1 | none · Hester | `search-room` vs `search-again` | consequential: cost carried into the ch. 3 callback | consequential | pass | effect on prose unknown |
| AR-C1-S7 | as S4, with Roylott and Ned on stage (`present`) · after ch. 1 | none · Hester | `search-room` vs `search-again` | consequential: a different cast on stage in ch. 2 is structure, not wording | consequential | pass | prose realisation unknown |
| AR-C1-L1 | `fixtures/stories/long.ts` `syntheticPlan("medium")` at 3a1ceeb · after ch. 1 | none · Hester | `c1-deed` vs `c1-deed-again` (twin: same writer-facing fields, clue listed twice) | cosmetic | cosmetic | pass | twin built in the test |
| AR-C1-L2 | as L1, with another label and outcome | none · Hester | `c1-deed` vs twin | wording | wording | pass | as S5 |
| AR-C1-L3 | as L1, cost "Ned has stopped looking her in the eye." | none · Hester | `c1-deed` vs twin | consequential: cost carried forward | consequential | pass | as S6 |
| AR-C1-L7 | as L1, with Holmes on stage (Ned is already on stage in ch. 2, so adding Ned alone changes nothing) | none · Hester | `c1-deed` vs twin | consequential: a change of cast in the brief's structure | consequential | pass | as S7 |
| AR-C1-L4 | medium, walk capped at 25 | per state | all states | cap exhaustion with listed uncovered paths | exhausted; 25 visited; 11 frontier (table above); 1 unavailable | pass | cap is test-local |
| AR-C1-L5 | medium, uncapped walk | per state | all states | full coverage: all actions exercised, no frontier, 0 cosmetic, 0 wording | as expected; 7 unavailable entries | pass | almost every pair differs by scene (Finding 3) |
| AR-C1-L6 | medium, 500 seeded runs, seed 7 | per run | uniform choice | every tone reached; runs accounted for; repeat with same seed is identical | hopeful 53, bittersweet 296, dark 151; 0 stranded | pass | uniform choice is not reader behaviour |
| AR-C1-P1 | `PLAN` and medium · prose | any | any | a chapter's prose realises a cost or a callback | not measured | unknown | no prose in the offline rubric; C4 and F2 |

## Findings for the lead (not changed here; `src/` is read-only for C1)

1. **Cost text is invisible to the consequence signature.** `consequence()` (`src/story/plan.ts:327-332`) records `a.effects.cost !== null`, not the text. `checkPlan` (`plan.ts:517`) and the `distinct` rule (`state.ts:618`) both compare these signatures, so two offered choices that differ only in cost text count as the same thing. The rubric treats a different cost as consequential, because the text is carried into later briefs. Read from code; not asserted in a test.
2. **`stateSignature` merges states the rubric keeps apart.** `src/story/state.ts:536-546` keeps costs as a count capped at `costCap` and splits reveals by what the next chapter needs. `exploreStates` and `playthroughs` dedupe on it, so their state counts are coarser than this walk's. Not compared.
3. **Scene comparison is exact, and it dominates the medium walk.** A place string that differs in any wording counts as a different scene, so the rubric can over-report "consequential" but cannot report "cosmetic" for a pair it cannot match exactly. In the medium plan, a chapter's deed, course and gated choices have different places by construction, so the scene alone decides almost every pair; the final choices share a scene and differ in who is named. The medium walk's pair counts therefore say little about record-level differences, which the twins (L1 to L3, L7) exercise.
4. **The base fixtures have no cosmetic or wording choice.** Neither plan offers two choices that the rubric finds narratively identical. The only cosmetic and wording pairs are the constructed twins.
5. **Round 1 review.** The first draft's "cosmetic" twins changed label and outcome, which reach the writer. They are now cosmetic only when those fields are identical (S4, L1); a changed label or outcome is "wording" (S5, L2).
6. **Round 2 review.** The split is by brief field. `must[0]`, `should` and `may` are wording; `setting`, `present`, `chapter`, `part`, `pace` and the rest of `must` are structure. Residual: `should` also holds the bond lines (`src/story/director.ts:262-263`), which follow the cast on stage and, at director version 2 or later, the earlier picks (`director.ts:252-262`). A difference in those lines alone would read as wording; no case here produces one. `scenes` and `sections`, when a story carries them, are structure, so wording inside them would read as consequential (an over-report, not a missed difference).
7. **Keys in the record.** `perceived` lists the open choices by action key (`next`). Two plans that offer the same choice under different keys then differ in the record although the writer sees the same thing, so such a pair reads as consequential (an over-report). Comparing labels there would fix it; not made here, because this round only changes the classification.

## Handoff

- **F2:** factor pairs are AR-C1-S1 and AR-C1-S2 (`search-room` vs `follow-ned`, `search-room` vs `ask-lisle`), both consequential after ch. 1 of `PLAN`. Controls: S4 (cosmetic, writer-identical), S5 (wording only) and S7 (a change of cast, consequential). Hold the opening fixed and vary only the choice.
- **C4:** trace AR-C1-S1. Next-chapter facts (`fixtures/stories/settlement.ts:165-179`): reveals `unbolted-door` and `debt-letter` vs `green-ink` and `unbolted-door`; scenes "The copying-room at Hurd's, Chancery Lane, after seven" vs "The Bar of Gold, an opium den in Upper Swandam Lane, by the river"; cost text carried into the ch. 3 callback: "Dr. Roylott now knows her name, and the school her brother Kit attends." vs "Ned knows she followed him into the Bar of Gold, and will not meet her eye."
- **Not done:** no prose, no model, no live run, no shared fixture or product code changed.
