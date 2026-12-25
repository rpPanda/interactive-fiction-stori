# C1: paired-route consequence rubric (offline)

Card C1 of the architecture review, base 3a1ceeb, branch `ar/c1-1`. Synthetic material only; no model, network or paid call. Consumers: F2 (blind evaluation packet, uses the paired routes) and C4 (writer context, traces one paired choice).

Checks: `tests/story-engine.test.ts` (short plan, "paired routes" block) and `tests/story-long.test.ts` (ten-chapter plan, "paired routes on a bounded state graph" block). The two helpers are identical; only the walks and the assertions differ. Both files pass: 36 tests. Command (test database on port 54511): `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u CLOUD_DATABASE_URL -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE DATABASE_URL=postgres://eoo:eoo@localhost:54511/eoo npm test -- tests/story-engine.test.ts tests/story-long.test.ts`

## Rubric

A **paired route** holds the opening constant and changes one legal choice at one chapter. Both sides then follow the same continuation: the first legal choice in plan order, one chapter at a time, to the ending.

Each side is read at every chapter of its continuation:

- **Scene**: the choice's own place, or the next chapter's place when it has none (a structured field, compared exactly).
- **Reader-visible record** (structure only): chapter, reveals found, flags set, standings, costs paid (their text), who was named and how each thread settles, the choices still open, and the ending.
- **Writer's brief** for each chapter (`briefFor`): this carries the acknowledgment (the choice's outcome as the next chapter's first required beat) and the callbacks (later chapters naming the choice's label and cost). Keys are never in a brief.

| Verdict | Condition |
| --- | --- |
| **cosmetic** | Same scene, same record at every chapter, and the same briefs at every chapter. Keys and the order or repetition of a clue list are not compared, since neither reaches the writer. |
| **wording** | Same scene and record, but the writer is given different words: the acknowledgment or a callback. Not cosmetic. |
| **consequential** | The scene or the record differs at some chapter on the continuation. |
| **unavailable** | The plan offers the choice after this chapter, but it is not legal there. The entry names each unmet requirement (`reveal …`, `flag …`), or `refused by a genre rule` when none is unmet. |
| **untested** | A state the walk did not walk because of its cap. Listed with the path that first reached it, its ending, and the choices it offers. |

