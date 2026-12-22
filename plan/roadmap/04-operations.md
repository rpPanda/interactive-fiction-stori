# 04 · Run a beta we can support

[Board and execution rules](README.md) · A beta is an operator decision. Implementation agents prepare code, tests and evidence. They do not change production settings, send mail, invite real people, start paid jobs or publish books.

## O1

**Haiku · Reproducible PR checks.** Confirm the remote and approved CI host first. For GitHub Actions own `.github/workflows/checks.yml` and a short local reproduction paragraph in `README.md`. For another host, stop and return its equivalent job outline. Read `docker-compose.yml`, `tests/test-db.ts`, `tests/setup/no-network.ts`, `vitest.config.mts` and `package-lock.json`.

1. Reproduce on a clean checkout using a supported pinned Node major from the existing environment and `npm ci`. Start `npm run db:up` and `npm run db:migrate` against a disposable database only. The Compose image is `pgvector/pgvector:pg18`; test credentials need permission to create temporary databases. Never pass a cloud DB URL or production secrets to CI.
2. On pull requests and changes to the default branch run with read-only repository permissions. Use the same Compose service or equivalent healthy runner service, not both. Run lint, typecheck, tests and app build. Separate steps so failures are attributable. Keep network-blocked model tests. No deploy, secret sync, cloud copy or paid smoke test.
3. Fail on migration, type, lint, test or build error. Use a finite job timeout. If DB connections saturate, measure and limit test workers rather than skipping files. Sanitise logs. Do not publish DB dumps, generated story files or environment values as artefacts.

**Done:** give local reproduction results and one actual CI run link when authorised. If remote execution is unavailable mark CI unverified. Never label a YAML parse a successful CI run.

## O2

**PM/operator runs; Haiku documents · Prove recovery.** Own a runbook section in `docs/DEPLOY.md`. Nothing in git establishes the provider's actual retention, so verify rather than assert missing backups.

1. Operator inventories Neon history/restore window, independent snapshots if any, R2 plates and cover assets, deployment configuration, queue consumers and escrow for `KEY_ENCRYPTION_KEY`, auth and worker secrets. Record custodian and recovery method, never values. Agree maximum acceptable data loss and recovery time.
2. Perform a disposable drill with synthetic accounts, a known encrypted test value, one world, one edition and one library position. Restore to a **new isolated target** with no live queue, providers or email. Never use `cloud:copy` as a restore rehearsal. Verify schema version, extension availability, ownership, progress, an authorised read and an unauthorised refusal.
3. Demonstrate recovery of the synthetic encrypted value with the escrow process without logging it. Check missing-art fallback and how to restore assets. Verify how to prevent duplicate queued jobs before resuming workers. Record elapsed time, restore point and any missing records.
4. Operator records date, outcome, next rehearsal, who may switch traffic and how to return to the original target. If recovery is impossible, pause expansion and name the missing capability. A local drill is evidence for the procedure only; explicitly identify any unverified provider step.

**Done:** operator signs off against the agreed time/data-loss targets. No secret values, reader data or restore URLs in the handoff.

## O3

**Luna · Self-service password reset.** Own `src/auth/server.ts`, the existing sign-in form and reset views under `app/sign-in/`, approved server-side mail transport, related tests and `docs/AUTH.md`. Prerequisites: operator selects a Worker-compatible provider, verifies sender domain and trusted app origin, supplies a test inbox and approves delivery policy. Without these, return an integration checklist; do not choose a vendor or build a token service.

1. Read the installed Better Auth version's reset API, callback, expiry, session-revocation and rate-limit options. Use its native flow and existing `/api/auth` routes. Keep the current password length rules, allowed origins and secure-cookie behaviour. Reuse `/sign-in`'s public subtree; no broad proxy exception.
2. Replace “ask the owner” with **Forgot password?** when configured. Submit an email to the native reset flow. Known and unknown addresses get the same status and text: “If there’s an account for that address, we’ll send a reset link.” Use the existing database rate limiter and trusted IP setup; rate-limit requests and token attempts. No address, URL or token in logs or analytics.
3. Mail contains one trusted-origin, short-lived single-use link. Use a fixed return route, no caller-chosen external redirect. Do not consume a token on link preview GET. Reset form: new password, confirmation, pending, mismatch, expired/invalid with a fresh request link, success → sign in. No third-party resources on the token page. Revoke existing sessions on success; test actual protected operations, not just cookie presence.
4. Preserve operator fallback until a staging delivery succeeds. Provider timeout must not expose account existence. Test stubbed delivery with network blocked; operator alone verifies one real inbox, expiry and replay in staging.

**Done:** `auth-accounts`, `auth-gate`, `auth-safe-next`, `auth-merge` plus reset-specific cases for unknown account, reuse, stale session and hostile redirect. Check Worker packaging and keyboard/mobile forms. Roll back entry point and delivery together if recovery fails.

## O4

