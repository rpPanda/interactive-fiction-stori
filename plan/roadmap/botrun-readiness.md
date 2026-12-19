# Bot run readiness: S3 acceptance (E9)

Read-only checks for `plan/roadmap/story-held-plan.md` cards 4 and 5. No paid call, no cloud, no push, no change to code or `package.json`. Branch `roadmap/bot` from `main` 7489128.

## Verdict

The world blocker is cleared by a $0 copy of a local database. The harness is ready to take caps once the owner approves each stage. The gate has not been run.

1. **World: `the-adventures-of-sherlock-holmes`.** A copy of the dev database (`eoo`) found it ready. `worldBySlug` returns it, and its offered genres include `mystery`.
2. **Dry run against the copy:** `model_call` 3,092 rows before and 3,092 after (delta 0). Scratch copy dropped.
3. **D2, D3, D6:** none makes the run overspend. D3 and D6 are real process risks for a 10-story run and need a small fix before stage 2. D2 matters only if stages are chained with `&&`. See "Verdicts".

## Ready worlds per local database (read-only)

A world is ready when its latest rating exists, its latest `world.ready` is not followed by `world.unready`, and it is not archived (`src/world/ready.ts:17-68`). `worldBySlug` finds the first ready world whose slug matches, with no visibility or takedown filter (`src/story/titles.ts:149-157`, `:521-524`).

| Database | Last migration | Ready worlds | Notes |
|---|---|---|---|
| `eoo` (dev, source of the copy) | 0038 | Sherlock, Pride and Prejudice, Styles | All public, rated, not taken down |
| `eoo_long` | 0018 | same three | |
| `eoo_s3` | 0017 | same three | |
| `eoo_narrow2`, `eoo_narrow3` | 0040 | same three | |
| `eoo_w2` | 0011 | same three marks | No `visibility` column; `readyWorlds` needs migrations first |
| `eoo_narrow` | not checked | none | Sherlock exists but has no rating and no ready mark |
| `eoo_story_dev` | 0010 | none | No ready marks |
| `eoo_fixes` | 0007 | none | No ready marks |

Slugs are the same in every database: `the-adventures-of-sherlock-holmes`, `pride-and-prejudice`, `the-mysterious-affair-at-styles`.

## Choice

**The Adventures of Sherlock Holmes** (`5350d4ee-c3fe-4d0b-bc58-1a95eecbb789`; Arthur Conan Doyle; rated teens). Counts from `eoo`:

- 12 stories at the book's top level (chapters for the gate), plus 3 sub-divisions.
- 120 characters, all with a sheet (description), plus 209 places, 35 factions and 26 items.
- 187 relationship records with standings (tensions), 190 events, 138 knowledge rows, 207 facts, 14 rules.
- Genres offered: `mystery` and `romance` (verified on the copy). `DEFAULT_GENRE` is `mystery` (`src/story/terms.ts:39`), and an ask for an unoffered genre is refused (`src/story/ask.ts:89`).

Why not the others: **The Mysterious Affair at Styles** (`the-mysterious-affair-at-styles`) is a good backup: 13 chapters, 52 characters, 114 relationships. Its genres were not checked. **Pride and Prejudice** is romance (61 divisions, 67 characters), so it is not the S3 mystery gate.

## Seeding (the $0 copy)

The copy is taken from `eoo`, so no session may be attached to `eoo` while it runs. Check first: `select count(*) from pg_stat_activity where datname='eoo'` must be 0. The copy took about one minute and 141 MB here. If `CREATE DATABASE ... TEMPLATE` fails for that reason, use a `pg_dump | psql` into a fresh database; that fallback is not tested.

```
psql "postgres://eoo:eoo@localhost:54391/postgres" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS eoo_bot_s3" -c "CREATE DATABASE eoo_bot_s3 TEMPLATE eoo"
env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY DATABASE_URL="postgres://eoo:eoo@localhost:54391/eoo_bot_s3" npm run db:migrate
psql "postgres://eoo:eoo@localhost:54391/eoo_bot_s3" -c "delete from auth_session; delete from auth_account;"
```

The last line is optional scrubbing of the copy's login rows. A bot run does not use them.

Migrations 0039 to 0044 applied to the copy and are SQL only: `db/migrations/`. Migration 0040 matches the word "embedding" in a table name (`work_embedding_consent`), not a call.

**Proof run (zero model calls):**

- `worldBySlug('the-adventures-of-sherlock-holmes')` on the copy: found, visibility public.
- Genres: `mystery, romance`.
- `npm run botrun -- --dry-run --world the-adventures-of-sherlock-holmes --length medium --stories 3`: 3 ended (stub), no file written.
- `model_call` 3,092 before and 3,092 after (delta 0). The dry run never opens the database (`scripts/botrun.ts:125-133`), so the `worldBySlug` check ran as a separate read-only script.
- The copy was dropped afterwards.

