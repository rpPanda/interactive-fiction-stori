# Reader experience — orchestrator entry point

> **Implemented. Do not re-run these cards.** Noted 26 December 2026: `RX-` implementation commits through L9 are on `main`, and [DEPLOY.md](../../docs/DEPLOY.md) records migrations `0049`–`0051` and their rollback. No integrated verdict file was found in the repository, so review results, conditional extensions and production rollout are not confirmed here. The text below is the original plan.

Prepared 25 December 2026 against `main` at `791b1c52`. **Plan only. All cards start unaccepted.** Prefix dispatches with `RX-`. This is a separate frontend-led project alongside [architecture review](../architecture-review/README.md) (AR). Never reset to the review SHA. The user requested the plan; get execution authority before starting writers.

**Success:** an author can publish a book with a recognizable voice, appearance, illustrations and interludes. A reader can open it with minimal setup, choose, wait up to two minutes, leave, return to the right words and finish it. The author controls atmosphere; the reader controls comfort and narrative choices. A slow model, absent image or declined activity cannot prevent reading.

### Start here

1. Read this file, [the product and interface contract](experience.md), [work orders](cards.md) and [acceptance suite](verification.md). These are one plan. The board controls prerequisites, the contract controls behavior, the cards control ownership, the suite controls acceptance. Stop the affected card on disagreement. Supply relevant excerpts directly to each agent.
2. Read current `AGENTS.md`, `PRODUCT.md`, `DESIGN.md` (especially The reading page), [prior UI work](../reading-ui-upgrade.md), [execution rules](../roadmap/EXECUTION.md) and newer owner decisions in `../roadmap-next/`. Check actual code. Older sample briefs mention risk labels and losing; current product rules forbid both. Preserve newer instructions and owner gates. Avoid changing the architecture plan.
3. Complete L0. Progress by accepted inputs, never by elapsed time. The first useful delivery **R1** is a better wait for existing books, independently of database changes. **R2** adds authoring, preview and enforcement. **R3** adds selected original illustrations, contingent on operational safety. Local readiness, production authorization and measured reader outcomes are separate verdicts.

### Board

`L` orchestrator, `I` bounded implementer, `S` lead-supervised server/state work, `V` independent verifier. `@` is a gate below. All dependencies are AND. Named test IDs are defined in verification.md. Every changed UI also needs U. Every code card needs C.

| ID | Needs | Role | Deliverable | Proof |
|---|---|---|---|---|
| L0 | — | L | Baseline, resource locks, current contracts | B |
| F1 | L0 | I | Deterministic synthetic journey and clock | F |
| W1 | L0 | I | Wait state transitions | W |
| W2 | L0 | I | Touch, motion and canvas lifecycle | M |
| W3 | L0 | I | Safe memories and recap data | S |
| P1 | L0 | I | Validated experience and preset catalogue | P |
| T1 | L0 | V | Timing and release evidence inventory | T |
| W4 | W3,P1 | I | In-book interlude layouts and variants | I |
| W5 | W1,W2,W4,F1,@reader | L | Reader integration, return and recovery | W,I,H |
| W6 | W5 | I | Waiting-scene colours from the world's look, by day and night (owner, 25 December 2026) | I (colour) |
| R1 | W5,T1 | V | Integrated waiting journey | J1 |
| A1 | P1 | I | Author controls and preset comparison | A |
| A2 | P1,F1,W4 | I | Isolated story preview | V |
| D1 | P1,@schema | S | Immutable publication and edition data | D |
| D2 | D1,@publish | S | Candidate save and publish transaction | D,A |
| D3 | D1,@begin | S | Edition permissions, pin and mood | E,D |
| E1 | D3 | I | Minimal edition form and commissioned path | E |
| A3 | A1,A2,D2 | I | Candidate page, save and publish wiring | A,V |
| E2 | R1,D3,E1,A3,@reader | L | Connect live experience, first paint and reader | J2 |
| R2 | E2 | V | Integrated author → reader checkpoint | J2,C |
| G1 | P1,W3 | S | Illustration eligibility and safe brief | G |
| G2 | D1,G1,@art | S | Private assets, reservation and background draw | G,D |
| G3 | W4,G1 | I | Image arrival, fallback and collection layouts | G,I |
| G4 | R2,G2,G3,@reader | L | Enable production-capable local art path | J3 |
| R3 | G4 | V | Illustration checkpoint | J3,C |
| X1 | R2,T1,@latency | S | One measured latency improvement | T,W |
| X2 | R2,@notice | S | Optional chapter-ready notice | N |
| L9 | R2,T1,W6,G1,G3,@close | L | Final integrated verdict including all admitted extensions | Z |

