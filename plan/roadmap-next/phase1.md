# ifstori · Phase 1 work orders

Written 22 December 2026 against `main` at `2485307`. This is a build plan, not a release log or permission to run a pilot. Source behavior below was checked against that base; builders re-check it before editing. The owner's uncommitted `AGENTS.md` is not part of this plan and must remain untouched.

## Phase boundary and settled constraints

- Close the privacy, reading, reporting and support gaps needed by later phases. Do not enable global sign-up, invite anyone, publish a title, or approve a live pilot.
- Keep the current visual design and British, plain, brief reader-facing copy. No new brand system, analytics vendor, tracking endpoint, or public reader metrics.
- Builders use stubs and disposable test databases only. Provider keys stay unset; no paid calls, external network, production data, real email, invitations, deploys, pushes, or merges.
- Keep the existing `$20` monthly site limit unchanged. The pilot's `$4` stop remains a manual operator stop: add no code for it or another spend cap, and do not alter `STORY_MONTHLY_USD`.
- Keep reading milestones for 90 days and prune weekly on the Worker. Scrub `request`, `raw_output` and `parsed` from **all** `model_call` rows strictly older than 90 days; preserve each exact `cost_usd`. Weekly cleanup may lag the cutoff by up to seven days. The owner accepts that old prompt remerge and saved-step replay will no longer work.
- Account deletion is operator-run: erase sign-in and server-side reader data; retain anonymised rights/audit evidence. No self-service delete endpoint.
- Use `hello@ifstori.website`. Do not claim its forwarding or inbox is live until the owner verifies it.
- The lead alone edits `package.json`/lockfiles, runs migrations or type generation, integrates, deploys, or pushes. Builders may add only their assigned migration file; they do not run migrations or type generation.

## Verified starting point

| Area | Evidence on `main@2485307` |
|---|---|
| Paid begin race | `startFromTitle` serializes story creation and returns `{ fresh: false }` for a reused begin key (`src/story/pool.ts:372-377`); `begin` still calls `payerOf` and `prepare` for that result (`src/story/service.ts:665-698`). `prepare` may make title/choice calls before its chapter/offer persistence (`src/story/play.ts:54-92`). The chapter lease protects writing, not preparation. Existing transaction advisory-lock support is in `src/db/lock.ts`; a preparation guard does not currently require schema. |
| Budget and sample | Prepared reading is read-only (`src/story/prepared.ts`); the live begin prepares only after admission. The configured monthly site limit is `$20` (`wrangler.jsonc`); keep current reservation and readable-pause behavior. |
| Reader-world loads | `readerSnapshot` loads every operation and filters a pinned cutoff in memory (`src/world/reader-world.ts:188-226`). `yourWorld` separately calls `loadReaderOperations` and `readerSnapshot` for the same reader world (`app/w/[world]/yours/data.ts:44-46`). |
| Retention and replay | Milestones already have a 90-day constant and `pruneMilestones` helper (`src/story/milestones.ts:7,136-143`). `model_call.request` is non-null JSONB; `raw_output` and `parsed` are nullable (`src/db/types.ts:176-205`). `replaySteps` reads `parsed`; facts remerge reads saved `request`. |
| Worker and migrations | Worker has `fetch`/`queue`, no scheduled handler; Wrangler has no cron. `0044_price_failed_calls.sql` is the latest migration. Reserve `0045` exclusively for account erasure; P1-01 must not take a migration number. |
| Reports | Reading reports have no chapter funnel. `chosen.chapter` is the chapter whose choice was accepted (`app/t/[slug]/read/actions.ts:187-203`); `page_seen.elapsed_ms` records wait time, not a separate wait kind. Cost reporting already deduplicates ledger IDs and reports a category reconciliation difference; verify and repair only if a fixture exposes a mismatch. |
| UI and tests | Reader settings/Space/Journal paths already exist. `CoverPicture` already falls back to a type-only cover on image error, including a pre-hydration failure. Vitest collects only `tests/**/*.test.ts`; `.test.tsx` files are not run. |
| Support and pilot | Sign-up/reset help copy still needs the supplied exact wording; the account page has no deletion request copy. `report:cost`, `report:reading` and `prune:milestones` already exist. The pilot checklist has stale reset wording and its forwarding status is unverified. |

