# AR-D5 · Write-ahead economics (offline replay)

Status: review round 2. Base `3a1ceeb`; checkout `ar-d5`, branch `ar/d5-1`. No runtime change, no model call, no network, $0 spend.

Labels used on every value: **[source]** read from the code · **[assumed]** chosen input, not measured · **[sim]** simulated · **[ceiling]** sum of reservation ceilings, not spend · **[derived]** arithmetic on other values.

## 1. Result in brief

- **Round 2 correction.** A start copies the shelf title's prepared opening and leaves the title free (`src/story/pool.ts:478-485`). A refill plans only when a slot has no free title (`src/story/service.ts:495`). One opening serves many readers. Round 1 used each opening once per start, which overstated openings written (182 → 4 [sim]), unused openings (2.0 → 0.0 [sim]) and the peak (3.76 → 2.81 [sim, ceiling]).
- **Also changed:** planning and writing run in sequence (plan 2 min, then the opening 10 min [assumed]); an opening after a start is written once that reader's first chapter is done (`src/work/index.ts:36-38`); selective applies its gate at all three points; sensitivity now covers completion and terms variants.
- **S8 is already in the code.** `refillPool` writes ahead per slot (`src/story/service.ts:483-490`) with no trailing call. Commit `1b8d3633` ("Complete Phase 4 work") added it, and it is an ancestor of base `3a1ceeb`. Roadmap P4-04's "current behaviour" (trailing call at `2485307:src/story/service.ts:445`) describes an older tree.
- **Prepared openings** are the only prose written before a reader asks. Each reserves a **[source] ceiling of $1.4026** on site keys, is held whole, and is checked before any reader sees it.
- **[sim] current policy:** 75% of starts have zero opening wait (mean 1.0 min; briefs-only 4.0). Four openings are written per 30 days, and every one is copied (34 copies each **[derived]**). Total **[ceiling]** $551 per run against $732 for briefs-only. Mean peak held **[ceiling]** $2.81 (range $2.74–$4.10) against the **[source]** $5 daily cap.
- **Unused work [sim]:** none at base. At 0.2 starts a day, 1.3 of 4 openings go unused under current. Branch prose written ahead: 1,416 of 1,767 writes unused (80%).
- **Recommendation: no runtime change.** The round-1 recommendation stands, on different grounds: write-ahead is cheap because openings are reused, not because few are written. Any policy change needs separate owner approval.

## 2. Current behaviour (file:line, this checkout)

**Prepared openings (shelf titles, no reader yet)**

| Step | Where | What happens |
|---|---|---|
| Trigger | `app/worlds/ready-actions.ts:63, :83`; `app/t/[slug]/read/actions.ts:91` | Queued `refill` on first ready and on publish; queued `begun` after each reader start. |
| Refill | `src/work/index.ts:36-40` | `begun` runs `writeOn`, then `refillPool(worldId)` for every slot. |
| Per slot | `src/story/service.ts:483-490` | `retireStaleTitles`; then `fillShelf` (`:487`) and `writeAhead(worldId, [slot])` (`:488`). |
| Write | `src/story/service.ts:460-474` | Each title with no opening: `reserve(COST.preparedFirst)` (`:465`), then `writeFirstChapter(..., { prepared: true })` (`:468`). |
| Chapter and offer | `src/story/shelf.ts:134-144` | Template story (`:109-127`, `outputCheck: true` at `:122`); first chapter held whole with developmental review (`:129-133`); offer and next briefs (`:143`). |
| Reservation | `src/story/service.ts:215, :234` | `PREPARED_FIRST_USD` = writer + polish + editor + developmental + output check + ledger + prepare. |
| Visibility | `src/story/prepared.ts:19-51` | Shown only if `taken_at` is null, not a reader's own world, complete, no error, and not leaking before the choice. |
| Copy | `src/story/pool.ts:391-488` | A reader on the title's own terms gets a copy of the opening (`:478-481`) in rows of their own (`:482-485`). The shelf row is not changed. Any other terms are written live. |

