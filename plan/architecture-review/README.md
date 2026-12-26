# ifstori architecture improvement plan — orchestrator entry point

> **Implemented. Do not re-run these cards.** Noted 26 December 2026; the [integrated verdict](../../docs/ar/L9-verdict.md) of 25 December is the record: 32 cards accepted, D2 and E6 deferred by the owner, F3 and F4 waiting on reader observations. The text below is the original plan.

Prepared 25 December 2026 from the review of `main` at `3a1ceeb`. **Planning only.** No card has been executed by this plan. Use `AR` as the project prefix in dispatches. The six phases below describe outcomes. Schedule individual cards by prerequisites, including across phases.

**Goal:** a reader can start a safe, complete opening, make choices that matter, return to a consistent edition, and reach an ending at sustainable cost. Preserve the demo's modular Next.js application, PostgreSQL logs and projections, Cloudflare queue and existing model adapters. Do not start a platform rewrite.

## Start here

1. Read this file, [the work orders](cards.md) and [decision evidence](evidence.md). Load only the relevant card and references into each worker. The board below is authoritative for dependencies; the card is authoritative for allowed changes. A discrepancy blocks that card.
2. Recheck the checkout against the review revision and `AGENTS.md`. Inspect [existing execution rules](../roadmap/EXECUTION.md), [newer lead decisions](../roadmap-next/phase2-3.md) and [settled constraints](../roadmap-next/phase4-5.md). Newer decisions supersede older ones on the same subject. The AR phases are independent of those roadmap numbers. Never reopen, duplicate or silently relax an existing owner gate.
3. Complete `L0`. Start available first-wave cards immediately afterward. Do not run the implementation from this planning request alone. On execution, get the approved base and local integration scope before branching. The old review SHA is evidence, never an instruction to reset.
4. End each dispatch with a review and a recorded result. The lead alone advances the board, resolves cross-card decisions and reports to the owner. No continuous agent chatter, polling loops or dependency guesses.

## Dispatch board

`L` lead, `S` state/cost/safety implementer, `B` bounded implementation, `R` read-only investigation, `O` owner/operator. `@` denotes a separate authorization or evidence gate explained on the card. All model/network spend defaults to zero. The unlocked cards below describe available parallelism, not a requirement to launch every agent simultaneously.

| ID | Phase | Needs | Role | Output |
|---|---:|---|---|---|
| L0 | 0 | - | L | Verified baseline, owner locks, contracts and isolated test resources |
| A1 | 1 | L0 | S | Release-path regression tests |
| A2 | 1 | A1 | S | Mandatory opening checks, final-text acceptance |
| A3 | 1 | A1 | S | Candidate completion and publication guard |
| A4 | 1 | L0 | R | Work-kind failure and recovery matrix |
| A5 | 1 | A4 | S | Recoverable dispatch and bounded retry outcomes |
| A6 | 1 | A4 | S | Resumable build units and ownership checks |
| A7 | 1 | A5,A6 | S | Scheduled reconciliation and dead-letter configuration |
| A8 | 1 | A2,A3,A7 | L | Integrated interruption and publication tests |
| B1 | 2 | L0 | B | Evaluation inventory and freshness report |
| B2 | 2 | L0 | R | Showrunner failure classification |
| B3 | 2 | B2,@repro | S | Smallest verified showrunner correction |
| B4 | 2 | B1 | B | Repeatable comparison and promotion rules |
| B5 | 2 | B4,@paid | L | Version-matched model comparison |
| C1 | 3 | L0 | B | Paired route and consequence rubric |
| C2 | 3 | L0 | B | Source and character knowledge benchmark |
| C3 | 3 | A2 | S | Continuity outcome classification |
| C4 | 3 | C1,C2 | S | Offline context and obligation inspection |
| C5 | 3 | C4,C3,B4,@defect | S | Narrow evidence-backed narrative change |
| C6 | 3 | C2,B4 | B | Retrieval comparison on synthetic data |
| D1 | 4 | L0 | R | Payer and reservation contract |
| D2 | 4 | D1,@limits | S | Atomic enforcement for approved strict limits |
| D3 | 4 | L0 | B | Cost and latency baseline |
| D4 | 4 | L0 | S | Reader polling concurrency and recovery |
| D5 | 4 | D3,A8 | B | Offline write-ahead comparison |
| E1 | 5 | L0 | S | Snapshot compatibility and historical replay |
| E2 | 5 | L0 | R | Personal data, rights and deletion inventory |
| E3 | 5 | L0 | R | Recovery rehearsal protocol and missing controls |
| E4 | 5 | A7,E2,D3 | B | Operational health signals and response guide |
| E5 | 5 | E1,E3,E4,A8 | L | Local recovery rehearsal |
| E6 | 5 | E5,@cloud | O | Separate authorized service recovery drill |
| F1 | 6 | L0 | B | Reader study protocol and denominator definitions |
| F2 | 6 | F1,C1,B4 | B | Blind literary and agency comparison packet |
| F3 | 6 | F2,A8,E5,@pilot | O | Observed reader results |
| F4 | 6 | F3,D3 | L | Evidence-based next investment decision |
| L9 | 0 | A8,B4,C3,C4,C6,D4,D5,E5,F2 | L | Integrated engineering verdict and separate outstanding gates |

