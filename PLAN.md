# Interactive fiction platform: plan

Written 8 December 2026 and revised the same day. Revised again on 9 December, when the owner set the direction: a novel with choices, not a game. This is the direction and build order, not a spec. What is built is in [docs/REVIEW.md](docs/REVIEW.md) (its status note is current) and [plan/book-engine/00-overview.md](plan/book-engine/00-overview.md).

The plan is in three files:

- **This file:** what the product is, the decisions, what the two parts share, and the build order.
- **[Part 1: World creator](plan/world-creator.md):** books in, a world out. Its build plan for W1 and W2 is [world-builder-build.md](plan/world-builder-build.md).
- **[Part 2: Story creator](plan/story-creator.md):** a world and a reader's settings in, a story out. Plot and telling are separate layers.

## What this is

A reading product: a book that reacts to you. The reader picks a world and the kind of story they want, reads a chapter, picks one of a few choices, and the next chapter is written for them.

It reads like a novel with choices, not a game (the owner, 9 December 2026). The reader is reading a book, not playing one: there is no losing, no score, no game over and no risk shown on a choice. Choices matter because later chapters remember them. The world is there to keep each story consistent.

Worlds come from three places, all built into the same format:

- one or more existing books (public domain, or manuscripts the uploader has rights to)
- a world generated from a genre template and the reader's wishes
- later, a world an author builds and publishes for other readers

## Decisions made