**Eligibility, variants and retirement**

| What | Where | Rule |
|---|---|---|
| Free title (shelf) | `src/story/titles.ts:258-283`; `:291-297` | Not taken off (`taken_at` null), not a reader's own world (`reader_world_id` null), planned (`titled`), fits the version readers see (`planFitsPublication`), in the slot, and listed on the author's desk (and approved, where the world asks). The refill count ignores desk and approval (`:295`). |
| Reader's own world | `src/story/title-access.ts:7-15`; `src/story/pool.ts:403-404` | Seen only by the reader whose world it was planned in; not shelf stock; not replayed. |
| Variant (terms) | `src/story/pool.ts:477-478` | A copy needs the same tone, canon, narration, person and protagonist as the template. Any difference is a live first chapter (`COST.write`), not an ineligible title. |
| Retirement | `src/story/pool.ts:146-153`; `:419-421`; comment `:142-144` | A publication with a content change makes earlier titles fail `planFitsPublication`. Refill (or a start that finds one) retires them, taken at the epoch, and plans a replacement. A story already begun keeps its own pin. |

**Later branches (chapter behind each offered choice)**

| Step | Where | What happens |
|---|---|---|
| Plan | `src/story/play.ts:140-144` | Each offered choice gets its chapter's brief and title (`planChapter`, `:27-33`). No prose, no reservation. |
| Write | `src/story/play.ts:203-217` | `keepWriting` writes only the current chapter (`:207`). |
| Choice | `src/story/play.ts:160-195` | `makeChoice` requires the current chapter complete; the next `writeOn` writes the chosen one. |
| Reserve | `src/story/service.ts:370-373, :399` | The current chapter reserves `COST.write`. `COST.ahead` (`:222`) is used only by tests (`tests/story-checks.test.ts:245`). |

## 3. Policies replayed

The card does not define these names. The definitions below are mine; the owner should confirm them.

| Policy | Opening written before a reader asks | Replay rule |
|---|---|---|
| current | Each slot's free title, when planned (at ready, and at each publication) | plan and write each slot's title at t = 0, slot by slot; copies after; nothing written after a start |
| briefs-only | None | each start writes its first chapter live (`COST.write`) |
| chosen-only | Only after a reader starts from the title; that first start is live | plan at t = 0; prepare after a start |
| selective | As chosen-only, once the slot has 2+ starts in the last 7 days (this one included), at planning, at publication and after a start | adds that gate |
| branches-ahead (counterfactual, not in code, not proposed) | As current, plus all 4 options of the next choice while the current chapter is read | writes `COST.ahead` ×4 per choice |

## 4. Inputs, sources and labels

| Input | Value | Label | Source |
|---|---|---|---|
| free titles per slot | 1 | [source] | `src/story/service.ts:69` (`POOL_TARGET`); the replay stops on any other value |
| preparedFirst | $1.4026 | [source] ceiling | `src/story/service.ts:234` (`PREPARED_FIRST_USD`, `:215`) |
| write | $1.3679 | [source] ceiling | `src/story/service.ts:218` |
| ahead | $1.1024 | [source] ceiling | `src/story/service.ts:222` (tests only: `tests/story-checks.test.ts:245`) |
| short story chapters | 4 | [source] | `src/story/terms.ts:17-22` |
| options per choice | 4 | [source] | `src/story/state.ts:92` (`OFFER_MAX`) |
| genre slots | 2 (mystery, romance); one length, short | [source] | `src/story/genres.ts:19, :28, :44-46` |
| site daily cap | $5 | [source] | `src/llm/spend.ts:61`; `src/story/service.ts:70-77` |
| days; starts/day; completion; terms-variant share; reading; writer; plan; prepared opening; publication; seeds | 30; 6; 0.5; 0.25; 10 min; 4 min; 2 min; 10 min; day 15; 20 (1000-1019) | [assumed] | `docs/ar/D5-replay.mjs`, object `BASE` |

