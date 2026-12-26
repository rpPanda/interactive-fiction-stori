# AR work orders

Use [the dispatch board](README.md) for dependencies, mandatory checks and handoff. References D01–D14 point to [the evidence register](evidence.md). All paths below are relative to the repository root. `Own` is a maximum scope; the lead turns it into an exact file list. `Read` confers no write access. A named new test is allowed only when existing coverage cannot be extended without colliding with another worker. Do not create empty modules or reports to satisfy a card.

## Phase 1 — openings and background work

**Decision:** enforce acceptance at the point of publication and recover accepted work from durable state. Keep live text a reader has already seen intact. Sources D01–D03. Exit: A8 passes, including controlled failures.

### A1 — map and reproduce opening failures

Own only `tests/author-candidate.test.ts`, `tests/story-checks-write.test.ts`. Read `writeCandidate`, `publishCandidate`, `writeFirstChapter`, `planAsked`, `prepare`, `writeChapter`, `previewOf` and the first-offer copy in `src/story/pool.ts`.

1. Make a path table for prepared shelf, requested title, author candidate, personalized live opening, legacy stored prefix and later held chapter. Record who can see the text, which checks run, when `complete` changes and what makes an offer usable.
2. In the existing synthetic fixtures simulate a writer that cannot claim an unfinished opening and a mandatory check that fails. Show whether readiness/publication can occur. Keep the positive path and legacy behavior.
3. Give A2/A3 exact failing commands and observed rows. Keep failing reproductions as a reviewed test patch outside integration until paired with the fixes; the lead may accept A1 as a reproduction artifact. Assign each test file exclusively to its corresponding fixer. Never merge red tests alone. If the issue no longer reproduces, give a passing counterexample and narrow the dependent cards.

### A2 — accept only the final reviewed text

Own `src/story/telling/write.ts`, `src/story/checks/output.ts`, `tests/story-checks-write.test.ts`. Read `src/story/shelf.ts`, `src/story/service.ts`, `src/story/memory/repair.ts`. Include A1's writer tests.

1. Use the L0 contract to identify new openings requiring mandatory checks. Separate the obligation to hold a draft from the optional developmental review reserved for prepared work. Keep existing held subsequent chapters and old stored prefixes compatible.
2. Check final edited text before visibility. Permit the existing bounded repair and second reading. On a mandatory timeout, refusal or failed repair, keep the draft invisible with a recoverable reason. Preserve lease checks and the existing daily retry cap.
3. Commit the accepted paragraphs, completion and release evidence together under the current lease. Report any changed reservation estimate to the lead before integration; the lead owns `service.ts` until D2.

Prove: clean and repaired openings release; failed, timed-out and stale writers release nothing; a legacy prefix remains readable. Run `tests/story-checks-write.test.ts`, `tests/prepared-first-chapter.test.ts`, `tests/story-budget-pause.test.ts`. No extra model pass on already accepted text.

### A3 — ready and publish are verified transitions

Own `src/story/author-story.ts`, `tests/author-candidate.test.ts`. Read `src/story/play.ts`, `app/worlds/author-story-actions.ts`. Include A1's candidate tests.

1. After writing and preparing, verify the template's completed first chapter, required release evidence and first offer. A busy writer should leave the candidate recoverable. A terminal error must not loop. Never infer success from a resolved promise.
2. Guard the ready update with the current claim and recheck publication eligibility under the publication transaction. Preserve the world lock, ownership, publication pin, cover checks and duplicate prevention. Do not hold a DB lock during generation.
3. For pre-existing unverified candidates, defer publication with an explicit recovery path; do not stamp approval retroactively. Report any required action/UI change to the lead.

Prove: unclaimed, errored, incomplete, missing-offer and stale candidates cannot publish; two simultaneous publish requests yield one pool entry. Run `tests/author-candidate.test.ts`, `tests/story-publishing.test.ts`. If A2 has not landed, validate using a synthetic accepted row and repeat against the integrated writer.

### A4 — classify every background work kind

Read only `src/work/index.ts`, `src/builder/job/runner.ts`, `src/story/service.ts`, `cloudflare/worker.ts`, `app/internal/work/route.ts`, `wrangler.jsonc`, `tests/queue-resume.test.ts`.

