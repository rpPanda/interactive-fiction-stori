# AR-D5 · Write-ahead economics (offline replay)

Status: review round 1. Base `3a1ceeb`; checkout `ar-d5`, branch `ar/d5-1`. No runtime change, no model call, no network, $0 spend.

Labels used on every value: **[source]** read from the code · **[assumed]** chosen input, not measured · **[sim]** simulated · **[ceiling]** sum of reservation ceilings, not spend · **[derived]** arithmetic on other values.

## 1. Result in brief

- **S8 is already in the code.** `refillPool` writes ahead per slot (`src/story/service.ts:483-490`) with no trailing call. Commit `1b8d3633` ("Complete Phase 4 work") added it, and it is an ancestor of base `3a1ceeb`. Roadmap P4-04's "current behaviour" (trailing call at `2485307:src/story/service.ts:445`) describes an older tree.
- **Prepared openings** are the only prose written before a reader asks. Each reserves a **[source] ceiling of $1.4026** on site keys, is held whole, and is checked before any reader sees it.
- **Later branches** get briefs and titles only. The chosen chapter is written after the choice and reserves **[source] $1.3679**. No speculative branch prose exists in code.
- **[sim] current policy:** 98% of starts have zero opening wait; 2.0 openings are unused at day 30 (**[derived]** 1.1% of 182.1 written); mean peak held **[ceiling]** $3.76 against the **[source]** $5 daily cap.
- **Recommendation: no runtime change.** Briefs-only drops the held-whole check from a reader's first chapter. Selective helps only at low demand. Branch prose ahead breaks the cap. Any policy change needs separate owner approval.

## 2. Current behaviour (file:line, this checkout)

**Prepared openings (shelf titles, no reader yet)**

| Step | Where | What happens |
|---|---|---|
| Trigger | `app/worlds/ready-actions.ts:63, :83`; `app/t/[slug]/read/actions.ts:91` | Queued `refill` on first ready and on publish; queued `begun` after each reader start. |
| Refill | `src/work/index.ts:36-40` | `begun` runs `writeOn`, then `refillPool(worldId)` for every slot. |
| Per slot | `src/story/service.ts:483-490` | `retireStaleTitles`; then `fillShelf` (`:487`) and `writeAhead(worldId, [slot])` (`:488`). |
| Write | `src/story/service.ts:460-474` | Each pending title: `reserve(COST.preparedFirst)` (`:465`), then `writeFirstChapter(..., { prepared: true })` (`:468`). |
| Chapter and offer | `src/story/shelf.ts:134-144` | Template story (`:109-127`, `outputCheck: true` at `:122`); first chapter held whole with developmental review (`:129-133`); offer and next briefs (`:143`). |
| Reservation | `src/story/service.ts:215, :234` | `PREPARED_FIRST_USD` = writer + polish + editor + developmental + output check + ledger + prepare. |
| Visibility | `src/story/prepared.ts:19-51` | Shown only if `taken_at` is null, not a reader's own world, complete, no error, and not leaking before the choice. |
| Begin | `src/story/service.ts:720-756` | A reader takes a free title; the begin's title and offer reserve `COST.prepare` (`:512-528`). |

**Later branches (chapter behind each offered choice)**

| Step | Where | What happens |
|---|---|---|
| Plan | `src/story/play.ts:140-144` | Each offered choice gets its chapter's brief and title (`planChapter`, `:27-33`). No prose, no reservation. |
| Write | `src/story/play.ts:203-217` | `keepWriting` writes only the current chapter (`:207`). |
| Choice | `src/story/play.ts:160-195` | `makeChoice` requires the current chapter complete; the next `writeOn` writes the chosen one. |
| Reserve | `src/story/service.ts:370-373, :399` | The current chapter reserves `COST.write`. `COST.ahead` (`:222`) is used only by tests (`tests/story-checks.test.ts:245`). |

## 3. Policies replayed

The card does not define these names. The definitions below are mine; the owner should confirm them.

