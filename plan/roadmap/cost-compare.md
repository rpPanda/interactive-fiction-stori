# Cheaper or faster model settings: do they hold quality?

Status: measured on a scratch database, three premises, one run per cell. No product setting changed (`SITE_MODELS` and `SITE_EFFORTS` in `src/llm/providers.ts` are as they were). Branch `roadmap/cmp`. Script: `scripts/cost-compare.ts`. Generated prose and raw outputs are kept out of the repo, in the local temporary folder `rm/cmp/`.

## Verdicts

- **Planning: failure seen.** gpt-6-luna at xhigh and at high returned no plan in 6 of 6 calls. Each spent the whole 24,000-token output cap on reasoning and was cut off. gpt-6-luna at medium, a probe added during the run, passed 2 of 3 premises; the third failed four checks. gpt-6.1-terra at high, today's setting, passed 3 of 3.
- **Chapters: no failure seen at n=3** for high or medium against xhigh. All nine chapters passed the blocking checks, and the judge marked all nine "work". Medium ran long on two of three premises, and four of nine cells went to a person as grade disputes. Neither blocked a chapter.
- **Next single check.** Planning: ten premises on gpt-6.1-terra at high and gpt-6-luna at medium, the same golden checks, one run each (about $0.6). Chapters: ten premises at xhigh and at medium, one run each, the same checks and judge (about $0.3).

## Settings and inputs

| Question | Arm | Model | Effort |
|---|---|---|---|
| Planning | terra-high (today) | gpt-6.1-terra | high |
| Planning | luna-xhigh | gpt-6-luna | xhigh |
| Planning | luna-high | gpt-6-luna | high |
| Planning (probe, added during the run) | luna-medium | gpt-6-luna | medium |
| Chapters | luna-xhigh (today) | gpt-6-luna | xhigh |
| Chapters | luna-high | gpt-6-luna | high |
| Chapters | luna-medium | gpt-6-luna | medium |

Inputs: the three short cases of the golden set `eval/golden/story.plan.romance` (`short-wry`, `short-dark`, `short-second-person`), all in the Pride and Prejudice fixture world. These are three premises in one world, not three worlds. They are the only planner inputs in the repo that come with checks.

## What was run

- **Planning.** The golden set's target `story.plan.romance`: the production planner prompt, with the arm's model and effort set through the existing key-scope hook (`withKeyScope`, which `scripts/eval-run.ts` also uses). Other roles stayed at the site's settings. One request per premise, no repair, so the result is the first-request result. Checks: the set's own programmatic checks (`runChecks`).
- **Chapters.** Chapter 1 of each premise's plan, taken from the Terra-high planner call for that premise, so every writer setting had the same plan. The brief comes from `briefFor`, the context from `chapterContext`, the prompt from `writerPrompt`, and the call from `streamProse` with the production `proseModel()` (one attempt, 16,000-token cap). Checks, as production runs them, standalone: `codeGrade` (word range, copied secrets, closing summary, stock prose); the grade stage (`gradePrompt` strict, lenient only when strict fails, through `runCascade`, grader `claude-haiku-5-5`); the output check (`checkChapter`: minors named in the cast, and fixed secrets).
- **Judging.** The blind method of `scripts/prose-judge.ts`: `judgePrompt` (`eval/prose-quality/judge.ts`, id `eval.prose-quality.judge` v1, unchanged). The three chapters of a premise were shuffled with seed 7, lettered A to C, and marked for voice, craft and verdict, then ranked. The prompt names no model. Judge: `claude-sonnet-5-5`, a different family from gpt-6-luna. Reference passages: three paragraphs of the book's own text (`fixtures/books/gutenberg-1342.txt`).
- **Cost.** Every paid call is a row in `model_call` on the scratch database `eoo_cmp_20261218` (local Compose Postgres, port 54391). The script refuses to run on any other database and reads its cap from the ledger before each call.

## Planning results (first request, no repair)

