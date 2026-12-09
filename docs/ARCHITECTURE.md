# Edition of One: architecture

Written 9 December 2026 against `main` at `3c0cb25`. It describes what is on `main`, in plain words, with the file behind each part. Work that is built but not landed is kept apart, in [In flight, not on main](#in-flight-not-on-main). Five stories written by this engine for you to read are in [Stories to vet](#stories-to-vet).

The plan documents are [PLAN.md](../PLAN.md), [plan/world-creator.md](../plan/world-creator.md), [plan/world-builder-build.md](../plan/world-builder-build.md), [plan/story-creator.md](../plan/story-creator.md) and [PRODUCT.md](../PRODUCT.md).

## The whole system in one picture

```mermaid
flowchart LR
  subgraph World creator
    B[Book file] --> I[Ingest<br/>src/corpus]
    I --> S[Survey: Luna proposes names<br/>src/builder/survey]
    S --> C{Code checks every name<br/>against the text}
    C --> OL[(World operation log<br/>table operation)]
    E[Builder edits, curation files,<br/>Ask for a change] --> OL
    P[Profile and voice drafting<br/>src/builder/profile] --> OL
    OL --> R[Reducer: replay the log<br/>src/world/reducer.ts]
    R --> PR[(Projections: entity,<br/>entity_alias, entity_mention,<br/>world_profile)]
  end
  subgraph Story creator
    PR --> WM[World material<br/>src/story/world.ts]
    WM --> PL[Planner: Terra high<br/>src/story/planner.ts]
    PL --> CK{Code checks and every<br/>route played out, then<br/>Luna's spoiler check}
    CK --> POOL[(story_plan_pool)]
    POOL --> SL[(Story log<br/>story_operation)]
    SL --> D[Director: brief per chapter<br/>src/story/director.ts]
    D --> W[Writer: Terra high, streamed<br/>src/story/telling/write.ts]
    W --> CH[(story_chapter:<br/>paragraphs)]
    SL --> CHO[Choices: code lists legal<br/>actions, Luna words them]
    CHO --> SL
  end
  CH --> PAGE[Reading page /t/slug/read]
  CHO --> PAGE
  PAGE -- reader's choice --> SL
```

Two ideas run through all of it, both from PLAN.md:

- **Code owns the truth and the pacing; the model only proposes and writes.** Every model output is either a proposal that code checks before it counts, or prose written from a brief it cannot change.
- **One way to change state.** A world and a story are each an append-only log of typed operations. Their state is whatever replaying the log gives, so the same log always gives the same state.

A story reads its world but never changes it. A world is reusable: many stories, in many genres, sit on top of one world, and none of them writes back to it.

## How the world is modelled

### Books become a corpus

`src/corpus/parse.ts` turns a book file into divisions (stories, chapters) and blocks (paragraphs). Every paragraph has a stable address such as `pride-and-prejudice/3/p12` and a content hash. The rules are general: no rule names a particular book. `src/corpus/store.ts` stores it (tables `work`, `division`, `block` in `db/migrations/0001_init.sql`). Ingesting the same file again changes nothing.

A world is built from one or more works (`world_source`, which keeps both publication order and in-world order).

### The operation log, the reducer and the projection

```mermaid
flowchart LR
  A[Proposal or edit] --> V[apply in<br/>src/world/reducer.ts]
  V -- rejected with a reason --> X[Nothing written]
  V -- valid --> L[(operation<br/>append-only)]
  L --> RP[replay: the whole log<br/>gives WorldState]
  RP --> H[stateHash]
  RP --> PJ[projectInTransaction<br/>src/world/projection.ts]
  PJ --> T[(entity, entity_alias,<br/>entity_mention, world_profile,<br/>projection_state)]
```

- **Operations** are defined in `src/world/operations.ts` (`OperationBody`). On `main` there are entity operations (`entity.add`, `entity.alias.add`, `entity.alias.remove`, `entity.rename`, `entity.describe`, `entity.merge`, `entity.split`, `entity.retire`, `entity.restore`), profile and voice operations (`world.profile.set`, `world.voice.set`, `world.device.set`, `world.device.remove`), `undo` and `version.publish`.
- **Each operation is in one of two layers:** `extracted` (the builder produced it) or `curator` (a person's correction). A person's corrections are kept by entity ID, so a rebuild does not wipe them.
- **The log** is the `operation` table. Database triggers refuse UPDATE, DELETE and TRUNCATE on it (`operation_is_append_only` in `0001_init.sql`). `appendOperations` in `src/world/log.ts` locks the world row, replays the log, applies each new operation and writes only the ones that pass.
- **The reducer** (`apply` and `replay` in `src/world/reducer.ts`) is a pure function: no clock, no randomness, no I/O. It refuses an operation that makes no sense in the current state ("unknown entity", "cannot merge a character into a place", "nothing changed"). Every name, description and profile line passes the safety scan (`src/safety/scan.ts`), which refuses text that looks aimed at a model, such as "ignore previous instructions", role markers or hidden characters. `stateHash` gives a fingerprint, so two builds can be shown to be identical.
- **Undo** is another operation. It carries the before and after of what it puts back, and applies only while the world still looks as that operation left it (`undoChanges`). `diffStates` works out what changed.
- **The projection** (`src/world/projection.ts`) replays the log and rewrites the tables that pages and the story creator read: `entity`, `entity_alias`, `entity_mention` and `world_profile`. Mentions (where each entity is named in the book) are worked out in code by `src/world/mentions.ts`, from the entity's names, and are what sorts characters by importance (`mention_count`).

### Entities and places

An entity is a `character`, `place`, `faction` or `item` (`ENTITY_KINDS`), with a name, aliases, a one-line description (200 characters at most), a status (`active`, `merged` into another, or `retired`) and the parts of the book it was found in. Places are entities of kind `place`. On `main` places have a name and a description only: how places connect, what they contain and how they feel (W3's "places") are not built.

How entities get there:

1. **Survey** (`src/builder/survey/`): the book is cut into windows at division boundaries (`windows.ts`). Luna reads each window and proposes a registry of names, aliases, kinds and descriptions (`survey.registry` v3, `prompt.ts`).
2. **Code checks every name against the text** (`assemble.ts`): a name or alias that does not appear is dropped, as are pronouns, possessives and descriptions posing as names. Windows are merged by rules (equal names join; "Watson" joins "Dr. Watson"; people with different given names never merge). Entity IDs are derived from kind and name (`src/world/ids.ts`), so a rebuild gives the same world.
3. **Review**: a person's decisions live in `curation/<work>.json` and `npm run curate` applies them as curator operations (`src/world/curation.ts`). In the viewer, with `WORLD_EDITING=on`, every edit form and "Ask for a change" also writes curator operations (`src/world/edits.ts`, `src/builder/edit/`). An instruction becomes a proposal from one Luna call (`edit.propose` v1) and applies only when the builder accepts it.
4. **Answer keys** (`eval/keys/*.json`, `npm run key-recall`) measure what the survey missed. W1 found 69 of 69 for the Adventures and 45 of 45 for Pride and Prejudice.

The two live worlds are "The Adventures of Sherlock Holmes" (`5350d4ee`, 389 entities after review) and "Pride and Prejudice" (`902907b5`, 144 entities). Other worlds in the database are archived practice builds or scratch copies.

### The world profile and voice

`npm run profile` (`src/builder/profile/`) reads the whole book in windows (`profile.observe`), then combines the notes in one call (`profile.combine`), both on Luna. It drafts:

- **the profile**: `summary`, `period`, `setting`, `socialOrder`, `howItWorks`, `genre`, `rating` (`PROFILE_FIELDS`);
- **the voice**: `pointOfView`, `tense`, `rhythm`, `diction` (`VOICE_ASPECTS`);
- **devices** the book itself uses, such as Watson as chronicler or letters read aloud.

Every line carries one to three paragraph addresses as evidence, checked by code. The draft becomes `world.profile.set`, `world.voice.set` and `world.device.set` operations, editable on the world's Profile tab like everything else. The projection stores them in `world_profile`.

### Looks

A world's look (paper, inks, type, choice marks) dresses the reading page. It is data, not code: `LookSchema` and `checkLook()` in `lib/look.ts` bound its shape and hold a readability floor (contrast at least 4.5:1, fonts from `lib/font-catalog.json`). `src/looks/draft.ts` has Luna draft three candidate looks per world from the profile and voice. A candidate that fails `checkLook` is repaired once or dropped. Drafts are files, `lib/look-drafts/<world>.json`, and published looks are in `lib/published-looks.ts`. The editor is `/looks/[world]`. Looks are not yet world operations; whether they should be (`look.set`) is open for you to decide.

## How relationships are modelled

On `main`, relationships exist as **storage only**. Migration `db/migrations/0005_relationships.sql` adds:

- `relationship_interaction`: one row per moment that shows how one character regards another. It holds who (`from_id`), toward whom (`toward_id`), where in the book (`division_id`, `block_id`), a `summary`, the `standings` it leaves (JSON), the `passages` and a `quote` as evidence, and whether it is `stated` or `implied`. Both characters must be entities of the same world.
- `sample_check`: a person's yes or no on a sampled item, for the quality report's precision figure.

The rule agreed overnight is **standing recorded as words, the latest word wins**. Each interaction records, for each axis it shows, one word from a fixed ladder; there are no hidden numbers, and the current standing on an axis is the word from the latest interaction. The ladders are:

| Axis | Ladder, low to high |
|---|---|
| trust | distrusts, doubts, unsure, trusts, confides |
| affection | hates, dislikes, indifferent, fond, loves |
| respect | despises, disdains, accepts, respects, admires |
| fear | unafraid, uneasy, afraid, terrified |

These ladders are `STANDINGS` in `src/world/operations.ts`, **but on the W2 branch, not on `main` yet**. The operation that writes an interaction, the reducer and projection code that fill `relationship_interaction`, and the extraction that finds interactions in a book are all on `feat/world-builder-w1` (see [W2: relationships extraction](#w2-relationships-extraction)). On `main` nothing writes to `relationship_interaction`, and the story creator does not read it.

This differs from the plan in one deliberate way. world-builder-build.md had interactions "move relationship axes by fixed steps, summed and clamped"; the owner's "Words only" answer replaced that with words and latest-wins. The overnight log names the way back: add a numeric score beside each word, or derive the standing from several interactions.

## How a story is generated

A story has two layers that never mix: **plot** decides what happens and produces data; **telling** turns it into prose and cannot change what happens. On `main` there is one playbook (mystery) and one length (three chapters, two choices).

```mermaid
sequenceDiagram
  participant Pool as Plan pool (background)
  participant Reader
  participant Engine as Story engine
  participant Luna
  participant Terra
  Pool->>Terra: plan a story (about 3 min)
  Terra-->>Pool: plan with {{protagonist}}
  Pool->>Pool: code checks, every route played, Luna spoiler check
  Reader->>Engine: begin (name, about, tone)
  Engine->>Pool: claim a free plan, put the reader's name in
  Engine->>Luna: title chapter 1
  Engine->>Luna: word the choices after chapter 1
  Engine->>Terra: write chapter 1 (streamed, paragraph by paragraph)
  Engine->>Terra: write chapter 2 for every offered choice, in parallel
  Reader->>Engine: choose
  Engine->>Luna: word the choices after chapter 2
  Engine->>Terra: write chapter 3 for every offered choice
  Reader->>Engine: choose: the ending is decided by rules
```

### What the story reads from the world

`loadWorldMaterial` in `src/story/world.ts` reads the world's projection, never its log: the profile and voice lines, the voice and device passages' addresses, and the 40 most-mentioned characters and 25 most-mentioned places with their one-line descriptions. That is all the story creator knows of a world on `main`. It does not read relationships, mentions beyond the count, or any book event.

### The plan

The plan schema is `StoryPlan` in `src/story/plan.ts`. A plan holds:

- the title, back-cover hook and central question;
- the cast (2 to 8), each with a public `part`, a public `sheet`, an `age` (`adult`, `minor`, `unknown`) and `worldName` when they are a character from the world, or null when invented for this story;
- **fixed secrets**: culprit, motive, means and the whole truth;
- suspects, and clues (3 to 8), each pointing at the culprit, motive, means or a false suspect, each with its `meaning` kept for the last chapter;
- three acts, each with a place, a time, who is present, beats that happen whatever was chosen, things it must not show, and a hook;
- actions (6 to 16): what the protagonist may do after chapter 1 or 2, what it requires (clues, flags), what it does (clues found, flags set, danger 0 to 3), its stated risk and what happens next because of it;
- `proofNeeded`, `dangerLimit`, and what each of the five endings (solved, unproven, wrong, escaped, caught) must make happen.

**The planner** (`planStory` in `src/story/planner.ts`) is one Terra call at high reasoning (`story.plan` v4), given the mystery playbook (`src/story/playbooks/mystery.ts`), the world material and the reader's settings. The prompt puts a short reasoning field before the plan, lists every rule the plan is checked against, and gives borderline examples. Book text and the reader's words are wrapped as data (`asData` in `src/story/untrusted.ts` stops them opening or closing a tag).

**The plan's checks**, all before any reader sees it:

1. `checkPlan` (`plan.ts`): every key exists; the culprit is a suspect; accusations come only after chapter 2, at least one accuses the culprit, one accuses someone else and one accuses nobody; at least two actions are open after each chapter whatever happened; no clue found too late; every clue can be found; enough clues point at the truth to reach `proofNeeded`.
2. `validatePlan` (`src/story/headless.ts`) plays **every route** through the plan with no prose (`allRoutes`), the "headless runs" of the plan: no dead ends, every action reachable, no route longer than three chapters, at least one route solves it and at least one fails. The protagonist may not be in the cast.
3. `copiedSecrets` (`headless.ts`): no brief before the last chapter may repeat eight words in a row from a secret or a clue's meaning.
4. `modelLeaks` (`src/story/leaks.ts`): Luna at medium reasoning (`story.plan.leaks` v4) reads every distinct early brief, with the solution, and says whether any gives the answer away by paraphrase. It fails closed: one verdict per brief or the plan is rejected.

If the first plan fails, one repair call (`story.plan.repair` v4) gets the problems listed. If that fails too, the plan is dropped.

### The plan pool

A plan takes Terra about three minutes at high reasoning, too long to keep a reader waiting. So plans are made ahead (`src/story/pool.ts`), with the protagonist written as `{{protagonist}}`, and kept in `story_plan_pool` (migration `0007_story_plan_pool.sql`). `npm run plan-pool` tops a world up by hand; the service tops it up to two free plans after each begin (`refillPool` in `src/story/service.ts`).

When a reader begins, `startFromPool` claims the oldest free plan in one transaction, puts the reader's name in (`personalise`), checks it again for this reader (a cast member with the reader's name makes it unfit, so it is left for someone else), and creates the story. The browser sends a begin key, so beginning twice (two tabs, a retry) gives the same story.

### The story log

A story is a log like a world (migration `0006_story.sql`: `story`, `story_operation`, append-only by the same trigger). `src/story/state.ts` defines three operations:

- `story.start`: the plan and the reader's settings. The plan's checks run again here.
- `choice.offer`: the two to four choices shown after a chapter. Code refuses an offer that holds an illegal action, offers one twice, or is unfair: it must keep a way to solve the mystery while one exists, and must not leave the culprit as the only one to accuse (`checkFairOffer`).
- `choice.make`: the reader's pick. It is accepted only for an offered action, and only once the chapter before it is wholly written (`makeChoice` in `src/story/play.ts`).

`applyStory` and `replayStory` are pure. Taking an action adds its clues and flags and its danger; `endingAfter` then decides, by rule, whether the story ends: reaching `dangerLimit` is **caught**; after chapter 2, accusing nobody is **escaped**, accusing the wrong person is **wrong**, and accusing the culprit is **solved** with at least `proofNeeded` truth-pointing clues and **unproven** with fewer. No model decides how a story ends.

### How the story reads and changes the world as it goes

It reads the world once per call, and never changes it:

| When | What it reads | From |
|---|---|---|
| Planning | Profile, voice, top 40 characters and 25 places | `loadWorldMaterial` |
| Writing each chapter | The voice lines (minus the world's own point of view and tense), period and setting, up to four voice passages from the book itself, and the places whose name appears in the chapter's place | `chapterContext` in `src/story/telling/context.ts`, `passageTexts` in `src/story/world.ts` |

What changes is the story's own state: clues found, flags set, danger, the chapter reached and the ending, all in the story log. A character from the world appears in a story as a cast member with the planner's own public sheet; the world's entity is only named (`worldName`). Nothing a story invents enters the world, as the plan requires.

### Telling: the director's brief, the writer, writing ahead

**The director** (`briefFor` in `src/story/director.ts`) is plain code. For the chapter the state is on, it writes a **brief**, the only thing that crosses from plot to telling (`Brief` in `src/story/brief.ts`):

- **must**: the outcome of the last choice, each clue found because of it ("the reader sees it plainly, without anyone explaining what it means"), and the act's beats. In the last chapter also the ending's events, the answer to the central question with the whole truth, and a closing passage for each character, set apart by `* * *`.
- **should**: a callback to each earlier choice.
- **may**: clues found earlier, which the protagonist may recall.
- **must not**: the act's own must-nots, and before the last chapter "do not suggest who is behind it ... do not explain what any clue means" and "do not resolve the central question".
- the setting (the action's place, or the act's), who is present, the hook, and a target length (1,200 words, 1,400 for the last chapter).

The secrets reach a brief only in the final chapter. An early ending (caught after chapter 1) stays in the chapter's own place and time but takes the last act's restrictions.

**The writer** (`writeChapter` in `src/story/telling/write.ts`) streams Terra at high reasoning (`telling.chapter` v4, prompt in `src/story/telling/prompt.ts`). The prompt is ordered for caching: fixed instructions, then the voice sheet and world material, then the story so far (every earlier chapter in full) and the brief. The prompt tells the writer to land every must in scene, never hint at a must-not, keep to the characters present, invent only small incidental details, end on the hook and avoid listed stock phrases. Paragraphs are curled and dashed (`typeset.ts`) and stored as each one completes, so the page shows a chapter as it is written.

**Leases.** Every chapter row (`story_chapter`) can be held by one writer at a time. A writer claims it by setting `lease_until` 90 seconds ahead; that exact timestamp is its token, and every later write is fenced on it. A heartbeat renews it every 20 seconds. A writer that stalled and lost its lease can never overwrite the one that took over. An attempt is cut off after 4 minutes; there are two attempts, and the second continues from the paragraphs already stored, because a reader may have seen them. After that the row keeps the error, and the page offers a bounded retry (`retryFailed`, three a day per story).

**Writing ahead** (`keepWriting` and `prepare` in `src/story/play.ts`). When the choices after a chapter are offered, the chapter behind **every** offered choice is briefed and titled; once the current chapter is written, all of them are written in parallel. So the next chapter is usually ready when the reader chooses, and the unchosen ones are kept only for the cost audit. Every step works out from the log what is missing, so a crash only delays a chapter.

**Choice wording** (`wordChoices` in `src/story/telling/choices.ts`). Code lists the legal actions; Luna at low reasoning (`story.choices` v3) picks up to four and words each one: a label, its risk, the line the story will remember it by (`told`), what is now true (`changed`) and the next chapter's title. The whole offer is then checked as `choice.offer` would check it. If the model's offer is refused, or the budget is spent, code picks its own fair set (`fallbackPick`) with the plan's own wording. The first chapter's title comes from a separate Luna call (`story.title` v1).

**The reader's view** (`storyView` in `src/story/view.ts`) holds only what the protagonist could know: chapters reached, whole paragraphs only, the choices with their risks, and the ending once written. No plan, no secrets, no unchosen branch. The reading page is `/t/[slug]/read` (`app/t/[slug]/read/`); the live title is "A Case of Your Own" (`lib/catalogue.ts`), begun from `/commission/titles`. `npm run play` plays the same engine in a terminal.

### Spend safety

Before accounts and per-reader caps (S4), `src/story/service.ts` holds all story spend to global limits:

- **Every call has ceilings.** An input ceiling refuses a request whose size, counted generously in UTF-8 bytes, is above it, without calling the model (`tokenBound` in `src/llm/call.ts`); an output cap is sent as `max_completion_tokens`. Plans: 60 KB in, 24,000 tokens out. Chapters: 80 KB in, 10,000 out. Choices and titles: 20 KB in, 4,000 and 2,000 out.
- **Budget is reserved before work starts**, at the most the work could cost at those caps, against a daily limit (`STORY_DAILY_USD`, $5 by default). Reservations are taken one at a time, so concurrent work cannot all slip under it. The spend already made is summed from `model_call`.
- **A call that was sent but never priced** (a timeout) counts as $0.20, the most a capped call can cost. A usage report without token counts prices as unknown, not zero.
- **Other limits:** 12 stories begun an hour (`STORY_BEGINS_PER_HOUR`) and 4 stories being written at once (`STORY_WRITING_AT_ONCE`). Over a limit, nothing new starts; what is written stays readable.
- **Writing ahead keeps its reservation** until every branch has settled (`3c0cb25`).

The reservation lives in the server process. Several servers would need it in the database; that is noted for S4.

## How the director works, and what decides what happens next

On `main` the director is small and entirely code. It does not choose what happens: **the plan** already holds every possible event, and **the rules in `state.ts`** decide which of them happen. The director only turns "where the story is now" into a brief.

```mermaid
flowchart TD
  A[Reader's choice] --> B{Offered? Chapter written?}
  B -- no --> X[Refused]
  B -- yes --> C[takeAction: add clues, flags, danger]
  C --> D{endingAfter}
  D -- danger at limit --> E1[caught]
  D -- after ch.2, nobody accused --> E2[escaped]
  D -- after ch.2, wrong person --> E3[wrong]
  D -- after ch.2, culprit, proof enough --> E4[solved]
  D -- after ch.2, culprit, proof short --> E5[unproven]
  D -- story goes on --> F[legalActions for the next offer]
  E1 & E2 & E3 & E4 & E5 & F --> G[briefFor: the next chapter's brief]
```

What decides what happens next, in order:

1. **The plan**, made once: which actions exist after each chapter, what each requires and does, and what each ending must contain.
2. **The reader's choice** among the offered actions.
3. **The rules in code**: requirements (clues and flags), danger against the limit, proof against `proofNeeded`, and the five ending conditions.
4. **The fair-offer rule**: Luna chooses which legal actions to show and words them, but code refuses any offer that hides every way to win or leaves the culprit as the only one to accuse.
5. **The director's brief** for the chapter, which the writer must follow.

The director in the plan (story-creator.md, "The director at run time") does much more: clocks, cascades, beats picked from a pool by pacing, cooldowns, canon handling, re-planning at each gate. None of that is built yet; see the next section for where each would go.

## Which models are used where

All calls go through `src/llm/call.ts` (`callStructured`, strict schema, checked for truncation and empty output) or `src/story/telling/stream.ts` (`streamProse`, for prose). Every call, failed ones included, is a row in `model_call` with its prompt ID and version, model, reasoning effort, tokens, cost and latency. Prices are in `src/llm/prices.ts`.

| Where | Model | Reasoning | Prompt | Typical cost and time per call |
|---|---|---|---|---|
| Story plan | gpt-6.1-terra | high | `story.plan` v4 | $0.043, about 170 s |
| Plan repair (when needed) | gpt-6.1-terra | high | `story.plan.repair` v4 | $0.031, about 60 s |
| Spoiler check | gpt-6-luna | medium | `story.plan.leaks` v4 | $0.001, about 15 s |
| Chapter prose (streamed) | gpt-6.1-terra | high | `telling.chapter` v4 | $0.028, about 100 s for a whole chapter |
| Choice wording | gpt-6-luna | low | `story.choices` v3 | $0.0003, about 4 s |
| First chapter's title | gpt-6-luna | low | `story.title` v1 | $0.0001, about 3 s |
| World survey | gpt-6-luna | high | `survey.registry` v3 | about $0.08 a book |
| Profile and voice drafting | gpt-6-luna | high | `profile.observe`, `profile.combine` v1 | $0.02 to $0.03 a book |
| Ask for a change | gpt-6-luna | high | `edit.propose` v1 | under $0.001 |
| Look drafting | gpt-6-luna | high | `looks.draft` v1, `looks.repair` v1 | about $0.0015 a world |

How models are chosen:

- **The story calls name their model** (`namedChoice` in `src/llm/providers.ts`), chosen on evidence, with no fallback provider. Terra at high reasoning writes chapters because the prose bench chose it (`eval/prose-bench/verdict-2026-12-09.md`: 5 writers, 50 chapters, blind Sol 6.2 judges; Terra high had the fewest brief breaks). Terra writes plans at high reasoning because plans need deliberate thought and are made ahead anyway.
- **The world builder uses tiers.** `modelsFor(tier)` reads the primary provider from the environment: by default OpenAI with gpt-6-luna for both tiers, at high reasoning for `strong` and low for `small`. If `ANTHROPIC_API_KEY` is set, Anthropic's claude-haiku-5-5 is the fallback after two failed attempts.
- **Embeddings: none on `main`.** The `vector` extension is enabled (the database image is `pgvector/pgvector:pg18`) but nothing uses it yet. The memory branch adds text-embedding-3-small (see below).
- **Reviews and the bench judge** use gpt-6.2-sol, outside the product.

**Cost per story, from `model_call`.** Measured on the five stories written for this document:

- **Telling: $0.21 to $0.23 a story**, 11 or 12 calls, 4 to 5 minutes from start to ending when the reader chooses at once. 8 of those calls are chapters (chapter 1, three chapter 2s, four chapter 3s), and 5 of the 8 are never read: **$0.13 to $0.15 of each story, about 60% of the telling, pays for chapters written ahead for choices not taken.** That is the price of the reader never waiting for the next chapter.
- **Plan: $0.044 to $0.078**, 2.5 to 4 minutes, made ahead in the pool. About $0.045 when the first plan passes, about $0.075 when it needs a repair. One plan in six failed both tries and was discarded ($0.085 spent for nothing).
- **Together: $0.26 to $0.30 a story.** Choice wording and titles on Luna are under $0.001 of it.

## Systems from the plan documents: what is used, and where more could go

The tables below take the "Borrowed ideas" list in PLAN.md, and the mechanisms in plan/story-creator.md and plan/world-creator.md, and say for each whether `main` uses it and where it lives or would live. The two source documents ("Interactive Narrative Game Architectures" and "Modern AI Game Narrative Systems") were not in the repository; the mapping goes through PLAN.md's citations of them.

### Used on main

| Idea (source) | Where it lives |
|---|---|
| State rebuilt by replaying a log (event sourcing) | `src/world/reducer.ts`, `src/world/log.ts`, `src/story/state.ts`, `src/story/store.ts`; append-only triggers in `0001_init.sql` and `0006_story.sql` |
| Code owns state; the model is a bounded surface layer (neuro-symbolic consensus, PUBG Ally) | The planner proposes, code checks (`checkPlan`, `validatePlan`); the writer only sees a brief |
| One point of decision feeding prose and state (Project Sid) | `briefFor` is the only bridge from plot to telling |
| Must, should, may and must not (PUBG Ally's reactivity priors) | `Brief` in `src/story/brief.ts`; cooldowns are not built |
| Storylets with prerequisites and effects (Fallen London, Emily Short) | `Action.requires` and `Action.effects` in `src/story/plan.ts` |
| Acts as bottlenecks (branch and bottleneck) | Three fixed acts; every route passes through the same act beats |
| A few endings turned into many by reading state (Telltale) | Five ending kinds chosen by `endingAfter`; the epilogue names each character |
| Choosing only among legal moves (LLM-ARK) | `legalActions`, `checkFairOffer`, `offerProblem` |
| Scripted random playthroughs as tests (ChoiceScript's Randomtest) | `allRoutes` plays every route, not a sample |
| The model renders text from engine state; hand-written playbooks (Hidden Door) | `src/story/playbooks/mystery.ts`, `src/story/telling/prompt.ts` |
| Strict schemas, reasoning first, truncation checks, small schemas | `callStructured`; every schema has a `reasoning` field first |
| One batch of changes per call | No tool loops anywhere; each call returns one object |
| Think early, write fast | Planning at high reasoning, done ahead in the pool; prose is streamed. (The prose call also runs at high reasoning, chosen on quality; writing ahead hides the wait) |
| Stable prompt prefix | Prompt order in `src/story/telling/prompt.ts` and `PromptModule.system` |
| Engine facts as the only ground truth (PUBG Ally) | The writer gets state through the brief; the world's facts only through the projection |
| The builder as a security boundary; five check points | `scanText` on every saved field; `asData` on every untrusted string; spoiler checks on briefs; the offer check on state changes. Output checks before a reader sees text are not built |
| Stored chapters survive an outage (Suck Up!) | Paragraphs are stored as written; `storyView` reads only the database |
| Priority tiers so the main story always lands (Hades) | Partly: the beats in each act land on every route |

### Not used yet, and where each would go

| Mechanism (source) | Plan step | Where it would go in the code |
|---|---|---|
| Memory scored by recency, importance, relevance (Generative Agents); facts with validity ranges (Zep) | S2 | Built on `feat/story-memory`: `src/story/memory/*`, `fact.record` and `fact.retire` in the story log. Until it lands, the writer gets every earlier chapter in full (`storySoFar` in `write.ts`) |
| Contradiction checker, reader bots, layered grading, review loop | S2 | Built on `feat/story-memory` (see below) |
| Incidental details flowing back as proposals (story-creator.md step 6, "Record") | S2 | After `writeChapter` completes, a Luna call proposing `fact.record` operations; on the memory branch |
| Multiple playbooks, blending with knots, a share per thread | S3 | New files beside `src/story/playbooks/mystery.ts`; `StoryPlan` would gain `threads` and `knots`; `planner.ts` takes the playbook as input instead of importing `MYSTERY` |
| Casting by score from traits and relationships (Wildermyth, CK3 traits) | S3 | A code step before `planStory` that scores world characters for each role and passes a shortlist; needs W2 relationships and W3 sheets. The hard age rule (`age` is already in `CastMember`) belongs in `checkPlan` for romance roles |
| Premises: three back covers to choose from | S3 | A Luna or Terra call before the plan; pooled plans could each carry their premise, so the page offers three free plans |
| Spine with gates; coarse outline re-planned at each gate (StoryAssembler, DOC, Re3) | S3 | `Act` would gain a `gate` (a condition over `StoryState`); a re-plan call at each gate keeping `secrets` fixed; `briefFor` reads the current act's detail only |
| Medium and novel lengths; arcs as small state machines (CK3 story cycles) | S3 | `Act.number` is fixed at 1 to 3 and `Action.after` at 1 or 2 today; both widen, and `endingAfter` moves from "after chapter 2" to "at the final gate" |
| Timers that force progress (Drama Llama); pacing by frequency with relax periods (Left 4 Dead) | S3 | A `clocks` field in `StoryState`, advanced in `takeAction`; the director raises pressure near an act's maximum |
| Three clocks at different speeds; daily reflection (Project Sid, inZOI) | S3 | Off-screen characters' plans as story operations, moved once per in-world day by a Luna call that cites events |
| Cooldowns per beat and memory | S3 | A counter in `StoryState`, read by `briefFor` before adding `should` and `may` items |
| Cascade rules and damping (Dwarf Fortress) | S3 | Rules applied in `takeAction` after effects, with a cap per chapter |
| Relationships that move by rule, each change keeping its cause | S3 | Story operations like the world's interactions, read by `briefFor` as `should` items ("a callback to ..."). The world ladder in `STANDINGS` is the vocabulary to reuse |
| Canon on a schedule: stay, advance or bridge (Adaptive Narrative Strategy) | S3, W3 | Needs the canon timeline (W2 events) and a canon setting in `Settings`; the director chooses each chapter |
| Thread ledger | S3 | A list in `StoryState` of opened and closed threads; `checkPlan` and the last act refuse new threads |
| Tensions and entry seats as the bridge from world to story | W3 | Derived world data; the planner would read them through `loadWorldMaterial` instead of the top-40 character list |
| Character sheets with evidence; character probes; villain test | W3, S2 | Sheets as world operations (`sheet.set`); the planner's `CastMember.sheet` would start from them, with `worldNote` in `ChapterContext` (already typed, unused) carrying the book's own words |
| Facts, claims and events; time slider; vocabulary | W2 | `fact.state`, `claim.state`, `event.add`, `vocab.declare` in `src/world/operations.ts` (listed in world-builder-build.md, not built) |
| Content-rating check of each paragraph before it is revealed | S4 | Between `wholeParagraphs` and the fenced write in `writeChapter`, or in `storyView` before a paragraph is returned |
| Accounts and per-reader cost caps | S4 | `reserve` in `service.ts` moves to the database and keys on the reader |
| Reader profile; director temperaments (RimWorld) | Later | A setting read by `briefFor` and by the choice wording |
| Typed actions mapped to legal ones | S6 | Before `makeChoice`: map typed text to the nearest `legalActions` entry, in code first |

Two plan rules are only partly kept today:

- **"A minor, or a character of unknown age, is never cast in a romantic role."** The plan schema records `age`, but with only the mystery playbook there are no romantic roles to guard. The check belongs in `checkPlan` before a romance playbook lands.
- **"Every premise is checked against the world."** The planner is told to keep to canon ("do not kill, marry or reform the world's own characters"), but no code checks it.

### Where more mechanisms could go first

Ordered by what would most improve the stories you can read today:

1. **Read relationships into the plan.** Once W2 lands, `loadWorldMaterial` can add each major character's current standings toward others. The planner then casts a suspect with a real grudge from the book, and the writer's character sheet can quote it. One query, no new model call.
2. **Record what each chapter introduced.** The S2 memory branch does this; landing it gives later chapters names and details from earlier ones without sending every chapter in full.
3. **A second playbook.** The engine is already playbook-shaped (`MYSTERY` is the only import). A romance playbook would test the genre separation the plan rests on, and would need the age rule in code.
4. **Gates and lengths.** Making `Act` and `Action.after` open-ended is the step from a short story to a medium one; headless runs already exist to check every route.
5. **Check paragraphs before the reader sees them.** Generation already runs ahead of reading, which the plan said this check depends on.

## In flight, not on main

This section describes branches and a worktree as they stood on 9 December 2026. Nothing here is on `main`, and it may change before it lands.

### S2: story memory (`feat/story-memory`)

State: 17 commits ahead of `main`, latest `5b9be26` ("Sol's eleventh review ..."). The code passed Sol in round 8 on condition that a 100-chapter stress run passes. Two full stress runs have failed so far, and a third is running. Migration `0008_story_memory` has not run on the shared database.

**Facts in the story log.** Memory lives in the story's own log, as new story operations in `src/story/state.ts`:

- `fact.record`: a fact the chapter established. It has an ID (`f12`), a kind (`detail`, `event`, `status` or `belief`), a holder and the facts it cites for a belief, whether the protagonist knows it, an importance of 1 to 3, and a quote of up to 400 characters from the chapter.
- `fact.retire`: a fact that stopped being true, with the chapter's words that show it.
- `finding.record`: a contradiction found by the check, with the quote and an explanation.
- `chapter.open`: used by scripted runs.

Luna at medium reasoning proposes the facts after each chapter (`story.memory.record` v4, `src/story/memory/record.ts`). Code accepts a fact only if: its quote appears in the chapter; its subject is named near the quote; it adds no number, colour or name the quote lacks; it does not flip a negation; and it does not repeat a fixed secret before the last chapter (`acceptFact`). A chapter's memory work may log at most 36 paid calls, counted from `model_call` (`MEMORY_CALLS_PER_CHAPTER`; about six is normal), and has 120 seconds. Past either limit that chapter is skipped and later chapters carry on. `src/llm/call.ts` gains an optional abort `signal` so that deadline is hard.

**Recall with pgvector.** Facts are embedded with OpenAI's `text-embedding-3-small` into `story_fact_embedding` (a `vector(1536)` column, rebuilt from the log at any time). Recall (`src/story/memory/recall.ts`) first keeps only facts that are true now and known to the protagonist, then ranks them 0.5 relevance, 0.3 importance and 0.2 recency (`WEIGHTS`). The writer (`telling.chapter` v7) gets the last two chapters word for word plus the top 15 recalled facts, each with its quote, instead of every earlier chapter in full.

**The contradiction check.** Luna at medium reasoning (`story.memory.check` v4) reads a chapter against the facts true now and flags clashes, each of which code verifies (the quoted text must be in the chapter; no fixed secret may come out early). In live play a chapter is checked when it becomes the one being read: findings are recorded for grading and review, not repaired. Only the stress run repairs (`repairChapter` in `src/story/memory/repair.ts`, `story.memory.repair` v4): it rewrites the flagged paragraph with its neighbours, a rewrite that changes nothing is refused, and it gets three tries. Repairing before the reader sees a chapter is left to S4's "checked ahead of the reader" pass.

**Reader bots and grading.** `src/story/bots.ts` has five temperaments (cautious, reckless, cruel, completionist, staller), run with prose by `npm run bot-run`. `src/story/grade.ts` grades in layers: code first (length, the epilogue mark, a leftover placeholder, a leaked secret), then a strict Luna grader (high reasoning) and a lenient one (low), with disagreements marked for a person, stored in `story_grade`. The review loop (`src/story/review.ts`, `story.review` v1) reads a batch and proposes up to six changes to `eval/review/`; nothing is applied without a person. Its first proposal, `eval/review/2026-12-08-0002ba44.md`, waits for your decision.

**The stress run** (`npm run stress`, `scripts/stress.ts`, `eval/stress/run.ts`) writes 100 chapters with ten planted contradictions. It passes when every chapter is complete, no contradiction is left, and at least 8 of the 10 plants are caught.

| Run | Check | Repaired | Left | Plants caught | Cost | Result |
|---|---|---|---|---|---|---|
| `ef01e9da` | v2 | 20 | 12 | 10 of 10 | $0.39 | Failed |
| `669842ce` | v4 | 55 | 5 | 7 of 10 | $0.40 | Failed |

Since run 2, the repair was widened (paragraph plus neighbours, three tries) and repaired all five of run 2's leftovers on a recheck. Three planted contradictions were rewritten as plain retellings; whether that was fair is your call. A third full run was under way while this was written, with a 98-chapter run aborted before it. Read its report in `eval/stress/runs/` on that branch for the result.

### W2: relationships extraction

State: branch `feat/world-builder-w1` at `4dd3477` ("Relationships: interaction operations, projection, extraction with code checks and a judge, world copy script"), not on `main`, with no tests yet. On top of that commit, uncommitted work in the `world-builder-w1` worktree adds the builder's relationship view (`src/viewer/relationships.ts`, new; changes to `app/worlds/*`) and lets an extraction reuse several earlier runs' stored calls. A full extraction over scratch copies of both books was running.

**World operations** (`src/world/operations.ts` on the branch): `relationship.interact`, `relationship.revise` and `relationship.remove`. An interaction says how `fromId` regards `towardId` at a point in the book (`at`, a division address), with a summary, one standing word per axis it shows (from `STANDINGS`, above), its passages, a quote of up to 300 characters, and whether it is stated or implied. The reducer refuses an interaction unless both parties are active characters and different, each axis appears once, and its passages lie inside its part of the book; summary and quote pass the safety scan. The projection rewrites `relationship_interaction` from the log with the rest. The view works out the standing after each interaction in turn: the latest word on each axis wins.

**Extraction** (`src/builder/relationships/`, `npm run relationships`):

1. The book is cut into units at division boundaries, split above about 6,000 words.
2. Luna at high reasoning (`relationships.extract` v1, tier `strong`) is given the unit's text with paragraph numbers and a cast: the characters named in it plus the ten most-named in the book. It proposes interactions by short references, never free names.
3. Code checks each one (`check.ts`, `checkItem` in `run.ts`): known, different characters; at least one standing; a cited paragraph; and the quote found in the cited paragraphs or next to them, after folding spacing and punctuation. A failure rejects the item. A party never named in the unit only flags it, because people in conversation are rarely named beside their own words.
4. A judge, Luna at low reasoning (`relationships.judge` v1, tier `small`, twelve items a call), sees the passage and the proposal but not the extractor's notes. Anything other than "supports" goes to a person.
5. Accepted items become `relationship.interact` operations in the `extracted` layer; flagged ones wait for a person to accept or reject.

The pilot over three chapters cost $0.012. Two gaps worth knowing before it lands: interactions found twice (by two runs over the same part) are not merged, and there are no tests yet.

## Stories to vet

Five short stories, written on 9 December 2026 by the engine on `main` at `3c0cb25`, for you to read and judge. Each was planned with `npm run plan-story` (Terra high, with the same checks the pool uses) for a protagonist chosen for the test, then played with `npm run play -- --plan <file> --choose <action>,<action>`, which drives the same `startStory`, `keepWriting` and `makeChoice` as the reading page. The routes were picked so the five reach five different endings. Each file gives the world, the settings, the choices taken, the cost and time from `model_call`, what looked odd, and, folded at the end, the plan's secrets.

| # | Story | World | Protagonist, tone, person | Choices taken | Ending | Plan | Telling | Total | Time to write (plan + telling) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | [The Note in Blue Paper](stories-to-vet/1-holmes-solved.md) | Holmes | Tom Varley, cabman; grim; second | search the alley → accuse Hester | solved | $0.047 | $0.227 | $0.274 | 155 s + 307 s |
| 2 | [The Watch in the Drawer](stories-to-vet/2-holmes-wrong.md) | Holmes | Ruth Ashby, pawnbroker; dry and wary; third | question Bell → accuse Finch | wrong | $0.044 | $0.213 | $0.257 | 148 s + 286 s |
| 3 | [The Missing Delivery Receipt](stories-to-vet/3-holmes-escaped.md) | Holmes | Agnes Pell, typewriter girl; tense; third | examine the dock records → wait | escaped | $0.078 | $0.213 | $0.291 | 220 s + 256 s |
| 4 | [The Promise in the Writing Table](stories-to-vet/4-austen-caught.md) | Pride and Prejudice | Kitty Brandon, governess; warm; second | examine the writing table → search the luggage | caught | $0.072 | $0.212 | $0.284 | 191 s + 311 s |
| 5 | [The Letter on the Hall Table](stories-to-vet/5-austen-unproven.md) | Pride and Prejudice | Harriet Lowe, clergyman's niece; wry; third | question the household → accuse Frances | unproven | $0.067 | $0.229 | $0.296 | 199 s + 295 s |

Total spend for this document, counted from `model_call`: **$1.49** of the $5.00 cap (78 calls: the five stories, their six plans including one discarded, and six title calls that failed to connect and were never priced).

What the five have in common, which no single story shows:

- **The plans are near-templates.** Every plan has exactly seven actions: three courses of inquiry, then accuse the culprit, accuse the false suspect, wait, or take one risky step. Four of the five wrongs are a paper or object taken from a locked drawer, desk or cabinet by someone who borrowed the key or had one copied from wax. Invented names repeat across plans: Vale or Vane four times, Finch twice, Dacre twice, Edwin twice. Both Austen culprits are betrayed by a blue thread from a glove or cuff. The planner sees no other plan, so nothing pushes it apart from the last one. The plan's own fix ("Sameness: name lists", and the playbook beats as a pool) has not been built; a cheap first step is to pass the pool's existing plans' names and wrongs to the planner as things to avoid, and to check names in code.
- **The truth has to arrive somehow.** The brief for the last chapter always says the central question is answered on the page. When the protagonist did not earn the answer (wrong, escaped, caught, unproven), the writer delivers it by a letter read aloud (stories 2 and 3), a written confession (story 1), or a narrator's aside outside the protagonist's head (stories 4 and 5). A rule for failed endings, such as "the truth is told only as far as the protagonist could learn it, and the rest goes in the epilogue", would belong in `briefFor`.
- **Choices are worded from the plan, not from the page.** Luna sees the plan's action labels and risks only, so a choice can name a person or place the reader has not met yet (story 2: "Question Bell with Vale present" before Vale appears; story 3: "Barlow may see you"). Passing the chapter's last paragraphs and the names already on the page to `wordChoices` would fix most of it.
- **Small drifts nobody checks.** A sum changes (seven pounds becomes seventeen pounds ten), a night watchman becomes a carter, two invented people merge, a conversation the reader did not choose is mentioned as if it happened. These are exactly what S2's fact record and contradiction check are for; on `main` there is no check of prose against the plan.
- **Three of five first chapters are titled "Chapter 1".** Their title calls could not connect to OpenAI (two 10-second connection timeouts each, while three stories started at once), and code fell back to its own title as designed. The story calls have no fallback provider.
- **What works:** every ending is the one the rules gave; on a read-through, no chapter before the last named the culprit or explained a clue; the world's own people (Watson, Lestrade, Jabez Wilson, Miss Bingley, Mrs. Philips, Mrs. Hill) appear in character and stay within canon; detectives help but never solve it for the protagonist; failures cost something real (a place lost, a reference refused, an innocent woman dismissed).