### How to parallelize

- **First dispatch after L0:** A1, A4, B1, B2, C1, C2, D1, D3, D4, E1, E2, E3, F1. Start A1/A4 first for the longest reliability chain, and B1/C1/C2 for narrative evidence. Use idle capacity for read-only cards. There are 13 independent starts.
- **As results land:** A1 unlocks A2 and A3 together. A4 unlocks A5 and A6 together. B1 unlocks B4; C1+C2 unlock C4. A2 unlocks C3. B4 unlocks F2 with C1 and C6 with C2. Never wait for a whole wave to finish before dispatching a ready card.
- **Converge:** A5+A6 → A7 → A8 with A2+A3. A7 also unlocks E4 with E2+D3. A8 lets D5 and, once E1/E3/E4 are ready, E5 proceed independently. E5 unlocks the final local verdict when the remaining required cards are accepted.
- **Conditional lanes:** B3, B5, C5, D2, E6 and F3–F4 can stay gated. A paid comparison must identify the exact candidate SHA including any applicable fixes. Do not treat an unrun check as a pass. If a conditional implementation enters the integration branch, its review and checks become mandatory for L9. A known unresolved critical failure blocks release even if engineering preparation finishes.
- **Capacity:** start with at most four active writers, two investigations and two reviewers, reduce when database connections, worktree disk or provider limits demand it. These are suggested ceilings. Prefer reviews that unlock dependents over opening more work. No two writers may own the same path. This schedule is a dependency graph, not a time estimate.

### Dispatch algorithm and lock transfers

On each result, approval or review event:

1. Validate the handoff and update the row. Dispatch a fresh reviewer for completed work. On acceptance, release its paths only after the integrated checks pass or the read-only artifact is recorded.
2. For each waiting card, require **every** listed ID accepted, **every** `@` gate evidenced, and the input contracts unchanged. Acquire the complete path list together. If any lock is busy, leave the card waiting and consider the next. Also lock shared test resources, migration numbering and unique preview ports.
3. Fill free slots in the priority order above. For example, start A1, B1, C1 and C2 as writers beside A4 and B2 as investigators. If A4 returns before a writer slot frees, review it immediately; start A5/A6 as slots free. When no work is runnable, report the exact missing input and end the turn. Resume on a completion event or owner decision.
4. If a predecessor changes after acceptance, record the new revision, mark its downstream results stale, and recheck the affected contracts before reusing them. An accepted investigation unlocks only what its evidence supports.

| Shared surface | Exclusive order |
|---|---|
| Writer tests, candidate tests | A1 returns two independent patches → A2 owns writer tests, A3 candidate tests → A2 hands writer tests to C3. |
| `src/story/telling/write.ts` | A2 → C3. If C3 lands after A8, repeat A8's publication checks on the combined revision. |
| `src/story/service.ts` | Lead: A2 reservation changes and A5 producer changes in separate reviewed commits → D2. No concurrent budget edits. |
| Builder and dispatch boundary | A4 confirms the exact work result interface. Lead lands any required shared signature first. A5 owns callers; A6 owns runner; A7 owns scheduled delivery. |
| Evaluation fixtures | C1 and C2 own separate tests. C4, C6 and F2 consume immutable case exports or lead-supplied excerpts. No runtime imports of test keys. |
| Reports and deployment docs | B1 owns check reporting, D3 owns cost/reading tests, E3 is read-only, E4 owns operating instructions. |

If a task needs a producer outside its scope, assign a child ID such as `A5.1` on the coordinator board. Give it its own owner, paths, tests, cap and reviewer. Its parent stays unaccepted until all child results are integrated. Never create a child that depends on its unfinished parent.

