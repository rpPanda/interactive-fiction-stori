# AR-D5 · Write-ahead economics (offline replay)

Status: attempt 1, offline. Base `3a1ceeb`. Checkout `ar-d5`, branch `ar/d5-1`, HEAD `4b1f0e06` (includes A2's `COST.unwatchedFirst`). No runtime edit, no model call, no network, $0 spend.

## 1. Result in brief

- **S8 is already in the code.** `refillPool` writes ahead per slot (`src/story/service.ts:483-490`) and has no trailing call. Commit `1b8d3633` ("Complete Phase 4 work", 23 Dec) added it and is an ancestor of base `3a1ceeb`. Roadmap P4-04's "current behaviour" (trailing call, `2485307:src/story/service.ts:445`) describes an older tree. The lead should confirm before P4-04 is scheduled.
- **Prepared openings** are the only prose written before a reader asks. Each reserves a ceiling of **$1.40** on site keys, is held whole, and is checked before any reader can see it.
- **Later branches** get briefs and titles only. The chosen chapter is written after the choice, reserving **$1.37**. No speculative branch prose exists.
- **Replay (simulated):** `current` gives 98% of 180 starts a zero opening wait, leaves 2.0 unused openings at day 30 (1.1% of prepared ceilings), and peaks at **$3.76** outstanding against the $5 daily cap.
- **Recommendation: no runtime change.** Briefs-only drops the held-whole check for a reader's first chapter. Selective helps only below about one start per slot per week. Branch prose ahead breaks the cap. Any policy change needs separate owner approval.

## 2. Current behaviour (checkout, file:line)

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
| Choice | `src/story/play.ts:160-195` | `makeChoice` requires the current chapter complete. The next `writeOn` writes the chosen one. |
| Reserve | `src/story/service.ts:370-373, :399` | Current chapter reserves `COST.write` ($1.37); `COST.ahead` has no caller on the run path (comment `:221`). |

## 3. Policies replayed

The card does not define the four policy names. These definitions are mine. The owner should confirm them.

| Policy | Prose written before a reader asks | Code shape |
|---|---|---|
| **current** | Every shelf opening, all slots: prefill at ready, refill after each start | `service.ts:483-490` as is |
| **briefs-only** | None: starts write their first chapter live | no `writeAhead` |
| **chosen-only** | Openings only after a start, no prefill at ready | refill after start, no prefill |
| **selective** | As chosen-only, but a slot is prepared only after 2+ starts in the last 7 days | adds a demand gate |
| branches-ahead (counterfactual, not proposed) | Prose for all 4 options of the next chapter, written while the current one is read | not in code |

## 4. Inputs and labels

- **Source ceilings** [source-derived, not spend]: printed from this checkout with `node_modules/.bin/tsx .data/print-costs.ts` into `.data/costs.json`. `preparedFirst` $1.4026; `write` $1.3679; `ahead` $1.1024; `prepare` $0.0320. Short story = 4 chapters (`src/story/terms.ts`, `LENGTH_CHAPTERS.short`). Options per choice = 4 (`src/story/state.ts:92`). Daily site cap = $5 (`LIMITS.dailyUsd`). Genres in this build: mystery, romance, so 2 slots (`SHELF_LENGTHS` = short only, `src/story/genres.ts:19`).
- **Assumed** [not measured]: 6 starts/day; 50/50 slots; completion 0.5 (each chapter continues with probability 0.5^(1/3)); 10 min reading per chapter; 4 min writer time for a live or later chapter; 10 min per prepared opening; 30 days; seeds 1000-1019.
- **Measured** [none used here]: the repo holds two measured figures, not used as inputs: a scratch chapter cost of about $0.002-0.006 (`plan/roadmap/B2-cost-model.md:174`, n = 3, other settings) and a live plan call of $0.0503 (`src/story/service.ts:85-86`). Reservation ceilings are hundreds of times larger than those scratch costs, so every $ below is a ceiling, not spend.
- **Simulated** [replay output]: counts, waits, and peak outstanding holds.
- Terms: *useful* = a prepared opening taken by a reader, or any chapter the reader reaches (later chapters are written only after a choice, so none is unused). *unused* = a prepared opening still on the shelf at day 30, or ahead prose never chosen.

## 5. Replay (simulated; 30 days, mean of 20 seeds)

Command, from the checkout: `node .data/d5-replay.mjs > .data/d5-replay.out.txt`. The script and output stay untracked in `.data/`; this document does not commit them.

| Policy | Opening zero-wait | Mean opening wait (min) | Later wait (min) | Openings written / used / unused | Ahead unused | Peak outstanding (ceiling) | Margin under $5 |
|---|---|---|---|---|---|---|---|
| current | 98% | 0.1 | 4.0 | 182.1 / 180.1 / 2.0 | - | $3.76 (2.8-4.2) | $1.24 |
| briefs-only | 0% | 4.0 | 4.0 | 0 / 0 / 0 | - | $3.08 (2.7-4.1) | $1.92 |
| chosen-only | 97% | 0.2 | 4.0 | 180.1 / 178.1 / 2.0 | - | $3.76 (2.8-4.2) | $1.24 |
| selective | 96% | 0.2 | 4.0 | 178.1 / 176.1 / 2.0 | - | $3.76 (2.8-4.2) | $1.24 |
| branches-ahead (counterfactual) | 98% | 0.1 | 0.0 | 182.1 / 180.1 / 2.0 | 1,746 / 1,398 | $13.04 (11.6-16.0) | -$8.04 |

Per run there are 180 starts and 349 later chapters. Counts are averages over 20 seeds; ranges are shown in brackets. The peak sums ceilings only: settled spend and cap refusals are not modelled. "Margin" is $5 minus the peak ceiling, so it is what is left for settled spend and other holds. It is not a forecast.

## 6. Sensitivity (simulated)

- **Reader speed (5 vs 20 min per chapter):** no effect on the four policies, because later waits equal the full writer time. For branches-ahead, later waits drop to 0.0 min and its peak is $11.9-12.4.
- **Completion rate (0.3 vs 0.8):** openings unchanged (2.0 unused). Branches-ahead unused prose rises from 1,287 to 1,523 per run, from readers who leave after a chapter.
- **Writer time (2 vs 8 min):** briefs-only waits are 2.0 and 8.0 min. Current opening waits stay at 0.1 min, and later waits follow the writer time.
- **Demand (0.2 starts/day):** current gives 0.0 min waits and 2.0 unused, peak $2.81. Selective gives 3.4 min waits, 0.7 unused, peak $2.35. Briefs-only gives 4.0 min waits.

## 7. Release controls by policy

- **current, chosen-only, selective:** a prepared chapter is held whole, takes the developmental review and output check, and is not shown before release (`src/story/telling/write.ts:30-33`; `shelf.ts:129-133`; `prepared.ts:31-51`). No change.
- **briefs-only:** a reader's first chapter streams live (`src/story/telling/write.ts:30-31`), so the whole-text hold and developmental review no longer cover the opening. **Fails** the card's release-control test without a live-path change.
- **branches-ahead:** prose before the choice keeps the same checks, but its peak ($13.04 ceiling) is far above the $5 cap. **Fails** the cap test.

## 8. Recommendation

1. **No runtime change now.** Keep the current write-ahead. It keeps the release controls intact and cuts the opening wait from 4.0 to 0.1 min. The cost is about 2 unused openings per 180 starts at these rates.
2. **Selective** saves stock only where demand is below about one start per slot per week, and adds about 3.4 min waits there. Not worth a policy change on this evidence.
3. **Do not add branch prose ahead.** It leaves most prose unused and exceeds the daily cap at these rates.
4. **Owner decision (open risk):** at peak, $3.76 average and $4.2 at most is held, leaving $0.8-2.2 under the $5 daily cap for settled spend and other holds. A chapter reservation of $1.37 that does not fit returns "paused" (`service.ts:277-282`). Refusals are not modelled. Measure settled spend per day from real rows before any change to caps or holds.

## 9. Limits and stale items

- The replay omits: the 4-writer concurrency cap (`LIMITS.writing`), queue latency, cap refusals, retirement of stale titles on publish, and option identity (all options price the same). It uses 2 slots; each extra genre adds one $1.40 stock.
- Times and rates are assumptions. The repo holds no measured writing time. D3's wait figures are synthetic and were not used.
- P4-04's "current behaviour" section is stale for base `3a1ceeb`.
- `src/story/service.ts:123-124` says a chapter is reserved behind each offered choice. Only the current chapter is reserved (D1 notes the same).
- `src/story/service.ts:221` says no run reserves `COST.ahead`. The code agrees.

## 10. Verification

- Replay: `node .data/d5-replay.mjs` ran with exit 0 and produced the table in section 5. The first run had an undefined `readMin`, which corrupted the peaks and ahead waits, and a `selective` that wrote then discarded openings. Both were fixed before the reported run.
- No product or spec file changed. No `npm test`, typecheck, or lint run was needed. `git diff --check` runs on this document.