## Rules for every card

- **Pairing:** builders and reviewers are Haiku and Luna only, paired opposite-family; no self-review. The lead maps them to the configured seats.
- **Worktree:** use `~/.local/share/opencode/worktree/086e12a83445aa629ad0ae9d586b75b45b207a47/rm-p1-<nn>` on `roadmap/p1-<nn>`, from the lead-approved Phase 1 base, following `plan/roadmap/EXECUTION.md`. Do not edit the main checkout or commit `AGENTS.md`.
- **Commit message:** `Phase 1 P1-<id>: <card title>`; branches remain unmerged until lead integration.
- **Keys:** unset `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` and `LLM_FALLBACK_API_KEY` for every check. Use mocked calls only.
- **Disposable databases:** DB-backed tests also unset `DATABASE_URL`, `CLOUD_DATABASE_URL`, `PGHOST`, `PGHOSTADDR`, `PGSERVICE` and `PGSERVICEFILE`, so `tests/test-db.ts` uses local Compose Postgres at `postgres://eoo:eoo@localhost:54391/eoo` and uniquely named `eoo_test_*` databases. Verify no tunnel is active; otherwise block. Never use a shared or cloud DB.
- **Forbidden:** migration execution, type generation, package/lock edits, shared/cloud DB access, real mail, paid calls, external network, merge, push or deploy. A successful stub is not live-integration evidence.
- **Tests:** only run each card's named `.test.ts` specs plus typecheck and ESLint on changed TypeScript. Vitest does not collect `.test.tsx`; use browser verification for visible UI behavior rather than adding uncollected tests. Do not weaken or remove tests.
- **Cap:** 25 minutes per implementation card. Stop after two failed attempts at the same check or immediately on a stop-and-ask condition.
- **Next.js:** before editing an `app/` route/component, read the applicable guide in this install's `node_modules/next/dist/docs/`.
- **Handoff:** `ID / ready for review | blocked / base / files / observed before → after / commands and results / browser or report evidence / unverified / rollback / next eligible ID`.

---

## P1-01 · Make begin-key preparation idempotent across isolates

- **Builder:** Haiku. **Reviewer:** Luna. **Batch:** A; independent.
- **Owned files:** `src/story/service.ts`, `src/story/pool.ts`, new `tests/paid-preparation.test.ts`, and relevant cases in `tests/story-budget-pause.test.ts` / `tests/story-acts-flow.test.ts`.
- **Do not touch:** migrations, reader UI, `package.json`, `wrangler.jsonc`, model/provider selection, or budget settings.
- **Required behaviour:**
  1. Prepared sample/back-cover reading remains read-only: no story, spend reservation or `model_call`.
  2. Replaying the same begin key—including two requests racing in different isolates—creates one story and runs at most one paid preparation for its unfinished work. A `fresh: false` result must not blindly enter `payerOf`/`prepare`.
  3. Re-check the begin key and preparation state under a cross-isolate guard before reserving or calling a model. Reuse existing DB advisory-lock/transaction facilities; do not add schema. Keep retry-after-failure behavior safe.
  4. Budget refusal remains a readable pause, not a failed story. Keep existing reservation/retry rules. No GET or poll starts paid work.
- **Steps:** first add a deterministic two-request race regression with stubbed model calls and a disposable DB; make the smallest shared-path fix. Assert calls and reservation outcomes without printing prose or identifiers.
- **Tests:** `tests/paid-preparation.test.ts` covers read-only preview, same-key replay and concurrent reuse; keep the relevant `story-budget-pause.test.ts` and `story-acts-flow.test.ts` cases. Run only these specs, typecheck, and ESLint on changed TS files.
- **Done check:** concurrent same-key requests leave one story and no duplicate preparation calls; budget-pause behavior is unchanged.
- **Stop-and-ask:** a safe guard cannot use existing schema/locks, requires migration, or would alter reservation amounts, model choice, shelf stocking or the `$20` monthly limit. If schema is required, leave `0045` reserved for P1-03 and ask before assigning another migration.
- **Out of scope:** the manual `$4` pilot stop, `$20` limit, model/effort choice, recommendation flow or site-wide budgeting.