| Policy | Prose written before a reader asks | Replay rule |
|---|---|---|
| current | Every opening, every slot: prefill at ready, refill after each start | prefill both slots at t = 0; after a start, write that slot's next opening |
| briefs-only | None | each start writes its first chapter live (`COST.write`) |
| chosen-only | Openings after a start only (no prefill) | as current, without prefill |
| selective | As chosen-only, once the slot has 2+ starts in the last 7 days (this one included) | adds that gate |
| branches-ahead (counterfactual, not in code, not proposed) | As current, plus all 4 options of the next chapter while the current one is read | writes `COST.ahead` for each option |

## 4. Inputs, sources and labels

| Input | Value | Label | Source |
|---|---|---|---|
| preparedFirst | $1.4026 | [source] ceiling | `src/story/service.ts:234` (`PREPARED_FIRST_USD`, `:215`) |
| write | $1.3679 | [source] ceiling | `src/story/service.ts:218` |
| ahead | $1.1024 | [source] ceiling | `src/story/service.ts:222` |
| short story chapters | 4 | [source] | `src/story/terms.ts:17-22` |
| options per choice | 4 | [source] | `src/story/state.ts:92` |
| genre slots | 2 (mystery, romance) | [source] | `src/story/genres.ts:19, :28` |
| site daily cap | $5 | [source] | `src/llm/spend.ts:61`; `src/story/service.ts:70-77` |
| days; starts/day; completion; reading; writer; opening; seeds | 30; 6; 0.5; 10 min; 4 min; 10 min; 20 (seeds 1000-1019) | [assumed] | `docs/ar/D5-replay.mjs`, object `A` |

- **Measured values: none are used.** Two repo figures exist but are not inputs: a scratch chapter cost of about $0.002-0.006 (`plan/roadmap/B2-cost-model.md:174`, n = 3, other settings) and a live plan call of $0.0503 (`src/story/service.ts:85-86`). Reservation ceilings are hundreds of times larger than the scratch chapter cost, so every $ below is a [ceiling], not spend.
- **Terms.** *Used* = a prepared opening taken by a reader, or a chapter a reader reaches after a choice (never unused). *Unused* = a prepared opening still on the shelf at day 30, or ahead prose never chosen.

## 5. Reproduce and output

From the repository root of this checkout (`node_modules` installed; no other setup):

```sh
node_modules/.bin/tsx docs/ar/D5-print-costs.ts | node docs/ar/D5-replay.mjs
```

- `docs/ar/D5-print-costs.ts` reads the [source] values from the code. It makes no network or model call.
- `docs/ar/D5-replay.mjs` reads them from stdin. Fixed seeds, no other randomness, so the output is deterministic. It prints only the text below.

Verbatim output of that command on the delivered commit (§10 checks it):

