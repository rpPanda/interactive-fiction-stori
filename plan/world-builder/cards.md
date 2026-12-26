# Dispatch board and work orders

This file defines scope and dependencies. Record live state in [progress](progress.md) and coordinate through the [blackboard](blackboard.md). Never change a prerequisite to make a blocked task appear ready.

Use `WB-` on dispatch. All cards start unaccepted. A comma means **all** named cards must pass. `G` denotes an integrated [phase gate](verification.md); proof letters denote scenarios there. Phase is the latest integration target. Work may start earlier against accepted inputs. Shared files always have one writer. The lead integrates boundaries, runs full checks and records acceptance. No agent publishes, deploys or spends money under this plan.

| ID | Phase | Needs | Owner and exclusive output | Proof |
|---|---:|---|---|---|
| L0 | 0 | — | Lead: baseline, lock register, existing routes and compatibility | F,R |
| X0 | 0 | L0 | Verification: isolated worlds and deterministic adapters | F |
| D1 | 0 | L0 | Design: desktop and mobile walkthroughs, old-to-new navigation | U |
| F1 | 1 | G0 | State: original world, revision, provenance and access contracts | F,N |
| B1 | 1 | G0 | Provider: consent, payer, model selection and spend protection | B |
| N1 | 1 | F1 | Editor: My worlds, shell, freeform capture and a rule | N,U |
| S1 | 1 | F1,B1 | Preview: temporary scene and two outcomes | S,U |
| J1 | 1 | N1,S1 | Lead: integrate sentence to saved experiment | J |
| N2 | 2 | G1 | Editor: links, index, states, search and history | N |
| I1 | 2 | G1 | Companion: Interview sessions, preferences and proposals | I |
| M1 | 2 | G0 | Documents: local format readers and preview fixtures only | M |
| M2 | 2 | M1,N2,B1 | Ingestion: source hierarchy, review, checkpoint and replacement | M |
| M3 | 2 | M2 | Library: curated edition discovery and import | L |
| T1 | 2 | F1 | State: parent pins, historical cuts and author branches | T |
| V1 | 2 | F1 | Assets: private media library, approval and references | V |
| A1 | 2 | V1,N2 | Maps: uploaded map, place links and layers | A |
| A2 | 2 | N2,T1 | Atlas: relationship and time views, common inspector | A,T |
| V2 | 2 | V1,B1,G1 | Art: optional studies, approved direction and look preview | V |
| J2 | 2 | I1,M3,A1,A2,V2 | Lead: integrate all entry paths and shared decisions | J,M |
| T2 | 3 | G2 | Atlas: knowledge filters, branch comparison and timeline UI | T,A |
| I2 | 3 | G2 | Jobs: optional background research and activity | I,B |
| Q1 | 3 | G2 | Editorial: qualitative review and evidence links | Q |
| C1 | 3 | G2 | Policy: freedom semantics and enforced bounds | C |
| C2 | 3 | C1,T2 | Direction: invitation editor, settings and reader projection | C,U |
| O1 | 3 | G2 | Stories: requests, candidate review, collections and order | O |
| S2 | 3 | Q1,C2,O1 | Preview: bounded simulations, replay and comparison | S,Q |
| J3 | 3 | I2,S2 | Lead: integrate author to reader and branch isolation | J,C |
| P1 | 4 | G3 | Release: eligibility, version binding, first/last title transaction | P |
| P2 | 4 | G3 | Catalogue: server queries, pagination and scale fixtures | D |
| P3 | 4 | G3 | Insights: aggregate events, feedback and suppression | H |
| P4 | 4 | P1,P2 | Discovery: world proof, public pages, search and resume | D,P,U |
| J4 | 4 | P3,P4 | Lead: verify visibility, catalogue and insights together | J,P,H |
| R1 | 5 | G4 | Operations: populated migration, recovery and legacy parity | R |
| R2 | 5 | G4 | Independent review: four human journeys and accessibility | J,U,R |

## Dispatch rules

- L0 lists current SHAs, working changes, active worktrees, named owners, resource limits, target files, test data and shared seams. Only start parallel writers after execution authority and isolation. One assigned worktree per writer, independent test databases and queue namespaces. Never repurpose a developer's active database.
- Lead owns shared routes, app shell integration, migration order, generated types, dependencies, global CSS, release switches and cross-cutting registration. Each worker owns its feature module, scoped styles and relevant specs. Agree paths at dispatch against current code. If two tasks need the same file, the lead owns the adapter or serialises them. A blocked boundary does not stop disjoint work.
- Before concurrent work agree the smallest typed inputs, outputs, errors and deterministic examples. Use the same accepted validation in live paths. An adapter fixture proves wiring only. Fixtures do not authorise paid calls or prove model quality.
- Each brief includes inputs, exact files, worktree, checks, budget/time cap and rollback. Report after two failed attempts. Return changed files, observed results and outstanding risks. Independent reviewer checks acceptance before dependants use the output. Only the lead runs full integrated suites.

## Phase 0 · Baseline

