# World builder · Shared blackboard

[Live board](progress.md) · [Dependencies](cards.md) · [Evidence standard](verification.md)

One shared record of the facts agents need from each other. The lead is the only writer here and on the board. Workers send short, addressed updates through their parent session; the lead records and forwards them to the named consumers. This is a manual coordination protocol. Markdown cannot notify another session.

## Start, resume and hand over

1. Locate the **coordination checkout**: the worktree on local branch `wb/integration`, created from `main` if neither exists yet. Before claiming, inspect the handoff, actual active sessions and worktrees. If a lead is still active, coordinate with that lead. Do not assume an old timestamp or a quiet worker means ownership has expired.
2. Record the lead/session, UTC, absolute plan path, integration worktree and revision. The planning baseline is historical. The lead commits board and blackboard updates on `wb/integration` after each transition. Card worktrees carry a snapshot from their base commit: give workers the absolute read-only path of the live copy and the last event ID. Workers never edit or commit these two files.
3. Before every dispatch read `status.mjs` output, open blockers, intersecting locks and relevant accepted contracts. Verify each input exists on the assigned base. Record a `W…` claim before a worker writes. Include the latest event ID and contract revisions in the brief. Workers acknowledge assumptions and ownership in their first report.
4. On interruption inspect the worker's actual diff, commits, test resources and last report. Reconcile against the board; preserve partial changes and record explicit transfer or release. Do not start a second writer while the first might still write. A successor acknowledges the last event before resuming.
5. When handing off, first persist events and evidence, then update the board and validate. If a transition was interrupted, reconcile both records against observed work before further dispatch. Keep unresolved blockers and prior decisions discoverable across sessions.

## Dispatch and resource register

One row per attempt. Include reviewer sessions. Use unique IDs, e.g. W001. Record exact paths or disjoint path patterns, including associated tests. Name the branch and working directory, isolated database, queue, ports and fixture namespace or explicitly say read-only. Status: reserved, running, awaiting review, retained, released. Release after integration or verified handoff. Keep historical rows.

| Claim | Card / attempt | Owner / session | Base → branch / worktree | Exclusive writes / resources | Contract versions | UTC / state |
|---|---|---|---|---|---|---|

Lead retains shared routing, schema order, generated types, lockfiles, global styles and release integration. Coordinate cross-project overlap with the architecture and reader plans. If ownership overlaps, split at an agreed interface or serialise the affected edits. Never acquire another worker's lock by editing the board.

## Shared contracts

Proposed coordination points below are **unagreed** until the producer and consumers review actual code. Put concrete contract text or a stable file and symbol reference in a dated decision. Record example inputs, outputs, error behaviour, compatibility, test fixture and responsible owner. Version changes explicitly; retain earlier decisions.

| ID | Producer → consumers | Agreement required | Current revision / decision |
|---|---|---|---|
| K01 | F1 → N1,N2,I1,M2,S1 | Original authorship, note revision, approval and undo | Open |
| K02 | B1 → S1,I1,I2,M2,V2,S2 | Consent, payer, reservations, cancellation and receipts | Open |
| K03 | T1 → A2,T2,C1,O1 | Branch pin, historical cut and cache scope | Open |
| K04 | V1 → A1,V2,P4 | Asset revision, uses, access and withdrawal | Open |
| K05 | N2 → I1,M2,A1,A2 | Shared identity, links, decisions and stale proposals | Open |
| K06 | C1 → C2,S2,P1 | Enforced rules, guidance, effective choices and incompatibility | Open |
| K07 | P1 → P2,P3,P4 | Title eligibility, audience, revocation and pagination | Open |
| K08 | X0,D1 → J1,J2,J3,J4,R1,R2 | Fixtures, actors, legacy journeys and human evidence | Open |

**Change rule:** if a producer changes a relied-on assumption, send `CHANGE` immediately. Lead records the old and proposed revision, affected cards and examples; pause only incompatible work. Forward it to active consumers and attach it to future briefs. Record acknowledgements. Revalidate affected accepted work and downstream gates before reuse. Unacknowledged changes cannot be treated as accepted.

## Agent messages

Send when something becomes useful to another worker, a boundary changes, a blocker appears or work is ready. Avoid routine polling. Route via the lead even when workers can communicate directly.

```text
FROM WB-<card> / W<claim> / session / base / last event read
TO lead + affected cards
TYPE finding | question | change | blocked | ready-for-review | acknowledgement
OBSERVED what changed, stable path:symbol or revision, test or reproduction
IMPACT which contract, consumers and assumption are affected
NEED decision or next action, responsible party, what can continue safely
```

Example only: M2 discovers that a revised edition moved a passage. M2 sends a `change` for K05 to N2 and I1 with a synthetic failing fixture. The lead records the issue and forwards it. N2 confirms the link must retain its original revision; I1 confirms stale suggestions require comparison. The lead records the agreement, asks M2 to rerun the fixture and closes the issue only after observed evidence.

## Questions, blockers and messages

Lead assigns `B…` to a blocker and `M…` to other messages. Record who needs to answer, the smallest unblock check, affected cards, acknowledgements and the closing event. Mark waiting, answered or resolved. Never bury an unanswered dependency in a worker transcript.

| ID | From → recipients | Observation / evidence | Impact / safe parallel work | Owner / next check | State / acknowledgements / closing event |
|---|---|---|---|---|---|

## Decisions and reusable findings

Use `D…` for agreements and `F…` for observed facts, prefixed here with `DEC` and `FACT` to avoid card IDs. Cite revision and evidence. Separate a hypothesis from a verified finding. Supersede old decisions by linking the replacement. Owner product choices remain in the [decision table](README.md#owner-decisions-and-traceability); implementation decisions cannot reopen them silently.

| ID / UTC | Scope / revision | Decision or finding / why | Evidence / alternatives | Consumers / acknowledgement | Supersedes |
|---|---|---|---|---|---|

## Event log

Append sequentially. E000 is initialisation only. Each new entry begins `### E001 · <ID> · <transition> · <UTC>` using the next unused number and the short board ID. Preserve failed reviews and superseded evidence. Never store secrets, private prose, identifying reader data or raw provider responses here. Use redacted observations and stable paths.

### E000 · Initialisation

34 queued work orders, six pending gates. No claims, execution evidence, locks or approvals. First eligible card: L0.

### Entry template

```text
### E001 · L0 · Active · YYYY-MM-DDThh:mmZ
Owner / session / claim / base and integrated revision or deliverable path:
Prerequisites checked / contracts read / relevant decisions:
Observed change / files / affected consumers / messages forwarded:
Checks and exit results / expected → observed / proof IDs / fixture and actor:
Independent reviewer and verdict / human or operator approval if required:
Simulated vs live / actual spend / missing evidence / risks:
Rollback or recovery point / locks retained or released / next eligible work:
```

For a claim or interim finding fill only applicable lines. Acceptance and gate passes require a complete evidence entry following [verification](verification.md#evidence-record). An event reference is an index into evidence, never proof by itself.
