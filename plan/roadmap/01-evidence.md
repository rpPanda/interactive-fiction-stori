# 01 · What makes a reader finish?

[Board and execution rules](README.md) · The initial unit is a signed-in reader's own live edition. The anonymous sample funnel is studied in observed sessions, not joined to an account with tracking cookies. No analytics vendor or admin dashboard in this wave.

## M1

**Luna · Store a small number of private observations.** Own one migration, generated types, `src/story/` measurement helper, a route handler `app/api/reading-milestone/route.ts` for the browser's own observations (a Server Action would queue ahead of the reader's next choice, because the client runs them one at a time), corresponding tests. `started` and `chosen` are recorded only by the server, never sent from a browser. Read `src/auth/access.ts`, `src/story/store.ts`, `src/story/terms.ts`, `tests/auth-reader.test.ts`, `tests/test-db.ts`. Confirm how the live begin path sets `story.reader_id`. If an authenticated live story lacks an owner, stop and report that gap; don't infer ownership from possession of a UUID.

1. Add `reading_milestone` keyed by `(story_id, kind, chapter)` with a cascading story FK, database UTC instant, optional integer `elapsed_ms` and optional constrained `answer`. Derive reader from the owned story, not a submitted field. No arbitrary payload. Do not copy account information, prose, prompt data, names, URLs, action keys or provider secrets. Use the existing pinned length when reporting, not a count inferred from today's defaults.
2. Implement the following allowlist in schema and action validation. Chapter 0 means edition-wide. Reject unknown keys, invalid combinations, non-integer or negative values, chapter numbers outside that edition and durations over 600,000 ms. Missing timings stay null. Server assigns time. First insert wins, except a feedback correction replaces only the answer.

| Kind | Chapter | Meaning | Extra |
|---|---|---|---|
| `started` | 0 | Live begin returned this edition to its owner | none |
| `page_seen` | actual destination, from 1 | First prose displayed for that chapter | optional elapsed ms |
| `chosen` | chapter left | Choice accepted, not just clicked | none |
| `finished` | 0 | Reader reached the end screen | none |
| `feedback` | 0 | Voluntary response after ending | `yes`, `maybe`, `no` |

3. Derive identity via `authorizeStoryOwner`. Validate against read-only story state: choice exists for the chapter, page is reachable on the chosen path, ending exists for finish/feedback. Never call `readLiveStory` from telemetry; it can schedule work. Handle delayed/out-of-order events independently. Return identical refusal for inaccessible/missing. Keep measurement outside story transactions, never use it to grant access, bill or award anything.
4. Add a bounded retention operation: `npm run prune:milestones` removes only observations older than 90 days. M1 owns the deletion helper; M3 wires it as its own cloud-capable tool, separate from the read-only report, so the production database can be pruned. Operator runs weekly; document the collection purpose, duration and deletion route for beta participants before enabling collection. If the operator cannot support this, keep the trial local.

**Done:** isolated DB tests insert concurrent duplicates, disallow forged owner and unchosen chapters, correct feedback without duplication, cascade on story deletion, preserve recent rows on prune. Show old stories can still load without any milestones. Run `auth-reader`, `story` and new measurement suite.

## M2

**Luna · Observe real reading, not generation.** Own `app/t/[slug]/read/{actions.ts,Reader.tsx}` and adjacent tests. Use M1 exactly. Inspect `beginLiveStory`, `chooseLive`, `chooseLiveStory`, paragraph rendering, earlier-copy handling and `BoundEdition`.

