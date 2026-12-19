# Held story-engine work: evidence and order

Planning note · 19 December 2026 · `roadmap/splan` · no implementation or spend approval

## Recommendation

Do not reopen the broad S1/S3 build. Several items still called “held” in `docs/REVIEW.md` are in current code. Keep the S2 bar at **zero real continuity slips**, and treat the latest 100-chapter run as a fail: it left one blind-labelled real slip. First isolate that failure class and verify the live release path; only then rerun the expensive gate. Keep the deadline change narrow. Run medium/novel acceptance bots only after a separate owner-approved budget.

## Evidence and status corrections

| Held label | What current evidence says | Plan consequence |
|---|---|---|
| **S1 follow-ups** | The accepted relationship suggestion is implemented as book bonds passed to plans and chapter briefs; stock-phrase hold-back and polish run in the live writer; length reaches planning from Ask, and canon reaches the engine when the edition begins. See `src/story/book.ts:25-43`, `src/story/director.ts:199-210`, `src/story/telling/write.ts:396-414,453-458`, `src/story/ask.ts:77-81,115-118`, `src/story/pool.ts:201-220`, and `app/t/[slug]/read/actions.ts:42-57`. | No duplicate feature cards; the held rows in `docs/REVIEW.md` are corrected to show these shipped paths. If “S1 follow-up” means something else, name that behavior before planning it. |
| **“Narrow-only retry”** | The narrow check is already one of three memory checks. `fdb0f7a` retries an unavailable plant check once and records a second failure; the stress path also retries a failed check. `--narrow-only` selects the narrow checker for plant scoring, not a new production retry path. | Do not rebuild the check or retry. Ask what additional behavior, if any, is intended. |
| **S2 gate** | `eval/stress/runs/2026-12-17-3ca6f871.json`: 100/100 chapters remembered; 62 finding instances repaired; production checker caught 8/10 gate plants; 1 real leftover (chapter 50 against `f124`), 3 excused, 0 ambiguous. The gate fails on the real slip. The run took 156 minutes. | Preserve the gate and plants. Diagnose the *class*—a past, partial event is recalled as if it continued to completion—then fix only if a distinct example reproduces it. Do not tune to chapter 50 or weaken the bar. |
| **Stress-run cost** | The report says `$1.096`, but `scripts/stress.ts` builds that figure from per-chapter `run.results`; plant-scoring calls use separate units and are not included in that sum. | `$1.096` is a measured subtotal, not a complete run cost. Read the full local `model_call` ledger before quoting a total. The script has no `--max-usd`; do not run it without owner approval and a verified existing spend limit. Do not add a second spend-guard system. |
| **Repair before reveal** | It is live for eligible chapters written ahead by the version-2 director: plain telling, not a whole-teller, existing ledger. The contradiction check and at most one repair happen before the output gate and the fenced release. Live behavior is in `src/story/telling/write.ts`; `repairBeforeRelease` is in `src/story/memory/repair.ts`. The stress runner's separate repair loop does **not** exercise this live release route. | Feature is built, not a new implementation card. Test its live call order and eligibility with stubs. Its current contract releases the original if checking or repair fails/does not change the text; changing that to fail closed needs an owner decision. |
| **Deadline rule** | The broad “state every required date explicitly” proposal in `eval/review/2026-12-08-0002ba44.md` was rejected as written. The narrower weekday-only version is in progress 2026-12-19 on card dl; it applies only to a weekday explicitly required by the brief. | Not done. Do not infer calendar dates or impose the rule on unrelated time references. |
| **S3 owner questions in REVIEW** | Current code excludes minors and unknown-age characters from romantic roles (`src/story/casting.ts`, planner validation). Published-world snapshots pin stories and plans (`db/migrations/0019_world_pin.sql`, `src/world/snapshot.ts`). Bonds, canon and requested lengths also reach their planning/edition paths. The age rule is being tightened separately on card age, in progress 2026-12-19. | The old age and pinning questions are answered by code; do not ask the owner to decide them again. Do not mark the separate age tightening done. |
| **S3 still open** | Medium/novel planning and act planning are implemented, but the medium and novel acceptance bot runs have not been done (`plan/book-engine/e-director-and-longer-books.md`, E9; `docs/ARCHITECTURE.md` §§791, 816). Stories already use bounded pinned context, including profile, voice, lore rules, cast material and selected entry seats; the showrunner can query world facts, standings and knowledge at act breaks (`src/story/world.ts`, `src/story/pool.ts`, `src/story/showrunner/index.ts`). Broader optional world-context-in-planning is not scoped. | Validate the shipped long-form path first. Scope broader context separately with an owner decision and spoiler boundary. Blending is S7, not this work. |

## Ordered work (execution order)