R1 and R2 are required. Plan G1/G3 immediately when ready; pursue G2/G4 and R3 locally with fakes when @art clears. If blocked, explicitly mark original art incomplete, keep unsupported controls absent, and deliver R2 separately. X1/X2 are conditional. L9 must wait for **all admitted changes**, including R3 if G4 enters, and any corresponding rechecks. Keep unintegrated extensions off the release branch. No production spend implied.

### L0 — lead only

- Agree on the authorized local integration target, source, deploy path and worktree policy. Record `git status -sb`, `git rev-parse HEAD`, active AR owners and refs, runtime, scripts, installed test/browser capabilities, nearest instructions, version of Next and relevant guide paths under `node_modules/next/dist/docs/`. Preserve existing uncommitted files, including `AGENTS.md` and other plans. Use harness worktrees from the latest accepted SHA. Suggested local branches `rx/integration`, `rx/<id>-<attempt>`. No shared writer checkout.
- Run B. Inspect current CodeGraph symbols from the work orders, unindexed SQL, tests and sample URLs. Name the exact fields in the start, view, plate and policy contracts. Record a short contract revision in the board. Freeze the literal enum values in experience.md. Give components their agreed props and deterministic fixture examples. For unrelated branches use local typed examples; import shared code only from accepted commits. If a shared type must exist first, land it in a small reviewed producer card. No dummy runtime behavior.
- Reserve all actual changed files before dispatch, including test paths, generated outputs, migrations, ports and DBs. Lead owns package changes (none expected), DB types, integration-only adapters, shared docs and conflict resolution. One writer per path across both plans. If two cards discover a shared dependency, move it to one prerequisite and notify both. No silent file expansion.
- Record which features already exist and reproduce the two-minute path with a fake clock. Confirm a test account/guest, author and second viewer in an isolated DB. Mark browser, DB and service restrictions explicitly. No real books, providers, credentials, email or shared queues. Model and infrastructure spend $0.

### External locks and decisions

| Gate | Evidence the lead must record before dispatch |
|---|---|
| @reader | AR D4 owner releases `Reader.tsx`, status/action and poll tests at an identified revision or both leads reserve nonoverlapping work in sequence. Preserve single-flight reads, visibility, errors and backoff. If AR lands later, rerun W,H,J1,J2 on the combined revision. |
| @schema | Agree additive migration numbers, historical start/replay behavior, erasure and rollback with AR E1/E2; only a scratch DB. Check `db/migrations/` at dispatch. |
| @publish | AR A3 author-story writer releases paths or sequencing is agreed. Keep all opening/offer checks, rights and locks. Recheck A3 regressions after combining. |
| @begin | Lock pool, story start and settings files with AR writers; preserve begin-key idempotency, visibility, age, cost and world pins. |
| @art | Lead signs off existing or approved payer, reservation ceiling, deletion, private delivery and retry semantics with AR D1/D2, A4–A7, E2. Fakes only. Missing budget/rights means disabled. Separate explicit approval for live drawing. |
| @latency | T1 + AR D3/D5 identify a measured bottleneck and a safe intervention. AR owns shared writer/poller/verification changes unless reassigned. |
| @notice | Owner approves channel, consent, frequency, retention and delivery cost. Existing requested-story email consent does not cover each chapter. Local outbox only. |
| @close | Before scheduling L9, record `accepted` or `gated with reason` for each extension. If G2 was admitted, add R3 as a hard dependency; if X1 or X2 was admitted add each admitted ID. Require all children and corrections accepted on the combined revision. A blocked admitted change needs explicit removal from the release scope, proof it is absent and a fresh check of dependents. No in-flight dispatch, unresolved review or pending required evidence. |