For every discriminator in `Work`, trace producer → durable intent → claim → paid side effects → completion → acknowledgment → recovery. Mark fire-and-forget work explicitly. Show the database predicate for queued, expired, paused and terminal work. Identify sends that can be lost and caught failures that still produce a successful response. Return the narrowest recovery design for each class; reuse a job row where possible. Verify the row count matches the current union. Give A5/A6/A7 one agreed ownership and retry matrix.

### A5 — durable dispatch and retry decisions

Own `src/work/index.ts`, `app/internal/work/route.ts`, `tests/work-route.test.ts`. Read A4; reserve changes to business transactions for a named lead-assigned producer subtask.

1. For each accepted critical intent, use an existing durable pending state or persist a minimal work intent in the same transaction as acceptance. Use a stable per-operation identity that permits legitimate later stages. Deduplication in memory is an optimization only.
2. Propagate transient dispatch and execution failures to the queue or record a recoverable pending state. Acknowledge only a durable outcome or work demonstrably owned elsewhere with independent recovery. Distinguish pauses, terminal failures and retryable interruptions. Keep payload validation and internal-route authorization.
3. Preserve local execution and support paused work without retry storms. Do not promise exactly-once provider calls after a crash; record uncertain charges separately.

Prove: failed send after commit, duplicate delivery, worker disappearance and budget hold each result in one valid domain outcome or a visible recoverable state. Run `tests/work-route.test.ts`, `tests/queue-resume.test.ts`. No unbounded queue loop.

### A6 — bound long builds and fence stage writes

Own `src/builder/job/runner.ts`, `src/builder/job/stages.ts`, `src/builder/job/types.ts`, `tests/build-job.test.ts`. Read `src/work/chunk.ts` as a precedent for agents; verify applicability to book stages.

1. Reuse existing checkpoints. Measure stage boundaries with a fake clock. Yield with headroom before the runtime deadline, persisting the next unfinished unit. If a single stage exceeds the allowance, split only the demonstrated unit.
2. Ensure stale holders cannot commit domain writes after takeover. Check ownership in the transaction that commits those writes. If a downstream builder owns that transaction, stop and request a dedicated scoped subtask.
3. Preserve cumulative book cap, payer, pause, cancellation and prior progress. Return continuation information using A4's contract. Queue delivery belongs to A5/A7.

Prove: simulated cutoff without an open browser, replacement runner, delayed old writer and stop/resume. No duplicate accepted operation, no fresh budget after yield. Run `tests/build-job.test.ts`, `tests/queue-resume.test.ts`.

### A7 — recover without a browser

Own `cloudflare/worker.ts`, `wrangler.jsonc`, `tests/worker-retention.test.ts`, `tests/queue-resume.test.ts`; lead may assign one new `src/work/reconcile.ts` if needed.

1. Add bounded scheduled reconciliation over A4's eligible durable states. Claim or enqueue with a stable ID, backoff, attempt limit and terminal record. Respect active leases, cancelled work, budget pauses and expired access.
2. Keep weekly privacy retention on its existing schedule. A more frequent recovery trigger must never increase retention frequency. Route by scheduled trigger and test both.
3. Prepare a dead-letter destination and operator response. Capture work identity and reason without raw private content. Verify local bindings; provisioning and redrive are operator actions. Do not deploy a reference to a missing resource.

Prove with a local queue double: missed send, duplicate schedules, retry exhaustion and successful recovery with all browser sessions closed. Run both owned specs plus `tests/work-route.test.ts`. Report required provisioning separately.

### A8 — lead integration checkpoint

Integrate A2/A3 and A5/A6/A7. Use the existing specs plus `tests/paid-preparation.test.ts`, `tests/story-act-claim.test.ts`, `tests/reader-live-edge.test.ts`. Simulate a crash before send, after claim and after commit before acknowledgment. Trace one new candidate through failure, recovery, publication and a first choice. Confirm one accepted opening, one valid offer, stable payer and no intervention from a page poll. Run the full checkpoint in the coordinator guide. If recovery fails, stop promotion and preserve the pending intent for diagnosis.

## Phase 2 — trustworthy evaluation

**Decision:** compare like-for-like evidence before changing models. D04–D05. Exit: a stale result cannot approve a new configuration. The local evaluation harness and a live model verdict are separate deliverables.

### B1 — inventory and freshness

