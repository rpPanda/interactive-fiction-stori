# C1: paired-route consequence rubric (offline)

Card C1 of the architecture review, base 3a1ceeb, branch `ar/c1-1`. Synthetic material only; no model, network or paid call. Consumers: F2 (blind evaluation packet, uses the paired routes) and C4 (writer context, traces one paired choice).

Checks: `tests/story-engine.test.ts` (short plan, "paired routes" block) and `tests/story-long.test.ts` (ten-chapter plan, "paired routes on a bounded state graph" block). Both pass: 36 tests in the two files. Command (test database on port 54511): `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u CLOUD_DATABASE_URL -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE DATABASE_URL=postgres://eoo:eoo@localhost:54511/eoo npm test -- tests/story-engine.test.ts tests/story-long.test.ts`

## Rubric

A **paired route** holds the opening constant and changes one legal choice at one chapter. The continuation is the same on both sides: the first legal action in plan order, to the ending.

The reader-visible record of a state is read from structure only (no prose, labels or outcome lines): chapter, reveals found, flags set, standings, costs paid (their text), who was named and how each thread settles, the choices still open, and the ending.

| Verdict | Condition |
| --- | --- |
| **unavailable** | The plan offers the choice after this chapter, but it is not legal here. The record gives the unmet `requires` (reveals or flags). |
| **untested** | A state or path the walk did not reach: the cap stopped the walk, and the states met past it are counted as uncovered. |
| **cosmetic** | Both choices lead into the same scene (the action's `place`, or the next chapter's place when the action has none), and the record is equal now and at the ending. Keys, labels and outcome wording are excluded. |
| **consequential** | Any other difference: scene, a cost carried forward, a reveal or flag, a standing, a name, the open choices, the ending or a thread's payoff. |

Mapping to P3-03a's criteria: N (next-chapter consequence) is covered by the record and scene. E (ending) is covered by the tone and thread outcomes. K (known people), C (consistency) and L (no later-chapter leak) need prose and are **unknown** here.

## Method and bounds

- **Short plan** (`PLAN`, 3 chapters, 9 actions): exhaustive. Every distinct reader-visible state is walked, so there is no cap and no uncovered path.
- **Longer plan** (`syntheticPlan("medium")`, 10 chapters, 27 actions, 4 parts): a bounded walk, deduplicated on the record, plus seeded simulations. Two caps: 25 states (to show cap exhaustion) and 5000 (to show full coverage on this plan). `playthroughs` runs 500 runs with seed 7 (uniform choice).
- Pins: the long-plan numbers were observed on the first run and pinned, so they guard against silent change rather than test an independent expectation. The short-plan verdicts for the constructed pairs were written before the run.
- The record walk is finer than the engine's `stateSignature` (see Findings), so its state counts are not comparable with `exploreStates`.

## Results

| Plan | Walk | Visited | Uncovered | Exhausted | Pairs | Unavailable |
| --- | --- | --- | --- | --- | --- | --- |
| Short (`PLAN`) | exhaustive | 19 states, 9 of 9 actions | 0 | no | all consequential, 0 cosmetic | `green-ink-to-holmes`, twice: after `search-room` and after `ask-lisle` (needs `green-ink`) |
| Medium, cap 25 | bounded | 25 states | 11 edge states | **yes** | 37 consequential, 0 cosmetic | 1 |
| Medium, cap 5000 | bounded | 4906 states | 0 | no (94 under the cap) | 4680 consequential, 0 cosmetic | 456 (state, choice) pairs |

Seeded simulation, medium plan, seed 7, 500 runs: hopeful 53 (10.6%), bittersweet 296 (59.2%), dark 151 (30.2%); 0 stranded; all 27 actions taken by some run.

Remaining uncovered paths: in the short plan, none. In the medium plan, none at cap 5000, but 11 edge states at cap 25. The cap is a test-local bound, not the product limit (`MAX_STATES` = 50,000 in `exploreStates`).

## Synthetic cases

Narrative-evidence fields: case ID, world pin, chapter, allowed facts and knower, choice, expected effect and due point, actual evidence, verdict (pass | fail | unknown), uncertainty. "Pass" means the rubric produced the expected classification; it is not a literary judgment.