An absent AR owner is a coordination issue only for a shared write. Confirm current base and explicit uncontested locks with the lead; do not require an entire other project to finish. Reconcile integration order again before release.

### Parallel dispatch and review

- First ready: F1, W1, W2, W3, P1, T1. With four writers start P1, W3, W1, F1 plus read-only T1; start W2 at first vacancy. W4 unlocks the reader and preview. Start A1, D1, G1 independently as soon as inputs allow. D2 and D3 can overlap with each other and preview if contracts are frozen. Keep G2 isolated until cost and privacy gates clear. Prioritize reviews on W4 → W5 and D1 → D2/D3. Dispatch on events, no polling. Suggested maximum four writers, two readers, two reviewers **across shared resources**, lower under contention.
- Reserve `Reader.tsx` W5 → E2 → G4 → optional X work. `WaitingType` and scene CSS W4 then W6 then G4; W2 owns the three effect implementations and a separate effect stylesheet if needed, then W6 takes them for colour only. W1 adds a dedicated transition spec. W4 adds a dedicated render spec. W5 alone updates the shared `tests/waiting-type.test.ts` after handoff. Keep existing call signatures and assertions passing in producer branches; when a change must be atomic, transfer the dependent file and tests to the integration card together. A1 owns author form internals, A2 preview internals, A3 parent wiring. D1 owns shared persistence types; D2 and D3 consume them. Shared tests and CSS require explicit transfer. One release candidate at a time: land R1 on a branch containing its prerequisites only; other reviewed work may advance in independent topic chains. Before acceptance replay each onto its intended integration line and rerun seam checks. Never expose an unfinished producer or clickable mock.
- Use configured `implementer` and fresh read-only `reviewer` roles per current repo rules and approved model pairing; verify actual availability. Lead handles contracts and integration personally. Smaller models receive one card, one path set and a test. Split large cards into `.1` test, `.2` implementation, `.3` connection if they exceed 30 minutes, three independent responsibilities or a safe review size. Each child has concrete tests and a reviewer; parent waits for every child. No recursive delegation. Stop after two failed attempts, 20 minutes without a log line or the agreed cap. Report exact blockers and continue unrelated tasks.
- Lead alone maintains a durable execution board outside the working tree: `ID | state | input SHAs | contract version | owner/model | branch/worktree | paths/resources | deadline | output SHA | checks/artifacts | reviewer | next`. States `waiting → ready → running → review → accepted`, or `blocked/gated/superseded` plus reason. An accepted topic SHA is usable by dependents on that line. Record integration SHA separately. Invalidate affected results if inputs change. On restart reconcile board, worktrees, actual refs and leases.

### Copy into each dispatch

```text
RX-[ID] attempt [n], [role/model], [absolute worktree], [base SHA], [deadline], $0.
Goal [one observable outcome]. Read AGENTS, package, applicable Next guide, [symbols/tests].
Inputs [contracts + accepted refs + relevant experience.md and verification.md excerpts].
Write only [exact files]. Do not modify [adjacent owners]. Keep [named invariants].
Steps [paste order]. Checks [literal focused commands, fixture, expected observations].
UI: impeccable and web-ui-verification per U. Preserve existing gates. No remote actions.
Stop and report after two failed attempts, resource conflict or missing contract. No push.
Return DONE/BLOCKED, changed paths, base/result SHA or patch, observed before/after,
commands with outcomes and skipped checks, artifact paths, risk, rollback, downstream notes.
```

Reviewer receives the same brief, diff base and evidence. Require `PASS` or `REWORK | severity | path:line | reproduction | required result`. Check for accidental scope, invalid tests, accessibility, data exposure, historical editions, unapproved costs and workarounds. Lead reruns seam tests after each integration, updates the board and releases locks. Never accept on worker self-report alone.