Own `eval/golden/README.md`, `scripts/checks-report.ts`, `tests/checks-report.test.ts` only where appropriate. If the existing report covers runtime calls only, keep its semantics and return the inventory as an artifact.

Inventory all sets, saved runs, run dates, prompt IDs/versions, declared models, split, errors, ungraded and cap halts. Compare against current targets. Verify how the runner counts errors before summing anything. Flag the older rating run and missing current consistency evidence if still true. Correct stale documentation using dated references. Prove that a changed prompt, missing run and halted run remain distinguishable. Pass the inventory to B4.

### B2 — showrunner diagnosis

Read `eval/golden/agent.showrunner/`, `src/story/showrunner/`, `tests/showrunner*.test.ts` and the runner's scoring logic. Recompute the historical 9 passes in 20 recorded runs with 8 errors from the saved artifact. Separate runner errors, provider failures, invalid plans, assertion failures and unknown causes. Look for version changes after the run. Provide a minimal local fixture and exact failing command where possible. If only aggregates exist, label cause unknown and request a bounded rerun in B5. Never infer a code defect solely from a low pass rate.

### B3 — conditional showrunner correction

`@repro`: lead accepts B2's demonstrated current defect. Own only the single implicated showrunner or evaluation module and matching `tests/showrunner*.test.ts` selected by the lead. Add a failing regression, correct the cause, rerun affected specs and a second unrelated fixture. Keep scoring thresholds and held-out examples untouched. If a model run is needed to distinguish the cause, defer the fix and request evidence.

### B4 — comparison and promotion

Own `scripts/eval-run.ts`, `tests/eval-run.test.ts`, `tests/eval-confirm-set.test.ts`; lead assigns one existing runner file if needed. Read B1, `eval/runner/`, `eval/golden/README.md`.

1. Reuse run metadata. Record missing revision, model settings, split and stop reason where necessary. Use existing prompt versions and separate human-rated from automatic outcomes. Keep unpriced amounts unknown.
2. Compare matched cases and repeats. Print pass, fail, error, ungraded and held-out counts separately. Reject incomparable results as promotion evidence. Keep individual held-out answers private.
3. Require no new mandatory-case failures and no missing mandatory verdicts for approval. For subjective results show counts, disagreements and costs for human judgment. Do not auto-promote a model.

Prove using saved synthetic runs: stale version, held-out aggregate, missing case, cap halt and a comparable pair. No network in CI. Run owned specs and `tests/eval-clean.test.ts`.

### B5 — approved live comparison

`@paid`: explicit owner-approved provider, model, cases, maximum dollars, stop threshold, test database, retention and permitted inputs. Lead only. Start with safety/consistency and showrunner diagnostics. Freeze the revision and prompts, run the same synthetic cases and repetitions with current and candidate settings, then run held-out cases separately. Use existing runner cost safeguards; verify the ledger before and after. Stop on unclear attribution or a cap. Report exact evidence, disagreements, current errors and whether to retain the existing model. No automatic routing changes.

## Phase 3 — narrative quality

**Decision:** first identify missing consequences or knowledge in a reproducible story; then change the smallest responsible component. D05–D09. Exit: an author or evaluator can explain why each tested choice mattered and what information the writer had.

### C1 — agency and route coverage

Own `tests/story-engine.test.ts`, `tests/story-long.test.ts` and an offline rubric artifact. Read `src/story/headless.ts`, `src/story/state.ts`, `scripts/stress.ts`, existing roadmap P3-03a.

Use one short and one longer synthetic plan. Hold the opening constant; change one legal action. Compare immediate acknowledgment, later consequences, relationship/knowledge changes, payoff and ending. Distinguish unavailable, untested, cosmetic and consequential routes. Use `allRoutes` only within its limit; use bounded state exploration and seeded simulations for longer plans. Report visited states/actions, seed, cap exhaustion and uncovered paths. Prove a mechanically distinct but narratively identical pair is detectable by the rubric. Do not encode subjective judgments with word matching.

### C2 — grounding and knowledge benchmark

Own `tests/world-tools.test.ts`, `tests/story-telling-claims.test.ts` and an offline labeled-case artifact. Read `src/builder/facts/run.ts`, `src/agents/tools/world.ts`, `src/story/memory/record.ts`.

