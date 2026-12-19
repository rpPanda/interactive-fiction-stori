# Bot run readiness: S3 acceptance (E9)

Read-only check for `plan/roadmap/story-held-plan.md` cards 4 and 5. No paid call, no push, no change to code or `package.json`. Branch `roadmap/bot` from `main` 7489128.

## Verdict

The harness is ready to take a cap. It is not ready to run the gate yet:

1. **Blocker: no ready world in a scratch database.** `scripts/botrun.ts:147-148` needs `--world <slug>` naming a ready world. The repo's tests insert name-only world rows (`tests/story-engine.test.ts:337`), and I found no offline seeding path. Creating one may need a paid ingest. The owner or lead must settle this first.
2. **Defect D1:** the per-story cost in the report does not reconcile with the cap. Reconcile every stage against the ledger command below before trusting it.
3. **Defect D3:** a failed story does not stop the run. The operator must stop between stages.

## Dry run (done, $0)

- Keys unset (`env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY`). Scratch database `eoo_bot_readiness` on localhost:54391, migrated (0001 to 0044, no model call). `npm run botrun -- --dry-run` ran one short stub story. `--dry-run --length medium --stories 10` ran 10 stub stories.
- `model_call` rows: 0 before, 0 after. `spend_reservation`: 0 before, 0 after. The database was dropped.
- No paid call by code: the dry-run branch is `scripts/botrun.ts:125-133`, which builds `StubEngine` (`src/botrun/stub.ts`, no provider import). It never reaches `createDb` (`:140`) or `createServiceEngine` (`:143`).

## Flags (`scripts/botrun.ts`)

| Flag | Where | Meaning |
|---|---|---|
| `--max-usd` | `:56`, `:77` | Required for a real run; positive and finite (`eval/runner/run.ts:51-56`). Enforced by `BotBudget` (`src/botrun/spend.ts:26-42`) through `admit` (`src/llm/budget.ts:77-84`): a call is admitted only if spent + reserved + its worst case stays under the cap. Once refused, every later call is refused (sticky). Covers calls in `call.ts:123`, `stream.ts:86`, `steps.ts:108`, `embed.ts:57`. |
| `--wpm` / `--reading-seconds` | `:55`, `:54`, `:82-83` | Default 238 wpm (`src/botrun/pace.ts:4`). Use the default for the gate. |
| `--poll-seconds` / `--stall-minutes` / `--settle-seconds` | `:64-66` | 2.5 s; 20 min with no progress fails a story (`bot.ts:98-99`); 600 s settle. |
| `--max-retries` | `:67` | Default 2 "Retry" presses per story (`bot.ts:89-96`). |
| `--length` | `:52`, `:78` | short, medium or novel. Medium and novel default to `--start ask` (`:85`) and `--cast leads-central` (`:88`). Only `leads-central` or a seat plans act by act (`service-engine.ts:66-68`). |
| `--stories` / `--concurrency` | `:53`, `:80-81` | 1 to 100 stories; concurrency defaults to min(stories, 3). |
| `--seed` | `:62` | Drives choices only (`bot.ts:43`, `choose.ts:17`). Each ask gets a new key (`service-engine.ts:65`), so seeds do not make stories identical. Planning has no request-hash cache: `steps.ts:162-181` replays only a stored step of the same checkpoint. |
| `--resume` | none | There is no resume. An interrupted run is not resumable; its ledger rows remain. |
| `--model-override` | `:57`, `:90-91` | Puts one model on every role, including the director. Do not use it for the gate. Without it the run uses the site's models: strong gpt-6.1-terra at high effort; prose and small gpt-6-luna at xhigh (`src/llm/providers.ts:126-128`, `src/botrun/spend.ts:55-56`). |
| `--out` | `:68`, `:158-163` | JSON is written only when the run ends (`:161`). Without it a real run writes `eval/botruns/<date>-<runId>.json`. |
| `--world` / `--start` / `--policy` | `:50`, `:58`, `:63` | |

**Database and key.** `DATABASE_URL` is the only database (`src/db/local-only.ts:241-246`). If it is unset, the default is the dev database `eoo` on 54391 (`:15`, `:231`), so always set it. The key is read from the shell: `OPENAI_API_KEY` (or `ANTHROPIC_API_KEY` with an anthropic override) at `src/botrun/spend.ts:51-54`. No `.env` file exists in the worktree or the main checkout, and no script loads one.

