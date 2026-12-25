# F1 pilot protocol: five-reader gate

Offline protocol for card F1, base `3a1ceeb`. It invites no one, adds no tracking, runs no report and reads no cloud data. The owner records the verdict; the report corroborates it and never decides the gate (`plan/roadmap-next/phase4-5.md:7`). Paths are repo-relative at `3a1ceeb`. The AR card and evidence (`plan/architecture-review/cards.md`, `evidence.md`) are untracked in the owner's checkout and are cited by name.

## 1. Status in the repo

- **No five-invitee verdict is recorded.** Searching `docs/` and `plan/` found no handout date, no verdict and no `report:reading` output. The pilot-checklist commits (`75926a9`, `2b4d362`, `bba6231`) change documentation only.
- **Partial evidence, not a verdict.** `plan/roadmap/B2-cost-model.md:12` and the table at `:37` record nine reader-observed short starts and zero finishes, from a `report:cost` run on 18 December. Limits: the window is 1 to 18 December at `:7` but 1 to 19 December at `:21`; the raw output is kept outside the repo (`:21`); the cohort is every call whose unit names a started story (`:84`) and may include copied rows (`:180`). The aggregate does not name the five invitees and reports neither a 168-hour window nor pending counts. It cannot decide the gate, and its zero finishes are not the gate's finish count.
- **The pre-login checklist is not complete.** Four of seven boxes are open (`docs/BETA-PILOT.md:10`, `:12`, `:13`, `:14`), and P2-01 stops the handout while its checks are unticked (`plan/roadmap-next/phase2-3.md:53`). The repo does not say whether any login was handed out.
- **Loose end, not a result.** `plan/roadmap/B2-cost-model.md:26` quotes an owner's "about $0.39 real" pilot figure, and `:181` says it does not reconcile with the $1.09 for nine starts. It is spend, not reader outcomes.
- **Action:** the owner confirms whether any login was handed out, which accounts the nine starts belong to, and which window the 18 December extract covers. If logins were handed out, read that cohort under §3 and invite no one.

## 2. The gate

Five invited readers (Pilot Reader 1 to 5; roster in `~/.config/ifstori/pilot-accounts.txt`, never in the repo). **Pass only if both hold:**

- **Finish:** at least 3 of 5 finish their first story within 168 hours of its first observed start.
- **Return:** at least 2 of 5 start a different story within 168 hours after that finish.

Both denominators are 5. A reader who never starts counts against. Sources: `plan/roadmap-next/phase2-3.md:8` (decision 2), `plan/roadmap-next/phase4-5.md:7` and S2 at line 14, `docs/BETA-PILOT.md:41`. "S2" here is the pilot start gate, not `plan/roadmap/s2-gate-rerun.md`.

## 3. Definitions, with the report's code

Code is `src/story/reading-report.ts` unless noted.

| Term | Rule the code applies | Where |
|---|---|---|
| Reader | `story.reader_id` at query time | `scripts/report-reading.ts:30` |
| Start | the story's `started` row; its time is the server's `created_at` | `:198-200`; `scripts/report-reading.ts:31` |
| First start | the reader's earliest visible start; ties go to the smaller story ID | `:141-147` |
| Short | the first start's plan has `lengthOfChapters(acts) === "short"`; no pinned plan means not short. The function falls back to "short" for counts in no range | `:150`; `scripts/report-reading.ts:51-53`; `src/story/terms.ts:33` |
| Window | `from` <= first start < `to`; `--as-of` is the start of its UTC day, and rows at or before it count | `:148-149`, `:137`; `scripts/report-reading.ts:2-3`; `:85-92` |
| Finish | the story's `finished` row, from start to start + 168 h inclusive; if there is more than one, the first in query order | `:211-213` |
| Different story | another story ID of the same reader, any length, started after the finish and up to 168 h after it, visible by as-of | `:214-216` |
| Pending start | as-of minus start under 168 h; observed otherwise | `:155`, `:167` |
| Pending return | as-of minus finish under 168 h; returnable otherwise | `:157`, `:172` |
| Excluded | readers: started before `from`, started at or after `to`, first start not short. Rows, not readers: unowned, orphan | `:143`, `:148-151`, `:199` |
| History | complete when `from` is on or after now minus 90 days | `:136`, `:165`; `src/story/milestones.ts:7` |

**Numerators and denominators**

| Gate line | Numerator | Denominator | Not this |
|---|---|---|---|
| Finish | `finished.n` (`:170`) | 5 invitees | `finished.of` (`:170`), which counts observed starters only |
| Return | `returned.n` (`:173`) | 5 invitees | `returned.of` (`:173`), which counts returnable finishers only |

Not gate: `northStar` (`:174`; its denominator is starters at least 336 h old, `:158`), first page and first choice (`:168-169`), chapter reach (`:171`), waits (`:176`), feedback (`:175`), and the week-later answers (`docs/BETA-PILOT.md:31-35`).

Read only when `pendingStarters` and `pendingReturns` are both 0 (`docs/BETA-PILOT.md:46`). Zero pending does not show that all five started, because the report never sees a reader who did not start. Count the invitees yourself.

## 4. Owner calls before the read

