# S3 acceptance, stage 1: three medium stories (2026-12-19)

Run record. Stage 1 failed: all three stories ended `failed`, so no gate line passes. Stages 2 and 3 have not started and need new caps from the owner.

## Command and setup

- Worktree `rm-s3run`, branch `roadmap/s3run` from main `9ec8963`.
- `npm run botrun -- --world the-adventures-of-sherlock-holmes --length medium --start ask --cast leads-central --stories 3 --seed 1 --wpm 238 --max-usd 5 --out eval/botruns/2026-12-19-s3-stage1-medium3.json`
- OpenAI key from the shell. Anthropic and fallback keys unset. `STORY_MONTHLY_USD` unset. No mail transport.
- `DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_bot_s3`: a scratch copy of `eoo`, with the one account, its sessions and its credential removed before the run. `eoo` itself was not touched.
- Started 2026-12-19 12:05:02 UTC. Exit 1 (a story failed). Run time about 11 minutes.

Files (untracked, not committed): `eval/botruns/2026-12-19-s3-stage1-medium3.json` (report), `.stories.jsonl` (one line per story), `.txt` (console), `.exit`, `.start`.

## Per story

| Bot | Reader | Status | Cause | Calls | Cost | Run time |
|---|---|---|---|---|---|---|
| 1 | `botrun:mxude1gt:0` | failed | Plan refused after one repair round: cover title and cast sheets give the solution away | 23 | $0.1489 | 496 s |
| 2 | `botrun:mxude1gt:1` | failed | Plan stored. Chapter 1 refused twice for length: 620 and 801 words, minimum 876 | 26 | $0.1515 | 672 s |
| 3 | `botrun:mxude1gt:2` | failed | Plan refused after one repair round: briefs for chapters 1 and 3 give the solution away | 29 | $0.1552 | 634 s |

Chapters read: 0. Endings: 0. Interludes: 0 (none measured). Act-break waits, act plans and first paragraphs: none measured. Retry presses: 0. Holds recorded: 0, though one chapter failed after two attempts.

## Gate

| Line | Result |
|---|---|
| Each story ends | FAIL (0 of 3) |
| Zero interludes | Not measured (no chapter read) |
| Act-break wait p95 ≤ 60 s | FAIL: not measured |
| Act plan ≤ 300 s | FAIL: not measured |
| First paragraph ≤ 30 s | FAIL: not measured |
| Zero holds or Retry presses | 0 recorded; one chapter failed twice |
| Spend within cap | PASS: $0.4555 of $5.00 |

## Ledger

Query: `model_call` where `key_owner='botrun'` and `created_at >= '2026-12-19T12:05:02Z'`.

- 78 calls, $0.455514. Unpriced (null cost): 0. Without usage: 0. Error rows: 3. Calls outside the bot's key scope: 0.
- Per reader: $0.148864, $0.151454, $0.155196 (sum $0.455514).
- By stage: story-plan $0.209028; agent-showrunner $0.163918; agent-research $0.035269; agent-casting $0.024183; story-chapter $0.015915; agent-continuity $0.007044; story-choices $0.000157.
- The report's `spentUsd` ($0.456) agrees with the ledger.
- The report's per-story cost reads $0.000 for all three stories. Wrong: a story whose begin fails gets no audit.
- Against the $1.18 per-story estimate: a failed story cost about $0.15 and never reached a first chapter. No completed-story cost exists yet.

## Defects and surprises

1. This world's medium plans fail as configured: two of three are refused by the spoiler check after the repair round, and the third's first chapter fails the length floor. This is a content failure, not a harness fault. An owner decision is needed (world, planner, or floor).
2. The report hides the cause and the cost. It says only "the ask did not become a title (failed)" and "cost $0.000". The reasons are in `story_plan_pool.plan->'problems'` and `story_chapter.error`.
3. Stop-on-failure saved nothing: all three stories were in flight from the start, and the "STOPPED" line appears although no story was left to stop.

## Next

Stage 2 and stage 3 have not started. Remaining owner total: $17.54 of $18. The scratch copy `eoo_bot_s3` is kept for any later stage; its stage-1 rows are the 78 above.