| Question | Decision |
|---|---|
| Structure | Two parts, built and tested separately: a world creator and a story creator |
| World creation | Books are fed to a general builder. No step knows which book it is reading |
| First input | The Sherlock Holmes books (public domain), as a test of the builder, not a special case |
| Changing a world | Only through typed, logged operations, and every world can be viewed |
| Genre | The world supplies the setting. The reader chooses the plot genre separately, and from S7 can blend two |
| Plot and telling | Separate layers. Plot produces data, telling produces prose |
| Reader freedom at first | Choices only. Typed actions come last |
| Story length | Short story (4 chapters), medium (6 to 8) or novel (11 to 14), for new plans from 10 December 2026; a story begun before keeps its count. The director decides the exact end |
| Endings | Every story ends. The world carries on |
| What it feels like (9 Dec) | Reading a novel, a journey, not playing a game. Not too much gamification. Replaces the earlier framing of a reader as a player who can lose |
| Losing (9 Dec) | Every ending is a real ending. No losing, no game over, no early end. Endings differ (hopeful, bittersweet, dark), and each one closes the story properly. Replaces "Early failure: possible at any point" |
| Showing a choice's risk (9 Dec) | Felt, not shown. Choices matter and later chapters remember them, but nothing is labelled with a risk or a cost |
| Kinds of choice (9 Dec) | A mix: what the protagonist does or says ("Agnes keeps the letter to herself") and where the story goes ("Follow Tench to the docks") |
| Next genre (9 Dec) | Stay with mystery and make it read like a novel first (S3). Romance and other playbooks come later (S7) |
| Agents for decisions (10 Dec) | A decision that needs looking things up (a showrunner's act plan, continuity, casting) is made by an agent: a bounded multi-step loop with read-only tools and a checked `submit`, in `src/agents`. This replaces "no multi-round tool loops" for those decisions only; every other call stays one call, one batch of changes. Code owns the truth: the only write is a submit that code validates, and no agent holds a tool that sends anything out |
| Packs as skills (10 Dec) | A genre, a writing style or an art look is a pack (`packs/<kind>/<id>@<version>`): `pack.json` holds the rules code enforces, `SKILL.md` the guidance an agent loads when it needs it. First-party packs are trusted instructions; anyone else's reach a model only as data until reviewed |
| Pinned world versions (10 Dec) | A story pins its world to one point of the world's log (the latest published version, else its current seq), and everything that reads the world for the story, prompts and agents alike, reads that snapshot, never the live projection |
| A novel, not a game, unchanged (10 Dec) | Agents and packs change how a book is made, not what it is: every route is a whole story, no losing, no early end, choices felt and not shown, and a reader's choices are still made only among legal actions |
| Site spend limits (10 Dec) | The site's keys are held to $20 a UTC month and $2 a reader a day (`wrangler.jsonc`). A reader's own key is held only to that reader's cap |
| Site models (10 Dec) | On the site's keys, prose and small calls run on gpt-6-luna at xhigh, and the director (planning, act breaks) on gpt-6.1-terra at high. A reader's own key uses the model the reader chose |
| Evals before wording (10 Dec) | A change to a prompt, model or loop is measured on its golden set before and after (`eval/golden`, `npm run eval`), several runs a case, with a dollar cap set before it starts. A prompt that ships goes through the review of `plan/book-engine`, J9, which is still open (the 10 December prompt audit used its checklist but does not close the gate) |
| First audience | Private beta within a few months |
| Stack | TypeScript end to end |
| Medium | Text only. No voice |

## The core bet

**Code owns the truth and the plot. The model only proposes and writes.**

This holds in both parts. In the world creator, the model proposes facts and code checks them against the text. In the story creator, the plot is decided as data and the model writes prose from it. The point is consistency: the world keeps every story true to itself, and the plot remembers every choice. It is not there to make a game of the story.

There is no chat history to compact. Every prompt is rebuilt from state, so each part is a fixed pipeline, not an open agent loop.

## How the parts connect

| From | To | What crosses |
|---|---|---|
| Books | World creator | Text, treated as data |
| World creator | Story creator | A published world version, read-only |
| Reader | Plot layer | Story settings, then one choice per chapter |
| Plot layer | Telling layer | A brief per chapter: what happens, and what must not |
| Telling layer | Plot layer | Incidental details it introduced, as proposals for code to check |
| Telling layer | Reader | Prose and worded choices |

Three consequences:

- **A world is reusable.** One world carries many stories in many genres, and no story changes it.
- **The plot can be tested without prose.** It is data, so scripted runs cost almost nothing.
- **The prose model can be swapped** without touching what happens.

## What both parts share

**One way to change state.** Everything that changes a world or a story is a typed operation, validated by code and appended to a log. Replaying a log always gives the same result, which gives versions, diffs, rollback and rewind.

**Stack:**

- **Harness:** Vercel AI SDK with plain pipeline code and Zod schemas.
- **Storage:** Postgres with JSONB and pgvector.
- **Tracing:** OpenTelemetry.
- **Models:** any OpenAI-compatible provider, with a second one configured as fallback. A strong model for extraction and prose, a small one for recording and choices, and the best available model reserved for pivotal chapters.
- **Not now:** graph databases, LangGraph and agent-memory frameworks. The state already does their job.

**Rules for model calls:**

- **Strict schema mode** for every structured call, never JSON requested in the prompt. Each schema puts a short reasoning field before the decision and ships with a few borderline examples.
- **Small schemas.** Several focused calls beat one call with a large schema.
- **One call, one batch of changes.** No multi-round tool loops, except in an agent (see Decisions made): each round resends the prompt, so an agent's instructions go first and are cached, its tools are few, and a tool result it has used is cut down to a summary.
- **Check every response** for truncated or empty output. One retry, then a safe fallback. Retry rate is tracked as a cost.
- **Think early, write fast.** Deliberate reasoning goes into planning. The prose call runs with little or no reasoning so the first paragraph arrives quickly.
- **Protect the cache.** Nothing that changes (dates, reader IDs) goes before the changing part of a prompt.

**Safety:**

- **Untrusted text** is the uploaded book, character creation input and any premise the reader types. All of it is treated as data and passes through schemas, never into instructions.
- **The world creator is a security boundary,** because a poisoned world would reach every reader of it.
- **A minor, or a character of unknown age, is never cast in a romantic role.** This is a rule in code that no setting lifts.
- **Checks sit at five points:** input, the director's brief, retrieval, state changes and output.
- **Accounts and per-reader cost caps** come before the beta. Cost is logged from the first chapter.

## Build order

The two parts have their own steps, listed in their files. This is the order they interleave in.

| Order | Step | Part | In short |
|---|---|---|---|
| 1 | W1 | World | Format, operation log, ingest, survey, a viewer that browses with sources |
| 2 | W2 | World | Extract, verify evidence, merge, time slider, edits, quality report |
| 3 | W3 | World | Derive: character sheets, places, voice, entry seats, tensions |
| 4 | S1 | Story | A first short story with an ending, and the reading page |
| 5 | S2 | Story | Memory and the test harness |
| 6 | S3 | Story | Mystery as a novel: the three lengths, casting from sheets, callbacks, endings from state |
| 7 | S4 | Story | Beta readiness |
| 8 | S7 | Story | More genres: romance and others, and blending two |
| 9 | W4 | World | Other people's books |
| 10 | S5 | Story | Atmosphere |
| 11 | W5 | World | Generated and hand-built worlds |
| 12 | S6 | Story | Publishing and typed actions |

The first three steps build no prose, and prose quality is the biggest unknown. Keep W1 to W3 thin, on two books, and move to S1 as soon as one world is good enough to write from.

S7 was split out of S3 on 9 December, when the owner chose to make mystery read like a novel before adding genres. It comes after S4, so the beta tests the reading on one genre first. It is numbered S7 so the other steps keep their names.

**Status (10 December 2026).** Built and deployed: W1 to W3; S1; S2 on main, with its 100-chapter bar not met; S3, through the book engine's phases 1 to 5; S7 for romance (the pack at version 2); S4 and S5 in part; S6 for publishing of versions only. Not started: W4 beyond developer scripts, and W5.

**In progress, not merged:** `build/ph6-romance` (the romance planner), `build/ph6-showrunner` (agent budgets by step cost) and `build/ph6-small` (small-model checks on luna). Their results are recorded as baselines in [ARCHITECTURE.md](docs/ARCHITECTURE.md#evals-and-the-prompt-audit) and not as merged work. When one merges, update the status here, in [plan/book-engine/00-overview.md](plan/book-engine/00-overview.md) and in ARCHITECTURE.

**Status (11 December 2026).** The three phase 6 branches have merged to main, so the "in progress" paragraph above is out of date. S2 (story memory, the reader bots, grading and the review loop) is on main; its 100-chapter bar is not met. W4 has an upload and build path behind sign-in and work ownership; rebuilding only changed chapters and a review queue a non-developer can use are not verified. The output check, the callback cooldowns, the polish pass and the villain test are on main, the villain test run by script and eval. The queue runs six consumers. The site requires sign-in and has sign-up open. J9, the review gate for each phase, is open. [docs/REVIEW.md](docs/REVIEW.md) has the detail.

S3 also widens how a story is told (owner, 9 December). Narration is a property of each story's plan, not a fixed protagonist: close on one character, alternating voices, an omniscient narrator, letters, time jumps. The back cover and the edition page already show it from the plan's data; the writer supports only what it does today, and teaching it the other modes is S3 engine work.

## Later, maybe

The book engine's deferred items (model pickers, subscription logins and others) are listed in [plan/book-engine/00-overview.md](plan/book-engine/00-overview.md#later).

- **A tuned voice.** Fine-tune a small model on a book's prose, or on collected stories for the recording step. Needs a provider that allows fine-tuning.
- **Reader profile.** Track how a reader tends to choose, so the director and the antagonists can adapt.

**Removed on 9 December, not deferred:** danger that ends a story, early failure and game-over endings. Every ending is a real ending, by the owner's decision; a story never stops early or is lost.

Moved here on 9 December because they make a story behave like a game, and the owner wants it to read like a novel. Each could come back only if a novel needs it:

- **Timers that force progress** (Drama Llama). A clock that makes things happen if the reader dawdles is a game's pressure; a novel's acts turn when the plan says.
- **Pacing by frequency with relax periods** (Left 4 Dead's AI Director). Waves of trouble are an action game's rhythm; the playbook's pacing profile sets where a chapter tightens or rests.
- **Cascade rules and damping** (Dwarf Fortress). A simulated chain of world events, and a brake on it; a novel needs the plot's events, not a simulation.
- **Story cycles as mechanics** (Crusader Kings 3). Event chains that fire on their own; arcs stay, but as planned parts of the novel.
- **Director temperaments** (RimWorld). A steady, a gentle and a wild storyteller are difficulty settings in disguise; tone and the reader's settings cover what a reader would want from them.
- **A second character.** Re-enter a world as someone new and meet the first protagonist.
- **For typed actions.** Map typed text to the nearest legal action before any model call, and add a classifier with a long window for attacks built up slowly. Candidate attack tools are Promptfoo, Garak and PyRIT; none is verified here.
- **Voice narration.** Hosted speech is reported at 50 to 100 times the cost of the text it reads.
- **Generative music.** Licensing is unsettled across the services checked.

## Open questions and unverified points

Each part lists its own. These apply to the whole:

- **Timeline:** whether the steps before the beta fit in a few months is unknown until the first steps show the pace.
- **Library details** come from third-party write-ups. Versions, and whether the OpenAI-compatible adapter behaves as documented, are not verified. This is an early check in W1.
- **Figures from the second document** (the schema benchmark, speech costs, latency numbers) are its own citations, some from vendors and small samples. None was re-checked here.
- **Content moderation:** the research found no solid source. It needs its own look in S4.
- **Public domain** status was checked for US law only, and per work. Later adaptations stay protected.
- **Evidence:** the claim that engines holding state outside the model do best rests partly on one reviewer's scoring.
- **Copyrighted worlds** such as Harry Potter cannot be launched publicly without a licence.

## Borrowed ideas and where they came from

From "Interactive Narrative Game Architectures" and the research:

| Idea | Source |
|---|---|
| Storylets with prerequisites and effects | Fallen London, Emily Short |
| Storylets anchored to turns for pacing | Suzerain |
| Acts as bottlenecks with free movement between them | Branch and bottleneck (Sam Ashwell) |
| A few ending passages turned into many endings by reading state | The branch-and-bottleneck example, Telltale |
| A spine of goals the director works toward | StoryAssembler |
| Timers that force progress (moved to "Later, maybe", 9 Dec) | Drama Llama (Kreminski) |
| A coarse outline, re-planned as the story moves | DOC and Re3 |
| Priority tiers so the main story always lands | Hades |
| Pacing by frequency, with relax periods (moved to "Later, maybe", 9 Dec) | Left 4 Dead's AI Director |
| Selectable storyteller temperaments (moved to "Later, maybe", 9 Dec) | RimWorld |
| Casting characters into the roles of a play | Wildermyth |
| Trait profiles that scale reactions | Crusader Kings 3 |
| Multi-chapter arcs (kept as planned parts of a novel; story cycles as mechanics moved to "Later, maybe", 9 Dec) | Crusader Kings 3 story cycles |
| Damping to stop runaway cascades (moved to "Later, maybe", 9 Dec) | Dwarf Fortress |
| Flags and callbacks inside shared scenes | Telltale |
| Scripted random playthroughs as tests | ChoiceScript's Randomtest |
| Memory scored by recency, importance, relevance | Generative Agents (Park et al.) |
| Facts with validity ranges | Zep/Graphiti |
| State rebuilt by replaying a log | Event sourcing |
| The model renders text from an engine's state; hand-written playbooks | Hidden Door |

From "Modern AI Game Narrative Systems":

| Idea | Source in the document |
|---|---|
| Code owns state, the model is a bounded surface layer | The neuro-symbolic consensus, PUBG Ally's two-system split |
| Engine facts as the only ground truth | PUBG Ally's observation tools |
| Must, should, may and must not, with cooldowns | PUBG Ally's reactivity priors |
| One point of decision feeding prose and state | Project Sid's cognitive controller |
| Clocks at different speeds, daily reflection | Project Sid, inZOI |
| Three memory tiers by authority, retrieval filtered by story state | The three-layer memory pattern, state-gated GraphRAG |
| Facts as links between entities, closed lists of valid entities | Lore triples, graph-constrained decoding |
| Reflections that cite events | The audit of the Generative Agents code |
| Choosing only among legal moves | Knowledge-graph walkers (LLM-ARK) |
| Bounded scenes with exit conditions | The hybrid state-graph pattern |
| Authored text compiled offline into story material | Adaptive Narrative Strategy (arXiv 2611.01954) |
| Stay, advance or bridge; invariants; the review loop | Adaptive Narrative Strategy (arXiv 2611.01954) |
| Strict schemas, reasoning first, truncation checks, small schemas | The constrained-decoding section |
| One batch of changes per call | Sandboxed code agents, the cost of tool loops |
| Think early, write fast; the best model for pivotal chapters | The latency and unit-economics sections |
| Stable prompt prefix | Prefix caching |
| Villain test, character probes, character limits | Trained-in helpfulness breaking villains, Ubisoft NEO NPC |
| The builder as a security boundary | Prompt Infection, memory write-gates |
| Five check points | Five-stage guardrails |
| Reader bots, layered grading | Adversarial test gyms |
| Stored chapters survive an outage, fallback provider | Suck Up! |

Read and left out because they do not apply to a text web app: on-device models, graphics-memory budgets, GPU scheduling, facial animation, voice latency, and grammar engines for self-hosted models.

New in this plan, with no source to lean on: tensions and entry seats as the bridge between a world and its stories, evidence checking in four layers, and blending two playbooks with knots (S7).

## Sources

Two documents supplied at the start: "Interactive Narrative Game Architectures" and "Modern AI Game Narrative Systems". Selected links from the research:

- Hidden Door's story harness: https://www.hiddendoor.co/blog/agentic-story-harness-narrative-ai-context-model
- Friends & Fables engine: https://fables.gg/blog/how-franz-works
- AI Dungeon context and memory: https://help.aidungeon.com/faq/what-goes-into-the-context-sent-to-the-ai
- Generative Agents: https://arxiv.org/abs/2304.03442
- Zep temporal knowledge graph: https://arxiv.org/html/2501.13956
- Static vs agentic game master: https://arxiv.org/abs/2502.19519
- Drama Llama (storylets with an LLM drama manager): https://arxiv.org/abs/2501.09099
- DOC (detailed outline control for long stories): https://arxiv.org/html/2212.10077v3
- PANGeA (validating free text against rules): https://doi.org/10.1609/aiide.v20i1.31876
- Why AI role-play prose turns to slop: https://composite.lucidity.sh/blog/ai-roleplay-slop.html
- Jon Ingold on reading in games: https://www.gamedeveloper.com/design/how-to-remove-the-frustration-of-reading-in-games
- Choice of Games' rules for choices: https://www.choiceofgames.com/2010/03/5-rules-for-writing-interesting-choices-in-multiple-choice-games/
- Pentiment's fonts: https://www.pcgamer.com/how-pentiments-hand-crafted-fonts-give-pen-and-ink-a-voice
- Line length research: https://baymard.com/research-articles/line-length-readability
- Vercel AI SDK structured output: https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data
- Public domain 2026: https://cspd.law.duke.edu/publicdomainday/2026
- Character.AI removing Harry Potter characters: https://futurism.com/character-ai-mass-deletion-fandom
- Authors Guild v. OpenAI: https://authorsguild.org/advocacy/artificial-intelligence/authors-guild-v-openai/