Build a small synthetic book with an alias, recalled event, mistaken claim, witness, later disclosure and correction. Specify expected facts and supporting passage IDs at two pins, before and after disclosure, for two characters. Include a plausible quotation that supports only part of a claim. Measure fact precision/recall, support (full/partial/none), chronology and who knows each fact separately. Test deterministic visibility and source addressing locally; reserve semantic grading for humans or approved model runs. Give C4/C6 the same fixtures without importing answer keys into product code.

### C3 — continuity decisions

Own `src/story/memory/repair.ts`, `src/story/telling/gate.ts`, `tests/story-gate.test.ts`; A2 transfers `src/story/telling/write.ts` and `tests/story-checks-write.test.ts` only after acceptance.

Preserve rating, age and existing mandatory constraints. Report each ledger and route check independently as clean, finding, unavailable or inapplicable. Distinguish successful repair, no change and repair failure. Prevent a missing check from being counted as clean. Keep noncritical editorial failures available for review. Do not introduce new blanket holds or extra paid passes. Where a hard, deterministic invariant is established, verify the final output through the existing mandatory path. Escalate any proposed new blocking category to the owner with examples and wait-cost evidence.

Prove: one unavailable checker while the other passes; unresolved contradiction; unchanged legacy chapter; successful repair followed by a failed mandatory check. Run owned specs and `tests/story-memory.test.ts`. Forward any new reservation requirement to the lead.

### C4 — inspect the writer's context

Own `src/story/telling/context.ts`, `tests/story-director-v2.test.ts`; prefer a test-only diagnostic using existing outputs. Read `src/story/director.ts`, `src/story/memory/recall.ts`, C1/C2.

Trace one paired choice through the chapter brief and assembled context. Identify source pin, permitted character knowledge, relationship changes, unresolved obligations, immediate scene and recent prose. For each expected item report included, excluded with reason, or unknown; show estimated token allocation when available. Mark exact counts and estimates separately. Compare expected beats with realized prose using evidence references. No raw reader text in telemetry, no new reader-facing inspector, no widening of context. Verify hidden knowledge remains absent and a due obligation can be traced.

### C5 — one demonstrated narrative improvement per dispatch

`@defect`: lead supplies a failed C1/C2/C4 case, baseline and strictly bounded change. Choose exactly one: missing obligation in the brief, knowledge scoping in recall, or failure to realize an existing beat. Own only the selected module (`src/story/director.ts`, `src/story/memory/recall.ts` or `src/story/telling/context.ts`) and its matching tests. Reuse existing flags, ledgers, plans and rules. A new persistent schema or character agent needs a separate decision.

Prove the failing case and another plan, preserve unrelated choices, historical replay and token limits. Re-run C1/C2 and B4 comparison as applicable. If prompt behavior changes, require B5 before promotion. Report whether the change improves reader experience as unknown until F2/F3.

### C6 — retrieval experiment

Own `tests/world-passage-index.test.ts` and a comparison artifact. Read `src/world/passage-index.ts`, `src/agents/tools/world.ts`, C2. Use synthetic passages and deterministic test vectors only. Compare lexical, vector and combined retrieval on identical queries at fixed top-k. Record recall, wrong passages, chronology/knower violations, query time and missing cost evidence. Verify opt-out, restricted views and revoked index behavior. Synthetic vectors test plumbing only. Do not enable semantic search, embed real books or transmit reader queries. A live experiment requires explicit privacy approval and a separate capped evaluation.

## Phase 4 — cost and reader performance

**Decision:** distinguish strict site reservations from fairness allowances and measure the effect of preparing unused prose. D10–D11. Exit: accounting reconciles and slow responses cannot pile up in the reader.

### D1 — cost contract

Read `src/llm/spend.ts`, `src/llm/budget.ts`, `src/keys/run.ts`, `src/story/service.ts`, `tests/byok-story.test.ts`, `tests/spend.test.ts`. Trace site, reader share, reader-supplied key, book, retries, concurrent acts and speculative branches. For each give owner, unit, window, admission predicate, settled/held amounts, expiry and unknown-cost treatment. Show two concurrent timelines near a cap. Identify intentional allowances. Report a strict-cap option and consequences for a first chapter larger than the allowance. No policy change.

### D2 — implement only an approved limit

