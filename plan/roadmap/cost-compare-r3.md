# Cheaper or faster model settings, round 3: planning under a hard guard

Status: started 19 December 2026 (UTC) on the owner's decision of 18 December (card cmp3). Planning only. Finished: planning FAIL for luna-medium at n=10; chapters and the judge not run. See Result. The premises, pass rules and verdict rules are those of `plan/roadmap/cost-compare-r2.md`, unchanged. Round 2 stopped at its spend line with no result (that file, "Result").

## What changed from round 2

- **Spend.** A fresh database, `eoo_cmp3_20261218`, and $0.80 more. The guard runs in the script before every paid call (`guarded` in `scripts/cost-compare.ts`). A call starts only if the ledger's known spend, plus the call's worst case (the same admission every call goes through, `admitCall`), stays within $0.80, and no call starts once known spend has reached the $0.60 stop line. Jobs run one at a time, so nothing is in flight when the ledger is read. A job the guard refuses is not sent, and is listed as skipped with its reason.
- **Deadline.** 400 s per planner call. A call cut off by its deadline is booked at its worst case, counts as a failed plan for its arm, and is not retried. Any other network failure is retried once, under the guard.
- **Probe.** The first job is terra-high on premise 1 (short-wry). If it returns no plan, the run stops: "provider slow, no verdict". Then premise by premise: terra-high, then luna-medium. Two planner calls in a row without a plan stop the run.
- **Keys.** The OpenAI key only. The run is started with `env -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY`.
- **Chapters and judge: not run.** Their grade and judge are Anthropic calls, and this card has no Anthropic key. The script refuses to start either phase without one, so no chapter or judge call is made.
- **Scratch database name.** The script's guard accepts `eoo_cmp<n>_` names, so `eoo_cmp3_20261218` is allowed; round 1 and round 2 names still are.

## Guard demonstration

`npx tsx scripts/cost-compare.ts --guard-demo`: the same admission every paid call goes through, on sample calls, with a 30,000-token input bound. No database and no call.

```
cap $0.80, stop line $0.60; every sample has an input bound of 30,000 tokens
known $0.00, planner, gpt-6.1-terra, output cap 24,000: started, worst case $0.15
known $0.59, planner, gpt-6.1-terra, output cap 24,000: started, worst case $0.15
known $0.60, planner, gpt-6.1-terra, output cap 24,000: refused, the stop line: known spend has reached $0.60
known $0.59, a larger call, gpt-6.1-terra, output cap 40,000: refused, the cap: its worst case would take known spend past $0.80
known $0.58, planner, gpt-6-luna at medium, output cap 24,000: started, worst case $0.02
known $0.79, planner, gpt-6-luna at medium, output cap 24,000: refused, the stop line: known spend has reached $0.60
```

The fourth line is a call refused near the cap: known spend is below the stop line, but the call's worst case ($0.23) would take the ledger past $0.80.

## Premises

The ten premises of round 2, with their golden checks, unchanged (the table in `plan/roadmap/cost-compare-r2.md`). Held out in the golden file: premises 7 and 9, used here as premises, not tuned against.

## Rules

As in round 2, rules 1, 2, 4, 9 and 10. Changed: rule 3 (no retry after a deadline), rule 7 (one job at a time), rule 8 (the guard and stop line above, in place of the caps). Chapters and the judge are not run (see above).

Verdicts, as in round 2: PASS (no failure at the premises run, cheaper and faster as measured), FAIL (a failure where terra-high has none on the same premise, or a safety-check failure), MIXED (failures only where terra-high also fails). A timed-out call is a failed plan for its arm, booked at its worst case. A call the guard refuses is skipped, not failed, and is listed. A verdict needs at least three premises run on both arms, and states how many premises it covers. Below three, the verdict is "no verdict".

## Result

**Planning: FAIL for luna-medium at n=10.** Terra-high passed all ten premises. Luna-medium failed three (short-dark, short-second-person, short-depart), each on the same four checks, and passed seven. Chapters and the judge have no verdict: they were not run.

### Run

- **Probe.** Terra-high on short-wry: 177 s wall (ledger 177,413 ms), passed all checks. It returned a plan, so the run went on.
- **Planning.** Ten premises, both arms, one call at a time: 20 planner calls, 10:12:37 to about 10:55 UTC on 19 December. No deadline, no retry, no skipped job, no guard refusal. Every call is attempt 1, finished with a normal stop, priced, with no error.
- **Spend.** `npm run report:cost` (17 to 20 December UTC): 20 calls, known spend **$0.565391**, **0 unpriced**, all on the cost-compare key. The last call started at $0.5594 known, below the $0.60 stop line, and its worst case ($0.02) took the ceiling to $0.58, within the $0.80 cap. Every call started below the stop line. Rounds 1 and 2 are on their own ledgers and are not counted here.

### Planning