## P1-02 · Bound pinned reader-world loads and reuse the operation list

- **Builder:** Luna. **Reviewer:** Haiku. **Batch:** A; independent.
- **Owned files:** `src/world/reader-world.ts`, `app/w/[world]/yours/data.ts`, `tests/reader-world.test.ts`, `tests/reader-world-pin.test.ts`.
- **Do not touch:** migrations, `src/db/types.ts`, story planning/writing, reader UI, `package.json`, or snapshot-cache semantics.
- **Required behaviour:**
  1. Query `seq <= cutoff` in the DB for a pinned snapshot, preserving `ORDER BY seq`; current unbounded snapshots still load all operations.
  2. A begun story sees only operations at or below its saved count; later operations cannot leak into its view.
  3. `yourWorld` must reuse one loaded operation list rather than loading it once directly and again inside `readerSnapshot`.
  4. Preserve empty/missing-world, concurrent append, operation order, reducer and cross-reader behavior.
- **Steps:** trace every caller before changing the helper; allow reuse of already loaded operations without changing public snapshot semantics. Keep the full-history path for current views.
- **Tests:** keep `reader-world.test.ts` and `reader-world-pin.test.ts`; add coverage that the pinned SQL is bounded and the `yourWorld` path performs one operation load. Run those `.test.ts` specs, typecheck and ESLint on changed TS files.
- **Done check:** historical result matches its saved pin; current snapshot remains complete; duplicate operation query is removed. Make no latency claim without a measured baseline.
- **Stop-and-ask:** operation sequences are sparse/mutable such that the cutoff is unsafe, or preserving the pinned result requires a schema/story-format change.

## P1-03 · Erase account-linked reading data and retain anonymised evidence

- **Builder:** Luna. **Reviewer:** Haiku. **Batch:** A; sole migration owner, `0045`.
- **Owned files:** `db/migrations/0045_account_erasure.sql`, new `scripts/delete-account.ts`, new `src/privacy/retention.ts`, `docs/AUTH.md`, `docs/MEASUREMENT.md`, new `tests/account-erasure.test.ts`, new `tests/privacy-retention.test.ts`.
- **Do not touch:** package/lock files, `src/db/types.ts`, Worker/config, auth or reader UI, or any migration other than `0045`.
- **Inventory before editing:** query `pg_constraint` and list every direct account reference and FK. Include auth sessions/accounts, `auth_verification` rows by email, reader IDs stored as text, reader keys, live stories, reader worlds/operations, library state, milestones, model-call attribution, ready-email fields and invites, plus rights/moderation actors. Do not assume text IDs cascade.
- **Required behaviour:**
  1. Deletion remains operator-run. CLI defaults to the local DB and requires explicit host confirmation for non-local DBs; fail closed. Never log email, account/story IDs, credentials or retained payloads. Refuse superadmin deletion.
  2. In one repeatable transaction, delete auth sessions/accounts and `auth_verification` rows matching the target email, plus identifiable server-side reader data (live stories, reader worlds/operations, library state, reader keys and milestones). Cancel pending ready notices and clear their email; anonymise a used invite's email. Preflight authored `work`/`world` and stop for owner direction rather than deleting or transferring them.
  3. Keep every `model_call` row and exact `cost_usd`. Immediately scrub the deleted account's request/output/parsed text. Replace account-linked `key_owner`/`reader_id` with one random `erased-<uuid>` marker, not `NULL`; preflight and anonymise any retained target-linked `unit`/`run_id` or other ledger identifier too. Retain no reverse map.
  4. Routine retention scrubs `request` to `{}` and clears `raw_output`/`parsed` for **all** model-call rows strictly older than 90 days. Prune milestones strictly older than 90 days using the existing `pruneMilestones`; preserve cost and accounting fields. Weekly scheduling may leave eligible rows for up to seven days.
  5. Retain rights-confirmation dates/pair and structured rights/moderation/audit evidence under independently random anonymous actor markers, not account-derived values. Drop restrictive rights/moderation actor FKs after fixture proof (change actor column type if needed); preserve the “rights confirmed” invariant and leave migration `0042` consent-generation triggers active. Redact free-form report notes that may identify a person.
  6. `0045` contains only minimum erasure schema support and an initial scrub of already-expired model-call text. Lead alone applies it and regenerates types.