**Luna · “Tell me when it’s ready.”** Only if B1 shows abandonment during custom planning and users explicitly want email. Own `app/w/[world]/Another.tsx`, `app/books/Books.tsx`, the actual ready transition reached from `src/story/service.ts:planAsked`, a small durable delivery record if needed and existing mail transport. Trace all completion and retry paths before editing.

1. Offer an unchecked per-request opt-in only for signed-in readers with a verified deliverable address. Password reset alone does not prove a verified-email flag. If no verified-address flow exists, block this card pending an approved verification path. Explain that it is one email. Allow cancellation while pending in Your books.
2. Persist consent against the owned request, not a free-form address. After durable success enqueue one delivery keyed by request ID; repeat completion and worker retries must not send twice. Recheck ownership, consent, verified address, availability and access at send time. Use provider idempotency if available; without it do not automatically resend ambiguous deliveries.
3. Send neutral text linking to authenticated `/books` through the safe sign-in return. No title, prose, secret URL or marketing. Mail failure must not turn a ready story into a failed one. Reuse existing job retry limits for definite transient failures; no endless queue.

**Done:** run `story-ask`, `books`, `auth-safe-next` plus stub cases for duplicate completion, cancelled request, changed address, deleted account, revoked access and provider failure. PM compares pending → opened counts for consenting participants; no tracking pixels.

## B1

**PM · Invited beta protocol and release decision.** This is an observation task, not permission to enable registration globally. Thresholds below are proposed decision rules for a small pilot, not existing metrics or market benchmarks. Freeze them before recruiting.

1. Review M3 coverage, Q1-approved inventory, C1 costs and unknowns, O1 results, O2 drill, O3 delivery, moderation contacts and available queue capacity. Check actual `STORY_MONTHLY_USD`, `SITE_USER_DAILY_USD`, committed spend, active reservations and planned author work. Hold back funds to finish existing books. If cost is unknown or no headroom remains, use prepared samples only.
2. Target ten eligible first-observed short starters, in batches of five or fewer. Limit each batch to `floor(remaining approved pilot funds / conservative cost for two short starts per reader)`; include expected overhead and retries, check per-reader admission limits separately. Recalculate before each batch. Do not raise caps to hit the sample size. Invite through existing account paths. Keep internal testers outside the measurement window.
3. First five: give only “Find a story you'd like to read.” Observe unaided through the first choice, on both phone and laptop across the group. Record sample reached, account friction, time to first prose, first unclear action and waits. Ask after reading: “What changed because of your choice?”, “Where did you almost leave?”, “Who would you send this to?”, “Did anything about how the page looked get in your way?” (the last is counted by [A6](05-author-style.md#a6)). Avoid coaching or promising rewards.
4. Let readers return naturally. At day 7 after the last start review finishers. At day 14 review the M3 mature cohort, cost per finish, recurrence of quality failures, feedback counts and any reader-reported lost progress. Do not contact readers to prompt a second start during this window. Store aggregate notes only.
5. **Pilot go:** 3 of 5 finish a story within 168 hours of the first observed start, and 2 of 5 start a different story within 168 hours after that finish (the settled pilot bar, `plan/roadmap-next/phase2-3.md` decision 2). 3 of 10 meet the north star, and at least three finishers can independently describe a consequence. Require no unresolved privacy, safety, duplicate-charge, lost-progress or ending blockers, and enough budget for the next cohort. This authorises a small G3 trial after G2 approval, not a public launch.
6. **Hold:** fewer mature readers → extend observation or report insufficient evidence. Missed usability gate → R1/R2. Wait or sync issue → R3. Weak consequences → Q1. Good finishes but few returns → R4 interviews, then G5 if repetition is the reason. High cost → C2 or smaller cohort. Change one main variable and repeat with fresh readers.

**Record:** dates, revision, eligible/pending/excluded counts, actual ratios, approved spend versus observed, top three observations, decision, owner and review date. Never substitute a synthetic run for a reader.

## B2

**PM · Decide who funds the next hundred books.** No payment implementation in this card.

1. From C1 calculate measured site cost per completed short, including attributed failed starts and a stated share of overhead. Keep BYOK separate. Show a range using observed workload variation and unpriced calls. Model 100 starts at B1's measured completion rate, with and without C2 only if both arms were measured. Do not extrapolate short costs to novels.
2. Ask five finishers which offer they understand and would choose: sponsor-funded limited beta, a clearly priced pack of completed short books, or their own key. Use a labelled concept, not a fake checkout. Ask what happens if a story fails or they stop reading.
3. Recommend one model with margin assumptions, cost ceiling, treatment of unfinished stories, refunds, key ownership and failure behaviour. Keep existing books readable. Show terms before beginning, never as a surprise before the ending. If willingness or unit cost is unclear keep the cohort capped.

**Output:** one decision with evidence and the next experiment. Billing, referral credits, subscription promises, print fulfilment, a public author marketplace, voice and unrestricted typed actions each require a separate plan. None is a dependency for learning whether readers want another book.
