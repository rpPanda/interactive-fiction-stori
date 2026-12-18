# B2 · Cost model draft

[Board](README.md) · Draft for card [B2](04-operations.md#b2), the pricing and scale decision. Docs only. It sets out the numbers and recommends no price.

**Labels.** **Measured**: read from the cost report, the price table, the code or an owner's run. **Derived**: arithmetic on measured figures, with the formula shown. **Assumed**: a chosen input, with the reason. **Claimed, not measured**: a saving with no run behind it.

**Window.** Live site spend from 1 to 18 December 2026, UTC, from the read-only cost report run on 18 December. Nothing else was read from production.

## Summary

- Live site spend: **$5.51** across 790 calls. No unpriced calls. No spend on readers' own keys. *Measured.*
- Nine reader-observed short starts cost **$1.09**, so **$0.12 a start**. No reader has finished a story yet. *Measured.*
- Planning on gpt-6.1-terra is **58.5%** of live spend. *Derived.*
- A finished short is **not observed**. The estimate is **$0.14** if every start finishes, **$0.22** at a 60% finish rate and **$0.42** at 30%. *Derived, from assumed finish rates.*
- At the **$20** monthly cap, real spend admits about **100 starts a month** (104 at the central cost, after overhead): about 34 readers starting three stories each. December's measured pace, scaled to a month, is $9.18, or 46% of the cap. *Derived.*

## 1. Sources

| | Source | Used for | Label |
|---|---|---|---|
| S1 | Cost report, run 18 December 2026 (`report:cost`, 1–19 December, UTC; kept outside the repo) | Ledger totals, the live split, the nine starts | Measured |
| S2 | December aggregates by stage and model, site keys (owner's query) | Cost per stage and model | Measured |
| S3 | `src/llm/prices.ts` lines 14–87 | Prices, long-context rates, picture prices and ceilings | Measured; checked 8–9 December 2026 |
| S4 | `src/llm/providers.ts` lines 121–149 | Model and effort per role, site keys | Code |
| S5 | Owner's local runs: chapter one about $0.018; a finished short on legacy runs about $0.23 | Low and high cases | Measured by the owner; outside the ledger |
| S6 | `docs/BETA-PILOT.md`; the owner's "about $0.39 real" for the pilot | Pilot size and stop rule | The $0.39 is not in the repo and does not reconcile with S1 (§8) |
| S7 | `wrangler.jsonc` lines 42–44 | $20 monthly cap, $2 reader share, `SPEND_SITE` | Config |
| S8 | `plan/roadmap/cost-compare.md` | Measured quality and cost of cheaper settings, three premises | Measured at n = 3, scratch database |

The lines of S1 used here, as printed:

```
Ledger: 2276 unique call IDs; 2276 priced; 0 unpriced (no amount inferred).
Known ledger spend: $13.334995
  Of which live (site set): $5.508989 across 790 calls; copied or unspecified (site null): $7.826006 across 1486 calls.
  Length | reader-observed starts | reader-observed finishes | no finish milestone by to | known spend | spend/start | spend/finish | unpriced calls
  short | 9 | 0 | 9 | $1.089435 | $0.121048 | — | 0
Unallocated calendar overhead outside this start cohort: $12.245560 known spend, 0 unpriced calls.
```

The `site null` rows are copies from other databases (`src/story/cost-report.ts` line 18), so this document uses only the live (`site set`) line.

## 2. What one story costs, by step

Live spend by stage and model (S2; shares of the $5.509 live total, rounded):

| Stage | Model on site keys | Calls | Spend | Per call | Share |
|---|---|---|---|---|---|
| Plan | gpt-6.1-terra | 64 | $3.222 | $0.0503 | 58.5% |
| Plan on the small role (call sites: cover, leaks, invariant checks) | gpt-6-luna | 49 | $0.230 | $0.0047 | 4.2% |
| Chapters | gpt-6-luna | 141 | $0.832 | $0.0059 | 15.1% |
| Chapters | gpt-6.1-terra | 16 | $0.444 | $0.0278 | 8.1% |
| Chapters, fallback | claude-haiku-5-5 | 33 | $0.125 | $0.0038 | 2.3% |
| Memory | gpt-6-luna | 135 | $0.247 | $0.0018 | 4.5% |
| Choices and titles | gpt-6-luna | 21 | $0.016 | $0.0008 | 0.3% |
| Pictures | gpt-image-2.5-flare | 9 | $0.123 | $0.0137 | 2.2% |
| Review, facts, relationships, derive, survey, frame | gpt-6-luna | 165 | $0.238 | $0.0014 | 4.3% |
| Not itemised in S2 | — | 157 | $0.032 | — | 0.6% |
| **Live total** | | **790** | **$5.509** | | |

Which model does each, on the site's keys with no reader key in scope:

- **Plan**: the strong role, gpt-6.1-terra at high effort (`providers.ts` 126–128; `planner.ts` 449).
- **Chapters**: the prose role, gpt-6-luna at xhigh effort. The site's model table puts every chapter on prose, "a key chapter too" (`providers.ts` 121–126; `telling/write.ts` 276–277). The 16 Terra chapter calls are not traced in this pass. The fallback is claude-haiku-5-5 (`providers.ts` 35).
- **Memory and choices**: the small role, gpt-6-luna (`memory/record.ts`; `telling/choices.ts`).
- **Pictures**: gpt-image-2.5-flare, one request per picture (`plates/draw.ts` 306).
- **Effort**: on site keys the effort is fixed per role (`SITE_EFFORTS`, `providers.ts` 128). A call site's requested effort is ignored (`providers.ts` 137–140).

A new short has four chapters (`src/story/terms.ts` 17–18); the legacy short had three (23–24). Cost of one new short, derived from the averages above, with the call counts assumed:

| Part | Calls per short (assumed) | Average per call (S2) | Per short |
|---|---|---|---|
| Plan, gpt-6.1-terra | 1 | $0.0503 | $0.050 |
| Chapters, gpt-6-luna | 4 | $0.0059 | $0.024 |
| Memory, gpt-6-luna | 4 | $0.0018 | $0.007 |
| Choices and title, gpt-6-luna | 3 | $0.0008 | $0.002 |
| One picture | 1 | $0.0137 | $0.014 |
| **Total** | | | **$0.097** |

With the owner's $0.018 per chapter in place of the Luna average, the total is 4 × $0.018 + $0.050 + $0.014 = **$0.14**. The owner's finished short on legacy runs was **$0.23**. The legacy short had three chapters (`terms.ts` 23–24), so that is a high case, not this short's cost.

## 3. Cost per start and per finish

**Per start (measured).** $1.089435 ÷ 9 starts = **$0.121**. The cohort is every call whose unit names a started story (`scripts/report-cost.ts` 181–195). Planning for shelf titles is outside it: pool and ask units are classed as planning (`src/story/cost-report.ts` 216–218).

**Chapter one (owner, measured).** About $0.018. The manual guide quotes the lead's $0.013–0.023 (`docs/MANUAL-VERIFICATION.md` line 5). The cohort's $0.121 is nearly seven times that, and the report does not split the nine starts by stage (§8).

**Fully loaded (derived, a ceiling).** $5.509 ÷ 9 = **$0.61** a start, if all live spend, shelf work included, is charged to the nine starts. That bounds the attribution. It is not a unit cost.

**Range.** The low and high cases in §5 bracket the per-start cost. Within December a chapter on Terra costs 4.7 times one on Luna per call. The nine starts show no spread in S1. Unpriced calls add nothing: S1 has none in the window.

**Per finish (derived estimate; no finish is observed).** Per finish = C_full + (1/f − 1) × $0.121, where f is the finish rate and C_full is the cost of a whole short. Abandoned starts are assumed to cost the measured $0.121 each.

| Finish rate f | C_full $0.10 (sum of §2) | $0.14 (owner's chapters) | $0.23 (owner's legacy) |
|---|---|---|---|
| 100%, every start finishes | $0.10 | $0.14 | $0.23 |
| 60%, the B1 go rule (a target, not a result) | $0.18 | $0.22 | $0.31 |
| 30%, assumed, pessimistic | $0.38 | $0.42 | $0.51 |

**100 starts.** The card asks for 100 starts at B1's measured completion rate. B1 has no rate yet, so the rate is assumed. At the central cost, 100 starts cost $12.10 before overhead ($1.80 low, $23.00 high). No C2 figure is given: C2 is not built and no arm is measured (`docs/MANUAL-VERIFICATION.md`, Part 1).

## 4. What dominates

- Planning on gpt-6.1-terra: $3.222 ÷ $5.509 = **58.5%** of live spend (derived). All planning, Terra and Luna together, is $3.452, or 62.7%.
- A Terra plan costs $0.0503 a call. Its output averages 9,001 tokens at $5 a million, which is $0.0450. Output is therefore about 89% of the call (derived). The input is the rest, $0.0053, and it is cheap because 62% of it is cached (S2).
- Chapters on Luna are 15.1%, memory 4.5% and pictures 2.2%.
- The planning share is of live spend. Plans for shelf titles sit outside the start cohort, so $0.12 a start understates the planning behind the stories readers start.

## 5. Scenarios

Formula (derived): **M = R × S × c + O**, the monthly site spend in dollars.

| Symbol | Meaning | Value | Label |
|---|---|---|---|
| R | Active readers in a month | 10, 50, 200 | Assumed |
| S | Stories started per reader a month | 1 or 3 | Assumed |
| c | Cost of one started story | Low $0.018; central $0.121; high $0.23 | Measured values, used as assumed cases |
| O | Fixed overhead a month | $7.37 | Derived: ($5.509 − $1.089) ÷ 18 days × 30 |

The three cases for c:

- **Low, $0.018**: the start stops after chapter one (S5).
- **Central, $0.121**: the nine measured starts (§3).
- **High, $0.23**: the start runs to its ending, using the owner's finished legacy short (S5). That is conservative for a four-chapter short (§2 derives $0.10–$0.14).

Monthly site spend (derived), against the $20 cap:

| Readers × stories each | Starts | Low | Central | High | Central as % of $20 |
|---|---|---|---|---|---|
| 10 × 1 | 10 | $7.55 | $8.58 | $9.67 | 43% |
| 10 × 3 | 30 | $7.91 | $11.00 | $14.27 | 55% |
| 50 × 1 | 50 | $8.27 | $13.42 | $18.87 | 67% |
| 50 × 3 | 150 | $10.07 | $25.53 | $41.87 | 128% |
| 200 × 1 | 200 | $10.97 | $31.58 | $53.37 | 158% |
| 200 × 3 | 600 | $18.17 | $80.00 | $145.37 | 400% |

**Measured next to the cap.** December's live spend was $5.51 in 18 days (S1). Scaled to 30 days it is **$9.18** (derived), or 46% of $20. It sits between the 10-reader and 50-reader central rows above.

Assumptions, all of them:

- **A1.** Each reader starts S stories a month, spread evenly. Each start costs c, whatever the reader or the story.
- **A2.** Every story is short, with four chapters. Longer stories are not estimated; the card forbids extrapolating shorts to novels.
- **A3.** The overhead O stays flat. If more shelf titles are prepared for more readers, O grows with them.
- **A4.** Real spend only. The cap also counts reservations, so what it admits is lower than shown.
- **A5.** Prices stay as in `prices.ts`, checked 8–9 December. A provider price change moves every figure.
- **A6.** No reader's own key. None was used in December (S1).
- **A7.** Pictures are inside c. The cohort selects calls by story unit (`scripts/report-cost.ts` 182–187), so picture calls may sit outside the measured start cost.
- **A8.** A 30-day month.

## 6. Where the caps sit

**Monthly cap: $20** (`wrangler.jsonc` line 42). It was raised to $40 on 18 December (commit `68497d1`) and set back to $20 once the reservations were honest (commit `83473b1`).

- Real spend only: $20 − $7.37 = $12.63 of room. That admits about **700 starts** at the low cost, **104** at the central and **54** at the high. *Derived.*
- At one start each, the central case fills the cap at about 104 readers; at three each, about 34 (18 in the high case).
- Reservations hold room while work runs. Measured kinds now reserve four times their live average (commit `0dbd278`): a plan request $0.201, a chapter writer call $0.024, a memory request $0.011. A story's first chapter and offer reserve $0.23, the current chapter in scenes $0.615 and each chapter ahead $0.349 (`COST.first`, `COST.writeScenes`, `COST.aheadScenes`; `src/story/service.ts`, with no fallback provider). *Derived from the live averages and main's caps.* How many starts those let in at once is not computed here.

**Per-reader daily share: $2 a day** (`wrangler.jsonc` line 44; settled spend, `src/story/service.ts` 191–194).

- One reader reaches $2 in a day after about **9 starts** at the high cost, **17** at the central and **112** at the low. At one to three a month, it never binds. *Derived.*
- Over 30 days, $2 a day is **$60** for one reader: three times the whole $20 cap. *Derived.* The monthly cap, not the daily share, protects the room for other readers. When the monthly cap is reached, every reader is paused (`service.ts` 214).

## 7. Levers

| Lever | What it would save | Label |
|---|---|---|
| Plan on gpt-6-luna, not gpt-6.1-terra | About $2.9, or 90% of Terra plan spend, if each plan used the same tokens. Luna's output and uncached input cost a tenth of Terra's. On site keys Luna runs at xhigh effort (`providers.ts` 128), so its token count could rise. Quality measured at n = 3 (below). | Derived from list prices; quality measured at n = 3 |
| Lower reasoning effort on plans | Not computed. Effort is fixed in `SITE_EFFORTS`. Reasoning tokens are stored per call (`src/llm/meter.ts` 138) but are not in S2. | Claimed, not measured |
| More prompt caching on plans | At most $0.34, which is all of Terra's input cost (10.6% of plan spend). Plans are already 62% cached. | Upper bound derived; achievable share not measured |
| Batch pricing for prepared plans | Not quantified. The price table is Standard tier only (`prices.ts` line 14), and no batch rate is in the repo. | Claimed, not measured |
| Write only the chosen branch ahead (card C2) | Across all rows, undecided branches cost $0.52 and unused ones $0.35 (S1). The manual's "about a tenth of spend" is not reproduced: unused is 2.6% of all-row spend. C2 is not built. | Inputs measured; saving claimed, not measured |
| Smaller picture reservations | A picture averages $0.0137 against a $0.06 ceiling (`prices.ts` line 78). The gap is room under the cap, not the bill. | Derived |

**Measured lever results (S8).** [cost-compare.md](cost-compare.md): three premises on a scratch database, one run per cell. Cheaper chapter settings look fine at n = 3: medium passed the blocking checks on all three premises, at about $0.002 a chapter against about $0.006 at xhigh. The cheaper planner does not hold yet: gpt-6-luna at xhigh and at high wrote no plan in six calls, and at medium it passed two of three premises. The ten-premise check is the report's next step. No product setting changed.

## 8. What is not known

- **Finish rate.** None of the nine starts has finished. There is no retention or second-book data, which is the north star.
- **Why a start costs $0.12.** The nine starts are not split by stage, and chapter one alone is about $0.018 (S5). A likely cause is the next chapter's branches written ahead. That is a hypothesis to check with a stage split, not a finding.
- **Copied rows in the cohort.** The cohort sums every call for its stories with no site filter (`scripts/report-cost.ts` 188–195; `src/story/cost-report.ts` 387–397). The $1.09 may include copied rows. The site split covers only the calendar window.
- **The pilot's $0.39.** It is not in any file in the repo and does not reconcile with $1.09 for nine starts. It may cover a different window or basis.
- **Live overhead.** At least $4.42 of live spend falls outside the nine starts. Its makeup is not given: planning, shelf work and builds are all possible.
- **Planning by purpose.** Shelf refills, reader asks and premise plans are not separated (S1, line 48). A forward-only change would add a purpose and a plan-row key.
- **Reader keys.** There were no reader-key calls in the window (S1, line 19). There is no own-key data.
- **Pictures at scale.** Nine pictures at $0.0137 each. Pictures per story are not known.
- **The unpriced-call overstatement fixed on 18 December.** Before the fix, a failed call with no output and no price counted $0.20 against the cap (`src/llm/spend.ts` 38; commit `64570d4`), and the pilot's hand check added $0.20 for each one (`docs/BETA-PILOT.md`). The cost report never counted that allowance, since it sums recorded costs. S1 shows no unpriced calls in the window. The number of such rows before migration 0044 is not in the brief, so the size of the earlier overstatement is unknown.
- **Retries.** 95 calls and $0.37 across all rows (S1). The live split is not given.
- **Legacy and current shorts.** $0.23 is a three-chapter legacy finish. Current shorts have four chapters.
- **Real admissions.** The reservation sizes changed on main (commit `0dbd278`). How many starts the reserved room admits in practice is not measured.
- **Prices.** Checked 8–9 December, Standard tier only.
- **Novels.** Not estimated.

## 9. Decisions for the owner

No price is recommended here. Each decision below names the evidence that would settle it.

1. **Price, or free, for the next books.** Settled by a measured finish rate from the B1 starts, the cost of the finished ones (§3), and what five finishers say they would pay (B2 step 2). Neither exists yet.
2. **Per-reader caps.** The $2 daily share is in place and allows $60 a month, three times the $20 cap. Settled by the per-reader table on `/admin/spend` over at least 30 days, showing whether one reader takes a large share of the $20, and by what the reserved room lets in.
3. **Own-key option.** Settled by how many finishers would bring their own key (B2 step 2) and by actual own-key calls over the same period; there were none in December. A reader's own key is held only to the monthly cap that reader sets (`docs/ARCHITECTURE.md` line 486).
4. **Who pays for plans.** Planning is 62.7% of live spend, mostly Terra. Settled by a split of planning by purpose, from a forward-only change (S1, line 48), and by a quality check of a cheaper plan model (§7, S8).
5. **Scale ceiling.** How many active readers the cap should carry. Settled by a measured cost per start over a few dozen starts with a stage split, and by the admissions the cap allows with the reservations as they now stand. The B1 gate also applies: 4 of 5 reach a story unaided and 6 of 10 finish within seven days (`04-operations.md`, B1 step 5).

Checked: every total re-added from S1 and S2, and every per-call average divided from S2. Cap figures recomputed at $20 with the same method. No production access and no paid calls.