## Privacy and mail (copy of `eoo`)

Counts only; no values were printed:

- `auth_user`: 1 account, with an email. `auth_session`: 2. `auth_account`: 1 (credential). `reader_key`: 0. `reader_store`: 1.
- `story`: 25 stories. `model_call`: 3,092 prior rows, with prompts and outputs of earlier work.
- Pending ready notices (`story_plan_pool.ready_notice`): 0. Stored notice addresses: 0.

What a bot run does with these:

- **Keys:** a bot story has no owner key, so `payerFor` reads no key (`src/keys/run.ts:35`). Nothing reads `reader_key`.
- **Mail:** a bot ask does not request email. `askForAnother` defaults `emailWhenReady` to false (`src/story/service.ts:496-499`), and the bot passes no fifth argument (`src/botrun/service-engine.ts:69`).
- The notice sender claims only the ask key it is given, after `planAsked` (`src/story/ready-notice.ts:36`; its only caller is `src/story/service.ts:536`). A bot never plans another reader's ask.
- **Transport:** `emailTransport()` returns null unless `MAIL_FROM` is set. In development it is a stub that makes no network call. Outside development it needs a Cloudflare binding, which a local Node process lacks (`src/auth/mail.ts:12-16`). No local botrun process sends mail.

## Commands (run only after owner approval)

Run the seeding block above first. Then:

```
mkdir -p eval/botruns && DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_bot_s3 env -u STORY_MONTHLY_USD npm run botrun -- --world the-adventures-of-sherlock-holmes --length medium --start ask --cast leads-central --stories 3 --seed 1 --wpm 238 --max-usd 5 --out eval/botruns/2026-12-19-s3-stage1-medium3.json | tee eval/botruns/2026-12-19-s3-stage1-medium3.txt
DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_bot_s3 env -u STORY_MONTHLY_USD npm run botrun -- --world the-adventures-of-sherlock-holmes --length medium --start ask --cast leads-central --stories 7 --seed 2 --wpm 238 --max-usd 10 --out eval/botruns/2026-12-19-s3-stage2-medium7.json
DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_bot_s3 env -u STORY_MONTHLY_USD npm run botrun -- --world the-adventures-of-sherlock-holmes --length novel --start ask --cast leads-central --stories 1 --seed 3 --wpm 238 --max-usd 4 --out eval/botruns/2026-12-19-s3-stage3-novel1.json
```

Do not pass `--model-override`. Keys come from the owner's shell and never appear on the command line. Stage 2 should not start until stage 1 is reconciled. The reports land in `eval/botruns/`, which is not gitignored: keep them out of commits unless the owner asks.

Before a stage, confirm the world is found: `worldBySlug` is called at `scripts/botrun.ts:147-148`. A missing slug fails the run immediately, before any call.

## Verdicts on D2, D3 and D6

- **D2 (exit 0 on a cap halt, `scripts/botrun.ts:164`).** Real only if stages are chained (`&&` or a script). A capped stage then exits 0 and the next stage starts with its own cap. The money stays bounded. Acceptable for hand-run stages if the operator reads the `STOPPED:` line. **Fix (one line, not made):** `if (report.totals.failed || report.halted) process.exitCode = 1;`
- **D3 (a failed story does not stop the run, `src/botrun/run.ts:37-44`; `src/botrun/bot.ts:92`, `:99`, `:172`).** For a 10-story run under a cap, this cannot overspend, but it breaks the gate's stop rule: at concurrency 3, two more stories run after the first failure, and their evidence mixes into the gate. **Real for the process rule; acceptable for money.** Recommend the fix before stage 2. **Fix (one line in `src/botrun/run.ts:31`, not made):** `halted: () => input.budget?.stopped ?? (done.some((s) => s.status === "failed") ? { reason: "stopped", message: "a story failed: the run stops for review" } : null)`, with `const done` moved above `deps`.
- **D6 (report written only at the end, `scripts/botrun.ts:157-161`).** The longest exposure. Stage 2 is about two to three hours. A killed process or a sleeping laptop loses the table, the gate evidence and the JSON. The ledger keeps the cost, but a rerun pays again. **Real for a 10-story run; acceptable only if the machine stays awake (`caffeinate`) and nothing kills the process.** **Fix (two lines, not made):** in `scripts/botrun.ts`, compute `out` before the run and append each finished story with `appendFileSync(\`${out}l\`, JSON.stringify(s) + "\n")` inside `onStory` (`:121-122`).

## Gate (ten medium and one novel)

E9 (`plan/book-engine/e-director-and-longer-books.md:61`) sets the shape but not the numbers. Proposed pass:

1. Medium: 10 of 10 `status: "ended"`, with no failed or halted story. Novel: 1 of 1.
2. `config.pace.wpm = 238`, with no `--reading-seconds`.
3. `totals.interludes.count = 0` across all runs (E9's "no interlude waits").
4. Act break: `totals.actBreakWaitMs` p95 ≤ 60 s; `totals.actPlanMs` p95 ≤ 300 s; `totals.firstParagraphMs` p95 ≤ 30 s (`gates.json`, `actOpenMs`, `actPlanMs`, `firstParagraphMs`).
5. `totals.holds = 0` and `totals.readerRetries = 0`. Call retry rates within `gates.json` `retryRate`.
6. `totals.runMs` p95 and `totals.costPerActUsd` recorded. The owner sets the limits; E9 gives none. Reference: $0.25 per chapter and $0.40 per act break at p95 (`gates.json`).
7. The ledger total per stage is within its cap and equals `spentUsd`.

With n = 10, p95 is the slowest story (`src/botrun/report.ts:6-10`). `runMs` counts only ended stories (`report.ts:89`), so failures are missing from it.

## Expected cost and caps

- **Medium: about $1.18** = planning $0.18 (`docs/ARCHITECTURE.md:450`, measured) + reading about $1.00 (`plan/s3-long.md:44`, unmeasured). `plan/s3-long.md:33` gives $0.25 to $0.45 for a plan, which conflicts with ARCHITECTURE's $0.18.
- **Novel: about $2.50** = planning $0.29 to $0.30 (ARCHITECTURE) + reading about $2.20 (`plan/s3-long.md:44`).
- A measured luna chapter call is $0.0059 (`src/story/service.ts:82-83`), far below the $0.035 estimate. The ledger decides.
- **Caps:** stage 1, $5; stage 2, $10; stage 3, $4. Total $19, against the plan's $18.47 contingency (`plan/roadmap/story-held-plan.md:38`). After stage 1, set stage 2's cap to 7 × the measured per-story cost × 1.25.
- **Time:** a medium chapter is about 1,200 words (`docs/ARCHITECTURE.md:464`), about 5 minutes at 238 wpm. A medium story is about 37 minutes of reading before waits, a novel about 60.

**Full cost (read-only, after each stage):**

```
psql "postgres://eoo:eoo@localhost:54391/eoo_bot_s3" -Atc "select stage, count(*), round(sum(cost_usd),4) from model_call where key_owner='botrun' and created_at >= '<STAGE START, UTC>' group by stage order by 3 desc"
```

The total must equal the report's `spentUsd`. If not, stop and report (D1).

## Defects

- **D1 (medium): cost reconciliation.** The per-story audit sums only rows with the bot's reader id and `key_owner = 'botrun'` (`src/botrun/service-engine.ts:119-127`, cost at `:199`). Report totals come from it (`report.ts:79-83`). The cap counts every call (`run.ts:47`). Reconcile every stage with the ledger command. Card botfix only labels the report's cost line "reader calls only"; the accounting is unchanged.
- **D2 (fixed in card botfix):** a run the cap halted exits 2; a run with a failed story exits 1 (`scripts/botrun.ts`, the exit code lines at the end).
- **D3 (fixed in card botfix):** no new story begins once one has failed. The stories in flight finish, and the report says "stopped after a failed story" (`src/botrun/run.ts`).
- **D6 (fixed in card botfix):** each finished story is appended to `<out>.stories.jsonl` (the report's name with that suffix) as it finishes, and the final output names the file (`scripts/botrun.ts`).
- **D4 (medium only under a non-OpenAI override):** embeddings take the OpenAI key from the environment and are recorded with a null owner (`src/llm/providers.ts:156-162`; `src/story/memory/embed.ts:91`). The gate does not use the override.
- **D5 (low):** `STORY_MONTHLY_USD` from the shell can pause bot writing (`src/story/service.ts:67-69`, `:228-234`, `:256-259`). The commands unset it.
- **D8 (latent):** image draws (`src/plates/draw.ts:217`) bypass the run cap. The bot path never reaches them (`src/work/index.ts:54-56`, `:74-75`).
- **D9 (low):** dry-run stub costs print as dollars (`src/botrun/stub.ts:91-92`).
- **D10 (process):** an unset `DATABASE_URL` falls back to the dev database `eoo` (`src/db/local-only.ts:231`). Always set it to `eoo_bot_*`.

## Not verified

- Any real cost, time, p95, ending or interlude. No paid run was made.
- Whether every bot call carries the bot's reader id (D1). Stage 1's reconciliation tests this.
- Whether the shell's provider key belongs to the site's account. The app ledger is separate from the provider bill.
- Stage time: reading time is an estimate.
- The `pg_dump` fallback for seeding, and Styles' genres.