**Live site and budget.** Bot stories are site-paid (`keyOwner: null` at `src/botrun/service-engine.ts:51, 69`), but they run inside the botrun key scope (`scripts/botrun.ts:150`). Their rows are therefore `key_owner = 'botrun'` (`src/llm/providers.ts:117`, `src/llm/meter.ts:144`). The site's daily and monthly sums count only `key_owner is null` (`src/llm/spend.ts:72-88`), so they never see bot spend. The live cloud database is never opened: cloud hosts and `CLOUD_DATABASE_URL` are refused (`src/db/local-only.ts:182-228`). Only the provider account is shared, if the shell key is the site's key.

**Where spend is recorded.** Each call writes `model_call.cost_usd` (`src/llm/meter.ts:112-148`). The cost is the usage priced from the hand-entered table (`src/llm/prices.ts:14`), or the attempt's ceiling when usage is missing (`meter.ts:115`). The reader is `botrun:<runId>:<index>` (`src/botrun/run.ts:24`), or `botrun` for a call with no reader (`src/llm/scope.ts:28`).

**Full cost of a run (read-only; run after each stage).** Use the stage's UTC start time:

```
psql "postgres://eoo:eoo@localhost:54391/eoo_bot_s3" -Atc "select stage, count(*), round(sum(cost_usd),4) from model_call where key_owner='botrun' and created_at >= '<STAGE START, UTC>' group by stage order by 3 desc"
```

The total must equal the report's `spentUsd` (`src/botrun/report.ts:70`). If it does not, stop and report (D1).

**Refused call or failed story.**
- A refused call (cap) is sticky. No new story starts (`src/botrun/run.ts:37`). In-flight stories end `halted` at their next poll (`bot.ts:83-84`, `:176-178`). The report keeps partial audits, `halted` and the `STOPPED:` line (`report.ts:176`). The exit code is 0 (D2).
- A failed story (stall, a chapter that fails after two Retry presses, a refused choice, or any error: `bot.ts:92`, `:99`, `:172`, `:179`) ends only that story, with its error in `stories[].error` and `failures[]`. The other stories continue (`run.ts:37-44`). The exit code is 1 (`scripts/botrun.ts:164`).

## Expected cost per story and caps

- **Medium: about $1.18** = planning $0.18 (`docs/ARCHITECTURE.md:450`, a measured plan) + reading about $1.00 (`plan/s3-long.md:44`: three chapters written ahead per step at about $0.035, plus memory; an estimate, not measured). Note that `plan/s3-long.md:33` gives a plan of $0.25 to $0.45, which conflicts with ARCHITECTURE's $0.18. The ledger decides.
- **Novel: about $2.50** = planning $0.29 to $0.30 (`docs/ARCHITECTURE.md:450`) + reading about $2.20 (`plan/s3-long.md:44`).
- Cross-check: the measured luna chapter call is $0.0059 (`src/story/service.ts:82-83`), far below the $0.035 estimate. The reading figure may be high.
- **Caps:** stage 1, $5 (3 × 1.18 = $3.54). Stage 2, $10 (7 × 1.18 = $8.26). Stage 3, $4 (about $2.50). Caps total $19, against the plan's $18.47 contingency (`plan/roadmap/story-held-plan.md:38`). After stage 1, set stage 2's cap to 7 × the measured per-story cost × 1.25.
- **Time (estimate):** a medium chapter is about 1,200 words (`docs/ARCHITECTURE.md:464`), about 5 minutes at 238 wpm. A medium story is about 37 minutes of reading before waits; a novel about 60 minutes. Stage 2 is three rounds at concurrency 3.

## Commands (run only after owner approval; replace `<WORLD_SLUG>`)

```
mkdir -p eval/botruns && DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_bot_s3 env -u STORY_MONTHLY_USD npm run botrun -- --world <WORLD_SLUG> --length medium --start ask --cast leads-central --stories 3 --seed 1 --wpm 238 --max-usd 5 --out eval/botruns/2026-12-19-s3-stage1-medium3.json | tee eval/botruns/2026-12-19-s3-stage1-medium3.txt
DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_bot_s3 env -u STORY_MONTHLY_USD npm run botrun -- --world <WORLD_SLUG> --length medium --start ask --cast leads-central --stories 7 --seed 2 --wpm 238 --max-usd 10 --out eval/botruns/2026-12-19-s3-stage2-medium7.json
DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_bot_s3 env -u STORY_MONTHLY_USD npm run botrun -- --world <WORLD_SLUG> --length novel --start ask --cast leads-central --stories 1 --seed 3 --wpm 238 --max-usd 4 --out eval/botruns/2026-12-19-s3-stage3-novel1.json
```

Do not pass `--model-override`. Keys come from the owner's shell and never appear on the command line. Stop after any `failed` or `halted` story. The reports land in `eval/botruns/`, which is not gitignored: keep them out of commits unless the owner asks.

