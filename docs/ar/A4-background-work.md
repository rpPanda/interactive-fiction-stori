# AR-A4 — background-work handoff

Base `3a1ceebfb6caa3e49f946f38182138c6b5513e83`. Checked on worktree HEAD `f698bf2`, which descends from the base; `git diff 3a1ceeb HEAD` is empty for every cited path. Code facts are cited. Gates, ownership and bounds are recommendations for the lead.

## Contract

- `runWork(work): Promise<void>`. Resolve gives route `204`; a rethrow gives `500` (`app/internal/work/route.ts:12-13`). The queue retries once (`wrangler.jsonc:37`); there is no dead-letter binding, so a message that fails twice is lost (platform behaviour, not run here).
- No result enum, retry clock, continuation type, spike migration or shared ledger. Durable domain rows record pause, failure and resumable intent.
- `paid()` logs and swallows every error (`src/story/service.ts:321-322`). So for `write`, `begun` and `ask` the runner cannot see a failure. Classify from exported predicates after the run, not from resolution.
- `later()` calls `after()` on both branches; `enqueue()` calls it when there is no queue binding (`src/work/index.ts:91-118`). Installed `next/server` `after()` throws outside a request (`node_modules/next/dist/server/after/after.js:18`), and `cloudflareEnv()` is null outside one (`src/cloudflare/env.ts:44-50`). Recovery therefore calls `env.WORK.send()` directly. `later()` sends are fire-and-forget (`src/work/index.ts:99-104`), so a committed intent can lose its send; recovery reads durable state instead.

## Per-kind table

Gates run in the recovery predicate before anything is enqueued. A cron run has no request, so it cannot call `currentViewer()`. `mayGoOn` calls it and reads cookies (`src/publishing/gates.ts:28-30`; `src/identity/reader.ts:30-31,56-59`). Recovery uses the viewer-free half, `worldOpenToOthers` (`src/publishing/visibility.ts:74`). Owner-only and private worlds therefore wait for a visit (decision D1).

