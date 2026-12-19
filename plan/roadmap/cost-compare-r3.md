# Cheaper or faster model settings, round 3: planning under a hard guard

Status: started 19 December 2026 (UTC) on the owner's decision of 18 December (card cmp3). Planning only. Results are added below after the run. The premises, pass rules and verdict rules are those of `plan/roadmap/cost-compare-r2.md`, unchanged. Round 2 stopped at its spend line with no result (that file, "Result").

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

To be added after the run.