| Case | World pin · chapter | Allowed facts · knower | Choice | Expected effect · due point | Actual evidence | Verdict | Uncertainty |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AR-C1-S1 | `fixtures/stories/settlement.ts` `PLAN` at 3a1ceeb · after ch. 1 | none · Hester Dunn | `search-room` vs `follow-ned` | consequential: different clues found and different cost text; due ch. 2 offers and the ch. 3 callback | consequential | pass | Prose not read; cost text is a fixture string |
| AR-C1-S2 | same · after ch. 1 | none · Hester | `search-room` vs `ask-lisle` | consequential: `lisle-key` found, no cost; due ch. 2 offers | consequential | pass | As S1 |
| AR-C1-S3 | same · after ch. 2 via `search-room` | `unbolted-door`, `debt-letter` · Hester | `green-ink-to-holmes` | unavailable: needs `green-ink`; due ch. 2 offer | unavailable (needs `green-ink`) | pass | None |
| AR-C1-S4 | constructed twin of `search-room` (key `search-again`, other wording, a clue listed twice) · after ch. 1 | none · Hester | `search-room` vs `search-again` | cosmetic: same clues, cost, scene, ending | cosmetic | pass | Proves detectability only; wording judged as irrelevant by construction |
| AR-C1-S5 | as S4, cost changed to "Mr. Hurd sees her at the copying-room door." | none · Hester | `search-room` vs `search-again` | consequential: cost text carried forward | consequential | pass | Effect on prose unknown |
| AR-C1-S6 | `PLAN` · after ch. 2 via `follow-ned` | `green-ink`, `unbolted-door` · Hester | `accuse-hurd` vs `green-ink-to-holmes` | consequential by scene: Mr. Farrant's room vs Baker Street at dawn | consequential | pass | First draft called this cosmetic; corrected after the scene check (see Findings) |
| AR-C1-L1 | `fixtures/stories/long.ts` `syntheticPlan("medium")` at 3a1ceeb · after ch. 1 | none · Hester | `c1-deed` vs `c1-deed-again` (twin, same effects) | cosmetic | cosmetic | pass | Twin built in the test |
| AR-C1-L2 | as L1, twin cost "Ned has stopped looking her in the eye." | none · Hester | `c1-deed` vs twin | consequential: cost carried forward | consequential | pass | As S5 |
| AR-C1-L3 | medium, walk capped at 25 states | per state | all states | cap exhaustion with uncovered paths | exhausted; 11 uncovered; 25 visited | pass | Cap is test-local |
| AR-C1-L4 | medium, walk capped at 5000 states | per state | all states | full coverage: 4906 visited, 0 uncovered, 0 cosmetic | as expected | pass | Record count not compared with `exploreStates` |
| AR-C1-L5 | medium, 500 seeded runs, seed 7 | per run | uniform choice | tones 53/296/151; 0 stranded; 27 of 27 actions taken | as pinned | pass | Uniform choice is not reader behaviour |
| AR-C1-P1 | `PLAN` and medium · prose | any | any | a chapter's prose realises a cost or a callback | not measured | unknown | No prose in the offline rubric; C4 and F2 |

## Findings for the lead (not changed here; `src/` is read-only for C1)

1. **`consequence()` cannot tell two costs apart.** `src/story/plan.ts:327` records `a.effects.cost !== null`, so two choices that differ only in cost text are "the same thing" to `checkPlan` and to the offer's `distinct` rule (`src/story/state.ts:617`). The rubric treats a different cost text as consequential, because it is carried into later briefs. Reading the code only; not asserted in a test.
2. **`stateSignature` merges states the rubric keeps apart.** `src/story/state.ts:536` keeps costs as a count and standings as the latest word only, while the callbacks use cost text. `exploreStates` and `playthroughs` dedupe on it, so a state-count from them is coarser than this record walk. Not measured against each other.
3. **Scene comparison is exact.** A place string that differs only in wording counts as a different scene, so the rubric can over-report "consequential" (the medium plan's `…, by another road` suffix does this) but cannot report "cosmetic" for a pair it cannot match exactly.
4. **The base fixtures have no cosmetic choice.** Neither synthetic plan offers two choices that the rubric finds narratively identical. The only cosmetic pairs are the constructed twins.

## Handoff

- **F2:** paired routes AR-C1-S1, S2 (short, after ch. 1) and AR-C1-L1, L2 (medium, after ch. 1) are the factor pairs. Hold plan, world pin and opening fixed; vary the one choice.
- **C4:** trace AR-C1-S1 (`search-room` vs `follow-ned`). Next-chapter facts for the writer: reveals (`unbolted-door`, `debt-letter` vs `green-ink`, `unbolted-door`), the cost text carried into the ch. 3 callback, and the open choices after ch. 2.
- **Not done:** no prose, no model, no live run, no shared fixture or product code changed.