**L0.** Trace a manual correction through history, a book through processing, a candidate through approval, and a reader through an existing pin. Inventory hard-coded source prerequisites and supported fidelity values. Map each legacy action to a destination. Record AR/RX overlap, external approvals and pre-existing failures. Name the owner for every unresolved compatibility edge.

**X0 and D1 in parallel.** X0 builds the four scenario fixtures in [verification](verification.md), provider call recorder, failure controls and private/public actors. D1 reviews current UI with editing on and off, then walks the [design sketches](design.md) through empty, dense, error and returning states. Confirm mobile capture and return paths. No production UI change in this phase.

## Phase 1 · First complete private journey

**F1 and B1 in parallel.** F1 proves original authorship without a book and a first approved rule with reversible history. Establish identity, revision conflict, scope and state checks from [architecture](architecture.md). B1 extends existing settings and budgets for scoped tasks; prove explicit consent and no fallback across payers. M1 may start isolated document work now.

**N1 and S1 in parallel once ready.** N1 owns private draft creation, resume, saved status, one linked rule and accessible entry. S1 owns a scoped experiment, manual outcome editing, optional generated scene, trace, discard and save. Agree a single selection input and return location. Neither writes live reader state.

**J1.** Wire the shared selection, apply an author change, try both choices, discard one run, save another, close, reopen on mobile and resume on desktop. Obtain human judgement of the result before increasing scope. Keep legacy author routes available.

## Phase 2 · Workstreams that share a world

**N2.** Complete the [Notebook](notebook.md), including search, aliases, typed links, merges, archive recovery, contradiction resolutions, stale saves and decision history. Own shared approval semantics; other workstreams consume them.

**I1.** Build the [Interview](interview.md) against the F1 proposal contract. Scope selected context, three modes, skip and close, preference deletion, batch review and evidence links. N2 owns the application of changes; J2 proves the joined behaviour.

**M1 → M2 → M3.** M1 proves parsing and bounded failure for each [format](imports.md) independently of the app. M2 owns intake, disclosure, multi-file status, hierarchy, reimport, affected facts and recovery. M3 supplies reviewed edition metadata and selection through M2. Real catalogue acquisition waits for operator terms review. Local fixtures permit integration testing.

**T1 → A2.** T1 proves isolation and time semantics before branch-dependent UI. A2 owns the Atlas frame, date selection, relationship graph, accessible list and return to evidence. Preserve the chapter chart. Agree inspector inputs with A1 before parallel UI work.

**V1 → A1 and V2.** V1 creates the common asset lifecycle, private board and approved reference records. A1 uses it for reference maps and pins only. V2 handles paid concept studies and look integration; coordinate illustration ownership with RX. Use [Atlas](atlas.md) as the acceptance contract. No duplicate upload or image pipeline.

**J2.** Change one name from a reviewed import, inspect the same identity in the Notebook, Interview evidence, timeline, selected place and visual references. Replace the source. Check the correction survives. Repeat on a no-provider original world. Connect only tested capabilities.

## Phase 3 · Direction and rehearsal

**T2, I2, Q1, C1 and O1 parallel.** T2 adds viewpoint, alternate history creation and comparison. I2 adds opt-in jobs with scoped activity and cancellation. Q1 adds all seven [editorial lenses](world-quality.md). C1 maps each [author promise](reader-control.md) to an enforceable path or visible guidance and tests existing values. O1 organises requests, independent titles, collections and series without changing the public predicate.

**C2 → S2.** C2 composes the invitation builder, defaults and live effective choices, reusing RX previews. S2 consumes C2 policy, Q1 references and O1 premises in a sandbox. Compare refusal, different knowledge and delayed consequences. Preserve cost and privacy boundaries even when multiple jobs finish together.

**J3.** Trace an original and alternate opening through planner, choice, later chapter, journal and ending. Verify an existing reader remains pinned. A missing enforcement path blocks the relevant promise and G3; never substitute a prompt instruction for a hard check.

## Phase 4 · Public experience

**P1, P2 and P3 parallel.** Agree a single eligibility contract first. P1 proves private first-title staging, atomic exposure, last-title withdrawal and revocation. P2 works on projections, ordering, indexes and bounded queries with fixtures; apply P1 checks before count and page in integration. P3 owns consent, minimal event definitions, suppression and private creator reporting. No real tracking until approved.

**P4 → J4.** P4 delivers [public discovery](publishing.md), proof before release, search, creator credits, collections and private resume. J4 compares actual authorised results to the proof and verifies that unlisting removes every new public entry path even with cached data.

## Phase 5 · Rehearse and review

**R1 and R2 parallel on the same integrated revision, isolated data.** R1 rehearses migration, pause, rollback and a forward repair. Compare old and new routes action by action, including unfinished jobs, pinned editions and read-only mode. R2 repeats the human scenarios and accessibility checks independently. The lead resolves findings, reruns affected checks and submits G5 evidence. Do not delete old routes, deploy or enable paid work as a side effect of acceptance.