```text
AR-D5 replay. Means over 20 seeds (1000-1019). [sim] simulated; [ceiling] sum of reservation ceilings, not spend; [derived] arithmetic on other values.
[source] preparedFirst $1.4026 | write $1.3679 | ahead $1.1024 | short story 4 chapters | 4 options per choice | 2 genre slots | site daily cap $5.00
[assumed, not measured] 30 days | 6 starts/day over slots | completion 0.5 | reading 10 min/chapter | writer 4 min per live or later chapter | 10 min per prepared opening

A. Starts, waits and work
policy | starts [sim] | zero-wait starts [sim] | opening wait mean, min [sim] | opening wait p95, min [sim, mean of per-seed p95] | later chapters [sim] | later wait mean, min [sim] | openings written [sim] | openings used [sim] | openings unused at day 30 [sim] | ahead chapter writes [sim] | ahead writes unused [sim]
current | 180 | 98% | 0.1 | 0.0 | 349 | 4.0 | 182.1 | 180.1 | 2.0 | 0 | 0
briefs-only | 180 | 0% | 4.0 | 4.0 | 349 | 4.0 | 0.0 | 0.0 | 0.0 | 0 | 0
chosen-only | 180 | 97% | 0.2 | 0.2 | 349 | 4.0 | 180.1 | 178.1 | 2.0 | 0 | 0
selective | 180 | 96% | 0.2 | 0.7 | 349 | 4.0 | 178.1 | 176.1 | 2.0 | 0 | 0
branches-ahead (counterfactual) | 180 | 98% | 0.1 | 0.0 | 349 | 0.0 | 182.1 | 180.1 | 2.0 | 1746 | 1398

B. Reservation ceilings per run, $ (not spend)
policy | peak held ceiling, mean [sim, ceiling] | peak range, min-max [sim, ceiling] | $5 site daily cap minus mean peak [derived, ignores settled spend]
current | $3.76 | $2.81 to $4.21 | $1.24
briefs-only | $3.08 | $2.74 to $4.10 | $1.92
chosen-only | $3.76 | $2.81 to $4.21 | $1.24
selective | $3.76 | $2.81 to $4.21 | $1.24
branches-ahead (counterfactual) | $13.04 | $11.62 to $16.03 | -$8.04

C. Sensitivity, per-run means
setting [assumed] | policy | opening wait mean, min [sim] | later wait mean, min [sim] | openings unused [sim] | ahead writes unused [sim] | peak held ceiling mean [sim, ceiling]
reading 5 min/chapter | current | 0.1 | 4.0 | 2.0 | 0 | $5.27
reading 5 min/chapter | briefs-only | 4.0 | 4.0 | 0.0 | 0 | $3.35
reading 5 min/chapter | selective | 0.2 | 4.0 | 2.0 | 0 | $5.27
reading 5 min/chapter | branches-ahead (counterfactual) | 0.1 | 0.0 | 2.0 | 1398 | $12.44
reading 20 min/chapter | current | 0.1 | 4.0 | 2.0 | 0 | $3.76
reading 20 min/chapter | briefs-only | 4.0 | 4.0 | 0.0 | 0 | $3.42
reading 20 min/chapter | selective | 0.2 | 4.0 | 2.0 | 0 | $3.83
reading 20 min/chapter | branches-ahead (counterfactual) | 0.1 | 0.0 | 2.0 | 1398 | $11.92
completion 0.3 | current | 0.1 | 4.0 | 2.0 | 0 | $3.55
completion 0.3 | briefs-only | 4.0 | 4.0 | 0.0 | 0 | $3.08
completion 0.3 | selective | 0.2 | 4.0 | 2.0 | 0 | $3.62
completion 0.3 | branches-ahead (counterfactual) | 0.1 | 0.0 | 2.0 | 1287 | $12.53
completion 0.8 | current | 0.1 | 4.0 | 2.0 | 0 | $3.97
completion 0.8 | briefs-only | 4.0 | 4.0 | 0.0 | 0 | $3.15
completion 0.8 | selective | 0.2 | 4.0 | 2.0 | 0 | $4.03
completion 0.8 | branches-ahead (counterfactual) | 0.1 | 0.0 | 2.0 | 1523 | $13.43
writer 2 min | current | 0.1 | 2.0 | 2.0 | 0 | $3.70
writer 2 min | briefs-only | 2.0 | 2.0 | 0.0 | 0 | $2.87
writer 2 min | selective | 0.1 | 2.0 | 2.0 | 0 | $3.69
writer 2 min | branches-ahead (counterfactual) | 0.1 | 0.0 | 2.0 | 1398 | $12.10
writer 8 min | current | 0.1 | 8.0 | 2.0 | 0 | $4.10
writer 8 min | briefs-only | 8.0 | 8.0 | 0.0 | 0 | $3.90
writer 8 min | selective | 0.3 | 8.0 | 2.0 | 0 | $4.17
writer 8 min | branches-ahead (counterfactual) | 0.1 | 0.0 | 2.0 | 1398 | $13.92
demand 0.2 starts/day | current | 0.0 | 4.0 | 2.0 | 0 | $2.81
demand 0.2 starts/day | briefs-only | 4.0 | 4.0 | 0.0 | 0 | $1.37
demand 0.2 starts/day | selective | 3.4 | 4.0 | 0.7 | 0 | $2.35
demand 0.2 starts/day | branches-ahead (counterfactual) | 0.0 | 0.0 | 2.0 | 40 | $5.81
```