- **Measured values: none are used.** Two repo figures exist but are not inputs: a scratch chapter cost of about $0.002–0.006 (`plan/roadmap/B2-cost-model.md:174`, n = 3, other settings) and a live plan call of $0.0503 (`src/story/service.ts:85-86`). Reservation ceilings are hundreds of times larger than the scratch chapter cost, so every $ below is a [ceiling], not spend.
- **Terms.** *Copy* = a non-variant start on a prepared opening. *Variant* = a start whose terms differ from the template, written live. *Used* = a prepared opening with at least one copy, or a chapter a reader reaches after a choice. *Unused* = a prepared opening no reader copied (including one retired first), or ahead prose never chosen.

## 5. Reproduce and output

From the repository root of this checkout (`node_modules` installed; no other setup):

```sh
node_modules/.bin/tsx docs/ar/D5-print-costs.ts | node docs/ar/D5-replay.mjs
```

- `docs/ar/D5-print-costs.ts` reads the [source] values from the code. It makes no network or model call.
- `docs/ar/D5-replay.mjs` reads them from stdin. Fixed seeds and no other randomness; two runs were byte-identical. It prints only the text below.

Verbatim output of that command on the delivered commit (§10 checks it):

```text
AR-D5 replay. Means over 20 seeds (1000-1019). [sim] simulated; [ceiling] sum of reservation ceilings, not spend; [derived] arithmetic on other values.
[source] plan reserve $0.6004 | prepared chapter $1.4026 | live chapter $1.3679 | ahead option $1.1024 | short story 4 chapters | 4 options per choice | 2 genre slots, 1 free title each | site daily cap $5.00
[assumed, not measured] 30 days | 6 starts/day over slots | completion 0.5 | terms-variant share 0.25 | reading 10 min/chapter | writer 4 min per live or later chapter | plan 2 min, then prepared opening 10 min | publication with content change on day 15

A. Starts, waits and titles, per run
policy | starts [sim] | copies of prepared chapter [sim] | live first chapters [sim] | zero-wait starts [sim] | opening wait mean, min [sim] | opening wait p95, min [sim, mean of per-seed p95] | later chapters [sim] | later wait mean, min [sim] | titles planned [sim] | prepared titles [sim] | prepared titles with copies [sim] | prepared titles with 0 copies [sim] | copies per prepared title [derived] | ahead writes [sim] | ahead writes unused [sim]
current | 183 | 137 | 47 | 75% | 1.0 | 4.0 | 350 | 4.0 | 4.0 | 4.0 | 4.0 | 0.0 | 34.1 | 0 | 0
briefs-only | 183 | 0 | 183 | 0% | 4.0 | 4.0 | 350 | 4.0 | 4.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0 | 0
chosen-only | 183 | 134 | 50 | 73% | 1.1 | 4.0 | 350 | 4.0 | 4.0 | 4.0 | 4.0 | 0.0 | 33.4 | 0 | 0
selective | 183 | 134 | 49 | 73% | 1.1 | 4.0 | 350 | 4.0 | 4.0 | 4.0 | 4.0 | 0.0 | 33.4 | 0 | 0
branches-ahead (counterfactual) | 183 | 137 | 47 | 75% | 1.0 | 4.0 | 350 | 0.0 | 4.0 | 4.0 | 4.0 | 0.0 | 34.1 | 1767 | 1416

B. Ceilings per run, $ [ceiling]
policy | plan reserves [ceiling] | prepared openings [ceiling] | live first chapters [ceiling] | later chapters [ceiling] | ahead options [ceiling] | total [ceiling] | total per start [derived] | unused prepared openings and ahead options [derived from sim counts]
current | $2.40 | $5.61 | $63.75 | $479.12 | $0.00 | $550.87 | $3.01 | $0.00
briefs-only | $2.40 | $0.00 | $250.60 | $479.12 | $0.00 | $732.12 | $4.00 | $0.00
chosen-only | $2.40 | $5.61 | $67.78 | $479.12 | $0.00 | $554.91 | $3.03 | $0.00
selective | $2.40 | $5.61 | $67.64 | $479.12 | $0.00 | $554.77 | $3.03 | $0.00
branches-ahead (counterfactual) | $2.40 | $5.61 | $63.75 | $0.00 | $1947.41 | $2019.17 | $11.02 | $1561.31

C. Peak held ceiling per run [sim, ceiling]
policy | peak held ceiling mean | peak range min-max | site daily cap minus mean peak [derived, ignores settled spend]
current | $2.81 | $2.74 to $4.10 | $2.19
briefs-only | $3.21 | $2.74 to $4.10 | $1.79
chosen-only | $2.88 | $2.74 to $4.14 | $2.12
selective | $2.89 | $2.74 to $4.14 | $2.11
branches-ahead (counterfactual) | $9.77 | $8.82 to $13.23 | -$4.77

D. Sensitivity, per-run means
setting [assumed] | policy | copies [sim] | live first chapters [sim] | opening wait mean, min [sim] | later wait mean, min [sim] | prepared titles with 0 copies [sim] | total ceiling per run [ceiling] | peak held ceiling mean [ceiling]
reading 5 min/chapter | current | 137 | 47 | 1.0 | 4.0 | 0.0 | $550.87 | $2.95
reading 5 min/chapter | briefs-only | 0 | 183 | 4.0 | 4.0 | 0.0 | $732.12 | $3.15
reading 5 min/chapter | chosen-only | 134 | 50 | 1.1 | 4.0 | 0.0 | $554.91 | $3.18
reading 5 min/chapter | selective | 134 | 49 | 1.1 | 4.0 | 0.0 | $554.77 | $3.11
reading 5 min/chapter | branches-ahead (counterfactual) | 137 | 47 | 1.0 | 0.0 | 0.0 | $2019.17 | $9.55
reading 20 min/chapter | current | 137 | 47 | 1.0 | 4.0 | 0.0 | $550.87 | $3.02
reading 20 min/chapter | briefs-only | 0 | 183 | 4.0 | 4.0 | 0.0 | $732.12 | $3.08
reading 20 min/chapter | chosen-only | 134 | 50 | 1.1 | 4.0 | 0.0 | $554.91 | $3.09
reading 20 min/chapter | selective | 134 | 49 | 1.1 | 4.0 | 0.0 | $554.77 | $3.02
reading 20 min/chapter | branches-ahead (counterfactual) | 137 | 47 | 1.0 | 0.0 | 0.0 | $2019.17 | $9.33
completion 0.3 | current | 143 | 46 | 1.0 | 4.0 | 0.0 | $433.09 | $2.88
completion 0.3 | briefs-only | 0 | 189 | 4.0 | 4.0 | 0.0 | $623.44 | $3.15
completion 0.3 | chosen-only | 140 | 49 | 1.0 | 4.0 | 0.0 | $437.20 | $2.92
completion 0.3 | selective | 140 | 49 | 1.0 | 4.0 | 0.0 | $437.06 | $2.89
completion 0.3 | branches-ahead (counterfactual) | 143 | 46 | 1.0 | 0.0 | 0.0 | $1824.13 | $9.55
completion 0.8 | current | 137 | 46 | 1.0 | 4.0 | 0.0 | $719.95 | $2.88
completion 0.8 | briefs-only | 0 | 183 | 4.0 | 4.0 | 0.0 | $901.06 | $3.28
completion 0.8 | chosen-only | 134 | 49 | 1.1 | 4.0 | 0.0 | $723.92 | $2.89
completion 0.8 | selective | 134 | 49 | 1.1 | 4.0 | 0.0 | $723.98 | $2.88
completion 0.8 | branches-ahead (counterfactual) | 137 | 46 | 1.0 | 0.0 | 0.0 | $2321.82 | $10.87
variant share 0% | current | 183 | 0 | 0.0 | 4.0 | 0.0 | $487.33 | $2.88
variant share 0% | briefs-only | 0 | 183 | 4.0 | 4.0 | 0.0 | $732.12 | $3.21
variant share 0% | chosen-only | 179 | 4 | 0.1 | 4.0 | 0.0 | $492.94 | $2.95
variant share 0% | selective | 179 | 4 | 0.1 | 4.0 | 0.0 | $492.74 | $2.95
variant share 0% | branches-ahead (counterfactual) | 183 | 0 | 0.0 | 0.0 | 0.0 | $1955.63 | $9.70
variant share 50% | current | 92 | 91 | 2.0 | 4.0 | 0.0 | $611.27 | $3.08
variant share 50% | briefs-only | 0 | 183 | 4.0 | 4.0 | 0.0 | $732.12 | $3.21
variant share 50% | chosen-only | 90 | 93 | 2.0 | 4.0 | 0.0 | $614.14 | $3.22
variant share 50% | selective | 90 | 93 | 2.0 | 4.0 | 0.0 | $614.21 | $3.09
variant share 50% | branches-ahead (counterfactual) | 92 | 91 | 2.0 | 0.0 | 0.0 | $2079.56 | $9.84
publication every 7 days | current | 136 | 47 | 1.0 | 4.0 | 0.0 | $563.23 | $2.90
publication every 7 days | briefs-only | 0 | 183 | 4.0 | 4.0 | 0.0 | $735.72 | $3.21
publication every 7 days | chosen-only | 129 | 55 | 1.2 | 4.0 | 0.1 | $573.70 | $2.86
publication every 7 days | selective | 134 | 50 | 1.1 | 4.0 | 0.0 | $567.13 | $2.90
publication every 7 days | branches-ahead (counterfactual) | 136 | 47 | 1.0 | 0.0 | 0.0 | $2031.53 | $9.77
demand 0.2 starts/day | current | 5 | 2 | 1.0 | 4.0 | 1.3 | $26.01 | $1.47
demand 0.2 starts/day | briefs-only | 0 | 6 | 4.0 | 4.0 | 0.0 | $27.17 | $1.44
demand 0.2 starts/day | chosen-only | 2 | 4 | 2.8 | 4.0 | 1.5 | $27.96 | $1.47
demand 0.2 starts/day | selective | 1 | 5 | 3.4 | 4.0 | 0.9 | $27.71 | $1.46
demand 0.2 starts/day | branches-ahead (counterfactual) | 5 | 2 | 1.0 | 0.0 | 1.3 | $75.78 | $4.63
```