**Unknown, not clean.** Every verdict is conditional on these, which the rubric does not inspect: prose realisation of the acknowledgment and callbacks; known people, consistency and later-chapter leaks (P3-03a's K, C and L); and reader experience. P3-03a's N (next-chapter consequence) is covered by the scene and record and its E (ending) by the tone and thread outcomes.

## Method and bounds

- **Short plan** (`PLAN`, 3 chapters, 9 actions): walked exhaustively, distinct on the reader-visible record.
- **Longer plan** (`syntheticPlan("medium")`, 10 chapters, 27 actions, 4 parts): walked without a cap, distinct on the same record, and also walked with a cap of 25 to show cap exhaustion. Seeded playthroughs: `playthroughs`, 500 runs, seed 7, uniform choice.
- The walks dedupe on the reader-visible record, which is finer than the engine's `stateSignature` (see Findings).
- The tests assert invariants: cut walk stops at its cap and reports its frontier; the full walk completes and exercises every action; every unavailable entry names an unmet need; every tone is reached and every run is accounted for; the same seed gives the same runs. The observed counts below are kept here, not pinned in the tests.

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
- Medium, no cap (7 entries): chapter 8 `c8-gated` (`flag part-3-lead`); chapter 7 `c7-gated` (`reveal green-ink`); chapter 5 `c5-gated` (`flag part-2-lead`); chapter 6 `c6-gated` (`reveal debt-letter`); chapter 3 `c3-gated` (`reveal lisle-key`); chapter 2 `c2-gated` (`flag part-1-lead`); chapter 4 `c4-gated` (`reveal unbolted-door`).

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

The cap is a test bound, not a product limit (`MAX_STATES` = 50,000 in `exploreStates`).

## Synthetic cases

Narrative-evidence fields: case ID, world pin, chapter, allowed facts and knower, choice, expected effect and due point, actual evidence, verdict (pass | fail | unknown), uncertainty. "Pass" means the rubric gave the expected verdict; it is not a literary judgment.

| Case | World pin · chapter | Allowed facts · knower | Choice | Expected effect · due point | Actual evidence | Verdict | Uncertainty |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AR-C1-S1 | `fixtures/stories/settlement.ts` `PLAN` at 3a1ceeb · after ch. 1 | none · Hester Dunn | `search-room` vs `follow-ned` | consequential: different scenes, clues (`unbolted-door`, `debt-letter` vs `green-ink`, `unbolted-door`) and costs; due ch. 2 brief and ch. 3 callback | consequential | pass | prose not read; cost texts are fixture strings |
| AR-C1-S2 | same · after ch. 1 | none · Hester | `search-room` vs `ask-lisle` | consequential: `lisle-key` found, no cost; due ch. 2 offers | consequential | pass | as S1 |
| AR-C1-S3 | same · after ch. 2 via `search-room` | `unbolted-door`, `debt-letter` · Hester | `green-ink-to-holmes` | unavailable: needs `green-ink`; due ch. 2 offers | unavailable (`reveal green-ink`) | pass | none |
| AR-C1-S4 | constructed twin of `search-room`: key `search-again`, a clue listed twice; label, outcome, scene and cost the same · after ch. 1 | none · Hester | `search-room` vs `search-again` | cosmetic: same scene, record and briefs to the ending | cosmetic | pass | prose unknown; K, C, L unknown |
| AR-C1-S5 | as S4, with another label and outcome · after ch. 1 | none · Hester | `search-room` vs `search-again` | wording: the acknowledgment (ch. 2 first beat) differs | wording | pass | the rubric does not judge which wording is better |
| AR-C1-S6 | as S4, cost "Mr. Hurd sees her at the copying-room door." · after ch. 1 | none · Hester | `search-room` vs `search-again` | consequential: cost carried into the ch. 3 callback | consequential | pass | effect on prose unknown |
| AR-C1-L1 | `fixtures/stories/long.ts` `syntheticPlan("medium")` at 3a1ceeb · after ch. 1 | none · Hester | `c1-deed` vs `c1-deed-again` (twin, same writer-facing fields) | cosmetic | cosmetic | pass | twin built in the test |
| AR-C1-L2 | as L1, with another label and outcome | none · Hester | `c1-deed` vs twin | wording | wording | pass | as S5 |
| AR-C1-L3 | as L1, cost "Ned has stopped looking her in the eye." | none · Hester | `c1-deed` vs twin | consequential: cost carried forward | consequential | pass | as S6 |
| AR-C1-L4 | medium, walk capped at 25 | per state | all states | cap exhaustion with listed uncovered paths | exhausted; 25 visited; 11 frontier (table above); 1 unavailable | pass | cap is test-local |
| AR-C1-L5 | medium, uncapped walk | per state | all states | full coverage: all actions exercised, no frontier, 0 cosmetic, 0 wording | as expected; 7 unavailable entries | pass | almost every pair differs by scene (see Findings), so counts are mostly scene-driven |
| AR-C1-L6 | medium, 500 seeded runs, seed 7 | per run | uniform choice | every tone reached; runs accounted for; repeat with same seed is identical | hopeful 53, bittersweet 296, dark 151; 0 stranded | pass | uniform choice is not reader behaviour |
| AR-C1-P1 | `PLAN` and medium · prose | any | any | a chapter's prose realises a cost or a callback | not measured | unknown | no prose in the offline rubric; C4 and F2 |

## Findings for the lead (not changed here; `src/` is read-only for C1)

1. **`consequence()` cannot tell two costs apart.** `src/story/plan.ts:327` records `a.effects.cost !== null`, so two choices that differ only in cost text are "the same thing" to `checkPlan` and to the offer's `distinct` rule (`src/story/state.ts:617`). The rubric treats a different cost as consequential, because it is carried into later briefs. Read from code; not asserted in a test.
2. **`stateSignature` merges states the rubric keeps apart.** `src/story/state.ts:536` keeps costs as a count and standings as the latest word only, while callbacks use cost text. `exploreStates` and `playthroughs` dedupe on it, so their state counts are coarser than this walk's. Not compared.
3. **Scene comparison is exact, and it dominates the medium walk.** A place string that differs in any wording counts as a different scene, so the rubric can over-report "consequential" but cannot report "cosmetic" for a pair it cannot match exactly. In the medium plan, a chapter's deed, course and gated choices have different places by construction, so the scene alone decides almost every pair; the final choices share a scene and differ in who is named. The medium walk's pair counts therefore say little about record-level differences, which the twins (L1 to L3) exercise.
4. **The base fixtures have no cosmetic or wording choice.** Neither plan offers two choices that the rubric finds narratively identical. The only cosmetic and wording pairs are the constructed twins.
5. **Round 1 review.** The first draft's "cosmetic" twins changed label and outcome, which reach the writer. They are now cosmetic only when those fields are identical (S4, L1); a changed label or outcome is "wording" (S5, L2).

## Handoff

- **F2:** factor pairs are AR-C1-S1 and AR-C1-S2 (`search-room` vs `follow-ned`, `search-room` vs `ask-lisle`), both consequential after ch. 1 of `PLAN`. Controls: S4 (cosmetic, writer-identical) and S5 (wording only). Hold the opening fixed and vary only the choice.
- **C4:** trace AR-C1-S1. Next-chapter facts for the writer: reveals `unbolted-door` and `debt-letter` vs `green-ink` and `unbolted-door`; scenes "The copying-room at Hurd's, Chancery Lane, after seven" vs "The Bar of Gold, an opium den in Upper Swandam Lane, by the river"; cost text carried into the ch. 3 callback: "Dr. Roylott now knows her name, and the school her brother Kit attends." vs "Ned knows she followed him into the Bar of Gold, and will not meet her eye."
- **Not done:** no prose, no model, no live run, no shared fixture or product code changed.
