# Review walkthrough

For the owner. What is built, which ideas from other games the plan borrows and where each one lives in the code, and what is open or held.

Written 9 December 2026 against `main` at `4f6d628`. Nothing is pushed. The engineering detail, with the diagrams, is in [ARCHITECTURE.md](ARCHITECTURE.md); this page points into it and does not repeat it.

## Status note, 11 December 2026

Checked in code against `main` at `9a4080f`. Sections A to C below are the 9 December snapshot and still say what they said; this note and the 10 December one after it are the current status where they differ.

- **W4 (other people's books):** an upload and build path exists. The upload form asks whose book it is (three rights answers) and the build runs as a queued job (`bringIn` in `app/worlds/book-actions.ts`, `src/corpus/upload.ts`, `src/builder/job/runner.ts`). Starting a build checks the work's owner (`authorizeWork`). Not verified: rebuilding only changed chapters, a review queue a non-developer can use, and a real outside book built through the flow (none recorded here).
- **S2 and the reader bots are on main.** `feat/story-memory` is merged (`77ee908`): `src/story/memory/`, `src/story/bots.ts`, `src/story/grade.ts` and `src/story/review.ts` are on main. S2's bar is not met: the 100-chapter run with no real slip is still open (run 6 had one ambiguous leftover, see ARCHITECTURE).
- **Phase 6 is merged:** `build/ph6-romance`, `build/ph6-showrunner` and `build/ph6-small`. The paid-run numbers in section B and in ARCHITECTURE are first runs from before their merges. Their re-runs are in commits `c9cd733`, `da15958` and `9120bd8`; their numbers are not summarised here.
- **Output check, cooldowns, polish and the villain test:**
  - The output check (`src/story/checks/output.ts`, migration `0026`) reads a chapter before release. It applies to stories begun with the author controls.
  - Cooldowns: a callback that carries a cost rests one chapter, a bond two (`src/story/callbacks.ts`). Brief items have no cooldowns.
  - Polish: `writeChapter` runs `polishChapter` (`src/story/telling/polish.ts`) on paragraphs with stock phrases.
  - Villain test: `src/quality/villain.ts`, run by `scripts/villain.ts` and the `check.villain` eval. No story runs it on release.
- **Queue concurrency:** six consumers (`max_concurrency` 6 in `wrangler.jsonc`, commit `ac1b028`). DEPLOY.md said 2 and is corrected.
- **Site sign-in:** production sets `SITE_SIGNIN_REQUIRED=on`, so every page except sign-in needs a session, and `SIGNUP=on`, so sign-up is open (`src/auth/site.ts`).
- **Ending tones:** three tones, hopeful, bittersweet and dark (`ENDING_KINDS` in `src/story/plan-parts.ts`). The tone is set when the last choice is taken, from the state (`reckoning(next).tone` in `src/story/state.ts`). The 9 December rows that name `endingAfter` are out of date.
- **Casting traits:** casting reads each character's traits, wants, fears and standings from their sheets and scores them for each role (`src/story/casting.ts`). What is not built is traits scaling reactions, the Crusader Kings 3 idea.
- **Cascades:** there is no simulated cascade (one world event setting off another) and no damping. Two other things named "cascade" exist in code: deletes that cascade from a world (`db/migrations/0038_world_cascade.sql`) and the grading cascade of layered graders (`src/quality/cascade.ts`). A genre's stage rules run once each, in a fixed order, for the chosen action (`resolve` in `src/story/stages.ts`).
- **Prose model on the site:** prose and small calls run on gpt-6-luna at xhigh, and the director on gpt-6.1-terra at high (`SITE_EFFORTS` in `src/llm/providers.ts`). The polish pass uses the prose role, so it is also luna at xhigh on the site.
- **Medium and novel:** offered on the world page (`app/w/[world]/rules.ts`) and the commission page defaults to medium. The novel gate (book engine E9) and a paid bot run of a novel are not run, so the two lengths are visible but not proven.
- **J9 (the review gate for each phase) is open.**
- **Still open:** S2's bar, the novel gate, blending genres (S7), W5, and the section C decisions unless a line above says otherwise.

## Follow-up, 11 December 2026 (main at `368c7d5`)

Main has moved since the note above. Committed on main: signed-out reading of a prepared first chapter (`84c4d29`, `0fca7e4`, `368c7d5`) and the budget pause and Try again (`3e7b32e`, `d6a7005`). Uncommitted in the main checkout, not deployed: per-book rights confirmation, the admin takedown and report queue, migration `0039` (which closes no existing public world; its rollout list changes nothing), the semantic index `0040` (opt-in, $5 ceiling, search disabled because no caller sets `semantic`), and prose buffering (a scene is stored only when complete and above the word floor). Each is described with its file and its limits in [ARCHITECTURE.md](ARCHITECTURE.md), "Follow-up, 11 December 2026". Open: the reader-privacy choice behind semantic search, the refusal limitation in plain text, and the unmeasured latency of buffered prose.

## Status note, 10 December 2026

This page is the 9 December snapshot. Sections A and C describe that day; where they differ from the code they are out of date. The current state is in [plan/book-engine/00-overview.md](../plan/book-engine/00-overview.md) and in [ARCHITECTURE.md](ARCHITECTURE.md), under "The book engine". As of `main` at `6514d80`, with book-engine phases 1 to 5 deployed at `c94ad91`:

- **S1:** built. Short stories now have four chapters, three or four scenes each.
- **S2:** on main. Its bar, a 100-chapter run with no real slip, is not met. The owner's decision on the bar is still open (section C).
- **S3:** built through the book engine: three lengths, casting from sheets, callbacks, act plans at each break, endings from state.
- **S4:** in part. Accounts, keys, the monthly and per-reader limits, the output check and visibility are built. Opening the beta is the owner's call; the site is deployed with sign-up open.
- **S5:** in part. Type and colour, the journal and cast panel, and pictures of places are built.
- **S6:** publishing of versions and rollback are built. Typed actions are not.
- **S7:** the romance pack is built (version 2). Blending two genres is not built.
- **W4:** not started beyond developer scripts. **W5:** not started.
- **In progress, not merged:** `build/ph6-romance`, `build/ph6-showrunner` and `build/ph6-small`. See the book-engine status.

## Direction change, 9 Dec

You set a new direction: a novel with choices, not a game. The plan documents now say so; the rest of this page was written before it and still describes the old plan where it differs.

- **Every ending is a real ending.** No losing, no game over, no early end; endings are hopeful, bittersweet or dark. [PRODUCT.md principle 4; PLAN.md "Decisions made"; plan/story-creator.md "How a story ends"]
- **Choices are felt, not shown.** No risk or cost on a choice; later chapters remember it. [PRODUCT.md principle 2; plan/story-creator.md "The reading experience"]
- **Two kinds of choice, mixed:** what the protagonist does or says, and where the story goes. [plan/story-creator.md, step 7 of "One chapter"]
- **Mystery first.** S3 is now "Mystery as a novel", with a new "done when": a medium-length mystery reads to you like a novel, two routes reach different kinds of ending, and no route ends early. Romance, other playbooks and blending move to a new step, S7, after the beta (S4). [PLAN.md "Build order"; plan/story-creator.md "Build steps"]
- **Game mechanics out:** danger that ends a story and early failure are removed. Forcing timers, Left 4 Dead-style pacing, cascades and damping, story cycles as mechanics and storyteller temperaments move to PLAN.md "Later, maybe", each with one line why. The rows for them in section B below are now history.
- **Kept:** branch and bottleneck, callbacks, endings read from state, casting from sheets, stories reading the world's relationships, invariants as consistency. Code still owns the truth and the plot.

What on main still follows the old plan (the reading page and engine are another session's work): S1 lets a story end early when the protagonist is caught (row 4 below), and every offered choice carries a stated risk (`OfferedChoice.risk`, section B, "Choice of Games' rules").

How to read the status words:

| Word | Meaning |
|---|---|
| **On main** | Built, tested, merged into the main branch of this repository. |
| **In flight** | Built on a side branch, not merged. |
| **Held** | Deliberately paused until you have reviewed. |
| **Not started** | No code. |

A file path in brackets is where to look. Numbers marked "database" were read from the shared database on 9 December 2026.

## A. What was built on 9 December, against the plan's build order

PLAN.md listed eleven steps when this was written; since 9 December it lists twelve, with S7 (more genres) after S4. Here is each of the eleven, with S3's "done when" updated.

| # | Step (PLAN.md) | Status | What exists | The plan's "done when", and where it stands |
|---|---|---|---|---|
| 1 | **W1** World format, operation log, ingest, survey, viewer | **On main** | Books are cut into chapters and paragraphs with stable addresses [`src/corpus/`]. Every change to a world is a typed, logged operation, replayed to give the world [`src/world/reducer.ts`]. A survey finds the characters, places, factions and items [`src/builder/survey/`]. A viewer browses them with the passage behind each [`app/worlds/`] | Two books each give a cast and place list you recognise. Both match their answer keys: Holmes 69 of 69, Pride and Prejudice 45 of 45 [`eval/keys/`, `npm run key-recall`]. Met |
| 2 | **W2** Extract, check evidence, merge, time slider, edits, quality report | **On main** | Relationships between characters, as moments in the book with a word for where they stand [`src/builder/relationships/`]. Facts, events and what each character knows [`src/builder/facts/`]. A frame step for the world's own link types and rules [`src/builder/frame/`]. Events put in story order [`src/builder/facts/order.ts`]. A time slider [`app/worlds/[worldId]/timeline/`]. A review queue, edit forms with undo, and a Quality page [`app/worlds/[worldId]/review/`, `quality/`]. A re-merge that re-decides a run from stored calls at no cost [`src/builder/facts/remerge.ts`] | Both books are browsable worlds with no book-specific code (a test enforces it) [`tests/boundaries.test.ts`]. "You accept the measured precision and recall" is **not yet closed**: relationships 20 of 20 (Holmes) and 21 of 22 (Pride and Prejudice); facts 20 of 29 (69%) and 31 of 37 (84%) (database, latest stored quality runs; qualifying accepted claims now count as facts). The pass rates were accepted on your behalf by the Opus review, and the Review queue was decided and applied the same way: no flagged items are left (database). The stay-closing stage is implemented [`src/builder/facts/stays.ts`], but coverage on existing worlds has not been verified; any flagged closure still needs review |
| 3 | **W3** Derive: sheets, places, voice, entry seats, tensions | **On main** | Character and place sheets with cited lines. Entry seats, tensions, and what each event depends on. Invariants, proposed for you to confirm. Disguises. A world's look as a logged choice. All undoable; sheets and disguises are edited on entity pages, seats, tensions and invariants on the Material tab, the look on Profile, and dependencies cleared on Timeline [`src/builder/derive/`, `app/worlds/entity-sheet.tsx`, `app/worlds/[worldId]/material/`] | "You would recognise each major character from their sheet alone." Pride and Prejudice passed (13 of 13). Holmes did not on 9 December: 7 of 26 major characters had no sheet and 7 stated ages read "Unknown" (the Opus review). The fixes are on main and applied: Holmes now has 56 sheets including all 7, and the 7 ages are right (the world builder's report). Of the 8 invariants originally proposed, 3 were confirmed with passages (2 for Pride and Prejudice, 1 reworded for Holmes) and 5 removed; confirming one now needs a cited passage (database) |
| 4 | **S1** A first short story with an ending, and the reading page | **On main** | One mystery playbook, three chapters with a choice after each of the first two (two chapters if the protagonist is caught after the first), five possible endings decided by rules. Plans are written ahead and kept in a pool. A story is written paragraph by paragraph while you read, with the next chapters written ahead. A reading page with a look for each world [`src/story/`, `app/t/[slug]/read/`] | "You finish a short story and want to start another." That is yours to judge: five stories to read are in [`docs/stories-to-vet/`](stories-to-vet/). A story costs about $0.26 to $0.30 |
| 5 | **S2** Memory and the test harness | **In flight; latest gate fails** | Facts are recorded after each chapter and recalled by relevance, importance and recency; general and narrow contradiction checks, live repair before release for eligible held-ahead chapters, review flags and a 100-chapter stress harness [`src/story/memory/`, `src/story/telling/write.ts`, `eval/stress/`] | "A 100-chapter run with no contradiction the checker can find." **Not met.** The 17 Dec gate completed and remembered all 100 chapters but left one blind-labelled real slip in chapter 50 against `f124`; the other three findings were excused [`eval/stress/runs/2026-12-17-3ca6f871.json`] |
| 6 | **S3** Mystery as a novel (was "The full plot layer" until 9 Dec) | **Partly on main** | Short, medium and novel planning, act-by-act planning for longer stories, casting from sheets and relationships, callbacks and endings from state are in code [`src/story/planner-long.ts`, `src/story/showrunner/`, `src/story/casting.ts`, `src/story/director.ts`]. Romantic roles exclude minors and unknown-age characters [`src/story/casting.ts`, `src/story/plan.ts`]; stories and plans pin the published version, or the current world sequence before first publication [`db/migrations/0019_world_pin.sql`, `src/world/snapshot.ts`] | Since 9 Dec: a medium-length mystery reads to you like a novel with choices, two routes reach different kinds of ending, and every headless route reaches a planned ending in range, none early. **Not yet met:** the medium and novel acceptance bot runs have not been done. The existing age rule is in code; its tightening is in progress 2026-12-19 (card age), not done. |
| 7 | **S4** Beta readiness | **Not started** | Only groundwork: daily, hourly and concurrent limits on story spending [`src/story/service.ts`]. No accounts, no content-rating check on output | Beta opens with one or two curated worlds. Not started |
| 8 | **W4** Other people's books | **Partly built** | Upload with a rights answer, queued reading/build work and a review page exist [`app/worlds/book-actions.ts`, `src/corpus/upload.ts`, `app/worlds/[worldId]/review/page.tsx`]. Rebuilding only changed chapters is not implemented | A friend builds a world from their own book. The outside-book flow has not been verified end to end |
| 9 | **S5** Atmosphere | **Partly on main**, ahead of its place | Each world's type and colour, a journal and cast panel on the reading page [`lib/look.ts`, `app/t/[slug]/read/Journal.tsx`]. The sample story has illustrated places; live stories have no generated illustrations, and there is no sound | A beta reader finishes a session without prompting. Not tested |
| 10 | **W5** Generated and hand-built worlds | **Not started** | Nothing | "A generated world passes the same validation as a built one." Not started |
| 11 | **S6** Publishing, carry-over, typed actions | **Not started** | Nothing | "Someone else publishes a world you can read." Not started |

Three more things exist that the plan does not list as steps: a **prose bench** that chose the writing model by blind judging [`eval/prose-bench/verdict-2026-12-09.md`, `/bench`], a **look drafting** tool that proposes three looks per world [`src/looks/draft.ts`, `/looks/[world]`], and the **design system** [`DESIGN.md`].

What is in the two real worlds (database, after the Review decisions were applied). The marks are the sample drawn before the decisions; after them the overnight log reports fact accuracy of 89% (Holmes) and 87% (Pride and Prejudice); the Quality page redraws the sample:

| | Holmes | Pride and Prejudice |
|---|---|---|
| Entities | 390 | 144 |
| Facts, claims | 147, 60 | 237, 60 |
| Events, knowledge records | 190, 138 | 365, 273 |
| Relationship moments | 187 | 487 |
| Sheets, seats, tensions | 56, 5, 12 | 29, 5, 11 |
| Disguise | Hosmer Angel worn by Windibank | none |
| Look chosen | Fog proof | Silhouette |
| Accuracy marks recorded (items judged correct) | facts 46 of 50, moments 15 of 15, events 8 of 8, knowledge 7 of 7 | facts 43 of 50, 15 of 15, 8 of 8, 7 of 7 |

### Where the build differs from the plan

These are choices the build made. Each is in the overnight decision log.

- **Relationship standing is words, not numbers.** The plan said moments would move axes by fixed formula. The build records one word from a fixed ladder per axis, and the latest word wins [`STANDINGS` in `src/world/operations.ts`]. One cost: when this was decided, the latest word alone would have ended Pride and Prejudice with Elizabeth "doubting" Darcy, so W3's sheets judge standing from the whole run of moments instead.
- **Plans are written ahead.** The plan has the planner run when a reader starts. A plan takes about three minutes, so plans are made in advance with a placeholder for the reader's name [`src/story/pool.ts`].
- **Every offered choice is written ahead.** About 60% of the writing cost is for chapters the reader never opens, to hide the wait [`src/story/play.ts`].
- **Contradictions in memory are caught by two checks, not one.** A contradiction counts if either flags it. One check caught 78% of planted slips; two caught 90% [branch `feat/story-memory`].
- **Disguises** (a persona that resolves to its wearer for facts but keeps its own feelings) are not in the plan. They were added for Hosmer Angel and Windibank [`entity.persona` in `src/world/operations.ts`].
- **Nothing is published.** `version.publish` exists but no page or script calls it, so a story reads the world as it is now, not a frozen version [ARCHITECTURE.md, "What is not on main yet"].

## B. Ideas borrowed from games and other sources

Every idea PLAN.md's "Borrowed ideas" lists, with the source as the plan names it. "Used" means code on `main` does it. "Partly" says what part. "Not used yet" means I found no code for it. The right-hand column gives the file or page.

### Story shape and endings

| Idea (source) | In one sentence | Used? | Where |
|---|---|---|---|
| Storylets with prerequisites and effects (Fallen London, Emily Short) | A small piece of story that is offered only when some things are true, and changes things when taken | **Partly.** Each action has requirements and effects; there is no pool of storylets, just a fixed menu per chapter | `Action.requires`, `Action.effects` in `src/story/plan.ts` |
| Storylets anchored to turns (Suzerain) | Pieces tied to a particular turn, so the pace is controlled | **Partly.** Each action belongs to the chapter it follows | `Action.after` in `src/story/plan.ts` |
| Acts as bottlenecks (branch and bottleneck, Sam Ashwell) | Branches spread out, then rejoin at fixed points | **Used**, in small form: three acts; routes share each act's beats, except that an early ending skips them | `Act` in `src/story/plan.ts`, `src/story/director.ts` |
| A few ending passages become many endings by reading state (branch-and-bottleneck example, Telltale) | One closing scene is told differently depending on what the reader did | **Used**, in a simple form: five separately planned endings, chosen by rules, never by the model; there is no smaller set of passages recombined | `endingAfter` in `src/story/state.ts` |
| Priority tiers so the main story always lands (Hades) | The most important beats are guaranteed; lesser ones come and go | **Partly.** Every route reaching an act normally gets that act's beats; there are no tiers | `briefFor` in `src/story/director.ts` |
| Flags and callbacks inside shared scenes (Telltale) | A choice sets a mark that later scenes check or refer back to | **Used.** Actions set and require flags; each earlier choice gets a callback line in the brief | `effects.flags`, `should` in `src/story/director.ts` |
| Choosing only among legal moves (knowledge-graph walkers, LLM-ARK) | The model picks from a list the code produced, never invents a move | **Used.** Code lists legal actions; an offer that hides every way to win is refused | `legalActions`, `checkFairOffer` in `src/story/state.ts` |
| Spine of goals the director works toward (StoryAssembler) | A chain of goals the story is steered along | **Not used yet.** Needs S3's gates | |
| Coarse outline, re-planned as the story moves (DOC, Re3) | Plan roughly, re-plan in detail as the story goes | **Not used yet.** A plan is made once | |
| Multi-chapter arcs as small state machines (Crusader Kings 3 story cycles) | A mini-story with a start, middle and rule for when it ends | **Not used yet** | |
| Bounded scenes with exit conditions (the hybrid state-graph pattern) | A scene that cannot end until its conditions are met | **Not used yet** | |

### The director's pacing

| Idea (source) | In one sentence | Used? | Where |
|---|---|---|---|
| Timers that force progress (Drama Llama, Kreminski) | A clock that makes something happen if the reader dawdles | **Not used yet.** Danger is a counter that can end the story, not a timer | |
| Pacing by frequency, with relax periods (Left 4 Dead's AI Director) | Control how often trouble comes, with rests between | **Not used yet** | |
| Damping to stop runaway cascades (Dwarf Fortress) | A cap so one event cannot set off an endless chain | **Not used yet.** No cascades exist | |
| Clocks at different speeds, daily reflection (Project Sid, inZOI) | Scenes move every chapter; off-screen people move once a day, when they reflect and adjust their plans; factions and places move more slowly still | **Not used yet** | |
| Selectable storyteller temperaments (RimWorld, later) | A steady, a gentle and a wild storyteller to choose from | **Not used yet.** Listed under "Later, maybe" | |
| Casting characters into the roles of a play (Wildermyth) | Score each character for each role in the plot | **Not used yet.** A model chooses the cast from the 40 most-mentioned characters; the sheets and relationships that scoring would use now exist but nothing reads them | `src/story/planner.ts` |
| Trait profiles that scale reactions (Crusader Kings 3) | A character's traits decide how strongly they react | **Not used yet.** Traits are on sheets; nothing reads them | `sheet.set` in `src/world/operations.ts` |

### Memory

| Idea (source) | In one sentence | Used? | Where |
|---|---|---|---|
| Memory scored by recency, importance, relevance (Generative Agents, Park et al.) | Pick what the writer remembers by how recent, important and on-topic it is | **In flight** (0.5 relevance, 0.3 importance, 0.2 recency) | `src/story/memory/recall.ts` on `feat/story-memory` |
| Three memory tiers by authority; retrieval filtered by story state (the three-layer memory pattern, state-gated GraphRAG) | Engine facts first, then recent chapters, then recalled details, and only what is true now and known to the hero | **In flight** | `src/story/memory/recall.ts` on the branch |
| Reflections that cite events (audit of the Generative Agents code) | A character's conclusion must point at the events behind it | **In flight.** A belief fact must cite the facts it rests on | `Fact` in `src/story/state.ts` on the branch |
| Facts with validity ranges (Zep/Graphiti) | Each fact says from when to when it was true; old truths are ended, not erased | **Used** in the world: every fact has a start part and, when it stops holding, an end part (it can stay open). **In flight** for stories | `FactSnapshot` in `src/world/operations.ts` |
| Facts as links between entities, closed lists of valid entities (lore triples, graph-constrained decoding) | A fact is "this person, this relationship, that person", over a fixed list of allowed kinds | **Used** in the world builder; **partly** in stories | `CORE_LINKS`, `vocab.declare` in `src/world/operations.ts`; `checkPlan` in `src/story/plan.ts` |
| Authored text compiled offline into story material (Adaptive Narrative Strategy, arXiv 2611.01954) | Turn the books into ready-to-use story material before any story starts | **Partly.** W3 builds sheets, seats and tensions once per world. Native situations are not built, and stories do not read any of it yet | `src/builder/derive/run.ts` |

### How the model is kept in its place

| Idea (source) | In one sentence | Used? | Where |
|---|---|---|---|
| State rebuilt by replaying a log (event sourcing) | Keep every change as a record; the current state is whatever replaying the records gives | **Used.** This is the core of both worlds and stories | `src/world/reducer.ts`, `src/story/state.ts` |
| Code owns state; the model is a bounded surface layer (neuro-symbolic consensus; PUBG Ally's two-system split) | Code decides what is true and what happens; the model proposes and writes | **Used** | `checkPlan`, `validatePlan` in `src/story/`; the world reducer |
| Engine facts as the only ground truth (PUBG Ally's observation tools) | The model may only state what the engine tells it | **Partly.** Plot facts reach the writer through the brief, but earlier chapters are also sent whole and nothing says the brief wins | `src/story/telling/context.ts` |
| Must, should, may and must not, with cooldowns (PUBG Ally's reactivity priors) | Tell the writer what must happen, what to try for, what is optional and what is forbidden | **Used**; cooldowns not built | `Brief` in `src/story/brief.ts` |
| One point of decision feeding prose and state (Project Sid's cognitive controller) | The same decision drives the text and the state, so they cannot drift apart | **Partly.** State decides, the brief carries it; the prose cannot change state | `src/story/director.ts` |
| The model renders text from an engine's state; hand-written playbooks (Hidden Door) | A person writes the shape of each genre; the model dresses it in prose | **Used** | `src/story/playbooks/mystery.ts` |
| Strict schemas, reasoning first, truncation checks, small schemas (the constrained-decoding section) | Force structured answers, check them for cut-off, keep each call small | **Mostly used.** Every structured call is strict-schema and checked for cut-off and empty output, and calls are small; the planner, choice and title schemas put reasoning first, the spoiler check reasons per verdict, and some builder schemas have none | `src/llm/call.ts` |
| One batch of changes per call (sandboxed code agents; the cost of tool loops) | One call, one answer; no multi-round tool loops | **Used** | no tool loops anywhere |
| Think early, write fast; the best model for pivotal chapters (the latency and unit-economics sections of the second document) | Spend the thinking on planning; keep writing quick; save the strongest model for the key chapters | **Partly.** Plans are made ahead at high reasoning; the writer also runs at high reasoning (chosen on the bench), and one model writes every chapter | `proseModel()` in `src/story/telling/write.ts` |
| Stable prompt prefix (prefix caching) | Put what never changes first so the provider can reuse it | **Used** | `src/story/telling/prompt.ts` |

### Safety and testing

| Idea (source) | In one sentence | Used? | Where |
|---|---|---|---|
| The builder as a security boundary (Prompt Infection, memory write-gates) | A poisoned book must not reach every reader | **Partly.** Text stored in a world is scanned for instruction-like content; book text is escaped in most prompts but not the survey, profile and look ones | `src/safety/scan.ts`, `src/world/reducer.ts` |
| Five check points (five-stage guardrails) | Check at input, brief, retrieval, state change and output | **Partly.** Not output | |
| Scripted random playthroughs as tests (ChoiceScript's Randomtest) | Bots play the story many times to find dead ends | **Used**, stronger than the original: every route is played, not a sample | `allRoutes`, `validatePlan` in `src/story/headless.ts` |
| Reader bots, layered grading (adversarial test gyms) | Bots with different temperaments; checks in code, then strict and lenient model graders | **In flight** | `src/story/bots.ts`, `src/story/grade.ts` on the branch |
| Villain test, character probes, character limits (trained-in helpfulness breaking villains; Ubisoft NEO NPC) | Test that villains stay villains, probe each major character in test scenes, let authors forbid roles | **Partly.** One villain scene is in the prose bench. Character probes and character limits are not built | `eval/prose-bench/fixtures.ts` |
| Stay, advance or bridge; invariants; the review loop (Adaptive Narrative Strategy) | Each chapter stays in scene, moves to a canon scene or bridges; authors fix invariants; a model proposes prompt changes for a person to approve | **Partly.** Invariants are stored (three confirmed, each with a passage) but nothing checks stories against them. The review loop is in flight. Stay, advance or bridge is not built | `world.invariant.set` in `src/world/operations.ts`; `src/story/review.ts` on the branch |
| Stored chapters survive an outage; a fallback provider (Suck Up!) | Chapters already written stay readable; a second provider takes over | **Partly.** Chapters are stored. The world builder has a fallback provider; story calls do not | `src/story/view.ts`, `src/llm/providers.ts` |

### New in this plan, with no source to lean on

| Idea | In one sentence | Used? | Where |
|---|---|---|---|
| Tensions and entry seats as the bridge between a world and its stories | A world records unresolved conflicts and places a newcomer could enter, which any genre can use | **Built, unread.** They exist in both worlds; no story reads them | `tension.set`, `seat.set` in `src/world/operations.ts` |
| Evidence checking in four layers | The quote must exist, the people must be named, the types must fit, and a second model must agree the passage supports it | **Used.** A person or entity never named in the part flags an item for review rather than rejecting it | `src/builder/facts/run.ts`, `src/builder/relationships/run.ts` |
| Blending two playbooks with knots | A romance with a mystery thread, tied together at one or two points | **Not used yet.** Needs S7 (moved from S3 on 9 Dec) | |

### In the world plan, not in PLAN.md's lists

| Idea | In one sentence | Used? | Where |
|---|---|---|---|
| Claims kept apart from facts (plan/world-creator.md) | What a character says is not true until narration, a second speaker or a judge-supported account by one of its own parties confirms it under the merge rules, or until a person accepts a qualifying one in Review (own account, or one another speaker corroborates) or uses **Take as true** | **Used** | `mergeFacts` in `src/builder/facts/run.ts`; "Take as true" in Review |

### Sources named in the plan's links, and the product examples

| Source | What the plan takes from it | Used? | Where |
|---|---|---|---|
| Choice of Games' rules for choices | Choices that state their risk; no obviously best option | **Partly.** Every offered choice must carry a stated risk (the schema requires it); "no obviously best option" is an instruction to the planner, not a check in code | `OfferedChoice.risk` in `src/story/state.ts`, `src/story/planner.ts` |
| Pentiment's fonts | A world sets its own type, so the page has a voice | **Used.** Each world has its own type and colour, checked for readability | `lib/look.ts`, `lib/published-looks.ts` |
| Line length research (Baymard) | A reading column of comfortable width | **Used.** A look must keep its measure inside a set range | `checkLook` in `lib/look.ts`, DESIGN.md "Readability Floor Rule" |
| Why AI role-play prose turns to slop | A banned-phrase check and a rewrite | **Partly.** The check and rewrite prompt are written and tested but the live writer does not call them; the writer is only told to avoid the phrases. Held | `src/story/telling/stock-phrases.ts` |
| PANGeA (validating free text against rules) | Check what a person types against the world's rules | **Not used yet.** Typed text is S6 | |
| Jon Ingold on reading in games; Friends & Fables; AI Dungeon context; static versus agentic game master | Background reading | **Not used as a named mechanism.** The plan lists them as sources and names no specific idea taken | |
| Telltale's games, Suzerain, Roadwarden, Disco Elysium (PRODUCT.md) | Examples of text-heavy work that succeeds, "to learn from, not a look to copy" | Nothing specific to point at | |
| Vercel AI SDK structured output | How to get strict-schema answers | **Used.** The model wrapper is built on the AI SDK | `src/llm/call.ts` |
| Public domain 2026, Character.AI removing Harry Potter characters, Authors Guild v. OpenAI | Legal background for what books can be used | Background only; nothing in code | |
| The plan's "Later, maybe" list (a tuned voice, reader profile, second character, typed actions with a map to the nearest legal action and a long-window classifier for slow attacks (Promptfoo, Garak, PyRIT, unverified), voice narration, generative music) | Ideas parked until after the beta | **Not used yet**, by design | |

## C. Open decisions and held work (9 December)

You asked for a review before more is built. These are the pauses, what each is, and what I would need from you.

### Decisions only you can take

| Question | Where it stands |
|---|---|
| **S2 (memory): what now?** | The zero-real-slip bar is set. The latest gate, run `2026-12-17-3ca6f871`, fails by one real slip: chapter 50 contradicts `f124`; the other three findings were excused [`eval/stress/runs/2026-12-17-3ca6f871.json`]. The narrow checker and eligible live repair-before-release are already in code (see Held work). Keep the bar; diagnose the failure class and rerun only after a fix. Do not accept this run as passing or weaken the gate. |
| **Stays that never close** | The Review queue is decided and applied, and accepted own accounts now count: fact recall is 69% (Holmes, 20 of 29) and 84% (Pride and Prejudice, 31 of 37). The open item: a character's stay at a place ("is at", "lives at") never ends when they leave off the page; all 11 failures in the earlier, pre-decision accuracy sample were of this kind. The world builder's plan: the facts prompt proposes the departures it reads, the merge treats a house and the place it is in as one home, and an event that places someone elsewhere closes the old stay. Cost about $0.20 to re-ask only the affected parts, or $0.80 to $1.00 to re-read both books; the merge parts cost nothing. Until then stories should not read "where X is now" from an open "is at" fact (overnight log) |
| **Invariants** | Eight were originally proposed. Three were confirmed with passages (2 for Pride and Prejudice, 1 reworded for Holmes), as the Opus review recommended, and five were removed. New plans are checked against confirmed invariants, but this does not check every chapter's prose; decide whether the plan-level check is enough [`src/story/checks/invariants.ts`, `src/story/pool.ts`] |
| **Pushing** | Nothing has been pushed. When to push stays with you |

### Held work

| Item | What it is | Why held | What it needs from you |
|---|---|---|---|
| **S3: mystery as a novel** | **Partly shipped.** Short, medium and novel plans, act planning, cast scoring, callbacks and state-based endings are in code [`src/story/planner-long.ts`, `src/story/showrunner/`, `src/story/casting.ts`, `src/story/director.ts`]. Romantic-role casting excludes minors and unknown ages; stories and plans pin the published version, or the current world sequence before first publication [`src/story/casting.ts`, `src/story/plan.ts`, `db/migrations/0019_world_pin.sql`] | The engine is present, but the medium and novel acceptance bot runs are not done. Broader optional world context in planning is not scoped | The old age and pinning questions are answered by code; no new decision is needed on them. Age-rule tightening is in progress 2026-12-19 (card age), not done. Scope optional context separately; approve the budget before acceptance bot runs |
| **Accepted suggestion 1: stories read the world's relationships** | **Shipped.** Book bonds are copied into the plan and selected for chapter briefs [`src/story/book.ts:25-43`, `src/story/director.ts:199-210`] | Already used by planning and the live director; not waiting for S3 | Nothing |
| **Accepted suggestion 2: banned-phrase check and polish pass** | **Shipped.** The live writer holds flagged paragraphs and calls the stock-phrase polish before release/storage [`src/story/telling/polish.ts:29-33,68-119`, `src/story/telling/write.ts:396-414,453-458`] | The live path exists; whole-story quality is not established by wiring alone | Nothing |
| **Accepted suggestion 3: the reader's length and canon, sent at story start** | **Shipped across Ask and Begin.** Medium/novel length travels from Ask into planning; canon is applied when the edition begins. A shelf title's length is fixed by its plan [`app/t/[slug]/read/actions.ts:42-57`, `src/story/ask.ts:77-81,115-118`, `src/story/pool.ts:201-220`, `src/story/terms.ts:8-20,44-64`] | These terms now reach the engine, though length is chosen before planning rather than switched at Begin | Nothing |
| **S2 follow-ups** | **Partly shipped.** The narrow checker is part of production memory checks [`src/story/memory/record.ts:500-559`]; eligible held-ahead chapters get a live contradiction check and at most one repair before the output gate and release [`src/story/memory/repair.ts:95-128`, `src/story/telling/write.ts:304-324`]. The 17 Dec gate still fails by one real slip, chapter 50 against `f124` [`eval/stress/runs/2026-12-17-3ca6f871.json:8-18`]. The weekday-only deadline rule is in progress 2026-12-19 (card dl), not done | The zero-real-slip gate remains unmet; the deadline change is unfinished | Diagnose and fix the failure class before rerunning the gate; finish the weekday-only rule (card dl) |
| **Closing stays** (above) and **checking stories against invariants** | **Partly shipped.** The stay-closing stage is implemented [`src/builder/facts/stays.ts:70-90,174-220`]. New plans are checked against confirmed invariants and hard rules at the pinned world version [`src/story/checks/invariants.ts:29-35,120-145`, `src/story/pool.ts:222-224`] | The invariant check is plan-level, not a check of every chapter's prose; closure coverage on existing worlds is not verified here | Review any proposed stay closures; decide separately whether plan-level invariant checking is enough |
| **W3 extras** | **Partly shipped.** Reviewed pair standings and native situations feed story planning; place plates are implemented [`src/world/material.ts:8-35`, `src/story/showrunner/situations.ts:25-41`, `src/plates/draw.ts:446-469`]. The sheet editor shows citations but edits only the text [`app/worlds/entity-sheet.tsx:37-59`] | Editing or correcting a sheet line's citations from the sheet editor remains open | Decide whether citation editing there is still wanted |
| **W4: other people's books** | **Partly shipped.** Upload, rights answers, queued builds and a review page exist [`app/worlds/book-actions.ts:44-78`, `src/corpus/upload.ts:128-180`, `app/worlds/[worldId]/review/page.tsx:105-130`]. Rebuilding only changed chapters is not implemented; a real outside book and the non-developer review flow are not verified | The changed-chapter rebuild and real-user validation remain; the build order puts this after S3 and S4 | Nothing now; keep the remaining rebuild and validation after S3 and S4 |

### The plan's own open questions that are still open

From PLAN.md and the two part files:

- **Prose quality over a whole story.** The bench chose Terra at high reasoning for chapters on blind judging of single chapters. How it holds over a whole story is still open.
- **Blending two playbooks with knots** (now S7) is untested; it may need hand-written rules for each pair of genres.
- **Hand-written playbooks** set the quality of everything; how long a good one takes is unknown.
- **Going back to an earlier choice** (no story fails now, so it would be for curiosity), story length ranges, hosting, an accessibility standard and content moderation are undecided.
- **Whether the steps before the beta fit in a few months** is unknown.
- **Copyrighted worlds** cannot launch publicly without a licence.

### Looking at it yourself

Start the database (`npm run db:up`), then `npm run dev`. Browsing worlds, saved stories, existing looks and bench results does not call a model. Starting or resuming a live story, using "Ask for a change" (needs `WORLD_EDITING=on`; under $0.001), and drafting new looks (about $0.0015 a world) can incur model charges.

| To see | Open |
|---|---|
| The two worlds, with sources, timeline slider and relationships | `/worlds` (set `WORLD_EDITING=on` for edit forms) |
| Sheets | each character's or place's own page |
| Seats, tensions and invariants | each world's **Material** tab |
| Quality numbers and the sample to mark | each world's **Quality** tab |
| The review queue | each world's **Review** tab |
| A live story (writing costs money) | `/commission/titles`, "A Case of Your Own" |
| Five stories already written | [`docs/stories-to-vet/`](stories-to-vet/) |
| The looks | `/looks/holmes`, `/looks/austen` |
| The prose bench | `/bench` |
