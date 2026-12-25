# AR-L9 — Integrated verdict

Lead, 2026-12-25. Final code at `55c133a`; `9a69125d` adds records only and is pushed to `main`, not deployed. It includes `main` at `3d7c95fa`, C5 (`6eb7e128`) and the fix to two release checks that B5 found.

## Four separate verdicts

| Question | Verdict |
|---|---|
| Local engineering readiness | **Ready.** The full checkpoint passes. This does not authorise a deploy. |
| Model or prompt promotion | **C5 approved and merged:** no measurable harm or benefit. No model change. B5 found a quote-matching bug in two release checks (fixed, `55c133a`) and one obeyed injection (open). |
| Cloud readiness | **Not established.** No cloud service was touched (E6). |
| Reader pilot outcome | **No verdict.** No observations were collected; the owner records that gate (F3, F4). |

## Cards

- **Accepted (32):** L0, A1–A8, B1–B5, C1–C6, D1, D3–D5, E1–E5, F1, F2, L9, including the sub-tasks A2.1, A5.1, A6.1–A6.6, A7.1 and B4.1.
- **Deferred by the owner (2):** D2 (spending limit: leave as is), E6 (cloud drill: skipped).
- **Waiting (2):** F3 (reader observations; the owner asked to wait for C5, which needs a deploy to reach readers), F4 (the plan requires F3 accepted first).

## Checks on the final code

Lint, typecheck, `db:migrate` on an empty database, `npm test` (207 files; 3032 passed, 6 skipped, no expected failure; run with four test workers), `npm run build`, `npm run cf:build`. Stubbed models, a local database, no provider keys. GitHub CI run `51800942451` on `9a69125d` passed from a clean `npm ci` (no Worker build). The paid checks are in `B5-comparison.md`; they ran at `6eb7e128`, before the release-check fix, which changes no prompt.

## Stop-release conditions

| Condition | Finding |
|---|---|
| Incomplete or unchecked new publication | None found. Openings nobody watches are held until checked. A reader's own live first chapter still streams before its check, by design. Older templates with no recorded check stay visible. |
| Lost accepted work without recovery | Lost sends and dead runs are recovered by a 10-minute schedule (A8 trace). Owner-only and private worlds recover only on a visit, except builds. Plates, frontispieces and headpieces are best-effort. There is no dead-letter queue. |
| Duplicate committed effects | None found in tests. A real queue was not exercised. |
| Broken historical replay | None found (E1; snapshot and pin tests). |
| Unapproved spending | None. The only paid calls were B5's, approved with a $10 cap: $6.49 from the local ledger. No cloud call or email. |
| Missing mandatory checks | None. |

No open finding is classed as a release blocker (lead's judgement). The obeyed instruction needs that text to be in the story's earlier chapters already, which are what the writer is given; a reader's typed input does not go there directly. The output check would not look for such a line, and the run tested the writer alone.

## Changes in behaviour to know before deploying

1. Migration `0048_ask_recovery` adds two columns. Run it before the new code.
2. A new `*/10 * * * *` schedule recovers lost work. Roll back the code and the schedule together.
3. A story begun with the output check can be put on the shelf only once its first chapter was released or reviewed clean. Earlier finished stories with no recorded review can no longer be shelved.
4. A requested title or author candidate now reserves $0.8247 for its opening, up from $0.7612.
5. A temporary error no longer ends an author's candidate; it has two tries shared between planning and writing.

## Residual defects and gaps

- The writer obeyed an instruction planted in the story so far in 1 of 2 runs (B5).
- A showrunner step can pass its 60 s limit and fall back to the planner (1 of 7 in the opened rerun, B5).
- The eval runner's dollar cap misses the showrunner's act-break calls (B5).
- A taken-down story tells its owner the world is private (`app/e/[id]/page.tsx`; predates the plan).
- `src/viewer/map.ts` `loadColumns` fails for a world with no books (predates the plan).
- Privacy cleanup leaves no durable record; a continuity check that cannot run is only logged.
- A planning run that fails before its try is counted is retried until the recovery window ends.
- A candidate whose planning took both tries gets no writing retry. A separate counter needs a migration.
- The two cost reports define "finished" differently (D3 §7).
- A cut-off build resumed after its stored text was removed by retention stops with that message.
- The continuity evaluation set expects labels the check never returns (B5).

## Evidence

- **Recovery timeline:** `A8-checkpoint.md`; local restore in `E5-recovery-rehearsal.md` (seconds on tiny data, one entry written after the restore point lost, as expected). It is not a recovery-time measurement. The earlier cloud database timings are in `docs/DEPLOY.md` section 4.
- **Evaluation freshness on the final code:** 10 sets current (casting, seeds, invariants, villain, look draft, story choices, consistency, rating, injection, showrunner; the showrunner's development run covered 4 of its 10 cases); 5 stale (chronicler, situations, memory confirm, plan leaks, romance plan); none never run. Held-out results exist for the four sets B5 ran; the showrunner's held-out cases have now been seen. The speech prompt that came from `main` has no set.
- **Cost:** `D3-cost-baseline.md` and `D5-write-ahead-economics.md` use synthetic rows and reservation ceilings, not real spend. With no finishes there is no cost per finish.
- **Privacy:** `E2-rights-lifecycle.md`; the operating queries and recovery logs added here print counts and states, not prose. One documented redrive query prints ids.
- **Browser:** `D4-browser-check.md`, `A8-checkpoint.md`, `E5-recovery-rehearsal.md`.
- **All artifacts:** `docs/ar/`.

## Owner decisions, none blocking local work

1. When to deploy, then run F3.
2. Should a reader's own first chapter also be held until checked? It keeps streaming for now.
3. The thresholds in F2 and the policy names in D5 are proposals.
4. F1: was any pilot login handed out, and which accounts do the recorded short starts belong to?

## Next

Deploy when ready, then the reader pilot. Deploying is separate: follow `docs/DEPLOY.md` "Deploy", migrating first.