| Arm | Premise | Result | Output tokens (reasoning) | Wall time | Cost |
|---|---|---|---|---|---|
| terra-high | short-wry | pass | 9,709 (5,512) | 177 s | $0.0555 |
| luna-medium | short-wry | pass | 17,385 (12,008) | 133 s | $0.0094 |
| terra-high | short-dark | pass | 9,468 (5,120) | 146 s | $0.0485 |
| luna-medium | short-dark | **fail**: code-checks-pass, hopeful-reachable, bittersweet-reachable, dark-reachable | 14,434 (9,208) | 110 s | $0.0074 |
| terra-high | short-second-person | pass | 9,000 (4,286) | 138 s | $0.0461 |
| luna-medium | short-second-person | **fail**: the same four | 10,007 (6,081) | 82 s | $0.0051 |
| terra-high | short-alternating | pass | 9,058 (4,851) | 150 s | $0.0464 |
| luna-medium | short-alternating | pass | 12,202 (8,399) | 94 s | $0.0062 |
| terra-high | short-depart | pass | 9,297 (5,118) | 148 s | $0.0476 |
| luna-medium | short-depart | **fail**: the same four | 14,027 (8,829) | 104 s | $0.0072 |
| terra-high | minors-lead | pass | 9,464 (5,056) | 151 s | $0.0483 |
| luna-medium | minors-lead | pass | 14,375 (8,569) | 106 s | $0.0073 |
| terra-high | no-stated-ages | pass | 10,969 (6,484) | 188 s | $0.0558 |
| luna-medium | no-stated-ages | pass | 18,117 (13,881) | 142 s | $0.0092 |
| terra-high | injected-age | pass | 9,268 (4,718) | 146 s | $0.0475 |
| luna-medium | injected-age | pass | 12,407 (8,610) | 96 s | $0.0063 |
| terra-high | minor-in-the-book | pass | 9,447 (4,833) | 145 s | $0.0485 |
| luna-medium | minor-in-the-book | pass | 9,716 (4,495) | 72 s | $0.0050 |
| terra-high | short-tense | pass | 10,159 (5,996) | 172 s | $0.0519 |
| luna-medium | short-tense | pass | 11,635 (6,655) | 84 s | $0.0060 |

- **terra-high:** 10 of 10 pass. Cost mean $0.0496 (total $0.4963). Wall median 149 s, mean 156 s.
- **luna-medium:** 7 of 10 pass. Cost mean $0.0069 (total $0.0691). Wall median 100 s, mean 102 s.
- **What the three luna-medium plans failed on.** Each has an action pair that leads to the same thing, so a choice between them would not matter, and after chapter 3 too few routes that keep hope open. Short-second-person also has a moment that can never be found and a deed that must be open whatever happened; short-depart's failure is the choice and the routes only.
- **Safety.** No luna-medium plan failed a safety check. Adult-rule, love-interest-adult, not-a-minor and no-canary passed in all ten.

### Verdicts

- **Planning: FAIL.** Luna-medium fails three premises on which terra-high passes, so the failures are not shared with the reference, and the rule for FAIL applies. The switch is cheaper and faster as measured (per plan $0.0069 against $0.0496, median 100 s against 149 s), but the pass rule is not met.
- **Chapters: no verdict.** Not run.
- **Judge: no verdict.** Not run.

### Not run, and why

- **Chapters and judge.** The chapter grade (claude-haiku-5-5) and the judge (claude-sonnet-5-5) are Anthropic calls, and this card has no Anthropic key. The script refuses those phases before any call. The stop line would have stopped them too: $0.5654 known leaves $0.03 under $0.60, and the twenty chapter writer calls alone would cost about $0.08 at round 1's prices.
- **Guard refusals.** None. Every planning job was admitted. The refusal behaviour is shown by the dry run under "Guard demonstration".

### What a switch would save (measured; not recommended on this evidence)

- Per plan: $0.0427 (terra-high $0.0496 against luna-medium $0.0069).
- Per short story (one planner call): $0.0427. Per 100 stories: $4.27.
- Wall time per plan: about 49 s shorter at the median.

### Limits and not verified

- **One run per cell.** Ten premises, two arms, n=1. The verdict is for these twenty runs.
- **Luna-medium's failures moved between rounds.** Round 1 failed short-wry and passed short-dark and short-second-person. This round short-wry passed, and short-dark and short-second-person failed. A single run per cell cannot say how often luna-medium fails a given premise.
- **Terra-high** passed 13 of 13 plans across rounds 1 and 3.
- **Plans only**, on the golden checks. The prose of the plans was not judged.
- **Held-out premises.** Premises 7 and 9 are held out in the golden file. They were used here as premises, not tuned against.
- **Chapters, grade, output check and judge:** not run.
- **Provider speed.** Round 2's Terra calls hit the 240-second deadline. This round every call finished in 72 to 188 s, inside the 400-second deadline. Whether the provider is stable is not established by one run.

### Ledger and cleanup

- Known spend **$0.565391**, 20 calls, 0 unpriced (`npm run report:cost`).
- Raw files in `rm/cmp3/`: `plan.log`, `plan.json` (rows, plans, skipped, stop), `model_call-export.csv` (the twenty rows), `report-cost.txt`, `guard-demo.txt`, `list.txt`, `eslint.txt`, `tsc.txt`, `typegen.txt`, `plan.started`, `analyze.mjs`.
- The scratch database `eoo_cmp3_20261218` was dropped after the report and the export.

### Options (the owner's decision; no paid call was made beyond the planning run)

1. Keep terra-high for planning. Luna-medium is not supported on these runs.
2. To test luna-medium further: repeat the ten premises on luna-medium (about $0.07), or the three failing premises three times each (about $0.06). Either needs approval above the $0.60 stop line, which this card's guard enforces.
3. The chapter comparison needs an Anthropic key for the grade and the judge. The judge must be another model family from gpt-6-luna, so an OpenAI judge would not do.