`@limits`: owner chooses exact payer scope, window, strictness, rounding and oversize behavior. Obtain the `service.ts` lock from the lead after any A2 estimate changes. Own only the D1-identified subset of `src/llm/spend.ts`, `src/llm/budget.ts`, `src/keys/run.ts`, `src/story/service.ts` plus `tests/spend.test.ts` and `tests/byok-story.test.ts`.

For a strict shared limit, serialize admission and reservation under the correct payer identity, account for outstanding work, settle or release once and handle expired reservations explicitly. Keep independent payers independent. Verify two simultaneous admits, refusal, timeout recovery and retry. Run owned specs and `tests/story-budget-pause.test.ts`. Do not change live limits or claim exact provider billing when charge evidence is missing.

### D3 — reconciled baseline

Own `tests/cost-report.test.ts`, `tests/reading-report.test.ts` and a report artifact. Read `src/story/cost-report.ts`, `src/story/reading-report.ts`, `docs/MEASUREMENT.md`. Use synthetic rows to reproduce chosen, unused, pending, planning, shelf, retries, unknown and unpriced classifications. Keep overlapping categories out of additive totals. Verify zero reconciliation difference and a missing-price warning. Show opening/later p50 and p95 with sample and missing counts. Preserve the settled cohort definition including spend from unfinished starts. Zero finishes has no numeric unit cost. No new collection.

### D4 — reader request scheduling

Own `app/t/[slug]/read/Reader.tsx`, `tests/reader-live-edge.test.ts`, `tests/reader-audit-status.test.ts`. First reproduce a slow response with a fake clock; trace choice reconciliation, visibility changes, unavailable states and ending artwork. If framework serialization already prevents overlap, document it and avoid unnecessary changes.

Allow one active status read per edition, coalesce refresh requests, keep stale-result rejection, bound retry delay and reschedule after completion. Preserve immediate refresh on return, existing settled cadence, focus recovery, choice submission and ending stop conditions. Do not swallow a choice awaiting reconciliation. Extract scheduling only if it reduces state ownership. Test slow, failed and late responses, navigation, hidden tabs and recovery. Browser-check desktop/mobile with synthetic data and report console/network errors. No new visual design or transport.

### D5 — write-ahead economics

Own an offline comparison artifact; no runtime edits. Read `src/story/play.ts`, `src/story/service.ts`, `src/story/shelf.ts`, D3 and roadmap S8. Identify current behavior separately for prepared openings and later branches. Replay the same seeded route distribution under current behavior, briefs-only, chosen-only and selective preparation. Count useful/unused work, peak outstanding reservations and projected wait with assumptions. Show sensitivity to reader speed and completion rate. Keep measured and simulated values separate. Recommend a change only if it preserves release controls and improves the cost/wait trade-off. A runtime policy change needs a separate approval.

## Phase 5 — operational readiness

**Decision:** historical replay, privacy and service recovery are separate obligations. D12–D13. Exit: E5 records what was restored locally; E6 supplies separate cloud evidence.

### E1 — snapshot compatibility

Own `src/world/snapshot.ts`, `tests/world-snapshot.test.ts`, `tests/story-pins.test.ts`. Read `src/world/projection.ts`, `src/story/store.ts`, historical migrations. Compare legacy serialized snapshots, current replay and pinned story material after a later world edit. Measure replay time and operation count on a synthetic larger world before proposing projection changes.

Validate the persisted shape at the existing read boundary. Preserve documented legacy formats. If a format marker is needed, support older reads first and verify mixed-version behavior. Reject unknown formats safely; rebuild only from supported complete history with equivalent pinned semantics. Never fall back to the latest live world or overwrite historical logs. Test malformed, old and future versions and concurrent reads. Report any migration to the lead.

### E2 — rights and lifecycle inventory

Read `src/privacy/retention.ts`, `src/publishing/`, `docs/AUTH.md`, `docs/MEASUREMENT.md`, `tests/account-erasure.test.ts`, `tests/rights-guard-race.test.ts`. Produce one row per manuscript, extracted fact, snapshot, model text, model cost, vector, reader choice, edition, image and backup. Record owner, storage, processor, visibility, retention, deletion, references that prevent deletion and restore behavior. Trace withdrawal and re-publication against a pinned edition. Separate implemented checks, operational prerequisites and policy questions. No personal data, credentials or live queries. Forward gaps to E4/E5.

