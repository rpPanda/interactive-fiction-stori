# World builder · Live progress board

**Start here on every session.** [Work orders](cards.md) · [Gate criteria](verification.md) · [Shared blackboard](blackboard.md)

**The live board is the copy on branch `wb/integration`, in the lead's integration worktree.** Check `git worktree list` first. Once that branch exists, copies on `main` or card branches are stale snapshots.

Run `node plan/world-builder/status.mjs` in the coordination checkout. It calculates totals, phase progress, ready work, waiting dependencies, active reviews, blockers and gate candidates. It never writes files, starts work or awards a pass.

## Current handoff

| Field | Current value |
|---|---|
| Last event | E000 · board initialised; implementation has not started |
| Lead / session / last update UTC | Unclaimed |
| Coordination checkout | Integration worktree on `wb/integration`; record its absolute path at claim |
| Integration branch / revision / worktree | Unassigned; verify actual base before dispatch |
| Current objective | G0 · establish baseline, fixtures and design walkthrough |
| Next action | Claim L0; confirm resources and legacy coverage before assigning X0 and D1 |
| Awaiting owner / operator | No immediate decision; external processing, spend and release remain unauthorised |
| Last verified recovery point | None yet |

This handoff summarises the latest event. Rows below are authoritative. The lead updates the handoff, affected rows and [event log](blackboard.md#event-log) together at each transition. Keep one active lead. Workers use the blackboard protocol; no edits to duplicate boards in other worktrees.

## How to read and update

- `Queued` → `Active` → `Review` → `Accepted`. **Ready** is computed from accepted dependencies and passed gates. **Waiting** has an unmet dependency. Before claiming ready work check locks, capacity, external authorisations and usable inputs. A gate candidate still needs the integrated test.
- `Blocked` means a concrete impediment beyond normal sequencing. Name an accountable owner and link a `B…` record with the next unblock test. `Rework` means a failed review or invalidated result. Return to `Active` on a fresh claim. No automatic promotion. Never relabel omitted work as complete.
- The owner column holds a unique assignee/session or `—`. Reference a blackboard claim `W…` on activation; add `B…` if blocked. Use `E…` in Proof for the latest review or acceptance record. History stays in the blackboard. Reserve `—` for empty cells. Keep the row format and IDs stable.
- **Accepted** requires integrated output or an accepted non-code deliverable, independent review and linked observed evidence on the relevant revision. A worker's “done” goes to Review. Gates use `Pending`, `Review`, `Blocked`, `Failed`, `Passed`. Reopen invalidated dependants and gates before dispatching more work. Preserve prior evidence.

## Phase gates

| Gate | Outcome | State | Owner | Reference | Proof |
|---|---|---|---|---|---|
| G0 | Baseline, compatibility, fixtures and design | Pending | — | — | — |
| G1 | First complete creative journey | Pending | — | — | — |
| G2 | Connected creation across all entry paths | Pending | — | — | — |
| G3 | Author direction and safe rehearsals | Pending | — | — | — |
| G4 | Publication, discovery and privacy | Pending | — | — | — |
| G5 | Recovery, parity and human acceptance | Pending | — | — | — |

## 0 · Protect existing work

| ID | Deliverable | State | Owner | Reference | Proof |
|---|---|---|---|---|---|
| L0 | Baseline, lock register and compatibility inventory | Queued | — | — | — |
| X0 | Isolated fixtures, adapters and failure controls | Queued | — | — | — |
| D1 | Desktop and mobile design walkthrough | Queued | — | — | — |

## 1 · First creative session

| ID | Deliverable | State | Owner | Reference | Proof |
|---|---|---|---|---|---|
| F1 | Original world, ownership and revisions | Queued | — | — | — |
| B1 | AI consent, providers and budgets | Queued | — | — | — |
| N1 | Private Notebook and first rule | Queued | — | — | — |
| S1 | Private scene and two outcomes | Queued | — | — | — |
| J1 | Integrated first session | Queued | — | — | — |

## 2 · Develop a world

| ID | Deliverable | State | Owner | Reference | Proof |
|---|---|---|---|---|---|
| N2 | Linked notes, knowledge states and history | Queued | — | — | — |
| I1 | Interview, memory and proposal review | Queued | — | — | — |
| M1 | Local document readers and previews | Queued | — | — | — |
| M2 | Source authority, intake and reimport | Queued | — | — | — |
| M3 | Curated edition library | Queued | — | — | — |
| T1 | Branch lineage and historical cuts | Queued | — | — | — |
| V1 | Private visual library and approvals | Queued | — | — | — |
| A1 | Uploaded maps, pins and layers | Queued | — | — | — |
| A2 | Relationships, time and Atlas inspector | Queued | — | — | — |
| V2 | Concept studies and approved visual direction | Queued | — | — | — |
| J2 | Shared identity across creation tools | Queued | — | — | — |

## 3 · Direct and test

| ID | Deliverable | State | Owner | Reference | Proof |
|---|---|---|---|---|---|
| T2 | Viewpoint, knowledge and timeline comparison | Queued | — | — | — |
| I2 | Background work and cancellation | Queued | — | — | — |
| Q1 | Editorial review with evidence | Queued | — | — | — |
| C1 | Reader freedom and enforceable bounds | Queued | — | — | — |
| C2 | Invitations, settings and reader projection | Queued | — | — | — |
| O1 | Requests, collections and series | Queued | — | — | — |
| S2 | Simulations, comparison and replay | Queued | — | — | — |
| J3 | Integrated author and reader isolation | Queued | — | — | — |

## 4 · Publish and discover

| ID | Deliverable | State | Owner | Reference | Proof |
|---|---|---|---|---|---|
| P1 | First and last title release checks | Queued | — | — | — |
| P2 | Catalogue queries and scale evidence | Queued | — | — | — |
| P3 | Aggregate insights and voluntary feedback | Queued | — | — | — |
| P4 | Public proof, discovery and search | Queued | — | — | — |
| J4 | Integrated exposure and withdrawal checks | Queued | — | — | — |

## 5 · Replace safely

| ID | Deliverable | State | Owner | Reference | Proof |
|---|---|---|---|---|---|
| R1 | Migration, compatibility and recovery drill | Queued | — | — | — |
| R2 | Independent journeys and accessibility review | Queued | — | — | — |

## Session close

Record the last event, unresolved work, exactly where each change lives, next eligible tasks, retained locks, pending approvals and a safe return point. Run the checker. Report its counts separately from human and release verdicts. Card counts are unweighted; do not infer time remaining from them.