- **Steps:** inventory and preflight first; test anonymisation and FKs before removing constraints; implement transaction-safe deletion and retention helpers; add guarded CLI; update operator docs with the exact 90-day rule, weekly lag, replay-loss consequence and authored-content stop.
- **Tests:** add `.test.ts` cases for auth/reader erasure with retained rights evidence, immediate text scrub with exact cost preservation, superadmin/authored-asset refusal, repeat deletion, strict 90-day cutoff, and milestone pruning. Keep `tests/reading-milestone.test.ts`. Run only these specs, typecheck and ESLint on changed TS files.
- **Done check:** disposable fixtures show no remaining account identifiers in erased auth/reader data, retained evidence remains valid, exact costs are unchanged, and both sides of the retention cutoff are covered.
- **Stop-and-ask:** the target owns content without a settled policy; FK/trigger changes threaten rights confirmation; safe anonymisation needs a mapping; `0045` is no longer free; or host confirmation cannot fail closed.
- **Out of scope:** self-service or production deletion, authored-content deletion/transfer, export requests, and migrations beyond `0045`.

## P1-04 · Publish privacy, support and builder-outcome copy

- **Builder:** Haiku. **Reviewer:** Luna. **Batch:** C; includes former P1-08.
- **Requires:** P1-03 and P1-05 for accurate retention/deletion wording.
- **Owned files:** new `app/privacy/page.tsx`, `proxy.ts`, `src/auth/server.ts`, `app/sign-in/page.tsx`, `app/sign-in/forgot-password/page.tsx`, `app/sign-in/reset-password/page.tsx`, `app/account/page.tsx`, `app/worlds/edit-form.tsx`, `app/worlds/[worldId]/stories/stories-forms.tsx`, `tests/auth-gate.test.ts`, and directly relevant existing `.test.ts` specs.
- **Do not touch:** reader controls, reports, migrations, `package.json`, global styles or auth transport/session logic.
- **UI guidance:** use `impeccable` and `web-ui-verification`; preserve the existing card and builder design. Read installed Next.js route/component docs before editing `app/`.
- **Required behaviour and exact copy:**
  1. Add a public server-rendered `/privacy` route. In `proxy.ts`, allow only exact GET/HEAD requests; writes and neighbouring paths stay gated.
  2. Explain signed-in live-reading observations (start, first visible prose/optional wait, accepted choice, finish, optional feedback), purpose and story/account association. State that milestone rows contain no prose or choice text.
  3. State that milestone and model-call request/output/parsed text are scrubbed after 90 days by weekly cleanup, which may lag by up to seven days; cost is retained. Say account deletion is operator-run. Do not claim zero model processing, immediate backup deletion, universal log anonymity or live support forwarding.
  4. Use this exact closed-sign-up copy: **“Sign-up is closed. Email hello@ifstori.website to ask for an account.”**
  5. Use this exact unavailable-reset copy on both reset paths: **“Password reset by email isn’t available here. Email hello@ifstori.website to ask for a reset.”** Keep reset behavior/enumeration safeguards unchanged.
  6. Add this exact account-page copy: **“To delete your account, email hello@ifstori.website from the address on it. We delete it by hand, so it is not instant.”** Do not add a delete button, form, endpoint or mail sender.
  7. Review the named builder forms' errors and clarify only demonstrated confusion about what failed, what was saved and the next safe action. Copy-only: no changed status, permissions, persistence or failure behavior. Do not claim the support address forwards.
  8. Add a visible `/privacy` link within the existing sign-in and account framing; P1-07 owns the live-reader link.
