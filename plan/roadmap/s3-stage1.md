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

## Diagnosis (read-only, zero spend)

Question: why did three of three medium stories fail, and is it (a) bot input, (b) world canon, (c) planner or prompt, or (d) a check or floor too strict for medium?

**Bot input.** The bot sends terms only: genre `mystery`, length `medium`, cast `leads-central` (`src/botrun/service-engine.ts:68-69`). It sends no premise, culprit, ending or retelling. The planner invents the premise from the world's material, so the bot's input did not write the leaked text.

**Bot 1, reader `:0`, ask `916abf21`: refused by the cover rule.** The check's sheets verdict (`ask/cb95d4fe`, 12:13:19) quotes "The Commission in the Hat": the cover's title "gives away the hiding place by saying the commission is in the hat". The solution the check compared: "Culprit: the King of Bohemia … concealed the original inside the loose silk lining of his hat." Both brief checks passed (`leaks: false`). Source: the planner's cover title. Verdict: (c) planner.

**Bot 2, reader `:1`, ask `952c8d2c`: spoiler check passed; chapter 1 refused on length.** The plan was accepted at 12:11:50. Scene 1 wrote 1,012 words and passed. Scene 2 wrote 620 and then 801 words against a floor of 876, both with `finish_reason stop`, so the output cap did not cut them. Verdict: (d) floor and target conflict, with writer undershoot.

**Bot 3, reader `:2`, ask `f30d2dd8`: refused by brief rules.** Checks at 12:14:09 and 12:15:37 both returned `leaks: true`. Quoted: chapter 1, "Holmes concludes that James is genuinely puzzled, not hiding the killer's identity." (the check: it "points toward St. Clair by elimination"); chapter 3, "Disclose what St. Clair hid or his reason for doing so." The solution compared: "Culprit: Neville St. Clair … He took the paper to gain time to raise the money." The repair at 12:14:39 left the chapter-1 sentence in place. Verdict: (c) planner, the chapter-3 line being a plain leak, with (d) the chapter-1 elimination rule strict for a two-suspect structure.

**The floor is derived, not a stray number.** Floor = `ceil(brief.wordRange.min × WORD_FLOOR)` (`src/story/telling/write.ts:88`, `:90`); the per-scene owed figure is at `:361`. `WORD_FLOOR = 0.75`. The scene minimum is 1,167, one third of the chapter's 3,500 split across three scenes (`src/story/scenes.ts:100`). Floor = ceil(1,167 × 0.75) = 876. The 3,500 to 4,500 chapter range is the pack's own pacing: `packs/genre/mystery@2/pack.json`, medium `chapterWords {min 3500, max 4500}`, `scenes {min 3, max 4}`. The same pack's `wordRanges.chapter` is [1200, 1600], which the non-scene path uses. The scene prompt reads "Length: 1167 to 1500 words" and "Target length: 3500 to 4500 words for the whole chapter". Scene 1's 1,012 words sit below its minimum but above the floor, so they pass.

**Local history (`eoo`, read-only; the copy has the same rows).** Medium plans in the pool: 0 (16 pool plans: 15 without a length, 1 short). Ask-origin rows: 0. Chapter rows with any error: 0. Model-call errors starting `short:`: 0. Scene-path chapter requests: 5, none failing. Spoiler-check calls: 207 (148 `eval-run`, 59 `site`), of which 73 carry `leaks: true`. Committed eval artifacts mentioning the floor message: 0. These data cannot say whether the floor has failed real medium chapters before: no real medium chapter exists in `eoo`.

**Is the ask representative?** On the evidence, yes. The terms are what a reader sends from "Ask for another" with the default cast, and they carry no culprit or ending. A plain reader asking for a Sherlock mystery goes through the same planner, check and writer. That follows from the code path. No real-reader asks exist locally to confirm it.

**Canon (b).** The three quoted leaks come from the planner's own text, and its solutions are invented rather than canon. But the world sheets the planner reads carry canon case solutions, for example Hosmer Angel: "a disguise worn by her stepfather, James Windibank", and Roylott: "whose scheme leads to his death". That is a latent source, not a cause here.

**Smallest fix options (none implemented):**

1. Pacing data (class: floor and target). Set mystery's medium `chapterWords` to 1,200 to 1,600 (the pack's own `wordRanges.chapter`) in a new pack version. $0 to build; about $0.10 to verify one medium chapter. Risk: medium chapters become a third as long. Easy to revert.
2. `WORD_FLOOR` from 0.75 to 0.6 (class: floor). $0. Scene 2 would pass at 801 but not at 620. Risk: thinner scenes at every length.
3. Planner rules (class: planner). Forbid briefs that say what a named person hid or why; forbid a cover title that names a hiding place; re-check every brief after a repair. About $0.2 to $0.45 per plan attempt; a test of $1 to $2. Risk: more refusals and waits.
4. Check (class: check). Allow an elimination in chapter 1 while a third possibility remains. Risk: spoilers. Not recommended.
5. Bot input (class: bot). None needed.

**My pick:** options 1 and 3 together. Option 1 removes the deterministic length failure, and option 3 removes the spoiler failures. Then run one medium story, not three, on owner approval.

**Recommended next step:** no stage 2 or 3. Owner decides on option 1 and option 3, then one medium story at a capped spend.

Files: `eval/botruns/2026-12-19-s3-stage1-medium3.*` (untracked). The ledger and every row cited are in `eoo_bot_s3`; `eoo` was only read.
