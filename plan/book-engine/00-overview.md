# Book engine with an agent harness: overview and order

Status: plan only, nothing changed. Written 10 December 2026 from a read-only review of main at 7ed93e6 (three explorers over the story engine, the world builder and the LLM harness), the agent docs that ship with the installed ai@7.1.1 (node_modules/ai/docs/03-agents), PLAN.md, plan/*.md, docs/ARCHITECTURE.md, and the two research documents the original plan was built on: "Interactive Narrative Game Architectures" (INA) and "Modern AI Game Narrative Systems" (MAI), in ~/Downloads. The reading page has its own plan, [plan/reading-ui-upgrade.md](../reading-ui-upgrade.md).

## What this is
Turn today's engine (one genre, mystery; one length, three chapters; a director that is a template) into a book engine:
- any genre as a pack, with mystery the first;
- a chosen author and narrator (person, tense, distance, reliability, letters and diaries), either of which can change within a chapter, with third parties (a witness, a bystander, an editor) able to narrate;
- canon characters on the reader's terms, and the protagonist entering through the world's entry points;
- 10- and 20-chapter books, re-planned at each act break by a director agent that researches the world;
- a world that remembers each reader's stories and carries them into the next;
- art and mood directed per story inside the author's house style, where the house style is a whole kit of design variables (paper, type, chapter openings, ornaments, choice marks, document forms, motion, pictures, the page's own words) that the author sets or has drafted from a vibe brief, and locks or leaves open to the director;
- an author who can shape and guarantee all of it.

## Principles
- Code owns the truth, the act breaks and the endings. Agents read anything and propose; code checks every proposal, and only a reducer changes state (PLAN.md's core bet, kept).
- New decision, replacing PLAN.md's "no multi-round tool loops": agents may run multi-step tool loops for decisions (planning, directing, casting, recording a reader's world). Prose stays one streamed call. Record this as a decision row in PLAN.md with the reason when Segment A lands.
- State stays subjective: standings as words, short facts with sources, costs felt in prose. No stats, scores or bars (the novel-not-game decisions of 9 December stand).
- New capability arrives only as a new pack, length or setting value, so stories already begun read unchanged. No feature flags.
- Packs and settings are skills: a SKILL.md an agent loads on demand, plus a typed pack.json that code reads. Rules live only in pack.json.

## How each phase is built and reviewed
- **Build:** implementers work in parallel worktrees, with quick tests only (the tests they touch, typecheck, lint).
- **Review:** after a phase, a reviewer agent checks each branch. When the phase touches a prompt, tool, skill or agent loop, the review runs the harness and prompt gate (Engine J, J9) with the llm-app-engineering skill, and the agents are built to the harness contract (Engine A, A9).
- **Merge:** fixes, then merge into late-night, then the full test suite once. Paid evals (J10) run only at these phase-end runs, under a spend cap.

## Decisions taken (10 December)
- Harness: ToolLoopAgent from the installed ai@7, wrapped in src/agents/. No new framework. Not HarnessAgent: it runs coding-agent runtimes in sandboxes, too slow and heavy for reader-facing turns.
- Durability: the existing Cloudflare queue plus our own checkpoints. The model-call cache replays finished steps at no cost, and tools read a pinned world version, so a crashed run resumes. Revisit (Cloudflare Workflows or WorkflowAgent) only if the queue's time limit is shorter than a run.
- Act breaks: the showrunner starts when the reader picks the choice that leads into an act's last chapter, and plans one opening per act-break choice. One run per act; the reader sees an interlude only if it is late.
- Reader's world: one continuous world per reader per world, stored with a parent pointer so timelines can branch later. "Start fresh" is offered.
- Models: strong for the showrunner, small for sub-agents; the chapter writer stays one streamed call on the prose model.
- Narrator and author can change within a chapter, at section boundaries the plan places and code checks; a narrator can be a third party who never chooses. Accounts by anyone but the frame narrator are recorded as claims (owner, 10 December).
- Packs are first-party only to start. Medium (about 10 chapters) before novel (about 20). Romance is the second genre.

## Steps
- [ ] Engine A: foundations, agent harness and world access (done except the A7 queue spike, which needs a deploy)
- [x] Engine B: genre-neutral story core and packs (phases 1–3; romance planning quality awaits the paid eval)
- [x] Engine C: author and narrator (phase 3; v12 writer behind non-default narration until the paid bench)
- [x] Engine D: cast, canon and entry points (phase 3; long-plan route checks come with Engine E continuity)
- [x] Engine E part 1: chapter director upgrades in code
- [ ] Engine E part 2: showrunner agent, act-break re-planning and medium built (phases 4–5); novel (E9) and the paid ten-story bot run still to do
- [x] Engine F: per-reader world
- [ ] Engine G: art and vibe (all but G6's art sub-agent, deferred to the showrunner's next step)
- [x] Engine H: author controls
- [x] Engine I: world builder additions (phase 5; the stages have not run on a real book yet)
- [ ] Engine J: safety, quality and evaluation (J2–J8 built; J9 runs every phase; J10 evals partly run in phases 3–5)

## Segments (one plan each)
| # | Plan | Needs | Size |
|---|---|---|---|
| A | [Foundations: agent harness and world access](a-foundations.md) | — | M |
| B | [Genre-neutral story core and packs](b-story-core-and-packs.md) | A | L |
| C | [Author and narrator](c-author-and-narrator.md) | B | M |
| D | [Cast, canon and entry points](d-cast-and-canon.md) | B | M |
| E | [The director and longer books](e-director-and-longer-books.md) | B, D | L |
| F | [Per-reader world](f-per-reader-world.md) | E (act breaks) | L |
| G | [Art and vibe](g-art-and-vibe.md) | B (pack loader) | L |
| H | [Author controls](h-author-controls.md) | A, B; parts of D and G | M |
| I | [World builder additions](i-world-builder-additions.md) | A | M |
| J | [Safety, quality and evaluation](j-safety-quality-evaluation.md) | — | runs alongside |

Order: A, then B, then C, D and the code half of E in parallel, then E's showrunner, then F. G, H and I fit around them once their prerequisites land. Each item in J ships with the segment it guards.

## Where the research lands
| Idea | Source | Segment |
|---|---|---|
| Fast and slow systems; one point of decision | MAI: PUBG Ally, Project Sid | E |
| State-filtered retrieval (as of a point, known to whom) | MAI: three memory tiers, state-gated GraphRAG | A |
| At most 5–8 tools per step; script instead of tool rounds | MAI: tool caps, NVIGI code agents | A, E |
| Think early, write fast; strong model for key chapters | MAI: latency and unit economics | A, E |
| Six rule stages for resolving a choice | INA: Inform 7 rulebooks | B |
| Story shapes as data (branch and bottleneck, quest, sorting hat, loop and grow) | INA: Ashwell | B, F |
| Read-without-write flag lint; Monte Carlo playthroughs | INA: Quicktest, Randomtest | B, E |
| Salience-scored callbacks with priority tiers and no repeats | INA: Valve rule database, Hades | E |
| Storylet library anchored to acts, planned toward goals | INA: QBN, Suzerain, StoryAssembler | E |
| Role scoring (required, optional, forbidden) | INA: Wildermyth | D |
| Determinant-character check | INA: Telltale lessons | D |
| Consequences visible in art; legacy heroes | INA: Wildermyth | G, F |
| Save import into the sequel | INA: Mass Effect | F |
| Reflection between stories, citing events | MAI: Generative Agents, inZOI | F |
| Story sifting for seeds and for what to read next | INA: Felt | I, F |
| Native situations compiled offline; stay, advance or bridge | MAI: Adaptive Narrative Strategy | I, E |
| Curated name lists | INA: Wildermyth | I |
| Prompt Infection, write gates, five check points, grading cascade, villain test, post-run optimizer | MAI | J |
| Patent caution on automatic NPC-to-NPC cascades | INA: Nemesis, US10926179B2 | F |

## Left out on purpose
Clocks and threat waves (Left 4 Dead), wealth-scaled difficulty (RimWorld), free-running agent societies and cascades (Project Sid, Dwarf Fortress): game pressure, not a novel's. On-device models, VRAM, voice, local constrained decoding: not a text web app's problems. Choice percentages from other readers (Telltale): conflicts with "felt, not shown"; at most an optional afterword, later.

## Two unknowns measured first
The queue consumer's wall-clock limit (Segment A spike) and how long a showrunner run takes (Segment E). Both gate the durability decision above.