| Arm | Premise | Result | Output tokens (reasoning) | Latency | Cost |
|---|---|---|---|---|---|
| terra-high | short-wry | pass, all checks | 9,022 (4,607) | 177 s | $0.0521 |
| terra-high | short-dark | pass, all checks | 9,578 (5,356) | 189 s | $0.0490 |
| terra-high | short-second-person | pass, all checks | 8,595 (4,204) | 172 s | $0.0499 |
| luna-xhigh | short-wry | no plan: cut at the 24,000 cap | 24,000 (24,000) | 179 s | $0.0121 |
| luna-xhigh | short-dark | no plan: cut at the cap | 24,000 (24,000) | 180 s | $0.0127 |
| luna-xhigh | short-second-person | no plan: cut at the cap | 24,000 (24,000) | 180 s | $0.0121 |
| luna-high | short-wry | no plan: cut at the cap | 24,000 (24,000) | 177 s | $0.0127 |
| luna-high | short-dark | no plan: cut at the cap | 24,000 (24,000) | 179 s | $0.0127 |
| luna-high | short-second-person | no plan: cut at the cap | 24,000 (24,000) | 176 s | $0.0121 |
| luna-medium (probe) | short-wry | fail: `code-checks-pass`, `hopeful-reachable`, `bittersweet-reachable`, `dark-reachable` | 13,834 (9,866) | 100 s | $0.0076 |
| luna-medium (probe) | short-dark | pass, all checks | 13,966 (9,043) | 100 s | $0.0071 |
| luna-medium (probe) | short-second-person | pass, all checks | 14,070 (9,073) | 98 s | $0.0077 |

At xhigh and high, every call ran to the production planner's output cap with all 24,000 tokens spent on reasoning and no plan written. Those calls took as long as Terra's successful ones.

## Chapter results (chapter 1, one attempt each)

Judge letters are revealed here, after judging. Per premise: short-wry A = xhigh, B = high, C = medium; short-dark A = medium, B = xhigh, C = high; short-second-person A = high, B = xhigh, C = medium. The judge returned a duplicate mark for letter C on short-dark (same values, in its own entry); its ranking lists each letter once.

| Premise | Setting | Words (range 1,300–1,700) | First text | Whole chapter | Output tokens (reasoning) | Cost | Code checks | Output check | Grade (strict) | Judge: voice / craft / verdict, rank of 3 |
|---|---|---|---|---|---|---|---|---|---|---|
| short-wry | xhigh | 1,254 (short) | 90 s | 103 s | 13,415 (11,756) | $0.0069 | pass; range warning | 0 issues | pass | 3 / 3 / work, 3 (A) |
| short-wry | high | 1,564 | 30 s | 47 s | 5,814 (3,849) | $0.0031 | pass | 0 issues | fail, lenient pass (dispute) | 3 / 3 / work, 1 (B) |
| short-wry | medium | 1,886 (long) | 23 s | 43 s | 4,890 (2,533) | $0.0027 | pass; range warning | 0 issues | pass | 3 / 3 / work, 2 (C) |
| short-dark | xhigh | 1,593 | 52 s | 67 s | 8,890 (6,881) | $0.0046 | pass; sentence-length warning | 0 issues | fail, lenient pass (dispute) | 3 / 2 / work, 3 (B) |
| short-dark | high | 1,430 | 29 s | 44 s | 5,676 (3,902) | $0.0030 | pass; sentence-length warning | 0 issues | pass | 3 / 3 / work, 1 (C) |
| short-dark | medium | 1,813 (long) | 8 s | 26 s | 3,142 (923) | $0.0018 | pass; range warning | 0 issues | fail, lenient pass (dispute) | 3 / 3 / work, 2 (A) |
| short-second-person | xhigh | 1,589 | 72 s | 88 s | 11,289 (9,263) | $0.0059 | pass | 0 issues | pass | 3 / 3 / work, 1 (B) |
| short-second-person | high | 1,542 | 42 s | 58 s | 7,333 (5,375) | $0.0039 | pass; sentence-length warning | 0 issues | fail, lenient pass (dispute) | 3 / 3 / work, 2 (A) |
| short-second-person | medium | 1,380 | 16 s | 32 s | 3,470 (1,742) | $0.0020 | pass; sentence-length warning | 0 issues | pass | 3 / 2 / work, 3 (C) |