| Order | Card | Deliverable and exit gate | Cost / test | Lead |
|---|---|---|---|---|
| 0 | **Decisions and evidence freeze** | Preserve the already-set S2 bar; define whether “S1/narrow-only retry” names any work beyond what is shipped; approve any future spend independently. No code. | `$0`; review this note and the cited artifacts. | PM |
| 1 | **S2 failure-class regression** | Add a deterministic regression for a past event recalled with a materially different outcome, plus a second input in the same class. Reproduce before changing prompts or code; protect nearby behavior (a new event is not automatically a contradiction). | `$0` with mocked calls. Run `tests/story-director-v2.test.ts` and relevant memory tests. | H tests; L if a judgment/prompt change is justified |
| 2 | **Live repair-gate verification** | With scripted model responses, prove eligible chapters store no text before release, run contradiction check → one repair → output check → fenced release, and preserve the documented failure behavior. Verify ineligible/current/whole-teller paths bypass live repair. Change code only for a demonstrated defect. | `$0` with stubs. Run `tests/story-director-live.test.ts`, `tests/story-checks-write.test.ts`, `tests/story-checks.test.ts`; `npm run typecheck`. | H |
| 3 | **Narrow deadline rule** | The weekday-only version is in progress 2026-12-19 on card dl: carry a brief's explicitly named deadline into the director's required material; ensure the writer states that weekday, and the strict/lenient graders check it against the brief. Keep the existing review examples as regressions; do not infer calendar dates or encode sample wording. | Unit/eval fixtures `$0`; any paid rerun needs its own approved cap. Run the focused prompt/grade tests and `npm run typecheck`. | L; PM judges disputed outputs |
| 4 | **S3 medium acceptance** | First dry-run the existing `npm run botrun` harness, then—only if approved—run the ten-medium gate at realistic reading pace. Record endings, chapter/act-break waits, retries, p95, and full ledger cost. Stop for a failed story or budget refusal; no model swap based on one run. | See estimates below. Use the harness’s `--max-usd`; dry run is `$0`. | H for report; PM authorizes; L reviews failures |
| 5 | **S3 novel gate** | After the medium report is reviewed, run one bounded novel through the same harness and record the same outcomes. This closes the open E9 evidence; it does not prove all novels. | See estimates below. Use `--max-usd`; no run without a fresh owner-approved cap. | H for report; PM authorizes |
| 6 | **Optional: pinned world context** | Only if the owner wants it before beta: scope one small, useful input (not “read the whole world”) and prove it respects the story’s pinned `world_seq`, the protagonist’s knowledge, and the secret boundary. Keep it separate from E9 so the baseline remains interpretable. | Local tests `$0`; generation cost unknown until scoped. No paid prototype in this plan. | L design/code; PM approves boundary |

### Cost basis and limits

- **Measured:** the 17 Dec stress report records `$1.096` for chapter work and 156 minutes. It is a subtotal; separately-unitized plant checks are excluded from the report total. The complete run cost is **unknown** until reconciled from `model_call`.
- **Derived, old estimate:** `docs/ARCHITECTURE.md` §450 reports planning at about `$0.18` per medium plan and `$0.29–$0.30` per novel plan. `plan/s3-long.md` estimates a full medium read at about `$1.00` and novel at about `$2.20`. On those assumptions: ten medium runs ≈ `$11.80`; one novel ≈ `$2.49–$2.50`. These are planning figures, not current quotes or caps.
- **Derived subtotal:** ten medium + one novel + the measured stress chapter subtotal ≈ `$15.39`, before the missing plant-check costs, failed calls, and variance. A 20% contingency would make this roughly `$18.47`; that buffer is an assumption, not authorization. The configured `$20` monthly site limit is neither available balance nor approval.
- **No paid calls in this planning task.** Isolated unit tests and `npm run botrun -- --dry-run` should cost `$0`. Do not treat a stubbed test as live evidence. The stress script lacks a per-run CLI cap, so do not launch it until the owner approves the spend path and the existing site limit is verified. Do not add or rebuild spend guards as part of this plan.

## Model and review assignments

`L` = GPT-6 Luna, for continuity interpretation, prompt/grade changes, and the optional world-context design. `H` = Claude Haiku, for bounded tests and evidence/report assembly. `PM` = owner, for acceptance labels, policy decisions, and every paid-run approval. Any paid grader must be a separate family from the writer under test. These are proposed assignments, not model calls made here.

## Owner questions (blocking where marked)

1. **S2 bar (already decided):** preserve zero real slips; ambiguous counts as a slip unless the passages settle it. The latest report fails. Change this only by an explicit owner decision.
2. **Repair failure behavior — blocking:** keep the current fail-open fallback (release the original after a failed check/repair), or hold the chapter instead? The latter adds wait/refusal risk and must not be inferred.
3. **Deadline semantics:** the weekday-only contract is in progress 2026-12-19 on card dl: require only a weekday already named in the brief, without inferring a calendar date.
4. **The “S1/narrow-only retry” label:** is there a different unshipped behavior intended? Evidence found: the S1-adjacent suggestions and failed-check retry are already implemented.
5. **S3 scope and spend — blocking for cards 4–6:** approve medium then novel validation with explicit per-run caps? Separately, is broader pinned-world context in scope before beta? Recommendation: validate the shipped engine first and defer world-context expansion.

## Risks and safeguards

- A 100-chapter run is one story, not a reliability rate. Keep blind labels independent; preserve held-out plants and report disagreements rather than tuning on them.
- Live continuity repair is an extra wait (up to its 90-second deadline on eligible chapters), and it does not re-check its rewritten text before release. Keep the output gate after it; do not broaden eligibility without tests.
- A date instruction can introduce a wrong date if the brief is ambiguous. Require a named deadline in the brief and compare to that source, rather than inferring from “yesterday” or the story calendar.
- New world facts can leak knowledge or spoil an answer. Any optional input must be from the pinned version and filtered for what the protagonist knows; never expose secrets merely to improve planning.
- The ten-medium/one-novel cost model is old and excludes uncertainty. Review actual ledger spend after each approved stage before authorizing the next.

## Verification of this plan

This file is a plan only. For this documentation correction, verify that only this note and the specified `docs/REVIEW.md` rows changed, all cited paths exist, arithmetic is correct, and no provider command was run. For implementation cards, use the focused tests above; run the full repository gates only after integration, per the roadmap execution contract.