1. On a successful live begin record `started`; on successful choice commit record `chosen` for the source chapter. Use the existing response's story identity. Suppress duplicate events on idempotent replay. Exclude sample, editor, scripted, library progress polls, rereads and archived copies. Do not count reopening a book as a new start.
2. For a fresh begin or choice keep a monotonic start time in memory scoped to story and destination. Record `page_seen` when first readable prose is actually shown, not when a blank, heading or buffered scene arrives. Clear pending timing on navigation, tab backgrounding, retry or failure. A resumed page can count as seen without a timing. Do not measure deliberate Continue pauses as generation latency; label this metric **reader wait to visible prose**.
3. Record `finished` when the live reader reaches the closing screen after the final passage. A completed writer job, final decision or background pre-render is insufficient. No events during render. Keep failures best effort, with no reader-blocking round trip, no retries on every poll and no console output containing IDs. Verify with the Worker lifecycle; do not assume an unawaited server promise survives.
4. Show the reviewer one anonymised sequence: start → first page → choice → next page → … → finish. Repeat with reload, double click, rejected choice, hidden tab, failed measurement write and a second device. Confirm no extra model calls.

**Done:** observable milestone counts match the sequence; rejected choices contribute zero; a broken measurement sink cannot prevent reading. Test `story`, `reading-part-end`, `library-sync` and the new integration cases. Report known missing-event bias.

## M3

**Haiku · Give the PM a weekly report.** Own a local TypeScript script, calculation tests and `package.json` script `report:reading`. Follow existing script argument and DB cleanup patterns. No public route. Read-only (one read-only transaction) and able to run against the cloud database by `DATABASE_URL`, like `spike:report`; UTC, explicit `--from`, `--to` (exclusive), `--as-of`; reject invalid ranges. Pruning is not part of the report: it is `prune:milestones`. Exclude events after as-of. Never print identifiers or individual answers.

1. Within retained history find each reader's earliest observed `started` across lengths, then filter by cohort interval and pinned short length. Call these **first observed**, never lifetime new. Exclude owner/test sessions by running the pilot on an agreed clean cohort or time window; do not hard-code their identities. Print coverage start, excluded counts and orphan milestones. Do not report a complete cohort if requested history has expired.
2. For starters with seven days of observation, show first page, first accepted choice and first-book ending within 168 hours of start, each over starters. Show missing stages; don't invent them. Use inclusive end boundaries. For finishers with seven days since ending, show a different story ID started strictly after finish and within 168 hours, any length, including a new edition of the same title. No credit for an existing book resumed.
3. For the north star use only starters at least 336 hours old and require both windows in order. Count each reader once. Output `n/N`, percentage, pending count and `—` for a zero denominator. Include feedback breakdown and response rate, and median/p95 wait with sample counts separately for opening and subsequent pages. Use nearest-rank percentiles, omit null timings and show missing count.
4. Fixture: A finishes day 2, new edition day 8; B finishes day 3, rereads the same edition; C never finishes; D finishes day 9; E began yesterday. A–D are 15 days old. Expect **2/4 finished, 1/2 returned, 1/4 north star, 1 pending starter**. Add boundary and cross-cohort second-start cases. An earlier medium start disqualifies a later short from the first-observed cohort.

**Done:** run `npm run report:reading -- --from 2026-12-01 --to 2026-12-17 --as-of 2026-12-17` on local fixtures and reconcile. Test empty DB, duplicate events, expiry and malformed arguments. Supply the command with actual pilot dates in the handoff.

## Q1

**Haiku prepares evidence; PM judges the writing.** Own a dated note alongside `docs/stories-to-vet/short-quality-assessment-2026-12-11.md`. Read that assessment first, then inspect `scripts/play.ts`, `scripts/export-story.ts`, `src/story/headless.ts`, `eval/` and available artefacts. No prompt edits.

1. Inventory complete **current-setting** short routes by revision, pack, model/effort, prompt version, plan and selected path. Mark unknowns and legacy runs. Verify command flags from source before proposing a run; do not run a paid command to discover its options.
2. Ask the owner to select two approved plans per available pilot world, including different tones where available. For each, follow two paths differing at the first meaningful choice, holding settings and starting plan fixed. Prefer existing outputs. If insufficient, hand back a costed, capped run list and stop until approved. No private manuscripts or full reader stories in git.
3. For each route record pass/fail/unknown plus chapter evidence: opening stakes comprehensible; choices reference known people; changed action has an observable consequence; names, amounts and viewpoint stay coherent; no leak or rating breach; ending resolves the central question once. Ask a blind human reader “What did your choice change?” and “Where would you have stopped?” Record dissent.
4. Report failures by recurrence, not favourite phrasing. A safety leak, broken path or missing ending blocks that title. For repeated craft failures open one narrow follow-up: failing pair, suspected stage, one proposed change, matched rerun and unchanged routes to protect. Require human comparison before promotion. No model swap from a historical benchmark.