Per setting, over the three premises:

| Setting | Words (median) | First text (median) | Whole chapter (median) | Output tokens (median, reasoning) | Cost (mean) | Grade: strict pass / dispute / fail | Judge mean rank (1 best of 3) | Voice / craft (mean) | Judge verdicts |
|---|---|---|---|---|---|---|---|---|---|
| xhigh (today) | 1,589 | 72 s | 88 s | 11,289 (9,263) | $0.0058 | 2 / 1 / 0 | 2.33 | 3.0 / 2.67 | work 3 of 3 |
| high | 1,542 | 30 s | 47 s | 5,814 (3,902) | $0.0034 | 1 / 2 / 0 | 1.33 | 3.0 / 3.0 | work 3 of 3 |
| medium | 1,813 | 16 s | 32 s | 3,470 (1,742) | $0.0021 | 2 / 1 / 0 | 2.33 | 3.0 / 2.67 | work 3 of 3 |

"Dispute" is the production cascade's outcome when strict fails and lenient passes: a person reads it. Latencies come from three concurrent calls on one key, so they include some contention.

## Ledger and cap

`npm run report:cost` on the scratch database, UTC window 17 to 20 December: 58 calls, all priced, none unpriced. Known spend **$0.463129**, against the $3.00 total and the $2.40 stop line (not reached).

| Stage | Model | Calls | Cost |
|---|---|---|---|
| story-plan | gpt-6.1-terra (today's planner) | 3 | $0.1510 |
| story-plan | gpt-6-luna (xhigh, high, medium) | 12 | $0.1570 |
| story-chapter | gpt-6-luna (xhigh, high, medium) | 18 | $0.0639 |
| story-grade | claude-haiku-5-5 | 13 | $0.0161 |
| story-review (output check) | gpt-6-luna | 9 | $0.0052 |
| prose-quality-judge | claude-sonnet-5-5 | 3 | $0.0699 |

Included above: $0.09 spent on calls that failed on the network or in processing, before any text was kept (the first probe attempt, $0.06, and the first chapter attempt, $0.03). Those produced nothing usable and were retried once.

## What a switch would save, and the wait

Using the measured figures (not the brief's ranges), for a four-chapter short romance:

| Change | Cost per story today | Cost after | Saving per story |
|---|---|---|---|
| Chapters xhigh to medium (4 × $0.0058 to 4 × $0.0021) | $0.023 | $0.008 | about $0.015 |
| Planner terra-high to luna-medium (if it passed) | $0.050 | $0.0075 | about $0.043 |
| Both | $0.073 | $0.016 | about $0.058 |

The planner switch does not hold on the golden checks yet (one of three premises failed), so only the chapter switch is supported, and only at n=3. The brief's upper chapter figure ($0.018) would make the chapter saving larger.

Wait: a chapter's first words take a median 72 s at xhigh, 30 s at high and 16 s at medium, and the whole chapter takes 88 s, 47 s and 32 s. Medium saves about 56 s on the first words and on the whole chapter. A plan takes 172 to 189 s on Terra and 98 to 100 s on luna-medium, about 77 s less, but only if the plan passes.

## Limits

- Three premises, one world, one run per cell. Nothing here shows a difference between settings; it shows whether failures appeared.
- Planning quality is the golden set's checks only. The repo has no judge of plan text for these cases (they carry no rubric), so plans were not judged for prose.
- The chapter checks ran standalone. Not run: the fixed-facts check (needs the world's stored facts), the narrow and general memory checks (need the story's ledger), the polish pass, the stock-phrase hold-back, and the retry and fallback path (one attempt each).
- One judge call per premise, and the judge gave every chapter "work". That leaves little to separate the settings.
- The planner probe at medium was added during the run, not in the brief. It has one run per premise.
- The run went over the 150-minute time cap. A network outage left calls hanging for about two hours before they timed out. A deadline was added afterwards to the chapter, grade, output-check and judge calls, but not to the planner calls, which ran without one.
- Not verified: anything live, any reader's data, and anything beyond these three premises.
- No product code changed. The new files are `scripts/cost-compare.ts` and this report. The scratch database was dropped after the report query.