- **Checks:** existing `tests/auth-gate.test.ts`, `tests/auth-accounts.test.ts`, `tests/auth-reset.test.ts` and relevant `tests/author-pages.test.ts`; typecheck and ESLint on changed TS files. Verify exact copy and the signed-out privacy route in a local browser; no `.test.tsx` test is collected.
- **Done check:** exact copy is visible; only exact privacy GET/HEAD is public; writes/private routes stay gated; builder messages remain truthful; current visual framing and auth behavior are unchanged.
- **Stop-and-ask:** supplied copy conflicts with P1-03/P1-05; the route needs a broad exception; the address changed; or copy would imply self-service/instant deletion or a live inbox.
- **Out of scope:** real email, reset behavior, deletion execution, inbox setup, legal promises beyond verified facts, analytics or tracking.

## P1-05 · Prune private measurement weekly on the Worker

- **Builder:** Haiku. **Reviewer:** Luna. **Batch:** B; requires P1-03.
- **Owned files:** `cloudflare/worker.ts`, `wrangler.jsonc`, new `tests/worker-retention.test.ts`.
- **Do not touch:** P1-03's helper/migration, `package.json`, `proxy.ts`, or report scripts.
- **Required behaviour:**
  1. Add weekly UTC cron `0 7 * * 1` (Monday 07:00 UTC) and a scheduled handler using the existing Hyperdrive binding and P1-03 helper.
  2. In one idempotent DB transaction, prune milestones and scrub `request`, `raw_output` and `parsed` for all model-call rows strictly older than 90 days. Preserve exact costs; allow up to seven days' schedule lag.
  3. Propagate cleanup failure; log only generic failure and aggregate row counts, never identifiers/content. Keep fetch and queue behavior unchanged.
- **Steps:** read installed Cloudflare/Wrangler scheduled-handler docs; use mocked helper tests and local Worker build. No deployment or live cron.
- **Checks:** `.test.ts` cases for scheduled-only cleanup, unchanged fetch/queue and safe failure logging; typecheck; ESLint on changed TS; local `cf:build`, all with keys unset.
- **Done check:** mocked schedule calls both cleanup paths once; local build succeeds. Do not claim deployment or live schedule.
- **Stop-and-ask:** scheduled handler cannot use Hyperdrive, cleanup cannot be idempotent/atomic, or fetch/queue behavior must change.
- **Out of scope:** deploying, changing retention, adding package scripts, report generation or production DB access.

## P1-06 · Report chapter reach and reconcile cost categories

- **Builder:** Haiku. **Reviewer:** Luna. **Batch:** B; requires P1-03.
- **Owned files:** `src/story/reading-report.ts`, `scripts/report-reading.ts`, `tests/reading-report.test.ts`, `src/story/cost-report.ts`, `scripts/report-cost.ts`, `tests/cost-report.test.ts`.
- **Do not touch:** package scripts, milestone collection/storage, deletion, Worker code, public routes or unrelated admin spend UI.
- **Reading funnel behaviour:**
  1. Extend the existing first-observed short-story cohort with pinned chapter reach: report each chapter's `page_seen` as `n/N` cohort starters; accepted `chosen` after chapter *k* as `n/N` readers who saw chapter *k*; and the next chapter's observed `page_seen` as `n/N` readers who chose after *k*. `chosen.chapter` is the chapter whose choice was accepted.
  2. State denominators explicitly, show raw `n/N` and percentage, use `—` for zero denominator, and preserve the half-open window, `as-of` cutoff, retention warning and pinned story length.
  3. Describe missing next-page observations as “not observed to reach the next chapter”, never individual abandonment/drop. Delays, failures and observation gaps remain possible.
  4. Keep one read-only transaction and aggregate-only output; print no IDs, prose or individual answers. `elapsed_ms` remains wait timing, not another milestone kind.