### E3 — recovery protocol

Read `docs/DEPLOY.md` recovery inventory, known rehearsal limitations, `cloudflare/worker.ts`, `wrangler.jsonc` and migration metadata. Produce an operator checklist for a synthetic source, pinned world, edition, pending job, account and media object. Include exact isolation checks, data reconciliation, service start order, queue quiescence, stale-delivery handling, browser verification, rollback and cleanup. Inherit documented recovery targets; do not invent new ones. Separate local proof from cloud-only operations. Do not run the live commands in the deployment guide.

### E4 — minimum operating signals

Own `docs/DEPLOY.md` and, only if needed, a lead-assigned read-only report with matching tests. Read A7 outcomes, D3 and E2. Use existing logs and aggregates first. Document how to see oldest eligible work, expired claims, retry exhaustion, mandatory checks unavailable, privacy-cleanup failures, count of unpriced calls and spend reconciliation. For each signal specify owner, trigger, allowed diagnostic, response and evidence of recovery. Separate paused work from abandoned work. Avoid raw prompts, reader identifiers and high-cardinality labels. Validate each query on synthetic healthy and failed rows. No live alerts or account configuration.

### E5 — local recovery rehearsal

Lead only, isolated fixtures and local services. Verify scratch targets and blocked external egress before each restore. Use E3's checklist and stop if isolation cannot be proven. Restore a synthetic world with a prior version, a reader edition, artwork and an interrupted job. Compare identifiers, pins, operations, story state, chosen chapter and cost evidence; exercise a missing image and replay one duplicate delivery. Verify withdrawn content stays withdrawn and expired text stays scrubbed. Open the restored edition locally and advance one choice using stubs. Record elapsed time, lost data, discrepancies, recovery actions and cleanup. A local media double proves application behavior only.

### E6 — service recovery sign-off

`@cloud`: owner supplies explicit environment, permitted actions, cost ceiling, service window, rollback authority and stop criteria. Operator verifies independent recovery material, R2 restoration, database point-in-time restore, queue reconciliation, runtime connectivity, routing and return to prior configuration. Compare measured recovery time and data loss with the accepted targets. No live traffic switch without separate approval. Record unresolved items; a database-only restore is partial.

## Phase 6 — reader evidence

**Decision:** evaluate literary experience independently of engine completion. D09, D11 and D14. Exit: actual observations, uncertainty and next action are recorded separately from simulation.

### F1 — preserve the pilot contract

Own an offline protocol artifact. Read `docs/BETA-PILOT.md`, `docs/MEASUREMENT.md`, `plan/roadmap-next/phase2-3.md` and `src/story/reading-report.ts`. Reconcile older wording with the settled owner gate. Use the original five invitees; non-starters count against the gate. Require at least three first-story finishes within 168 hours of starting and at least two different-story starts within 168 hours of their respective finishes. Keep pending windows pending. The owner records the verdict; aggregate reports corroborate it. Do not assume a pilot is pending or repeat one already completed. No new tracking or invitations.

### F2 — blind literary evaluation

Own an offline evaluation packet. Use C1's paired routes and B4's split rules. Randomize labels and counterbalance order. Hold plan, world pin, starting scene and generation settings constant except for the tested factor. Score voice, coherence, intentional choice, delayed consequences, ending payoff and source fidelity separately. Ask evaluators to identify supporting passages, uncertainty and disagreements. Use synthetic or authorized material only. Keep this separate from the existing owner-approved reader questions. Deliver a blank rubric and one worked synthetic example; no fabricated participant judgments.

### F3 — authorized observations

`@pilot`: owner confirms existing evidence or separately authorizes recruitment, consent, timing, applicable privacy notice, budget and stop rules. Owner conducts the approved pilot. Record de-identified counts, release dates during the pilot, missing observations and windows still open. Keep literary judgments distinct from observed behavior. Never use the five-person sample to claim population-level significance.

### F4 — decision from evidence

Use F3 and D3 to distinguish difficulty starting, slow generation, weak consequences, loss of continuity and unsatisfying endings. Report confidence and competing explanations. Recommend one next change with a baseline, expected movement, guardrail and repeatable test. If evidence is missing, recommend the smallest measurement that would resolve the uncertainty. Report the owner gate separately and preserve any existing roadmap pause.