Reading the output: in A, the opening wait is the reader's wait for chapter 1 [sim] and the later wait is the wait after each choice [sim]. In B, ceilings are sums of reservations over the run [ceiling]. In C, the peak is the largest sum of reservations held at one moment in a run [sim, ceiling]. In D, one setting changes at a time [assumed].

## 6. Sensitivity [sim]

- **Reader speed (5 vs 20 min per chapter).** Waits do not change: current's opening wait stays at 1.0 min and its later wait at 4.0 min (writer time). Current's peak is $2.95 vs $3.02 [ceiling].
- **Completion rate (0.3 vs 0.8).** Opening waits do not change (1.0 min). The total follows the later chapters: $433 vs $720 [ceiling]. Current's peak stays at $2.88 [ceiling].
- **Terms variants (0% vs 50%).** The variant share sets the opening wait: 0.0 min at 0% (183 copies) and 2.0 min at 50% (92 copies, 91 live) [sim]. Briefs-only is 4.0 min at any share. This is the largest unmeasured input for waits.
- **Publication every 7 days.** Current: 136 copies, 0.0 unused, total $563 [sim, ceiling]. Chosen-only leaves 0.1 unused.
- **Demand (0.2 starts a day).** Current: 5 copies, 2 live starts, 1.0 min wait, 1.3 of 4 openings unused, peak $1.47 [sim, ceiling]. Selective: 1 copy, 5 live starts, 3.4 min wait, 0.9 unused, total $27.71 against $26.01 [ceiling]. At low demand, unused openings are the cost of write-ahead, and selective trades some of them for longer waits and a higher total [derived].