## L0 — lead preflight and contracts

1. Record branch, clean integration base SHA, `git status -sb`, current instructions, available models, runtime version, installed dependencies, package scripts and relevant tests. Preserve unrelated changes including the existing `AGENTS.md` edit. Check current symbols with CodeGraph, then inspect any unindexed files. Mark a requirement already satisfied only with a cited implementation and passing test or reproduced evidence.
2. Use the harness's normal worktree location. Create one isolated integration checkout and a separate worktree per writer from the latest accepted integration SHA containing its dependencies. Suggested local branches `ar/integration` and `ar/<id>-<attempt>`. Never write in the owner's checkout during execution. No destructive cleanup. Confirm branch source, target and deploy path before integrating. No push, merge to `main`, deploy or live access.
3. Run the repository's CI-equivalent baseline in isolation. Use local disposable Postgres databases only; migration, type generation and browser checks each need a verified scratch target. Confirm test setup and database naming are safe for parallel runs; serialize DB checks if isolation is uncertain. No shared `eoo`, remote DB, real keys, email, live queues, paid APIs or external data. Do not run `db:types` against its hard-coded default. No paid credits inherited from a previous plan.
4. Pin the following interfaces in the dispatch log by naming existing functions/fields on the actual base. Treat the descriptions as observable requirements, not mandatory new types. If a missing field requires persistence, the lead assigns one migration owner and updates downstream briefs before dispatch. No worker invents an alternative.

| Contract | Producer → consumers | Required agreement |
|---|---|---|
| Opening acceptance | A2 → A3,A8,C3 | A2 owns the writer and evidence of mandatory acceptance for the final stored text. A3 reads that evidence, completed opening and required first offer in a transaction. Agree on the exact existing fields or a minimal new field before parallel edits. A void return never means success. |
| Work result | A6 → A5,A7,A8 | Identify work by domain ID and current stage/attempt. Distinguish complete, held by another worker, waiting on budget/user, retryable interruption and terminal failure. Agree on data returned by the runner, retry clock and authority for stale work. |
| Evaluation record | B1 → B4,B5,C5,C6,F2 | Revision, set and prompt versions, model settings, split, graded passes/failures, errors, ungraded, cost, elapsed time and stop reason. Missing data stays unknown. |
| Narrative evidence | C1,C2 → C4,C5,F2 | Synthetic case ID, world pin, chapter, allowed facts and knower, choice, expected effect and due point, actual evidence, verdict and uncertainty. Keep expected answers outside runtime imports. |
| Measurement | D1,D3 → D2,D5,E4,F4 | Name payer, time window, cohort, currency units and denominator. Keep observed finishes, generated endings and simulations separate. |

5. Allocate shared writes centrally: lead alone owns `package.json`, lockfiles, generated `src/db/types.ts`, migration numbers, shared fixtures, CI workflows, integration-only adapters and cross-card documentation. Allocate additive SQL files in order after checking the latest migration; never edit applied migrations. Review erasure, retention, locks, compatibility and rollback first. If parallel cards need the same contract, land a minimal shared prerequisite in integration first or serialize them. No placeholder implementations.
6. Record the initial ready set and hand out the first briefs. A local baseline failure is a separate issue: capture exact failing command and evidence, block affected checks, and proceed with independent work.

## Communication and quality controls

**One durable coordinator record.** At execution time the lead keeps a single board in the harness's project notes or an approved session artifact outside the source tree. Record its location for restarts. No concurrent edits by workers. One row per card:

```text
ID | state | dependencies + accepted SHAs | owner/session | worktree/base
locked paths | contract revision | started/deadline | result SHA or artifact
checks/evidence | reviewer/verdict | blockers | next action
```

States: `waiting → ready → running → review → accepted`; `blocked`, `gated`, `superseded` require a reason. `accepted` for code means reviewed and integrated, with ancestry and focused checks verified. For an investigation it means an independently checked artifact has been delivered to the lead. Mark an already implemented card accepted only after verification. On restart, reconcile actual refs, worktrees and results before reassigning anything.

**Message routing.** Workers send `BLOCKED <ID> | expected | observed | proof | smallest decision needed | affected IDs` to the lead and stop on missing ownership, scope, contract, money or policy. The lead forwards a numbered decision with the evidence to every affected worker and reviewer, records acknowledgements, and rebases or restarts stale work. Never rely on another agent's private chat. Only the lead contacts the owner. Preserve working results when a session ends.