| Kind | Recovery eligibility, checked before enqueue | Success | Refused / paused | Transient | Terminal |
|---|---|---|---|---|---|
| `write` | `storyWorldGate` non-null and `worldOpenToOthers` (the reader path's `closed()`, `app/t/[slug]/read/actions.ts:188-191`, checked at :98); `read(storyId)` (`service.ts:822`) then `pausedBy` null (budget; reader path :105); `needsWriting` (`service.ts:741`) true; recency guard and per-tick LIMIT. `writeOn` checks none of this (`service.ts:368-400`). | 204 | 204, not enqueued, row unchanged | 204. The next tick retries while the checks hold. `writeOn` returns normally, so a 500 needs a lead change (D5). | 204 once a chapter `error` is set (`src/story/telling/write.ts:509-517`). `needsWriting` leaves a failed chapter to its bounded retry (comment, `service.ts:752-754`). |
| `begun` | Reconciled as `write`. Its refill half is best-effort and not reconciled. | 204 | 204 | As `write` | 204 |
| `refill` (best-effort) | None. | 204 | 204 (`fillShelf` reserve refusal, `service.ts:490-491`) | 204 for throws inside `fillShelf` (`paid`, `:486`); 500 for throws in `retireStaleTitles` or `writeAhead` (`:478,481`), one queue retry | 204 |
| `plates` (best-effort) | None. `stoppedBy` is not an error: `limit` at `plates/draw.ts:410-411`, `cap` at :420-422. Today `work/index.ts:44-45` throws on any `stoppedBy`. | 204 | 204 for `limit`, `cap`, `changed` | 500 for `failed` pictures or a thrown key/provider error (`draw.ts:399`) | 204 for `unmatched` and `noLook` |
| `ask` | A7.1 `askRecoveryEligible` in `ask.ts`: `askedWorldGate` (`gates.ts:17`) and `worldOpenToOthers`; `waitingRequest` (`ask.ts:226`) non-null, or `ready_notice = 'pending'`; budget probe (D2); `ask_attempts` under its bound; claim (below). | 204 | 204. A budget hold leaves the request `planning`. Unlike the in-run refusal (`service.ts:561-564`), recovery never fails it. | 500 while the request is still unplanned and attempts remain | 204 after `ask_failed_at` is set (with `failRequest`, `ask.ts:236`, for planning). Email `failed` is never resent. |
| `author` | Lead-assigned `authorRecoveryEligible` (`author-story.ts`): `stalledCandidates` (`:144`) per world; `candidateProblem` null (`:157`); site keys, `readerFlags` (`identity/reader.ts:43-50`, as `service.ts:611`); budget probe (D2); `attempts < AUTHOR_ATTEMPTS` (`:30`); `claimCandidate` (`:119`). | 204 | 204. Enqueue is skipped, so the candidate stays `planning`/`writing`. | 204 today: `advanceAuthorStory` fails the candidate on any non-planner error (`service.ts:599-603`). 500 needs D3. | 204 after `failCandidate` (`author-story.ts:196`) or `missedTry` at the bound (`:181-193`) |
| `build` | A6 `buildIsIdle` on the DB clock (today `new Date()`, `src/builder/job/index.ts:103`) and new `buildIsRunnable` (budget and access). `paused` and `stopped` excluded. | 204 (`done`) | 204 (`paused`, `runner.ts:116-119`) | 500 while recoverable: count in `build_job.report`, status `queued`, lease cleared, rethrow | 204 after `failed` at the bound, `done`, or `stopped` |
| `frontispiece` (best-effort) | None. | 204 | 204 (no-op cases) | 204, caught and logged (`service.ts:674`) | 204 |
| `headpieces` (best-effort) | None. | 204 | 204 | 204, caught and logged (`service.ts:685`) | 204 |
| `spike.wallclock` | Diagnostic only; no recovery. | 204 | n/a | 500 if thrown (`work/index.ts:60`) | n/a |

**Changed by A5.1:** an `author` run that throws now releases its claim and rethrows (500) while tries are left, so the Transient cell above is out of date.

## Reconciliation rules

- **Enumerate and cap.** A7's tick finds candidates from durable state, then applies the predicates above: stories with a recent `story_operation.created_at` (`src/db/types.ts:480`), worlds with stalled author candidates, asks with `waitingRequest` or a pending notice, and `buildIsIdle` jobs. It sends at most a fixed LIMIT per tick. Retry counters do not count first claims.
- **Ask: claim, count, bound.** `runAskWork(askKey)` (A7.1, exported from `ask.ts`, called by `plan()` in `work/index.ts`; `ASK_ATTEMPTS = 2`, mirroring `AUTHOR_ATTEMPTS`, A7.1 to confirm):
  1. Take `withAdvisoryLock(db, 'ask-work:' + askKey, { wait: false })` (`src/db/lock.ts:17-22`). If another holds it, return (204).
  2. If `waitingRequest` is non-null, increment `ask_attempts` under the lock before `planAsked`.
  3. Run `planAsked`, then re-read `waitingRequest` and `ask_failed_at`. Still unplanned with attempts left: throw (500). Attempts exhausted: set `ask_failed_at` and call `failRequest` for planning.

  Existing state cannot hold the first-chapter count. `planAsked` overwrites `plan` with the StoryPlan (`src/story/pool.ts:318`), and a throw before `writeChapter` (`prepare`, `src/story/shelf.ts:138-141`) leaves no chapter `error`. So migration 0048 is required (D4). The first-chapter cover draw (`drawAskedCover`, `service.ts:657-664`) is best-effort and never sets status.
- **Ready email.** `sendTextEmail` returns false on a thrown or timed-out send (`src/auth/mail.ts:115-116`), so a thrown send becomes `failed` (`src/story/ready-notice.ts:127-134`). `attempting` stays only after a crash between claim and status write, or when the final status write fails (`:134-136`). Never resend `attempting`. Never requeue `failed`.
- **Author.** Planning tries are durable in `author_story.attempts` (`startTry`, `author-story.ts:164-175`). The in-process loop runs at most `AUTHOR_ATTEMPTS = 2` (`work/index.ts:66-70`; `service.ts:630`). Recovery enqueues a planning candidate only while `attempts < 2`; otherwise it fails it through `claimCandidate` and `failCandidate`.
- **Build.** An unexpected error sets `failed` at once today (`runner.ts:194-205`). A6 persists a consecutive count in `build_job.report`, sets `queued` with the lease cleared, and rethrows. It sets `failed` at the bound (3, A6 to confirm). A normal return resets the count.
- **Best-effort kinds** (`refill`, `plates`, `frontispiece`, `headpieces`) have no reconciliation and no dead-letter reference.

## Scheduled dispatch (A7)

`scheduled(_controller, env)` ignores `controller.cron` (`cloudflare/worker.ts:114-115`), so any second cron would also run privacy retention. Branch on `controller.cron`. The weekly cron `0 7 * * mon` (`wrangler.jsonc:40`) runs retention unchanged. The recovery cron (cadence proposed by A7) runs reconciliation. Add the trigger to `wrangler.jsonc`. An unknown cron does nothing. `pointAtHyperdrive(env)` stays first.

## Takeover bound

Recovery is not exactly-once.

- **Build:** a lease takeover can overlap one in-flight provider call of the old runner. Writes are fenced by `report.leaseToken` (`runner.ts:90-96`).
- **Author:** `LEASE` is 15 minutes (`author-story.ts:106`), so recovery waits up to 15 minutes after a lost run. A live run that outlives its claim can overlap one provider call. `holdsClaim` fences writes (`:133-136`).
- **Ask:** a crash releases the advisory lock. An unfinished paid call can run once more, bounded by `ask_attempts`.
- **Write:** duplicate sends are safe. The chapter lease (`lease_until`, `write.ts`) and the in-process `running()` map stop a second writer.

## Owners and acceptance

- **A5** — owns `src/work/index.ts`, `tests/work-route.test.ts`. Touch `app/internal/work/route.ts` only if a test requires it; it already maps resolve to 204 and throw to 500.
  - Remove the `.catch` at `work/index.ts:58` so build transients rethrow.
  - Stop throwing on `stoppedBy` at `:44`.
  - Route `case "ask"` through `runAskWork`.
  - Accept: lost send, duplicate delivery and budget hold each end in one table outcome.
- **A6** — owns `src/builder/job/runner.ts`, `stages.ts`, `types.ts`, `index.ts`, `tests/build-job.test.ts`.
  - `buildIsIdle` on `clock_timestamp()`; add `buildIsRunnable`; add the consecutive-error count with rethrow and a bounded `failed`.
  - Accept: first unexpected error leaves the job `queued` with count 1 and rethrows; the third sets `failed`; a normal return resets the count; lease fencing and stop/resume behaviour unchanged.
- **A7** — owns `cloudflare/worker.ts`, `wrangler.jsonc`, `tests/worker-retention.test.ts`, `tests/queue-resume.test.ts`, lead-assigned `src/work/reconcile.ts`, `docs/DEPLOY.md`.
  - Accept: both cron branches; retention never runs on the recovery cron; sends use `env.WORK.send`; reconciliation runs with no request context (no cookies, no `after`); a missed send is recovered; a duplicate cron is harmless; retry exhaustion leaves a terminal row.
  - Write operator steps: inspect work identity and reason, verify state before manual retry or redrive.
  - No DLQ config until provisioned.
- **A7.1** — owns `src/story/ask.ts`, `tests/story-ask.test.ts`. Migration 0048 and `src/db/types.ts` are lead-owned, so A7.1 reports the exact SQL.
  - Accept: `runAskWork` takes the claim with `wait: false`; `ask_attempts` increments before paid work; `ask_failed_at` is terminal; an `attempting` or `failed` email is never requeued; planning and first-chapter throws are each counted.
  - Risk: the claim holds one pooled connection for the paid call, as `drawOne` does (`src/plates/draw.ts:360`).

## Lead decisions

- **D1.** Owner-only and private worlds are not recovered without a browser. Accept, or request owner-scoped recovery.
- **D2.** Export a payer-level budget probe for ask, author and build recovery. `budgetBlock` (`service.ts:269`) is private today.
- **D3.** Author transient errors fail the candidate (`service.ts:599-603`). Rethrowing needs a bounded count. Until then, author transient is terminal (204).
- **D4.** Migration 0048 adds `ask_attempts integer not null default 0` and `ask_failed_at timestamptz` to `story_plan_pool`. The lead updates `src/db/types.ts`. No retry timestamp: attempts plus cron cadence give the backoff.
- **D5.** Write and author-writing recovery have no attempt counter. Their bound is the recency window and the per-tick LIMIT. A7 proposes a window (24 h suggested), and the lead confirms it. `writeOn` swallowing errors means write never returns 500 without a lead change.