## 7. Release controls by policy (source, not simulated)

- **current, chosen-only, selective.** A prepared chapter is held whole, takes the developmental review and output check, and is not shown before release (`src/story/telling/write.ts:30-33`; `src/story/shelf.ts:129-133`; `src/story/prepared.ts:31-51`). A copy takes that checked chapter. No change.
- **briefs-only.** A reader's first chapter streams live (`src/story/telling/write.ts:30-31`), so the whole-text hold and developmental review no longer cover the opening. **Fails** without a live-path change.
- **branches-ahead.** Prose before the choice keeps the same checks, but its [sim] peak of $9.77 [ceiling] is above the $5 cap on a ceiling basis. **Fails** the cap test.

## 8. Recommendation

1. **No runtime change.** At base, current is the best of the four policies on opening wait (1.0 min against 4.0 for briefs-only), total ($551 per run against $732) and peak ($2.81 against $3.21) [sim, ceiling], and it has no unused openings. Its weakness is low demand: 1.3 of 4 openings unused at 0.2 starts a day [sim].
2. **Chosen-only and selective do not improve the trade-off.** At base they are within 0.1 min of current on wait and about $4 more per run [derived]. At 0.2 starts a day, selective leaves 0.4 fewer openings unused than current, for 2.4 min more mean wait and $1.70 more total [derived].
3. **Do not add branch prose ahead.** 80% of its writes go unused [sim]. Its peak is above the cap at base [sim, ceiling]. At 0.2 starts a day it is under the cap ($4.63), but its total is about three times current's [derived].
4. **Owner decisions (open risk).** (a) Any policy change needs separate owner approval; the policy names are mine. (b) The terms-variant share (25%) drives the wait and is assumed. Measure the share of starts that match their template before any change. (c) At the mean peak of $2.81 [ceiling], $2.19 [derived] of the $5 cap is left for settled spend and other holds; the range reaches $4.10 [sim, ceiling]. A chapter reservation of $1.37 that does not fit returns "paused" (`src/story/service.ts:277-282`); refusals are not modelled. Measure settled spend per day from real rows before any change to caps or holds.

