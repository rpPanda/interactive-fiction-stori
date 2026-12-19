# S2 gate rerun, 19 December 2026

Status: **gate not met.** 100 of 100 chapters written and remembered; plants scored in a second step (below); blind labels on the 7 leftover findings: 2 real slips, 1 unclear (counts as a slip), 1 excused. The bar is zero. The 17 December run had 1 real slip. The first plant run was lost to a local Postgres crash; the second finished. The first part of this note (the stop at plant scoring) is kept as it happened.

- Branch `roadmap/rgate`, worktree `rm-rgate`, from `main` 9210cc5. Database `eoo_stress_gate` (a scratch copy of `eoo`). Story `ceb69657-3487-46a9-a236-7f3a1f127395`.
- Command: `npm run stress -- --chapters 100 --checker production --max-usd 2.50 --plants eval/stress/plants/669842ce-v2.json --old-plants eval/stress/plants/669842ce-run2.json --guard-plants eval/stress/plants/669842ce-guard.json --narrow-plants eval/stress/plants/669842ce-narrow.json --world "The Adventures of Sherlock Holmes"`, run with `env -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u STORY_MONTHLY_USD`. Console log: `eval/stress/runs/2026-12-19-rgate-console.log` (not committed; it ends `exit=1`). The harness reported exit 0 because the wrapper ended in `echo`.

| Measure | Result |
|---|---|
| Chapters written and remembered | 100 of 100 |
| Repairs | 67 finding instances, in 38 chapters |
| Findings left (unlabelled) | 7, in chapters 28, 30, 77 and 91 |
| Words per chapter | min 530, median 742.5, max 919 |
| Cost, ledger since 12:46:37 UTC | $1.013945 over 1,106 calls, none unpriced (`stress` units $0.750846, `memory` units $0.263099) |
| Plants | not scored |

Findings, with the earlier fact each cites (fact id, recorded in chapter):

- Ch 28, f71 (ch 21): "And we did manage it." Against: "Agnes and Mr. Penrose walked along the path beside the church after the service."
- Ch 30, f53 (ch 13): "You kept it in your waistcoat all this time?" Against: "Holmes’s coat was buttoned to the throat, and the brass button Agnes returned to him had been moved from his waistcoat pocket to his cuff."
- Ch 77, f109 (ch 37), three findings: "In the drawer."; "Behind her, the duplicate remained shut in its drawer…"; "The latter had not moved since." Against: "Agnes stitched a narrow loop inside the fold of her apron and slipped the duplicate key through it."
- Ch 91, f163 (ch 66), two findings: "…closing the blue book. “No. It has been reliable."; "No. It has been reliable." Against: "Mr. Tench examined Leah’s watch some time ago and said there was nothing amiss."

Why the plants were not scored: all four plant sets name story `669842ce-0de1-404a-85aa-2c52321ca94b` as the story their sentences are scored against. That story exists only in `eoo_narrow3`, not in `eoo` or the scratch copy. `loadStressStory` (`eval/stress/run.ts:219`) threw a TypeError after the chapters and before any plant call. The run's own ledger has no plant-phase rows, so no plant calls were made.

Next, for the owner:

1. The plant-set story should be checked before the chapter loop, at $0. Otherwise a missing story costs a full chapter run before it fails.
2. To score plants on this run, the scratch database needs story `669842ce` as well. Then `--resume ceb69657-3487-46a9-a236-7f3a1f127395 --chapters 100` would score the plants without new chapter calls. A resumed report would show `repaired: 0` for the kept chapters (`eval/stress/run.ts:110,116`), so it would under-count the 67 repairs above.
3. The seven findings still need blind labels. The bar is zero real slips.
4. The card's spend so far is $1.014 of $2.50. Any further run needs a new approval.

## Plants and labels (added the same evening)

Plants were scored without new chapter calls: story `669842ce` (the plants' host) was copied into `eoo_stress_gate` (one story row, 310 operations, 100 chapters, with explicit column lists because the scratch schema is newer), then `npm run stress -- --resume ceb69657-3487-46a9-a236-7f3a1f127395 --chapters 100 --checker production --max-usd 0.60 ...` with the same plant files. The first attempt (about $0.124, 107 calls) died when the local Postgres crashed and recovered under load (log `2026-12-19-rgate-plants-attempt1-dbcrash.log`). Report: `eval/stress/runs/2026-12-19-ceb69657.json` (its `repaired: 0` is the resume's undercount; the real figure is 67 instances in 38 chapters from the first run).

| Set | 19 Dec | 17 Dec |
|---|---|---|
| Gate plants (v2) | 8 of 10 (threshold 8) | 8 of 10 |
| Old plants | 6 of 10 | 8 of 10 |
| Guard plants | 3 of 3 | 3 of 3 |
| Narrow plants | 6 of 6 | 5 of 6 |

Missed gate plants: one detail (a calendar open at November, f162) and one status (a bed made up with fresh sheets, f96).

Blind labels (a separate reader, told nothing of the checker's explanations; rule: zero real slips, unclear counts as a slip):

| Chapter, fact | Label | Why |
|---|---|---|
| 28, f71 | change | the line is a wrong claim Agnes corrects, about a later walk |
| 30, f53 | slip | the button is at the cuff in ch 13 and 30; Holmes confirms "waistcoat" with nothing moving it |
| 77, f109 | slip | the key is in the drawer through ch 74; ch 77's morning scene has it still in the apron loop, then in the drawer with no move shown |
| 91, f163 | unclear | Tench examined the watch in ch 58; "Have you had it looked at?" "No." reads as a denial of that |

Result: 3 of 100 chapters hold a real or unclear slip after repair (17 December: 1). Spend on this card: about $1.27 of $2.50.

Follow-ups, not done: check the plant story exists before the chapter loop (a $0 check); the plan's gate rule still reads zero findings left, and labels are applied by hand afterwards.