**Roles.** Follow the newer roadmap pairing when available and authorized: Luna for state, concurrency and cost; Haiku for bounded tasks. Cross-review with the other model in a fresh read-only session. Use `explore` for R, `implementer` for writers and `reviewer` for reviews. Confirm configured models before execution. If the required pairing is unavailable, flag it; do not silently substitute. Keep model selection in the harness within current permissions. The orchestrator owns integration and judgment calls. No recursive delegation.

**Copy this brief for each dispatch.** Replace every bracket; attach the card text and relevant evidence directly. If a card lists several files, lock only the subset needed. Split any task exceeding the cap into a test/reproduction task and one implementation per seam, linked by prerequisites.

```text
AR-[ID], attempt [N]. Role/model [resolved]. Deadline [time]; paid/external budget $0.
Objective [one sentence]. Base [SHA]; checkout [path]; local branch [name].
Accepted inputs [IDs, SHAs, artifact excerpts]. Contract [revision and exact fields].
Read [instructions, nearest package, current symbols, tests, applicable installed Next.js guide].
Own ONLY [literal path list including tests]. Read-only dependencies [list].
Do in order [card steps]. Preserve [invariants]. Out of scope [list].
Prove [test names, exact commands and expected result]. Stop and report after two failed
attempts, on a new shared seam, or before any external action. Never weaken a gate.
No push, deployment, shared database, production, real email, paid calls or unapproved files.
Return [handoff below]; if authorized, commit only owned files locally as "AR-[ID]: [goal]".
```

Suggested caps: 15 minutes R, 30 B, 45 S, 15 review. Report progress by milestone; stop after 20 minutes without output or at the cap. Send long commands to background and use completion notifications. A review rejection goes back to the same owner for up to two bounded fix rounds. Escalate unresolved findings.

```text
DONE/BLOCKED <ID> | base → SHA or read-only artifact
Changed paths | contract consumed/produced | behavior before → after
Checks: command, counts, failed/skipped, stub/local/live | evidence location
Risks, rollback, decisions needed | downstream IDs and exact facts to forward
```

**Checks for every card.** For a bug, reproduce before changing behavior; for a feature, prove its main contract and a meaningful failure. Read the installed framework guide before code changes. Apply relevant skills for database, AI, UI and debugging tasks; UI briefs include `impeccable` and `web-ui-verification`. Writers run `npm test -- <exact specs>` for touched behavior, `npx eslint <changed TS/TSX files>`, `npm run typecheck`, repository format checks if configured, and `git diff --check`. No full suite per worker. R and docs-only cards verify paths, evidence and internal links. Reviewers check the actual diff against scope, compatibility, failure behavior, tests, privacy and unapproved writes. The lead reviews all high-impact seams personally.

**Integration.** Integrate one accepted diff at a time, verify ancestry, then run the affected seam tests on the combined result. Reject unexpected ownership changes. Retest affected dependents when a contract changes. Run one CI-equivalent full pass at each integrated release checkpoint, not per card: clean dependencies, `npm run lint`, `npm run typecheck`, `npm run db:migrate` on an empty scratch DB, `OPENAI_API_KEY=placeholder-not-a-key npm test`, `npm run build`. Run independently safe checks concurrently where supported. Add isolated Worker build/preview with test bindings for Worker changes; do not invoke remote resources or deploy. Record missing environment capabilities as unverified. Require browser evidence for changed visible behavior. Restore by reverting the isolated change through review; preserve logs, releases and historical operations. Avoid destructive schema rollback.

## L9 — what the final orchestrator delivers

- Integrated SHA and exact cards accepted, gated or blocked. List any unresolved risk, owner instruction and next action. Report local engineering readiness, model promotion, cloud readiness and pilot outcome separately.
- Evidence bundle: CI results, paired seam tests, recovery timeline, residual defects, evaluation freshness, cost denominators, privacy review, browser evidence and artifact locations. No personal data, credentials or raw production prose.
- **Stop release** on incomplete/unchecked new publication, lost accepted work without recovery, duplicate committed effects, broken historical replay, unapproved spending or missing mandatory checks. Hold any model/prompt promotion lacking its matched evidence. Hold wider rollout if recovery remains unproven. A successful local run cannot authorize deployment or invitations.
- Send a concise handoff with the board location, current refs, decisions and next ready IDs. Do not launch follow-on implementation, contact readers, spend, publish or alter production without the corresponding authority.