Reading the output: in A, the opening wait is the reader's wait for chapter 1 [sim] and the later wait is the wait after each choice [sim]. In B, the ceilings are the sum of reservations held at the same time, per run [sim, ceiling]. In C, the same runs with one setting changed [assumed].

## 6. Sensitivity [sim]

- **Reader speed (5 vs 20 min per chapter).** Waits do not change for the four policies: a later wait is the writer time. Peak held ceiling does change, because faster readers overlap more later-chapter holds with opening holds. Current is $5.27 [sim, ceiling] at 5 min per chapter, above the $5 cap on a ceiling basis, against $3.76 at 20 min.
- **Completion rate (0.3 vs 0.8).** Openings are unchanged (2.0 unused [sim]). Branches-ahead unused writes rise from 1,287 to 1,523 [sim], from readers who leave after a chapter.
- **Writer time (2 vs 8 min).** Briefs-only waits are 2.0 and 8.0 min [sim]. Current opening waits stay at 0.1 min [sim]; later waits follow the writer time.
- **Demand (0.2 starts/day).** Current: 0.0 min wait, 2.0 unused, $2.81 peak [sim]. Selective: 3.4 min wait, 0.7 unused, $2.35 peak [sim]. Briefs-only: 4.0 min wait [sim].

## 7. Release controls by policy (source, not simulated)

- **current, chosen-only, selective.** A prepared chapter is held whole, takes the developmental review and output check, and is not shown before release (`src/story/telling/write.ts:30-33`; `src/story/shelf.ts:129-133`; `src/story/prepared.ts:31-51`). No change.
- **briefs-only.** A reader's first chapter streams live (`src/story/telling/write.ts:30-31`), so the whole-text hold and developmental review no longer cover the opening. **Fails** the release-control test without a live-path change.
- **branches-ahead.** Prose before the choice keeps the same checks, but its [sim] peak of $13.04 [ceiling] is far above the $5 cap. **Fails** the cap test.

## 8. Recommendation

1. **No runtime change now.** Keep the current write-ahead. It keeps the release controls intact and cuts the opening wait from 4.0 to 0.1 min [sim]. The cost is about 2 unused openings per 180 starts [sim].
2. **Selective** saves stock only where demand is below about one start per slot per week. At 0.2 starts/day it adds 3.4 min waits [sim]. Not worth a policy change on this evidence.
3. **Do not add branch prose ahead.** It leaves most prose unused [sim] and exceeds the $5 cap on a ceiling basis [sim, ceiling].
4. **Owner decision (open risk).** At the [sim] mean peak of $3.76 [ceiling], $1.24 [derived] of the $5 cap is left for settled spend and other holds. The peak ranges from $2.81 to $4.21 [sim, ceiling]. A chapter reservation of $1.37 that does not fit returns "paused" (`src/story/service.ts:277-282`); refusals are not modelled. Measure settled spend per day from real rows before any change to caps or holds.

## 9. Limits and stale items

- Omitted: the 4-writer concurrency cap (`LIMITS.writing`), queue latency, cap refusals, retirement of stale titles on publish, and option identity (all options price the same). Two slots only; each extra genre adds one $1.40 [source] stock.
- Times and rates are [assumed]. The repo holds no measured writing time. D3's wait figures are synthetic and were not used.
- P4-04's "current behaviour" section is stale for base `3a1ceeb`.
- `src/story/service.ts:123-124` says a chapter is reserved behind each offered choice. Only the current chapter is reserved (D1 notes the same).

## 10. Verification

- `node_modules/.bin/tsx docs/ar/D5-print-costs.ts | node docs/ar/D5-replay.mjs` exits 0 from the delivered commit, and its output is identical to the block in §5 (diffed after extraction).
- `npm run typecheck` and `npx eslint docs/ar/D5-print-costs.ts`: results below.
- `git diff --check` on the three committed files: clean.