- **Cost report behaviour:** verify each unique ledger ID contributes exactly once; priced category totals reconcile to ledger known spend (zero difference for complete fixtures); unpriced calls stay unpriced and are never inferred. Fix only a demonstrated mismatch; keep `report:cost` read-only and unchanged.
- **Tests:** extend `.test.ts` fixtures for short stories at different progress, delayed next-page observation, retention gaps, accepted-choice semantics and `as-of`. Extend `tests/cost-report.test.ts` for unique IDs, zero category difference, unknown attribution and unpriced calls; retain existing reconciliation fixture. Run only these specs, typecheck and ESLint on changed TS files.
- **Done check:** chapter counts and cost totals reconcile on fixtures; no identifiers escape; both report CLIs remain read-only.
- **Stop-and-ask:** milestones cannot distinguish accepted choices; denominators imply individual abandonment; retained history is insufficient; or a schema/collection change is needed.
- **Out of scope:** telemetry changes, per-reader reports, ranking, causal claims or running reports on production data.

## P1-07 · Keep reader and edition states accessible and truthful

- **Builder:** Luna. **Reviewer:** Haiku. **Batch:** C; requires P1-01 and P1-04.
- **Owned files:** `app/t/[slug]/read/Reader.tsx`, `app/t/[slug]/read/Journal.tsx`, `app/t/[slug]/read/read.module.css`, `app/books/Books.tsx`, `app/books/books.module.css`, `components/Cover.tsx`, `components/CoverPicture.tsx`, `components/Cover.module.css`, `app/t/[slug]/edition/EditionForm.tsx`, `app/t/[slug]/edition/edition.module.css`, `app/settings/ModelsForm.tsx`, `app/settings/settings.module.css`, existing directly relevant `.test.ts` files.
- **Do not touch:** auth/account pages, global palette/fonts, story engine, milestone schema or `package.json`.
- **UI guidance:** use `impeccable` and `web-ui-verification`; keep the current visual direction, no app-wide redesign. Read the installed Next.js and accessibility guides first.
- **Required behaviour:**
  1. Keep one visible settings control named “Reading settings”, a clear touch/keyboard target, and current preferences/first paint. Space advances only from the active reading surface; controls, inputs, selections, dialogs, modifiers, repeat and prevented events retain native behavior.
  2. Escape closes Journal and returns focus to its actual invoker. Announce waiting-to-ready and chapter-write failure once, without rereading prose, falsely marking a story failed/closed, or advancing on background polling.
  3. While prose streams, follow new text only if the reader remains at the live reading edge. Preserve a reader's manual scroll-away and avoid motion under reduced-motion preference.
  4. Add an unobtrusive `/privacy` link to the live reader. Keep prose dominant and every action reachable at 200% zoom.
  5. Check edition-card blank/developing/ready illustration states and broken-image fallback. `CoverPicture` already has an error/pre-hydration type-cover fallback: preserve it and fix only a reproduced gap; do not add image generation or a new design system.
  6. Verify status fades under reduced motion and selected/current/focus/error/disabled distinctions in forced-colors mode, including relevant settings controls. Make state understandable without color alone.
  7. Clarify sharing audience/visibility wording without changing permission or consent behavior.
- **Checks:** keep `tests/reading-first-paint.test.ts`, `tests/reader-audit-status.test.ts` and `tests/reader-ending.test.ts`; add `.test.ts` coverage only for pure logic that Vitest can collect. Use a local browser fixture for streaming, failure, settings, Journal, share, broken-image and blank-card states at 360px, 390px, 1280px, 200% zoom, reduced motion and forced colors. Report emulated viewports as emulated.
- **Done check:** keyboard and browser evidence for the named states; no new console errors; no changes to reading/choice state machine, privacy data or sharing authorization. Do not claim full WCAG certification, physical-device or screen-reader testing unless performed.
- **Stop-and-ask:** a fix needs a global redesign, telemetry change, permission change or reading/choice state-machine change.
- **Out of scope:** new settings, palette refresh, recommendation/ending redesign or `useKeepPlace` changes without a reproduced place-loss bug.

