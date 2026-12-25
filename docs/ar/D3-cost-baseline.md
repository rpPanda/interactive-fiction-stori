# AR-D3 · Cost and latency baseline from synthetic rows

Status: ready for review (attempt 1). Base `3a1ceeb` · branch `ar/d3-1` · checkout `ar-d3`.

Data: synthetic rows only, from `tests/cost-report.test.ts`, `tests/reading-report.test.ts`, and one labelled comparison (§7). No production, cloud or shared database. The specs ran against the throwaway Postgres on port 54511. Paid or external spend: $0. No model, network or email call. Nothing here measures ifstori.

## 1. Result in brief

- Every synthetic cost fixture reconciles: category, payer and site-column differences are $0.000000 (§4).
- Overlapping categories are labelled cross-cuts and are never added to the category total (§2, §3).
- Opening and later page waits show median (nearest-rank p50) and p95, each with its measured sample `n` and `missing` count. A zero sample prints "—" (§6).
- Observed finishes, generated endings and simulations sit in separate blocks (§5).
- The two reports differ in finish rule, cohort and denominator. On the same rows they give different rates (§7). Not changed.
- Six gaps need a decision or a source change. None was made here (§8).

## 2. Figure register: payer, window, cohort, unit, denominator

**Units.** Money is USD. `model_call.cost_usd` is `numeric(12,6)`. The report converts each priced call to integer micro-dollars (`Math.round(usd × 1e6)`) and prints `$0.000000`. A null cost is unpriced: it is counted, never inferred, and left out of every money figure. A money total is therefore a lower bound while it contains an unpriced call. Waits are stored as integer milliseconds and printed in seconds to one decimal. Median is nearest-rank p50 (`src/botrun/report.ts`, `percentile`).

**Windows.** Ledger: `created_at` in [from, to), UTC days, `to` excluded. Cohort spend: calls of cohort stories created before `to`, with no lower bound, so it can include calls from before `from`. Milestones (starts and finishes): created before `to`. Reading report: starts in [from, to); observations up to `as-of`; the first week is 168 h from each start.