## Pass gate (ten medium and one novel)

E9 (`plan/book-engine/e-director-and-longer-books.md:61`) sets the shape: ten medium stories at a realistic reading time, no interlude waits, and cost per act and p95 run time recorded as release gates. It gives no numbers. The proposed pass, with numbers from `gates.json` where it has them:

1. **Endings:** medium, 10 of 10 `status: "ended"` (`totals.ended = 10`, `failed = 0`, `halted = 0`). Novel, 1 of 1.
2. **Reading time:** `config.pace.wpm = 238`, with no `--reading-seconds`.
3. **Interludes:** `totals.interludes.count = 0` across all runs (E9).
4. **Act breaks:** `totals.actBreakWaitMs` p95 ≤ 60 s (`gates.json` `actOpenMs`); `totals.actPlanMs` p95 ≤ 300 s (`actPlanMs`); `totals.firstParagraphMs` p95 ≤ 30 s (`firstParagraphMs`).
5. **Retries:** `totals.holds = 0` and `totals.readerRetries = 0`. Call retry rates within `gates.json` `retryRate` (default 0.15, story-chapter 0.10, story-memory 0.20).
6. **p95 run time and cost per act:** `totals.runMs` p95 and `totals.costPerActUsd` recorded. The owner sets the threshold. `gates.json` gives reference limits of $0.25 per chapter and $0.40 per act break (p95).
7. **Cost:** the ledger total for each stage is at or under its cap and equals `spentUsd`.

A failed or halted story is a stop, not a pass. Do not swap models on one run. With n = 10, p95 is the slowest story (`report.ts:6-10`). `runMs` counts only ended stories (`report.ts:89`), so failures are excluded from it.

## Defects (none changed; each needs an owner decision or a one-line fix)

- **D1 (medium): cost reconciliation.** The per-story audit sums only rows with `reader_id` = that story's bot and `key_owner = 'botrun'` (`src/botrun/service-engine.ts:119-127`, cost at `:199`). `totals.costUsd` and the per-chapter and per-act figures come from it (`report.ts:79-83`). The cap counts every call (`run.ts:47` uses `budget.spentUsd`). A call under another reader id drops out of the report but counts against the cap. Fix: total by `key_owner`, or report `spentUsd` as the total.
- **D2 (low): exit code ignores halt.** `scripts/botrun.ts:164` sets exit 1 only for `totals.failed`. Fix: `if (report.totals.failed || report.halted)`.
- **D3 (medium, process): no stop on failure.** `bot.ts:92`, `:99`, `:172` fail a story alone and `run.ts:37-44` continues. At concurrency 3, two stories are already running when the first fails.
- **D4 (medium only under a non-OpenAI override): embedding attribution.** `src/llm/providers.ts:156-162` takes the OpenAI key from the environment and sets `keyOwner` to null, so `src/story/memory/embed.ts:91` records the row as site spend. Fix: `keyOwner: scope?.owner ?? null`. The gate does not use the override.
- **D5 (low): site monthly limit from the shell.** `STORY_MONTHLY_USD` applies to bot reservations (`src/story/service.ts:67-69`, `:256-259`). A reservation that does not fit pauses the story (`:228-234`). `scripts/botrun.ts:136` sets only `STORY_DAILY_USD`. The command unsets `STORY_MONTHLY_USD`.
- **D6 (low): report written at the end.** `scripts/botrun.ts:157-161`. A kill loses the report; the ledger rows remain.
- **D7 (low): p95 run time excludes failures.** `src/botrun/report.ts:89`.
- **D8 (latent, not reached): pictures escape the cap.** `src/plates/draw.ts:217` calls `generateImage` with no admission. The bot path never reaches it: pictures run only from the work queue (`src/work/index.ts:54-56`, `:74-75`).
- **D9 (low): dry-run costs look real.** Stub costs (`src/botrun/stub.ts:91-92`) print as dollars (`report.ts:166`): `$3.800` for ten medium stories.
- **D10 (process): default database.** `DATABASE_URL` unset falls back to the dev database `eoo` (`src/db/local-only.ts:231`). Always set it to `eoo_bot_*`.

Seeds do not make stories identical (see the seed row above). No defect was found there.

## Not verified

- A ready world in a scratch database (blocker, above).
- Any real cost, time, p95, ending or interlude. No paid run was made. E9 is still untested.
- Whether any bot call carries a reader id other than the bot's (D1). The stage-1 reconciliation tests this.
- Whether the shell key is the site's provider account. The app ledger is separate from the provider bill.
- The reading and wait times above are estimates, not measurements.
