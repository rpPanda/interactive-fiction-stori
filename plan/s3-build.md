# S3 build: casting, ways of telling, the reader's terms, polish, the second check

Written 9 December 2026 for the S3 landing. Status: landed on main; the chapter counts it describes were changed on 10 December 2026 (see docs/ARCHITECTURE.md). Step S3 is in [story-creator.md](story-creator.md); this note says what this landing builds of it, how, and in what order. Branch `build/s3`.

## What lands

| Part | What the reader gets | How |
|---|---|---|
| **Casting from the world** | The book's own people in roles that fit them, and an invented one only where nobody fits | Code reads the world's character sheets (`world_derived.sheets`: age, status, traits, wants, fears, speech) and tensions, scores each character for each mystery role, and gives the planner a shortlist with the reasons. Hard exclusions in code: anyone the sheet says is dead, and (for any role a playbook marks romantic, none in mystery yet) a minor or unknown age. The plan records who came from the world and who was invented (`worldName`) |
| **Relationships honoured** | People who know each other in the book behave as they do there | Code reads how each pair of cast members stands toward each other in the book (`relationship_interaction`, the latest standings on the four axes, with the moment behind them) and stores them in the plan as `bonds`, data the model cannot change. The planner is shown them and may not contradict them; each chapter's brief carries the bonds of the pairs on stage as `should` items; a world character's writer sheet starts from the book's sheet (public fields only, never `secrets`) |
| **Ways of telling** | A story told through one character, by turns through two, by a narrator who was there, or across years | `Telling.mode` gains `alternating`, `narrator` and `time-jumps` beside `close`. A chapter's viewpoint is computed in code from the mode (alternating: chapters take turns, starting with the first viewpoint; narrator: always the narrator, who is present in every chapter and tells in the first person; time-jumps: one viewpoint, each chapter at its own time, the gaps named by `span`). A choice belongs to whoever acts in the chapter it leads to. The brief carries the chapter's narration; the voice sheet, choice wording, back cover (`tellingLine`) and reading page follow the plan. The planner picks the mode per story; titles in the pool are planned in a rotation of modes so the shelf shows them |
| **The reader's terms at story start** | Length and how close to the book reach the engine | Plans record the length and canon they were planned under. Mood and keep/depart switch freely on any title, as today. "Begins after they end", which changes what happens, is planned for: on a title planned alongside the book it becomes an Ask for one planned for this reader (the existing ask path, now carrying terms). Length: see the decision below |
| **Banned phrases and polish** | Chapters without the stock phrases of machine fiction | As each paragraph completes, code checks it for stock phrases (`findStockPhrases`, list widened). A flagged paragraph and those after it are held back from storage until the chapter ends; then one polish call rewrites only the flagged paragraphs, given their neighbours and the brief; a rewrite that still trips the check, or changes what happens, is refused and the original kept. Nothing the reader has seen changes. Terra's chapters so far trip none of the current list, so this is mostly a guard and costs little |
| **The S2 second check** | Fewer slips the first check misses | A narrower model check, run beside the two contradiction checks, for two kinds: a change the chapter assumes but never shows (an object turns up with someone with no handover), and words credited to the wrong person. New plants of both kinds; it must catch the plants three scorings running, then one 100-chapter stress run under the owner's bar (0 real slips, blind Sol labels) |

## Not in this landing

Gates re-planned at each act, arcs, clocks, cooldowns and canon scheduling stay for later S3 work. Letters as a way of telling is left out: the owner named alternating, narrator and time jumps.

## Decision for the owner: medium and novel lengths

The engine plans one shape: three chapters, choices after 1 and 2. Medium (about 10) and novel (about 20) need acts that span several chapters, choices after each, a headless walk that does not explode with the routes, and a planner that plans coarsely and re-plans at each gate. That is the biggest piece of S3, and proving one medium story costs about $1 to write.

- **A (recommended):** this landing makes length real end to end for Short (plans record it, begin checks it, the edition shows it), and Medium and Novel stay unchoosable. Longer stories are the next S3 landing, with its own budget.
- **B:** build medium-length plans in this landing. Days more, and the $2.50 cap does not cover proving it.

## Waves

| Wave | Work | Files | Who |
|---|---|---|---|
| 1 (now) | Casting material and scoring; bonds | `src/story/casting.ts` (new), `src/story/world.ts` | Sonnet |
| 1 (now) | Paragraph hold-back and polish | `src/story/telling/write.ts`, `stock-phrases.ts`, `prompt.ts` (polish only) | Sonnet |
| 1 (now) | The second check, plants, scoring | `src/story/memory/*`, `eval/stress/*`, `scripts/` | Opus: a model check tuned against plants under the owner's bar is judgement work, and S2 took 13 review rounds |
| 2 (after the hopeful-endings planner lands) | Ways of telling in plan, director, brief, voice sheet, choices, titles; planner v8 with shortlist, bonds, modes and canon; terms at begin and ask; Your edition | `plan.ts`, `planner.ts`, `director.ts`, `brief.ts`, `telling/context.ts`, `telling/prompt.ts`, `telling/choices.ts`, `pool.ts`, `ask.ts`, `terms.ts`, `app/t/[slug]/edition` | Me, with Sonnet for the page |
| 3 | Three short stories (alternating, narrator, time jumps) in `docs/stories-to-vet/s3/`; a browser check of story start; Sol review; landing | | Me |

Spend, OpenAI, cap $2.50: three stories about $1.00, the stress run about $0.55, plant scorings and smokes about $0.25.

## Status at landing (9 December 2026)

Built and landed, with tests: casting from the world's sheets and tensions (`src/story/casting.ts`, `book.ts`) and the book's bonds kept in the plan and sent to the briefs and the writer; the three other ways of telling (alternating, narrator, time jumps) through plan, director, writer, choices, view and the back cover; length and "how close to the book" recorded on every plan and checked when a story begins; "begins after they end" through Ask for another; the stock-phrase hold-back and the polish pass; the S2 second check as a third check beside the two general ones. Planner `story.plan` v9 reads the casting and bonds and is asked to try the way of telling its world's plans used least. Sol reviewed in two rounds; the second round's two open items were fixed afterwards with tests and not reviewed a third time.

Three stories, one per way of telling, are in `docs/stories-to-vet/s3/`.

Left, in order:

1. **Medium and novel lengths.** Acts spanning several chapters, a choice after every chapter, a route check that does not enumerate every route, a planner that plans coarsely and re-plans at each gate. The next S3 landing.
2. **The S2 second check misses its bar.** 81% of plants caught over three scorings (69%, 81%, 94%) against 80% in each, and 7% of the clean chapters of run 6 flagged. It is a separate merge, so one revert removes it. Decide: keep, tighten, or drop. The 100-chapter stress run under the owner's bar has not been run on it.
3. **Gates, arcs, clocks, cooldowns and canon scheduling** (story-creator.md, S3) are not built. Letters as a way of telling are not built.
4. **Casting is advice, not a hard rule.** The planner is shown a shortlist and the plan is checked for dead characters, invented people taking a world name and the same name twice; nothing yet enforces the world's confirmed invariants against the plan.
5. **Time-jumps story 3:** chapter 2 says "four years before" for a two-year gap. The director brief already carries both adjacent times; `tests/story-director-v2.test.ts` verifies that behavior in a fixture retimed to November 1813 → November 1815 and checks the instruction against stating a different gap. It also checks that the directive is absent from chapter 1 and a non-time-jump chapter. The brief names “Across four years in all” as the full story span; the test does not verify a generated chapter or live-model understanding of the two-year gap, and the story shown predates the brief change.