**Payers.** `site` = `key_owner` null (site keys). `reader keys` = `key_owner` set (the reader's own key; no site reservation). The site column (`model_call.site`: live or copied/unspecified) is a separate partition.

| Figure (printed by) | Payer | Window | Cohort / unit | Value | Denominator | Additive? |
|---|---|---|---|---|---|---|
| Known ledger spend | all | ledger | all calls | USD | — (total) | The total that the category, payer and site partitions each sum to |
| Category rows: chosen, unused, pending, shelf, planning, other, unknown | all | ledger | each call in exactly one | USD, calls | — | Yes: sum = total (difference $0) |
| Payer rows: site, reader keys | by `key_owner` | ledger | all calls | USD, calls | — | Yes, with each other and with the total. **Not** with category rows |
| Site column: live, copied/unspecified | by `model_call.site` | ledger | all calls | USD, calls | — | Yes, same rule as payers |
| Retries | all | ledger | calls with attempt > 1 or fallback | USD, calls | — | **No**: cross-cut of categories |
| Cache reads | all | ledger | calls with cached input tokens | calls, tokens | — | Not money |
| Unknown attribution | all | ledger | unknown, plus unattributed planning | USD, calls | — | **No**: cross-cut |
| Unallocated overhead | all | ledger | calls whose story is outside the start cohort (shelf, pool, unknown) | USD, calls | — | **No**: cross-cut. Cohort + overhead = total only when every cohort call is in the window (§3) |
| Reader-observed cohort: starts, finishes, spend/start, spend/finish | all payers | starts in window; finish = finished milestone before `to`; spend = cohort calls before `to` | reader-observed **editions** by length (`started` milestone) | USD per start; USD per finish | starts; finishes | **No**: the same calls as the categories |
| Scripted or unknown cohort: starts, engine completions, incomplete, unknown, spend/start, spend/completion | all payers | stories created in window, not shelf, no `started` before `to` | **editions**; includes eval and script runs | USD per start; USD per engine completion | starts; engine completions | **No**: see §5 |
| Unpriced calls | per row | as the row | calls | count | — | Count, not money |
| Reading: starters | — | starts in window | **readers**: first observed start, if short | count | — | Readers, not editions |
| Reading: first page, first choice, first-book ending | — | starters observed for 7 days (start ≤ as-of − 168 h) | readers | n of observed | observed starters | Ratio |
| Reading: chapter reach | — | `seen`: starters whose pinned story has the chapter; `chose`: readers who saw it and have a next chapter; `next seen`: readers who chose after it | readers | n of denominator | as stated | Ratio |
| Reading: return, north star, feedback | — | finishers 7 days past their ending; starters 14 days old; finishers | readers | ratio, counts | as named | Ratio |
| Reading: opening and later waits | cohort starters | `page_seen` up to as-of, not limited to the first week | chapter 1 vs chapter > 1 | n measured, missing, median, p95 (ms, printed as s) | n + missing = pages | Summary, not additive |

Zero denominators print no number: short spend per finish shows "no finished short in this window"; medium and novel show "—"; reading ratios and waits show "—".

## 3. Classification of the synthetic ledger (fixture A)

Fixture A is the first test in `tests/cost-report.test.ts` (window 2026-12-01 to 2026-12-16, `to` excluded). Eight distinct calls fall in the window. The replayed `chosen-start` row counts once; `after-to` sits on `to` and does not count.

| Synthetic call | Rule (`classify`) | Category | USD | Payer | Cross-cuts |
|---|---|---|---|---|---|
| `chosen-start` | `story/read-1/1/start`, first chapter | chosen | 0.040000 | site | — |
| `chosen-retry` | `story/read-1/2/left`, the chosen branch; attempt 2 | chosen | 0.060000 | reader key | retry |
| `unused` | `story/read-1/2/right`; the choice after chapter 1 was `left` | unused | 0.060000 | reader key | — |
| `pending` | `story/read-1/3/follow`; no choice after chapter 2 | pending | 0.040000 | site | — |
| `shelf` | `story/shelf-1/1/start`; shelf actor with a shared-shelf link | shelf | 0.020000 | site | overhead |
| `pool-plan` | `pool/…`; planning stage | planning | 0.000000 | site | unknown attribution |
| `chronicle` | `chronicle/read-1/3` | other | 0.000000 | site | — |
| `unknown` | no unit; cost null | unknown | unpriced | reader key | unknown attribution, overhead |

- Categories: 0.100000 + 0.060000 + 0.040000 + 0.020000 + 0 + 0 + 0 = **0.220000** = known ledger spend. Difference $0.000000.
- Payers: site 0.100000 (5 calls) + reader keys 0.120000 (3 calls) = 0.220000. Difference $0.000000.
- Cross-cuts, not added: retries 0.060000 (1 call, inside chosen); unknown attribution 0 known (2 calls, 1 unpriced); overhead 0.020000 (3 calls, 1 unpriced).
- Cohort: `read-1` has no `started` milestone, so it is scripted or unknown: 1 start, $0.200000 per start across all payers, incomplete at `to`. Cohort 0.200000 + overhead 0.020000 = 0.220000 = ledger, difference $0.000000. This holds here because every cohort call is in the window.

The cohort row and the category rows count the same calls. Read the cohort row as a second view of the same money, never as something to add to the categories.

## 4. Reconciliation: zero difference on every synthetic cost fixture

| Fixture (spec, test) | Calls (priced / unpriced) | Known USD | Category diff | Payer diff | Site diff | Checked by |
|---|---|---|---|---|---|---|
| A: reconciles each ledger ID once … | 8 (7 / 1) | 0.220000 | 0 | 0 | 0 | Test: existing category check; new payer and cohort + overhead checks |
| B: counts each ledger ID once … | 7 (5 / 2) | 0.150000 | 0 | 0 | 0 | Test: existing category check. Payer and site: scratch run only |
| C: keeps reader-observed finishes separate … | 4 (4 / 0) | 0.140000 | 0 | 0 | 0 | Test: new. Payer and site: scratch run only |
| D: includes abandoned starts … | 4 (4 / 0) | 0.200000 | 0 | 0 | 0 | Test: new. Payer and site: scratch run only |
| E: counts engine completion only when … | 6 (6 / 0) | 0.060000 | 0 | — | — | Test: new |
| F: shows spend written with a site … | 3 (3 / 0) | 0.130000 | 0 | — | 0 | Test: new (site partition and category check) |
| G: prints a no-finished-short message … | 1 (1 / 0) | 0.040000 | 0 | 0 | 0 | Test: new. Payer and site: scratch run only |
| H: reconciles with every start unobserved … | 1 (1 / 0) | 0.100000 | 0 | — | — | Test: existing |
| §7 comparison (CARD rows, one call each) | 6 (6 / 0) | 0.060000 | 0 | 0 | 0 | Scratch run only; not a spec fixture |

Scratch-run values come from the same fixtures run through `aggregateCostReport` outside the repo. They match every asserted number.

## 5. Observed finishes, generated endings and simulations: kept apart

**Observed finishes** (the reader's own `finished` milestone). Fixture C has two reader-observed short editions. One finished on 2026-12-10 (`observed-finished`). The other did not (`observed-open`); its finish falls on `to` and is excluded. Spend $0.100000 includes $0.030000 from the unfinished edition. Spend/start is $0.050000 (2 starts) and spend/finish is $0.100000 (1 finish).

For comparison, the reading report on the CARD rows counts 2 of 4 observed starters who ended their first book within 168 h (§7).

**Generated endings** (engine completion, not a reader observation). `engineCompletion` (`src/story/cost-report.ts`, lines 258–273) sorts a scripted start into four outcomes:
- no known chapter target (null or fewer than two chapters): **unknown**;
- no final action selected before `to`: **incomplete**;
- final chapter missing or not complete before `to`: **incomplete**;
- final chapter complete before `to`: **complete** if its evidence is before `to`, otherwise **unknown**.

Fixture D (medium, scripted, 3 editions) shows three of these: one complete (evidence before `to`), one incomplete (no final action), one unknown (evidence after `to`). Spend/start is $0.066667 (200000 µUSD ÷ 3 starts). Spend/completion is $0.200000 (1 completion).

In production, `scripts/report-cost.ts` passes `completionEvidenceAt = null` (lines 149–152), so the complete outcome cannot occur and the completion count is 0. A start that selected its final action and has a complete final chapter reads "unknown as of to": it probably completed, but no date proves it. A start without either reads "incomplete at to". Zero completions therefore does not mean no generated endings (gap G3).

Fixture E's "missing" story is this production case: final action selected, final chapter complete, evidence null. The test counts it among its two unknowns (`unknownAsOfTo: 2`). Fixture D's "abandoned" story has no final action and is counted as incomplete. No fixture covers "final chapter missing or not complete"; that branch is read from the code only.

**Simulations and unobserved stories** (scripted or unknown). Fixture C has an eval-actor edition with no `started` milestone: 1 start, incomplete, $0.040000 per start. The formatter's own note says that scripts and eval runs cannot be separated from stories without a started milestone (gap G4). This block is therefore "scripted or unknown", not "simulation only". Shelf templates are never counted as starts.

## 6. Latency: opening and later pages

WAIT fixture (`tests/reading-report.test.ts`, "counts stages, waits by nearest rank …"), as produced by `readingReport`:

| Page group | n (measured) | missing (seen, no wait) | median (p50) | p95 | Pages (n + missing) |
|---|---|---|---|---|---|
| Opening (chapter 1) | 4 | 0 | 2.0 s (2000 ms) | 4.0 s (4000 ms) | 4 |
| Later (chapter > 1) | 2 | 1 | 5.0 s (5000 ms) | 9.0 s (9000 ms) | 3 |

Window: starts in [from, to), observations up to as-of, with no first-week limit. Cohort: short starters. Unit: a page wait in milliseconds. Denominator: pages. Zero sample (CARD rows): n=0, missing 0, median —, p95 —. The CLI test asserts this line.

The printer labels the median "median", not "p50". It is the same nearest-rank value (`scripts/report-reading.ts`, lines 61–62 and 87–88). The numeric print path is not run through the CLI (gap G6).

## 7. Same rows, two finish definitions (not changed)

Comparison on the CARD rows of `tests/reading-report.test.ts`. The cost column adds one synthetic $0.010000 call per edition. Synthetic values only.

| | Reading report | Cost report |
|---|---|---|
| Start unit | reader's first observed short start | each short edition with a `started` milestone in the window |
| Starts | 5 readers | 6 editions (reader A has two) |
| Finish | first-book ending within 168 h of its start | finished milestone at or after start and before `to` |
| Finishes | 2 (a1, b1) | 3 (a1, b1, and d1 on day 9) |
| Denominator | 4 observed starters (1 pending) | 6 editions |
| Money | none | $0.060000 known; $0.010000 per start; $0.020000 per finish |

Do not compare these two rates. S11 asks for "the cohort's finished shorts" without naming a window. The owner must choose (gap G5).

## 8. Gaps: not changed (src and scripts are read-only for this card)

- **G1. Unit cells do not flag missing prices (partial).** `spend/start` and `spend/finish` use known spend only. The unpriced count sits in the last column. Fixture B, `read-2`: the scripted short row shows `$0.120000` per start with 1 unpriced call excluded. That figure is a lower bound, and nothing in the cell says so. Smallest change: in `formatCostReport`, append `(lower bound: n unpriced)` to a unit cell whose row has unpriced calls, and add one assertion to "counts each ledger ID once …".
- **G2. The unpriced-by-stage line is untested.** `unpricedLine` (`scripts/report-cost.ts`, lines 23–27) prints the stage breakdown, and the script prints it at lines 220–221. The formatter prints totals only. No spec runs `scripts/report-cost.ts` today, so neither the line nor its SQL loader (lines 62–219) is exercised. A child-process test can reach both: `tests/reading-report.test.ts` (lines 355–404) already seeds a throwaway database and runs a script through `npx tsx`. Smallest change, in this order: (a) add a seeded CLI test for `report:cost` that asserts the unpriced line; (b) only then move `unpricedLine` into `src/story/cost-report.ts` as a pure function and test it. The move touches the script, so the lead must approve.
- **G3. The completion count is zero by construction in production** (§5). Starts that selected their final action and have a complete final chapter read "unknown as of to", which is potentially complete but undated. The rest read "incomplete at to". Smallest change: label the completion column "not dated" and the unknown column "potentially complete, not dated". Decision: owner.
- **G4. Simulations cannot be isolated.** "Scripted or unknown" includes unobserved human stories. Smallest change: a forward-only purpose or plan key on story starts, as the formatter's attribution note already asks. That is a new field and needs its own decision.
- **G5. Two finish definitions** (§7). Decision needed. A 168 h limit on finishes changes only the finish rule (`finishedAt - startedAt <= 168 h` in `aggregateCostReport`). On the CARD rows it drops d1 (216 h), giving 2 finishes over 6 editions. This is computed by hand from the rows, not run. The cohort stays every short edition with a `started` milestone (`src/story/cost-report.ts`, lines 310–313), and the denominator stays 6 editions. Matching the reading report also needs: (1) a cohort of each reader's first observed start, which must be short (`src/story/reading-report.ts`, lines 145–152); (2) a denominator of starters at least 168 h old at `to` (line 155), since cost has no pending state; (3) a spend numerator restated for that cohort, because S11 names the cohort's known spend; (4) new labels. Items (1) to (3) change what S11 measures, so the owner must decide them. A window alone is not enough. Not recommended without the decision.
- **G6. Numeric wait lines are not exercised through the CLI.** They are covered at function level only. Smallest change: one DB test that seeds two `page_seen` rows with `elapsed_ms`. Not added, because the brief keeps new tests few.

## 9. Tests

Extended, no new `it` block:

- `tests/cost-report.test.ts`
  - "reconciles each ledger ID once …": payers sum to known spend; cohort + overhead sum to known spend.
  - "includes abandoned starts …", "counts engine completion only when …", "keeps reader-observed finishes separate …", "prints a no-finished-short message …": `reconciliationDifferenceMicros` is 0.
  - "shows spend written with a site apart …": the site column sums to known spend; reconciliation is 0.
- `tests/reading-report.test.ts`
  - "prints the card's fixture reconciled, and no identifiers": the opening and later wait lines print `n=0, missing 0, median —, p95 —`.

Existing assertions that still cover the baseline: "counts each ledger ID once …" (missing-price line: "2 unpriced (no amount inferred)"), the milestone-table-absent case (reconciliation 0), and "counts stages, waits by nearest rank …" (wait `n`, `missing`, median, p95).

Results:

- `npm test -- tests/cost-report.test.ts tests/reading-report.test.ts` with `DATABASE_URL` on port 54511: 2 files, 50 tests passed, both before and after the edits. No test was added or removed.
- `npm run typecheck`: exit 0, no TypeScript errors.
- `npx eslint tests/cost-report.test.ts tests/reading-report.test.ts`: no issues.
- `git diff --check`: clean.

Not run: the full suite (the rules limit this card to its specs), DB migrations, `report:cost` and `report:reading` against a seeded database, and browser checks (not applicable).

## 10. Handoff: facts for D5, E4 and F4

**D5 (write-ahead economics).** Fixture A only: shelf (prepared openings) $0.020000 over 1 call; chosen $0.100000 over 2 calls, one of them a retry; unused $0.060000; pending $0.040000. These show what the classifier does. They are not production shares.

**E4 (operating signals).**
- Unpriced count: the ledger line `Ledger: N unique call IDs; P priced; U unpriced (no amount inferred).` (tested).
- Reconciliation: `reconciliationDifferenceMicros` must be 0. It is printed as `reconciliation difference: $0.000000`.
- Unattributed spend: "Unallocated calendar overhead …" and "Unknown-attribution cross-cut …".
- Measurement gap: a non-zero `missing` count on the wait lines.
- Per-stage unpriced detail exists only in the script (G2).

**F4 (decision from evidence).**
- The opening-wait baseline on synthetic rows is median 2.0 s, p95 4.0 s, n=4, missing 0 (WAIT fixture). It shows the output format and is not a measurement.
- Use the reading report's first-book ending (7-day window) for the start gate. Cost per finish uses a different finish definition (§7).
- Production never counts a generated ending as complete (G3). Unknown means the final action and final chapter exist but carry no date; incomplete means one of them is missing. Observed finishes, generated endings and simulations stay in separate blocks (§5).

## 11. Not verified, and risks

- Nothing here measures ifstori. The numbers are synthetic rows, typed prices and fixture times.
- The cost SQL loader and the milestone-prune path were not run against a seeded database.
- `missing` counts only `page_seen` rows without a wait. A page seen before instrumentation shows as missing, not as zero.
- The cohort + overhead identity (§3) holds on these fixtures only. It can fail when a cohort call predates `from`, which the cohort definition allows.

## 12. Appendix: `formatCostReport` for fixture A (verbatim scratch output)

```
Model-call cost report
UTC ledger window: 2026-12-01 inclusive to 2026-12-16 exclusive
Ledger: 8 unique call IDs; 7 priced; 1 unpriced (no amount inferred).
Known ledger spend: $0.220000
  Of which live (site set): $0.000000 across 0 calls; copied or unspecified (site null): $0.220000 across 8 calls.
Payers (known spend): site $0.100000 across 5 calls (0 unpriced); reader keys $0.120000 across 3 calls (1 unpriced).
Retries: 1 calls, $0.060000 included above; provider cache reads: 1 calls, 100 cached-input tokens.

Known spend by one-time ledger classification:
  Chosen/current prose: $0.100000
  Confirmed unused branches: $0.060000
  Undecided branches: $0.040000
  Shared shelf preparation: $0.020000
  Planning: $0.000000
  Other work: $0.000000
  Unknown attribution: $0.000000
  Category sum: $0.220000; reconciliation difference: $0.000000.
Unknown-attribution cross-cut: 2 calls, $0.000000 known spend (included in the categories above).

Per-length reader-observed cohort (started milestone in the window; finished milestones before 2026-12-16):
  Length | reader-observed starts | reader-observed finishes | no finish milestone by to | known spend | spend/start | spend/finish | unpriced calls
  short | 0 | 0 | 0 | $0.000000 | — | no finished short in this window | 0
  medium | 0 | 0 | 0 | $0.000000 | — | — | 0
  novel | 0 | 0 | 0 | $0.000000 | — | — | 0
Per-length no-started-milestone cohort (scripted or unknown; cohort calls through 2026-12-16):
  Length | starts | engine-only completions with post-completion evidence before to | incomplete at to | unknown as of to | known spend | spend/start | spend/completion | unpriced calls
  short | 1 | 0 | 1 | 0 | $0.200000 | $0.200000 | — | 0
  medium | 0 | 0 | 0 | 0 | $0.000000 | — | — | 0
  novel | 0 | 0 | 0 | 0 | $0.000000 | — | — | 0
  Shelf templates are not starts. Other stories without a started milestone are labelled scripted or unknown: scripts/play.ts and eval paths also create story.start rows. No actor, key_owner or reader_id inference separates humans from scripts.
  Spend/completion uses all starts in that cohort's numerator, including incomplete and unknown starts; a zero-completion denominator is —.
Unallocated calendar overhead outside this start cohort: $0.020000 known spend, 1 unpriced calls.
Reader-observed finishes come from M1 finished milestones. Engine-only completion is not a reader-ending observation.
M1 prunes milestones after 90 days, so older windows may have incomplete reader-observed coverage.
Attribution note: pool planning units cannot distinguish shelf refill, ordinary asks, and premise plans. A forward-only change should add a stable purpose and plan-row key; no timestamp or run_id is used to guess.
```
