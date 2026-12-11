# Book engine with an agent harness: overview and order

Status: phases 1 to 5 are built, merged and deployed (commit c94ad91, 10 December 2026); see "Status" below. Written 10 December 2026 from a read-only review of main at 7ed93e6 (three explorers over the story engine, the world builder and the LLM harness), the agent docs that ship with the installed ai@7.1.1 (node_modules/ai/docs/03-agents), PLAN.md, plan/*.md, docs/ARCHITECTURE.md, and the two research documents the original plan was built on: "Interactive Narrative Game Architectures" (INA) and "Modern AI Game Narrative Systems" (MAI), in ~/Downloads. The reading page has its own plan, [plan/reading-ui-upgrade.md](../reading-ui-upgrade.md).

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
- **Merge:** fixes, then merge into main, then the full test suite once. Paid evals (J10) run only at these phase-end runs, under a spend cap.

## Decisions taken (10 December)
- Harness: ToolLoopAgent from the installed ai@7, wrapped in src/agents/. No new framework. Not HarnessAgent: it runs coding-agent runtimes in sandboxes, too slow and heavy for reader-facing turns.
- Durability: the existing Cloudflare queue plus our own checkpoints. The model-call cache replays finished steps at no cost, and tools read a pinned world version, so a crashed run resumes. Revisit (Cloudflare Workflows or WorkflowAgent) only if the queue's time limit is shorter than a run.
- Act breaks: the showrunner starts when the reader picks the choice that leads into an act's last chapter, and plans one opening per act-break choice. One run per act; the reader sees an interlude only if it is late.
- Reader's world: one continuous world per reader per world, stored with a parent pointer so timelines can branch later. "Start fresh" is offered.
- Models: strong for the showrunner, small for sub-agents; the chapter writer stays one streamed call on the prose model.
- Narrator and author can change within a chapter, at section boundaries the plan places and code checks; a narrator can be a third party who never chooses. Accounts by anyone but the frame narrator are recorded as claims (owner, 10 December).
- Packs are first-party only to start. Medium (about 10 chapters) before novel (about 20). Romance is the second genre.

## Steps
- [x] Engine A: foundations, agent harness and world access (A7 measured on the live queue: at least 10 minutes)
- [x] Engine B: genre-neutral story core and packs (phases 1–3; romance planning quality is open: the first paid run passed 4 of 24, and the fix is merged to main, as build/ph6-romance)
- [x] Engine C: author and narrator (phase 3; v12 writer behind non-default narration until the paid bench)
- [x] Engine D: cast, canon and entry points (phase 3; long-plan route checks come with Engine E continuity)
- [x] Engine E part 1: chapter director upgrades in code
- [ ] Engine E part 2: showrunner agent, act-break re-planning and medium built (phases 4–5); novel length is built (11 to 14 chapters), but E9's gate, the paid bot run of a novel and of ten medium stories, is not run
- [x] Engine F: per-reader world
- [ ] Engine G: art and vibe (all but G6's art sub-agent, deferred to the showrunner's next step)
- [x] Engine H: author controls
- [x] Engine I: world builder additions (phase 5; I2, I3 and I5 have run on the paid eval sets, not on a real book)
- [ ] Engine J: safety, quality and evaluation (J1 to J8 and J11 built; J9, the review gate for each phase, and J10, evals for agents and prompt changes, are open; golden baselines exist for 14 sets)

## Status

- **Merged and deployed:** phases 1 to 5, at commit `c94ad91` on ifstori.website.
  - Phase 1: Engine A (agent harness, world tools, pinned versions, the queue spike) and G1.
  - Phases 2 to 4: Engine B (packs, the genre-neutral plan, romance), C, D, E1 and E4 (the showrunner), F, H, and G2 to G12 except G6.
  - Phase 5: act plans at each break (E2, E5), Engine I, and the bot runs, gates and quality checks (J3 to J8). Medium length (E8) is built on the same path; the plan files do not date it more closely.
- **Merged to main after `c94ad91` (checked 11 December 2026).** The bullets give each branch's first paid run, from before its merge. Their re-runs are in commits `c9cd733`, `da15958` and `9120bd8`.
  - `build/ph6-romance`: the romance planner counts standings only when actions set them, plus the romance eval. The first paid terra run of `story.plan.romance` passed 4 of 24.
  - `build/ph6-showrunner`: agent runs spend their cap by what steps cost (showrunner budget accounting). The first paid showrunner run passed 8 of 30.
  - `build/ph6-small`: small-model checks on luna. The first luna runs passed 29 of 45 (`story.plan.leaks`) and 20 of 30 (`story.choices`).
- **Measured:** A7, the queue's wall-clock limit, held 10.1 minutes on the live queue (see [docs/DEPLOY.md](../../docs/DEPLOY.md)). Chunking stays off.
- **Open next:** E9 (the novel gate and the paid bot run), G6 (visual brief and art sub-agent), J9 and J10. The three phase 6 fix branches are merged.

## Later

Deferred. Not built, and outside phases 1 to 5. Each comes back only when the owner asks for it.

- Author and reader model pickers. `/settings` already has presets and a per-role choice from the pinned list (`app/settings/ModelsForm.tsx`); confirm which picker the owner means before reopening this item.
- Recommended models, and an author model comparison.
- Vercel AI Gateway as a provider route.
- Subscription logins (Claude Pro or Max, a ChatGPT plan, OpenCode Go). API keys only, as now.
- An explicit characters engine. Only the skill-based first step exists (the casting agent and the genre skills).
- G6: the visual brief and the art sub-agent.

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
The queue consumer's wall-clock limit (Segment A spike) and how long a showrunner run takes (Segment E). Both gate the durability decision above. Result: the consumer's limit is at least 10.1 minutes (A7, docs/DEPLOY.md), so chunking stays off. The showrunner's run times are not yet measured (no bot-run report is in the repository).