## P1-09 · Bring the pilot checklist up to date

- **Builder:** Haiku. **Reviewer:** Luna. **Batch:** C; last, requires all implementation cards.
- **Owned files:** `docs/BETA-PILOT.md`, only.
- **Do not touch:** code, package files, other roadmap phases, pilot credentials, cloud env scripts or live settings.
- **Required behaviour:**
  1. Reconcile reset wording with the implemented unavailable state; keep existing sign-up and pilot scope.
  2. Add pre-handout gates for the public `/privacy` notice, operator-run deletion procedure, completed weekly retention check and owner verification that `hello@ifstori.website` forwards.
  3. Preserve every existing pilot amount, sample and pass rule; explicitly keep `$20` monthly site limit and the manual `$4` stop. State that no code enforces the `$4` stop. Add no threshold.
  4. Keep existing aggregate report commands and state output is aggregate-only. Do not claim live cron, inbox, spend total, shelf state or account deletion without owner evidence.
  5. Do not recruit, send mail or change the release decision.
- **Steps/checks:** compare commands with `package.json`; verify named page/script paths; edit only checklist wording and gates; `git diff --check -- docs/BETA-PILOT.md`. Docs-only: no unit test.
- **Done check:** reset contradiction is gone; existing amounts/rules are unchanged; operator-only items remain labelled unverified until evidenced.
- **Stop-and-ask:** a pilot amount/pass rule is proposed to change, a named path is missing or a live claim lacks evidence.
- **Out of scope:** recruiting, account creation/deletion, email, Worker deployment or changing any spend cap.

## Final dispatch and ownership tables

### Batches

| Batch | Cards | Start condition |
|---|---|---|
| A · foundations | P1-01, P1-02, P1-03 | Parallel in separate worktrees; disjoint owned files. P1-03 exclusively owns migration `0045`. |
| B · retention and reporting | P1-05, P1-06 | Start after P1-03; run in parallel. Worker and report files are disjoint. |
| C · reader-facing and readiness | P1-04, P1-07, P1-09 | P1-04 after P1-03/P1-05; P1-07 after P1-01/P1-04; P1-09 after all implementation cards. P1-04 and P1-07 own disjoint UI paths. |

### File ownership

| Card | Sole owned area |
|---|---|
| P1-01 | `src/story/service.ts`, `src/story/pool.ts`, paid-preparation and budget/flow tests. No migration. |
| P1-02 | `src/world/reader-world.ts`, `app/w/[world]/yours/data.ts`, reader-world tests. |
| P1-03 | `db/migrations/0045_account_erasure.sql`, `src/privacy/retention.ts`, deletion CLI, `docs/AUTH.md`, `docs/MEASUREMENT.md`, privacy DB tests. |
| P1-04 | Privacy proxy/page, sign-in/reset/account copy, builder form copy, directly relevant auth/author-page tests. |
| P1-05 | `cloudflare/worker.ts`, `wrangler.jsonc`, Worker retention test. |
| P1-06 | Reading/cost report calculations, scripts and tests. Existing package scripts remain unchanged. |
| P1-07 | Reader, Journal, book/cover, edition-form and settings UI/CSS paths listed in the card. |
| P1-09 | `docs/BETA-PILOT.md` only. |
| Lead only | `package.json`, lockfiles, `src/db/types.ts`, migration execution, type generation, integration/deploy/push. |

## Lead-only integration

After all card reviews and integrations, the lead runs `npm run lint`, `npm run typecheck`, and `npm test` once on the merged phase; run `npm run build` for app changes and `npm run cf:build` for Worker/config changes. Keep provider keys unset and use disposable DBs. The lead alone decides whether to migrate, merge or deploy. A successful local build, mocked browser run or cron test is not evidence of production deployment or live operation.