1. **First start not short, outside the window, or before the pilot.** The report excludes that reader (`:148-151`). The shelf is stocked by genre and length (`src/story/pool.ts:91-92`), and readers may pick any title (`docs/BETA-PILOT.md:20`). A test opened on a pilot account starts the record early (`docs/MANUAL-VERIFICATION.md:100`). **Conflict:** `docs/BETA-PILOT.md:42` says the denominator then "is not 5". The settled gate fixes the five invitees (`phase2-3.md:8`, `phase4-5.md:7`). **Default:** keep 5 and count the reader as not meeting either condition, unless the owner rules otherwise. A ruling the report cannot show is a hand tally, recorded as one.
2. **Read date.** **Default:** the first UTC midnight at or after 336 hours past the latest first start in the window, with both pending counts at 0. Invitees with no short first start by then count against (`docs/BETA-PILOT.md:38`; `phase4-5.md:7`).
3. **Leftover B1 criteria** at `plan/roadmap/04-operations.md:55`: "3 of 10 meet the north star" and "at least three finishers can independently describe a consequence". **Default:** not gate items for this pilot, since `phase2-3.md:8` supersedes that line for this pilot. The owner confirms or deletes them. The stop rules still apply (`docs/BETA-PILOT.md:48`).
4. **A new edition counts as a different story.** The code does this (`:216`, by story ID). The owner has not confirmed it (`phase2-3.md:422`, open point 17). Confirm before the read.

**Checks before the read**

- The report's `starters` must equal the number of invitees with a short first start. A higher number means a non-invitee started in the window: public sign-up stays open (`docs/BETA-PILOT.md:3`), and the owner's own reading counts (`docs/MANUAL-VERIFICATION.md:18`). The report cannot exclude them, so its counts are not the gate. The owner reconciles privately and records only the count.
- A start made while signed out is not recorded (`docs/MEASUREMENT.md:7`) and looks like no start. Record it as a missing observation and rule under call 1.
- `history.complete` must print (`scripts/report-reading.ts:64-66`).

## 5. What supersedes what

| Older wording | Status | Reason |
|---|---|---|
| `docs/BETA-PILOT.md` before `2b4d362`, line 35: "4 of 5 reach a story without help"; finishing needs "a second batch, for 10 readers in all" | Removed by `2b4d362` (P2-02) | The settled bar (`phase2-3.md:8`; AR evidence D14) supersedes older thresholds for this pilot |
| `plan/roadmap/04-operations.md:55` before `bba6231`: "4 of 5 reach the sample unaided, 6 of 10 finish" | Removed by `bba6231` | Same reason. "Reached a story unaided" stays an observation (`docs/BETA-PILOT.md:24`), not a gate |
| `04-operations.md:55` now: "3 of 10 meet the north star" and the consequence item | Not gate items (call 3) | `phase2-3.md:8` supersedes the line for this pilot |
| `docs/BETA-PILOT.md:42`: "the denominator is not 5" | Superseded for the denominator; treatment of an excluded reader is open (call 1) | The settled gate fixes five invitees |
| Stale pointers: `phase4-5.md:7` (says `04-operations.md:55` sets 4-of-5 and 6-of-10; cites `package.json:77` and `reading-report.ts:62-66`); `phase2-3.md:8` and `:62` (cite `BETA-PILOT.md:32`); `plan/roadmap/B2-cost-model.md:201` (4-of-5 and 6-of-10) | Stale | Current lines: `package.json:79`; the windows at `reading-report.ts:13` and `:15`; the bar at `docs/BETA-PILOT.md:41`. The owner corrects these; this protocol cites current lines |

## 6. Run and record (owner)

1. Day 7 gives interim counts only. Return windows are still open, so there is no verdict (`docs/BETA-PILOT.md:38`, `:46`).
2. On the read date, run `npm run report:reading -- --from <later of the first login day and the day after the owner's last test start> --to <day after the latest first start> --as-of <read day>` (`package.json:79`; `docs/BETA-PILOT.md:39-40`). The script refuses an as-of before `--to` or after now (`src/story/reading-report.ts:89-90`). The owner runs it, read-only.
3. Apply the gate: `finished.n` of 5 at least 3, and `returned.n` of 5 at least 2, after calls 1 to 4 and the checks.
4. The owner records the verdict, with counts and dates only and no identifiers or answers: handout dates; last first session; from, to and as-of; deploy dates in the window (`phase2-3.md:22`); `starters`; excluded counts by unit; both pending counts; `finished.n`; `returned.n`; missing observations; owner calls; verdict. Feedback and wait counts corroborate only.
5. F1 does not change the consequence. Bar met: Phase 4 opens through P4-00 (`phase2-3.md:13`, `:98`). Bar missed: Phases 4 and 5 stay paused and Phase 3 continues (`:20`). F4 reports it.

Money and stops stay as they are: $5 pilot limit (`docs/BETA-PILOT.md:3`), manual $4 stop (`:16`, `:19`), stop-at-once rules (`:48`). No code enforces the $4 stop, and none is added (`plan/roadmap-next/phase1.md:10`).

## 7. Checks

- Every path above exists at `3a1ceeb`.
- `git diff --check` is clean.