## 9. Limits and stale items

- Omitted: the 4-writer concurrency cap (`LIMITS.writing`), queue latency, refusals and "paused" results, the 12-an-hour begin limit (`LIMITS.beginsPerHour`; copy rows count toward it; the mean is 0.25 an hour at 6 starts a day [derived], so it binds only in bursts), failed openings (a failed opening leaves the count and is replanned; its cost is spent), authors taking titles off the list, reader-world titles and asks (not shelf stock), and the gap between a publication and a slot's new title (about 2 min [assumed]).
- Later branches are not shared between readers in any policy: the path depends on each reader's choices.
- One free title per slot, two slots. Each extra genre adds one plan and one prepared opening [source].
- Times and rates are [assumed]. The repo holds no measured writing time. D3's wait figures are synthetic and were not used.
- P4-04's "current behaviour" section is stale for base `3a1ceeb`.
- `src/story/service.ts:123-124` says a chapter is reserved behind each offered choice. Only the current chapter is reserved (D1 notes the same).

## 10. Verification

- `node_modules/.bin/tsx docs/ar/D5-print-costs.ts | node docs/ar/D5-replay.mjs` exits 0. Two runs are byte-identical, and the output matches the §5 block (diffed after extraction).
- The replay stops unless `POOL_TARGET` is 1, which matches `src/story/service.ts:69`.
- `npm run typecheck`: exit 0 (`next typegen && tsc --noEmit`). `npx eslint docs/ar/D5-print-costs.ts`: no issues. `git diff --cached --check` on the three committed files: clean.
- No runtime code changed, so no spec was added; the reproducibility run is the check.