**Done:** reviewer can reproduce the route matrix, distinguish unavailable evidence and name which titles may enter B1. If none qualify, B1 is blocked.

## C1

**Luna · Find the real cost envelope.** Own a read-only `report:cost` script and tests (it runs in one read-only transaction and, like `spike:report`, can read the production ledger through `DATABASE_URL`). Trace `src/llm/call.ts`, `src/llm/prices.ts`, `src/story/{service,play,pool}.ts`, `model_call`, `story_chapter`, `story_act_plan`, and the existing script reports.

1. Map stage/unit/run identifiers to a story and chapter branch from actual call sites. Document one example per category using fixtures. Never infer ownership from timestamps alone or select raw requests/outputs. If attribution is impossible show `unknown`, then propose a minimal forward-only attribution change separately.
2. Reconcile a fixed UTC window to the sum of non-null ledger costs, counting each call ID once. Separate site and reader key spend, retries, unknown prices, shared shelf preparation, planning, current/chosen prose, confirmed unused branches, still undecided branches, other work and unattributed calls. Retries are a breakdown, not an extra charge. Never sum reservations or act summaries into billed calls.
3. Report per-length observed starts, completions, spend per start, spend per completion **including abandoned starts**, and unallocated overhead separately. Use M1 for reader endings when available; label engine-only runs distinctly. Keep cohort costs separate from calendar-window reconciliation. Do not call a branch wasted before the choice is settled. Show sample sizes and incomplete windows.
4. Fixtures: $0.10 chosen + $0.06 unused + $0.04 pending + $0.02 shared + one unpriced call → $0.22 known, one unknown, $0.06 confirmed unused. Include replay/cache, two payers, and no finishers. Print aggregate output only.

**Done:** zero unexplained reconciliation difference to ledger precision, unknowns visible, local fixture reproducible. No live price or capacity claim without operator confirmation.

## C2

**Luna · Compare current policy with on-demand short continuations.** Experimental branch only. Start only if C1 shows material avoidable cost and PM supplies a spend ceiling, maximum acceptable p95 regression and minimum savings **before** the comparison.

1. Trace `keepWriting`, `needsWriting`, `writeOn`, `admitAhead`, `writeAhead`, `planDueAct` and every caller including scripted runs. Reproduce normal, denied and already-written continuations first. Record baseline M2 waits and C1 cost for the Q1 route matrix.
2. Candidate: for live, site-funded short stories only, schedule the current chapter, prepare all choices and remember the chapter, but do not schedule prose for unchosen continuations. Use the same eligibility decision for production and outstanding-work checks. Preserve pool openings, BYOK, scripted runs, long acts, existing completed branches, lease recovery, output checks and spend reservations. No new predictor, plan mutation or choice reordering.
3. Verify selecting a cold branch schedules exactly one eligible writer; second tab and repeated polls cannot start duplicates. `needsWriting` must go idle when only intentionally skipped branches remain. Explicitly test due memory, world work, failed current chapter, retry and paused budget. Run `story-scenes-admit`, `story-budget-pause`, `story-acts-flow`, `byok-story`, `story-memory`, `story`.
4. Compare matched plans, choices, pacing, cache state and provider settings. Report waits, spend, refusals, missing timings and quality by arm. Do not claim retention improvement from scripted readers. If savings miss the target, p95 exceeds tolerance, or any quality/correctness check fails, keep baseline. If approved, integrate the winning policy only; revert it to restore the prior scheduling behaviour.
