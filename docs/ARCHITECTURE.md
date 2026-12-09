# Edition of One: architecture

Written 9 December 2026 against `main` at `f72cc2a` (the story engine is unchanged since `3c0cb25`, where the stories below were written). It describes what is on `main`, in plain words, with the file behind each part. Work that is built but not landed is kept apart, in [In flight, not on main](#in-flight-not-on-main). Five stories written by this engine for you to read are in [Stories to vet](#stories-to-vet).

The plan documents are [PLAN.md](../PLAN.md), [plan/world-creator.md](../plan/world-creator.md), [plan/world-builder-build.md](../plan/world-builder-build.md), [plan/story-creator.md](../plan/story-creator.md) and [PRODUCT.md](../PRODUCT.md).

## The whole system in one picture

```mermaid
flowchart LR
  subgraph World creator
    B[Book file] --> I[Ingest<br/>src/corpus]
    I --> S[Survey: Luna proposes names<br/>src/builder/survey]
    S --> C{Code checks every name<br/>against the text}
    C --> OL[(World operation log<br/>table operation)]
    E[Builder edit forms,<br/>curation files] --> OL
    ASK[Ask for a change:<br/>Luna proposes] --> ACC{Builder accepts,<br/>code re-checks}
    ACC --> OL
    P[Profile and voice drafting<br/>src/builder/profile] --> OL
    RX[Relationship extraction:<br/>Luna proposes, code and<br/>a judge check<br/>src/builder/relationships] --> OL
    OL --> R[Reducer: replay the log<br/>src/world/reducer.ts]
    R --> PR[(Projections: entity,<br/>entity_alias, entity_mention,<br/>world_profile,<br/>relationship_interaction)]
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
    CH --> CHO[Choices: code lists legal actions,<br/>Luna words them from the chapter read]
    CHO --> OC{Code checks the offer: legal,<br/>fair, no unmet names}
    OC -- choice.offer --> SL
  end
  CH --> PAGE[Reading page /t/slug/read]
  SL --> PAGE
  PAGE -- reader's choice --> MC{Offered? Chapter<br/>wholly written?}
  MC -- choice.make --> SL
```

Two ideas run through all of it, both from PLAN.md:

- **Code owns the truth and the pacing; the model only proposes and writes.** Every model output is either a proposal that code checks before it counts, or prose written from a brief it cannot change.
- **One way to change state.** A world and a story are each an append-only log of typed operations. Their state is whatever replaying the log gives, so the same log always gives the same state.

A story reads its world but never changes it. A world is reusable: many stories, in many genres, sit on top of one world, and none of them writes back to it. One gap against the plan: a story records its world (`story.world_id`), not a published version of it, and reads the world's current projection each time. An edit to a world while a story is being written reaches that story's later chapters.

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
  PJ --> T[(entity, entity_alias,<br/>entity_mention, world_profile,<br/>relationship_interaction,<br/>projection_state)]
```

- **Operations** are defined in `src/world/operations.ts` (`OperationBody`). On `main` there are entity operations (`entity.add`, `entity.alias.add`, `entity.alias.remove`, `entity.rename`, `entity.describe`, `entity.merge`, `entity.split`, `entity.retire`, `entity.restore`), profile and voice operations (`world.profile.set`, `world.voice.set`, `world.device.set`, `world.device.remove`), relationship operations (`relationship.interact`, `relationship.revise`, `relationship.remove`, below), `undo` and `version.publish`.
- **Each operation is in one of two layers:** `extracted` (the builder produced it) or `curator` (a person's correction). A person's corrections are kept by entity ID, so a rebuild does not wipe them.
- **The log** is the `operation` table. Database triggers refuse UPDATE, DELETE and TRUNCATE on it (`operation_is_append_only` in `0001_init.sql`). `appendOperations` in `src/world/log.ts` locks the world row, replays the log, applies each new operation and writes only the ones that pass.
- **The reducer** (`apply` and `replay` in `src/world/reducer.ts`) is a pure function: no clock, no randomness, no I/O. It refuses an operation that makes no sense in the current state ("unknown entity", "cannot merge a character into a place", "nothing changed"). Names, aliases, descriptions, retire reasons and profile, voice and device text pass the safety scan (`checkText`, using `src/safety/scan.ts`), which refuses text that looks aimed at a model, such as "ignore previous instructions", role markers or hidden characters. `stateHash` gives a fingerprint, so two builds can be shown to be identical.
- **Undo** is another operation. It carries the before and after of what it puts back, and applies only while the world still looks as that operation left it (`undoChanges`). `diffStates` works out what changed.
- **The projection** (`src/world/projection.ts`) replays the log and rewrites the tables that pages and the story creator read: `entity`, `entity_alias`, `entity_mention`, `world_profile` and `relationship_interaction`. Mentions (where each entity is named in the book) are worked out in code by `src/world/mentions.ts`, from the entity's names, and are what sorts characters by importance (`mention_count`).

### Entities and places

An entity is a `character`, `place`, `faction` or `item` (`ENTITY_KINDS`), with a name, aliases, a one-line description (200 characters at most), a status (`active`, `merged` into another, or `retired`) and the parts of the book it was found in. Places are entities of kind `place`. On `main` places have a name and a description only: how places connect, what they contain and how they feel (W3's "places") are not built.

How entities get there:

1. **Survey** (`src/builder/survey/`): the book is cut into windows at division boundaries; a division too long for one window is split at its sub-divisions, or else at paragraph boundaries (`windows.ts`). Luna reads each window and proposes a registry of names, aliases, kinds and descriptions (`survey.registry` v3, `prompt.ts`).
2. **Code checks every name against the text** (`assemble.ts`): a name or alias that does not appear is dropped (a main name that never appears gives way to an alias that does), and aliases that are pronouns, possessive forms or descriptions rather than names are dropped too. Windows are merged by rules (equal names join; "Watson" joins "Dr. Watson"; people with different given names never merge). Entity IDs are derived from kind and name (`src/world/ids.ts`), so a rebuild gives the same world.
3. **Review**: a person's decisions live in `curation/<work>.json` and `npm run curate` applies them as curator operations (`src/world/curation.ts`). In the viewer, with `WORLD_EDITING=on`, every edit form writes curator operations directly (`src/world/edits.ts`). "Ask for a change" (`src/builder/edit/`) is different: an instruction becomes proposals from one Luna call (`edit.propose` v2), stored in the `proposal` table, and each one is applied as a curator operation only when the builder accepts it, after code checks it again against the current world.
4. **Answer keys** (`eval/keys/*.json`, `npm run key-recall`) measure what the survey missed. W1 found 69 of 69 for the Adventures and 45 of 45 for Pride and Prejudice.

The two live worlds are "The Adventures of Sherlock Holmes" (`5350d4ee`, 389 entities after review) and "Pride and Prejudice" (`902907b5`, 144 entities). Other worlds in the database are archived practice builds or scratch copies.

### The world profile and voice

`npm run profile` (`src/builder/profile/`) reads the whole book in windows (`profile.observe`), then combines the notes in one call (`profile.combine`), both on Luna. It drafts:

- **the profile**: `summary`, `period`, `setting`, `socialOrder`, `howItWorks`, `genre`, `rating` (`PROFILE_FIELDS`);
- **the voice**: `pointOfView`, `tense`, `rhythm`, `diction` (`VOICE_ASPECTS`);
- **devices** the book itself uses, such as Watson as chronicler or letters read aloud.

Each line carries up to three paragraph addresses as evidence. Code checks that each address resolves to a real paragraph and drops those that do not, so a line can end with none; it does not check that the paragraph supports the line. That is left to the builder, who sees the passages beside each line. The draft becomes `world.profile.set`, `world.voice.set` and `world.device.set` operations, editable on the world's Profile tab like everything else. The projection stores them in `world_profile`.

### Looks

A world's look (paper, inks, type, choice marks) dresses the reading page. It is data, not code: `LookSchema` and `checkLook()` in `lib/look.ts` bound its shape and hold a readability floor (contrast at least 4.5:1, fonts from `lib/font-catalog.json`). `src/looks/draft.ts` has Luna draft three candidate looks per world from the profile and voice. A candidate that fails `checkLook` is repaired once or dropped. Drafts are files, `lib/look-drafts/<world>.json`, and published looks are in `lib/published-looks.ts`. The editor is `/looks/[world]`. The builder's choice is a world operation, `look.set`, so the world's log records its look. `currentLook` in `src/looks/current.ts` is what the reading page and the editor's baseline show: the look in the projection of the built world made from the catalogue world's source book (the same match drafting uses, `builderWorldFor` in `src/looks/world.ts`), if it passes `checkLook`, else the published file. It is read on each request, so a look the builder sets shows on the next page load, and when no built world matches, no look is set, the stored look fails the checks, or the database does not answer within two seconds, the published look is used.

## How relationships are modelled

Relationships landed on `main` at `f72cc2a`. A relationship is not one stored value: it is the sequence of **moments** in the book that show how one character regards another, each recorded as a world operation like everything else.

```mermaid
flowchart LR
  T[A part of the book] --> X[Luna high proposes moments<br/>relationships.extract]
  X --> CC{Code: known characters,<br/>a standing, the quote<br/>is really in the book}
  CC -- fails --> RJ[Rejected]
  CC -- passes, or flagged: a party<br/>never named in that part --> J{Luna low judges:<br/>does the passage<br/>support it?}
  J -- supports, and not flagged --> OP[relationship.interact<br/>extracted layer]
  J -- partly, no, no verdict,<br/>or already flagged --> RV[Review tab: a person<br/>accepts or rejects]
  RV -- accepts --> OP2[relationship.interact<br/>curator layer]
  OP & OP2 --> RD{Reducer checks}
  RD --> LOG[(World operation log)]
  LOG --> PRJ[(relationship_interaction)]
  PRJ --> PAIR[Pair page: standings<br/>over the book]
```

**A moment** (`InteractionSnapshot` in `src/world/operations.ts`) says how `fromId` regards `towardId` at a part of the book (`at`, a division address): a one-line summary, the standing it leaves on each axis it shows, up to three passages inside that part, a quote of up to 300 characters, and whether it is `stated` or `implied`. Relationships have a direction: how Elizabeth regards Darcy and how Darcy regards Elizabeth are separate moments.

**Standing is recorded as words from a fixed ladder, and the latest word wins.** For each axis a moment shows, it records one word from that axis's ladder. There are no hidden numbers. Where a pair stands on an axis at any point in the book is the word from the latest moment before it that shows that axis (`src/viewer/relationships.ts`). The ladders are `STANDINGS` in `src/world/operations.ts`:

| Axis | Ladder, low to high |
|---|---|
| trust | distrusts, doubts, unsure, trusts, confides |
| affection | hates, dislikes, indifferent, fond, loves |
| respect | despises, disdains, accepts, respects, admires |
| fear | unafraid, uneasy, afraid, terrified |

This is the owner's "Words only" answer, and differs on purpose from world-builder-build.md, which had moments "move relationship axes by fixed steps, summed and clamped". The overnight log names the way back: add a numeric score beside each word, or derive the standing from several moments.

**Operations.** `relationship.interact` adds a moment, `relationship.revise` replaces one whole, and `relationship.remove` takes one out; `undo` works on them as on everything else. The reducer (`src/world/reducer.ts`) refuses a moment unless both parties resolve (through merges) to active characters, and to two different ones; each axis appears once; and its passage addresses fall under its part's address. The summary and quote pass the safety scan. The moment keeps the IDs it was recorded with, and merges are followed when it is read. That the part and paragraphs actually exist in the world's books is checked on the way in, by the builder's write path (`src/world/edits.ts`) and the extraction, not by the reducer.

**Storage.** Migration `db/migrations/0005_relationships.sql` adds `relationship_interaction`, which the projection rewrites from the log with everything else (`interactionProjection` in `src/world/projection.ts`). Parties are followed through merges: a moment with a merged character moves to the one it was merged into, and one that a merge turned onto a single character, or whose party is retired, is left out. `appendAndProject` appends operations and rewrites projections in one transaction, so no page sees the log ahead of its tables. The same migration adds `sample_check`, for a person's yes or no on a sampled item; nothing writes to it yet.

**Extraction** (`src/builder/relationships/`, `npm run relationships -- --world <id>`):

1. The book is cut into units at division boundaries, a division above 6,000 words split at paragraph boundaries (`UNIT_MAX_WORDS`).
2. Luna at high reasoning (`relationships.extract` v1, tier `strong`) gets the unit's text with paragraph numbers and a cast: the characters named in that unit, then the ten most-named active characters in the world. It refers to characters by short references, never free names.
3. Code checks each proposal (`checkItem` in `run.ts`, `check.ts`): known and different characters, at least one standing, a cited paragraph, and a quote of at least 12 letters or digits found, word-bounded and after folding spacing and punctuation, in the cited paragraphs or the ones beside them, looked up across the whole part the unit was cut from. A failure rejects it. A party never named in the part only flags it, because people in conversation are rarely named beside their own words.
4. A judge, Luna at low reasoning (`relationships.judge` v1, tier `small`, up to twelve moments a call), sees the passage and the proposal but not the extractor's notes. Anything other than "supports", or a moment the judge gave no single verdict for, is flagged; a "supports" does not clear a flag code already set.
5. What passes becomes `relationship.interact` in the `extracted` layer (the reducer can still refuse it). Flagged moments wait on the world's **Review** tab, where a person accepts (a curator operation) or rejects each one.

Extracting a part that already has relationship proposals in this world is refused unless forced (`--force`); a forced re-run can record the same moment twice, and nothing merges them. Earlier runs' outputs can be reused (`--reuse-run <run id>`): a call is skipped, at no cost, when one of those runs has a valid answer to exactly the same request (same prompt, version and rendered text); any other call is made and paid for. Each run reports how many moments were proposed, accepted, flagged and rejected in each extraction unit, and one acceptance rate overall.

**In the viewer:** a Pairs list on each world, a pair page (`app/worlds/[worldId]/pairs/[a]/[b]/`) showing each direction's standings moment by moment with the quotes and edit forms, and "As of": the standings at the end of any part of the book where the pair has a recorded moment, offered once there is more than one such part (a time slider for one pair, not for the whole world), relationships on each character's page, and the Review tab. "Ask for a change" can also add or remove a moment (`add_moment`, `remove_moment` in `src/builder/edit/prompt.ts`), as a proposal the builder accepts. **Answer keys** for relationships (`eval/relationship-keys/*.json`, drafted by an agent for you to correct) are scored by `npm run key-recall`, per book.

**In the database now:** the live Pride and Prejudice world holds 371 moments and the live Holmes world 141.

**The story creator does not read relationships yet.** `loadWorldMaterial` (`src/story/world.ts`) reads no relationship data, so none of the stories below used them. That is the first place to add a mechanism; see [Where more mechanisms could go first](#where-more-mechanisms-could-go-first).

## How a story is generated

A story has two layers that never mix: **plot** decides what happens and produces data; **telling** turns it into prose and cannot change what happens. On `main` there is one playbook (mystery) and one length: three chapters with a choice after the first two, unless the protagonist is caught after chapter 1, which ends the story in two chapters.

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
  Reader->>Engine: begin with name, about-line and tone (page writes in third person)
  Engine->>Pool: claim a free plan, put the reader's name in
  Engine->>Luna: title chapter 1
  Engine->>Terra: write chapter 1 (streamed, paragraph by paragraph)
  Engine->>Luna: word the choices after chapter 1, from its text
  Engine->>Terra: write chapter 2 for every offered choice, in parallel
  Reader->>Engine: choose
  Engine->>Luna: word the choices after chapter 2, from its text
  Engine->>Terra: write chapter 3 for every offered choice
  Reader->>Engine: choose: the ending is decided by rules
```

### What the story reads from the world

`loadWorldMaterial` in `src/story/world.ts` reads the world's current projection, never its log: the profile and voice lines, the voice and device lines with their passages' addresses, and the 40 most-mentioned characters and 25 most-mentioned places with their one-line descriptions. Beyond that, the writer fetches the text of a few book paragraphs by address (`passageTexts`). That is all the story creator reads of a world on `main`. It does not read relationships, where entities are mentioned, or any book event.

What each model call is then sent is narrower than what is loaded; see [How the story reads and changes the world as it goes](#how-the-story-reads-and-changes-the-world-as-it-goes).

### The plan

The plan schema is `StoryPlan` in `src/story/plan.ts`. A plan holds:

- the title, back-cover hook and central question;
- the cast (2 to 8), each with a public `part`, a public `sheet`, an `age` (`adult`, `minor`, `unknown`) and `worldName` when they are a character from the world, or null when invented for this story;
- **fixed secrets**: culprit, motive, means and the whole truth;
- suspects, and clues (3 to 8), each pointing at the culprit, motive, means or a false suspect, each with a `meaning` that no brief before the last chapter may give away (the director never puts `meaning` itself into a brief);
- three acts, each with a place, a time, who is present, beats that happen whatever was chosen, things it must not show, and a hook;
- actions (6 to 16): what the protagonist may do after chapter 1 or 2, what it requires (clues, flags), what it does (clues found, flags set, danger 0 to 3), its stated risk and what happens next because of it;
- `proofNeeded`, `dangerLimit`, and what each of the five endings (solved, unproven, wrong, escaped, caught) must make happen. Only the solved ending tells the truth: in the other four the protagonist, and so the reader, never learns who did it, why or how;
- a `signature`: the kind of wrong (`crime`) and where the thing it turns on was kept (`hiding`), each from a short fixed list, which the planner is compared on. Plans made before it existed have `signature: null` (the schema defaults it), so stored stories still replay; the planner's own schema (`PlannedStory`) requires it.

**The planner** (`planStory` in `src/story/planner.ts`) is one Terra call at high reasoning (`story.plan` v5), given the mystery playbook (`src/story/playbooks/mystery.ts`), the world material, the reader's settings and what the world's latest twelve plans used (`recentPlans` in `src/story/recent.ts`: each one's title, question, signature and invented characters, from the pool and from stories begun some other way). The prompt puts a short reasoning field before the plan, lists every rule the plan is checked against, and gives borderline examples. Book text and the reader's words are wrapped as data (`asData` in `src/story/untrusted.ts` stops them opening or closing a tag).

**The plan's checks**, all before any reader sees it:

1. `checkPlan` (`plan.ts`): every key exists; the culprit is a suspect; accusations come only after chapter 2, at least one accuses the culprit, one accuses someone else and one accuses nobody; at least two actions are open after each chapter whatever happened; no clue found too late; every clue can be found; enough clues point at the truth to reach `proofNeeded`.
2. `validatePlan` (`src/story/headless.ts`) plays **every route** through the plan with no prose (`allRoutes`), the "headless runs" of the plan: no dead ends, every action reachable, no route longer than three chapters, at least one route solves it and at least one fails. The protagonist may not be in the cast.
3. `copiedSecrets` (`headless.ts`): no brief before the last chapter may repeat eight words in a row from a secret or a clue's meaning. A plan being made (not a stored one being replayed, so no story already begun is refused) is also checked with `failedEndingProblems`: the same rule for the last chapter of every route the protagonist fails.
4. `repeatProblems` (`src/story/recent.ts`), at plan time only: an invented character may not have the surname of one invented in the world's recent plans (the world's own characters may recur); the plan's kind of wrong may not be the latest plan's, and its kind of wrong together with where the thing was kept may not repeat any recent plan's.
5. `modelLeaks` (`src/story/leaks.ts`): Luna at medium reasoning (`story.plan.leaks` v5) reads every distinct early brief and the last chapter of every failed route (marked `failed-ending`), and the cast sheets the writer is given every chapter and each action's label and risk (`castSheetProblems` in `headless.ts` is the code half of that), with the solution, and says whether any gives the answer away by paraphrase. For a failed ending it also flags a letter, report, aside or scene out of the protagonist's sight that supplies the answer. It fails closed: one verdict per brief or the plan is rejected.

There are two planning requests at most. If the first answer fails its checks, the second is a repair (`story.plan.repair` v5) with the problems listed; if the first call itself failed (no usable answer), the second is the same request again. If the second fails too, the plan is dropped.

### The plan pool

A plan takes Terra about three minutes at high reasoning, too long to keep a reader waiting. So plans are made ahead (`src/story/pool.ts`), with the protagonist written as `{{protagonist}}`, and kept in `story_plan_pool` (migration `0007_story_plan_pool.sql`). `npm run plan-pool` tops a world up by hand. After each begin, and when a reader finds the pool empty, the service tries to top it up to two free plans (`refillPool` in `src/story/service.ts`), one plan at a time, at most four attempts, each only if the daily budget can reserve it. When no free plan fits a reader (for example, because a cast member has their name), it first tries up to two more plans, made the same generic way, stopping once one fits.

When a reader begins, `startFromPool` claims the oldest free plan in one transaction, puts the reader's name in (`personalise`), checks it again for this reader (a cast member with the reader's name makes it unfit, so it is left for someone else), and creates the story. The browser makes one begin key per edition, so beginning twice with the same key (two tabs, a retry) gives the same story.

### The story log

A story is a log like a world (migration `0006_story.sql`: `story`, `story_operation`, append-only by the same trigger). `src/story/state.ts` defines three operations:

- `story.start`: the plan and the reader's settings. The plan's checks run again here.
- `choice.offer`: the two to four choices shown after a chapter. Code refuses an offer that holds an illegal action, offers one twice, or is unfair: it must keep a way to solve the mystery while one exists, and, when accusing someone other than the culprit is legal, must keep such an accusation, so the culprit is never the only one to accuse (`checkFairOffer`).
- `choice.make`: the reader's pick. It is accepted only for an offered action, and only once the chapter before it is wholly written (`makeChoice` in `src/story/play.ts`).

`applyStory` and `replayStory` are pure. Taking an action adds its clues and flags and its danger; `endingAfter` then decides, by rule, whether the story ends: reaching `dangerLimit` is **caught**; after chapter 2, accusing nobody is **escaped**, accusing the wrong person is **wrong**, and accusing the culprit is **solved** with at least `proofNeeded` truth-pointing clues and **unproven** with fewer. No model decides how a story ends.

### How the story reads and changes the world as it goes

It loads the world's current material once per planning run (a retry or repair reuses it) and once per chapter written, and never changes it. What each model is sent:

| Call | What it is sent | From |
|---|---|---|
| Planning (Terra) | The profile and voice lines (not the device lines or any passage), the top 40 characters and top 25 places with their descriptions, the playbook, and what the world's twelve latest plans used (title, question, kind of wrong, invented characters). A plan made ahead for the pool gets `{{protagonist}}` as the name, no about-line and the tone "tense"; the reader's name goes in when the plan is claimed; their about-line reaches only the writer, and their tone the writer and the choice wording. `npm run plan-story` sends a real name, about-line and tone | `worldText` and `protagonistText` in `src/story/planner.ts` |
| Spoiler check (Luna) | The solution, every early brief, the last chapter of every failed route, the cast sheets and the actions' wording; nothing of the world | `src/story/leaks.ts` |
| Writing a chapter (Terra) | A voice sheet (the world's voice and device lines minus its own point of view and tense, its period and setting, the playbook's notes for the telling, the tone and the narration); a sheet for each character on stage, from the plan's cast, not the world; the world's places whose name appears in the chapter's place; up to four paragraphs of the book itself, for voice; every earlier chapter in full; and the brief | `chapterContext` in `src/story/telling/context.ts`, `writeChapter` in `src/story/telling/write.ts` |
| Choice wording and the first title (Luna) | The legal actions (key, label, risk, whether it accuses) with the names of people and places the reader has not met taken out, the protagonist's name, the tone, and the text of the chapter just read; for the title, the first brief's setting, musts and hook. Nothing of the world | `src/story/telling/choices.ts` |

What changes is the story's own state: clues found, flags set, danger, the chapter reached and the ending, all in the story log. A character from the world appears in a story as a cast member with the planner's own public sheet; the world's entity is only named (`worldName`). Nothing a story invents enters the world, as the plan requires.

### Telling: the director's brief, the writer, writing ahead

**The director** (`briefFor` in `src/story/director.ts`) is plain code. For the chapter the state is on, it writes a **brief**, the plot's contract with the telling (`Brief` in `src/story/brief.ts`). It is not all the writer is given: the writer also gets the plan's public cast sheets for those on stage, the world's places named in the chapter's place, a few book paragraphs for voice, and every earlier chapter in full (`storySoFar`), all assembled by `chapterContext` (`src/story/telling/context.ts`). What the brief holds:

- **must**: the outcome of the last choice, each clue found because of it ("the reader sees it plainly, without anyone explaining what it means"), and the act's beats. In the last chapter also the ending's events (from `plan.endings`) and a closing passage, set apart by `* * *`. When the protagonist solves it, the central question is answered with the plan's `secrets.truth` paragraph and the closing passage covers every character. When the protagonist fails (unproven, wrong, escaped, caught), the truth is not in the brief at all: the question stays open, the closing passage covers the protagonist and those they dealt with as they came to know them, and the must-nots forbid anything the protagonist never learned (no letter, confession, report or narrator's aside) and anything out of their sight.
- **should**: a callback to each earlier choice.
- **may**: clues found earlier, which the protagonist may recall.
- **must not**: the act's own must-nots, and before the last chapter "do not suggest who is behind it ... do not explain what any clue means" and "do not resolve the central question".
- the setting (the action's place, or the act's), who is present, the hook, and a target length (1,200 words, 1,400 for the last chapter).

Of the secrets, only `secrets.truth` reaches a brief, and only in the final chapter of a solved story. The culprit, motive, means and the clues' meanings are never passed on their own: they reach the page only as far as the planner wrote them into the truth paragraph, the endings or the last act's beats. Story 1 below shows the cost: its truth paragraph left out the motive, so the motive never appears. An early ending (caught after chapter 1) stays in the chapter's own place and time, takes the last act's restrictions, opens at the chosen action's place if it has one, and carries neither the current act's beats nor its cast, nor the last act's beats.

**The writer** (`writeChapter` in `src/story/telling/write.ts`) streams Terra at high reasoning (`telling.chapter` v4, prompt in `src/story/telling/prompt.ts`). The prompt is ordered for caching: fixed instructions, then the voice sheet and world material, then the story so far (every earlier chapter in full) and the brief. The prompt tells the writer to land every must in scene, never hint at a must-not, keep to the characters present, invent only small incidental details, end on the hook and avoid listed stock phrases. Paragraphs are curled and dashed (`typeset.ts`) and stored as each one completes, so the page shows a chapter as it is written.

**Leases.** Every chapter row (`story_chapter`) can be held by one writer at a time. A writer claims it by setting `lease_until` 90 seconds ahead; that exact timestamp is its token, and every later write is fenced on it. A heartbeat renews it every 20 seconds. A writer that stalled and lost its lease can never overwrite the one that took over. An attempt is cut off after 4 minutes; there are two attempts, and the second continues from the paragraphs already stored, because a reader may have seen them. After that the row keeps the error, and the page offers a bounded retry (`retryFailed`): refused once a story has logged six failed chapter calls in 24 hours, or once the day's budget is spent.

**Writing ahead** (`keepWriting` and `prepare` in `src/story/play.ts`). The choices after a chapter are worded from its text, so they are offered once it is written (`prepare` offers nothing before then). When they are offered, the chapter behind **every** offered choice is briefed and titled and all of them are written in parallel. So the next chapter is often ready by the time the reader has read and chosen (the reading page shows the choices only once the chapter behind each is planned), and the unchosen ones are kept only for the cost audit. Every step works out from the log what is missing, so a crash only delays a chapter.

**Choice wording** (`wordChoices` in `src/story/telling/choices.ts`). Code lists the legal actions, in the plan's wording with the names of any cast member or place the chapters read so far never name replaced by how the plan describes them (`withoutUnmet`); Luna at low reasoning (`story.choices` v4) is given the chapter just read, picks up to four and words each one from it: a label, its risk, the line the story will remember it by (`told`), what is now true (`changed`) and the next chapter's title. The whole offer is then checked as `choice.offer` would check it, and for any word of the wording that names a cast member or place the reader has not met (`unmetNames`). If the model's offer fails either check, or the budget is spent, code picks its own fair set (`fallbackPick`). That set's label and risk are the plan's own label and risk, with unmet names taken out the same way; the line the story remembers is "<name> chose to <label>", "what is now true" is the plan's risk sentence again, and the chapter title is a generic "Chapter Two", not a plan's wording. The first chapter's title comes from a separate Luna call (`story.title` v1).

**The reader's view** (`storyView` in `src/story/view.ts`) holds only what the protagonist could know: chapters reached, whole paragraphs only, the choices with their risks, and the ending once written. No plan, no secrets, no unchosen branch. The reading page is `/t/[slug]/read` (`app/t/[slug]/read/`); the live title is "A Case of Your Own" (`lib/catalogue.ts`), begun from `/commission/titles`. It always writes in the third person.

`npm run play` (`scripts/play.ts`) drives the same writing and choosing code (`prepare`, `keepWriting`, `makeChoice`) in a terminal, with two differences from the page: it starts a story with `startStory` on a plan given to it (or a fixture), not from the pool, and it waits for all writing ahead to finish before it makes each choice. It also runs outside the service's spend limits below.

### Spend safety

Before accounts and per-reader caps (S4), `src/story/service.ts` holds the reading page's story work to global limits. These limits apply to work started from the page; the terminal scripts (`plan-story`, `plan-pool`, `play`) call the engine directly and are bounded only by the per-call ceilings.

- **Every story call has ceilings.** An input ceiling refuses a request whose size, counted generously in UTF-8 bytes, is above it, without calling the model (`tokenBound` in `src/llm/call.ts`); an output cap is sent as `max_completion_tokens`. Plans: 60 KB in, 24,000 tokens out. Chapters: 80 KB in, 10,000 out. Choices and titles: 20 KB in, 4,000 and 2,000 out. Spoiler check: 60 KB in, 8,000 out. World-builder calls have no such ceilings.
- **Budget is reserved before work starts**, at the most the work could cost at those caps, against a daily limit (`STORY_DAILY_USD`, $5 by default). Reservations are taken one at a time, so concurrent work cannot all slip under it. The spend already made is summed from `model_call`.
- **A call that was sent but never priced** (a timeout, a failed connection) counts as $0.20 against the day's limit, the most a capped call can cost, since it may still have been billed. A usage report without token counts prices as unknown, not zero.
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
| Story plan | gpt-6.1-terra | high | `story.plan` v4 (v5 since the vetting fixes) | $0.043, about 170 s |
| Plan repair (when needed) | gpt-6.1-terra | high | `story.plan.repair` v4 (v5) | $0.031, about 60 s |
| Spoiler check | gpt-6-luna | medium | `story.plan.leaks` v4 (v5) | $0.001, about 15 s |
| Chapter prose (streamed) | gpt-6.1-terra | high | `telling.chapter` v4 | $0.028, about 100 s for a whole chapter |
| Choice wording | gpt-6-luna | low | `story.choices` v3 (v4) | $0.0003, about 4 s |
| First chapter's title | gpt-6-luna | low | `story.title` v1 | $0.0001, about 3 s |
| World survey | gpt-6-luna | high | `survey.registry` v3 | about $0.08 a book |
| Profile and voice drafting | gpt-6-luna | high | `profile.observe`, `profile.combine` v1 | $0.02 to $0.03 a book |
| Ask for a change | gpt-6-luna | high | `edit.propose` v2 | under $0.001 |
| Relationship extraction | gpt-6-luna | high | `relationships.extract` v1 | about $0.004 a part of the book |
| Relationship judge | gpt-6-luna | low | `relationships.judge` v1 | under $0.001 a batch of twelve |
| Look drafting | gpt-6-luna | high | `looks.draft` v1, `looks.repair` v1 | about $0.0015 a world |

How models are chosen:

- **The story calls name their model** (`namedChoice` in `src/llm/providers.ts`), chosen on evidence, with no fallback provider. Terra at high reasoning writes chapters because of the prose bench (`eval/prose-bench/verdict-2026-12-09.md`). Its first run compared five writers over 50 chapters with blind Sol 6.2 judges, and Terra at medium reasoning came first. A second blind run put Terra high against Terra medium: high broke the brief 0 times in 10 chapters against medium's 3, for about 50 s to the first words instead of 17 s. You chose high, with writing ahead to hide the wait. Terra writes plans at high reasoning because plans need deliberate thought and are made ahead anyway.
- **The world builder uses tiers.** `modelsFor(tier)` reads the primary provider from the environment: by default OpenAI with gpt-6-luna for both tiers, at high reasoning for `strong` and low for `small`. If `ANTHROPIC_API_KEY` is set, Anthropic's claude-haiku-5-5 is the fallback after two failed attempts.
- **Embeddings: none on `main`.** The `vector` extension is enabled (the database image is `pgvector/pgvector:pg18`) but nothing uses it yet. The memory branch adds text-embedding-3-small (see below).
- **Reviews and the bench judge** use gpt-6.2-sol, outside the product.

**Cost per story, from `model_call`.** Measured on the five stories written for this document:

- **Telling: $0.21 to $0.23 a story**, 11 or 12 calls, 4 to 5 minutes to write the whole story in the terminal (`npm run play`, which waits for every branch before choosing). 8 of those calls are chapters (chapter 1, three chapter 2s, four chapter 3s), and 5 of the 8 are never read: **$0.13 to $0.15 of each story, about 60% of the telling, pays for chapters written ahead for choices not taken.** That is the price of the next chapter usually being written, or under way, when the reader chooses.
- **Plan: $0.044 to $0.078**, 2.5 to 4 minutes (planned directly with `npm run plan-story`; on the reading page this happens ahead, in the pool). About $0.045 when the first plan passes, about $0.075 when it needs a repair. One plan in six failed both tries and was discarded ($0.085 spent for nothing).
- **Together: $0.26 to $0.30 a story.** Choice wording and titles on Luna are under $0.001 of it.

## Systems from the plan documents: what is used, and where more could go

The tables below take the "Borrowed ideas" list in PLAN.md, and the mechanisms in plan/story-creator.md and plan/world-creator.md, and say for each whether `main` uses it and where it lives or would live. The two source documents ("Interactive Narrative Game Architectures" and "Modern AI Game Narrative Systems") were not in the repository; the mapping goes through PLAN.md's citations of them.

### Used on main

| Idea (source) | Where it lives |
|---|---|
| State rebuilt by replaying a log (event sourcing) | `src/world/reducer.ts`, `src/world/log.ts`, `src/story/state.ts`, `src/story/store.ts`; append-only triggers in `0001_init.sql` and `0006_story.sql` |
| Code owns state; the model is a bounded surface layer (neuro-symbolic consensus, PUBG Ally) | The planner proposes, code checks (`checkPlan`, `validatePlan`); the writer cannot change what happens, and choices are made only among legal actions |
| One point of decision feeding prose and state (Project Sid) | Partly: `takeAction` decides the state and `briefFor` turns it into the brief, the only plot data the writer is given (it also gets the voice sheet, character sheets and earlier chapters); the prose cannot feed state back |
| Must, should, may and must not (PUBG Ally's reactivity priors) | `Brief` in `src/story/brief.ts`; cooldowns are not built |
| Storylets with prerequisites and effects (Fallen London, Emily Short) | `Action.requires` and `Action.effects` in `src/story/plan.ts` |
| Acts as bottlenecks (branch and bottleneck) | Three fixed acts; every route that does not end early passes through the same act beats |
| A few endings turned into many by reading state (Telltale) | Five ending kinds chosen by `endingAfter`; the epilogue names each character |
| Choosing only among legal moves (LLM-ARK) | `legalActions`, `checkFairOffer`, `offerProblem` |
| Scripted random playthroughs as tests (ChoiceScript's Randomtest) | `allRoutes` plays every route, not a sample |
| The model renders text from engine state; hand-written playbooks (Hidden Door) | `src/story/playbooks/mystery.ts`, `src/story/telling/prompt.ts` |
| Strict schemas, reasoning first, truncation checks, small schemas | `callStructured` for every structured call (strict schema, truncation and empty-output checks); the planner, choice and title schemas put a `reasoning` field first; the spoiler check reasons per brief, and some builder schemas (survey, profile, looks) have none |
| One batch of changes per call | No tool loops anywhere; each structured call returns one object, and prose is one streamed call |
| Think early, write fast | Planning at high reasoning, done ahead in the pool; prose is streamed. (The prose call also runs at high reasoning, chosen on quality; writing ahead hides the wait) |
| Stable prompt prefix | Prompt order in `src/story/telling/prompt.ts` and `PromptModule.system` |
| Engine facts as the only ground truth (PUBG Ally) | Partly: the story's state reaches the writer only through the brief. Earlier chapters are also sent in full, and nothing tells the writer that the brief wins over them |
| The builder as a security boundary; five check points | Partly. `scanText` on world names, aliases, descriptions and profile, voice and device text (not on a `version.publish` label); `asData` on every untrusted string in the story prompts, and relationship extraction and judging escape their delimiters too; but the survey and profile prompts put book text in raw, and the look prompt profile lines and passages, so a book could close a tag such as `</book_text>`; spoiler checks on briefs; the offer check on state changes. Output checks before a reader sees text are not built |
| Stored chapters survive an outage (Suck Up!) | Paragraphs are stored as written; `storyView` reads only the database |
| A second provider as fallback (Suck Up!) | Partly: the world builder's calls fall back to Anthropic's claude-haiku-5-5 after two failed attempts (`modelsFor`); story calls name their model and have no fallback |
| Storylets anchored to turns for pacing (Suzerain) | Partly: every action is anchored to the chapter it follows (`Action.after`) |
| Flags and callbacks inside shared scenes (Telltale) | Flags set and required by actions (`effects.flags`, `requires.flags`); a callback to each earlier choice as a `should` item in `briefFor` |
| Facts as links between entities, closed lists of valid entities (lore triples, graph-constrained decoding) | Partly: every key a plan uses must name a cast member, clue or action that exists (`checkPlan`), and Ask for a change refers to entities by short references to known ones. World facts as links are not built |
| Priority tiers so the main story always lands (Hades) | Partly: each act's beats land on every route that reaches that act normally (an early ending skips them) |

### Not used yet, and where each would go

| Mechanism (source) | Plan step | Where it would go in the code |
|---|---|---|
| Memory scored by recency, importance, relevance (Generative Agents); facts with validity ranges (Zep) | S2 | Built on `feat/story-memory`: `src/story/memory/*`, `fact.record` and `fact.retire` in the story log. Until it lands, the writer gets every earlier chapter in full (`storySoFar` in `write.ts`) |
| Contradiction checker, reader bots, layered grading, review loop | S2 | Built on `feat/story-memory` (see below) |
| Incidental details flowing back as proposals (story-creator.md step 6, "Record") | S2 | After `writeChapter` completes, a Luna call proposing `fact.record` operations; on the memory branch |
| Multiple playbooks, blending with knots, a share per thread | S3 | New files beside `src/story/playbooks/mystery.ts`; `StoryPlan` would gain `threads` and `knots`; `planner.ts` takes the playbook as input instead of importing `MYSTERY` |
| Casting by score from traits and relationships (Wildermyth, CK3 traits) | S3 | A code step before `planStory` that scores world characters for each role and passes a shortlist; can use the relationships now on `main`; needs W3 sheets for traits. The hard age rule (`age` is already in `CastMember`) belongs in `checkPlan` for romance roles |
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
| Character sheets with evidence | W3 | Sheets as world operations (`sheet.set`); the planner's `CastMember.sheet` would start from them, with `worldNote` in `ChapterContext` (already typed, unused) carrying the book's own words |
| Character probes; the villain test (Ubisoft NEO NPC) | S2 | Test scenes beside `eval/prose-bench/fixtures.ts`, run by `eval/prose-bench/run.ts`, each writing a major character into a probe scene to compare with the book |
| Character limits and invariants an author sets | W3 | World operations, checked by `checkPlan` against each cast member's `worldName` |
| Three memory tiers by authority; retrieval filtered by story state (state-gated GraphRAG); reflections that cite events | S2 | On `feat/story-memory`: engine state through the brief, the last two chapters, then recalled facts filtered to what is true now and known to the protagonist; a `belief` fact must cite the facts behind it |
| Bounded scenes with exit conditions (hybrid state-graph pattern) | S3 | Arcs as small state machines in `StoryState`, their exit conditions checked in `takeAction` |
| Authored text compiled offline into story material (Adaptive Narrative Strategy) | W3, S3 | W3's "native situations" (scenes the books keep returning to), derived once per world and read by the planner through `loadWorldMaterial` |
| The best model for pivotal chapters | S3 | `proseModel()` in `src/story/telling/write.ts` returns one model for every chapter; it would take the brief and choose a stronger one for a final or gate chapter |
| Facts, claims and events; a world-wide time slider; vocabulary | W2 | Operations in `src/world/operations.ts`: committed on `feat/world-builder-w1` (`f5ba49d`), not on `main`; extraction of them is not built |
| Content-rating check of each paragraph before it is revealed | S4 | Between `wholeParagraphs` and the fenced write in `writeChapter`, or in `storyView` before a paragraph is returned |
| Accounts and per-reader cost caps | S4 | `reserve` in `service.ts` moves to the database and keys on the reader |
| Reader profile; director temperaments (RimWorld) | Later | A setting read by `briefFor` and by the choice wording |
| Typed actions mapped to legal ones | S6 | Before `makeChoice`: map typed text to the nearest `legalActions` entry, in code first |

Two plan rules are only partly kept today:

- **"A minor, or a character of unknown age, is never cast in a romantic role."** The plan schema records `age`, but with only the mystery playbook there are no romantic roles to guard. The check belongs in `checkPlan` before a romance playbook lands.
- **"Every premise is checked against the world."** The planner is told to keep to canon ("do not kill, marry or reform the world's own characters"), but no code checks it.

### Where more mechanisms could go first

Ordered by what would most improve the stories you can read today:

1. **Read relationships into the plan.** They are on `main` now. `loadWorldMaterial` can add, for the characters it already sends, their standings toward each other where the book leaves them (from `relationship_interaction`). The planner then casts a suspect with a real grudge from the book, and the writer's character sheet can quote it. One query, no new model call.
2. **Record what each chapter introduced.** The S2 memory branch does this; landing it gives later chapters names and details from earlier ones without sending every chapter in full.
3. **A second playbook.** The engine is already playbook-shaped (`MYSTERY` is the only import). A romance playbook would test the genre separation the plan rests on, and would need the age rule in code.
4. **Gates and lengths.** Making `Act` and `Action.after` open-ended is the step from a short story to a medium one; headless runs already exist to check every route.
5. **Check paragraphs before the reader sees them.** Generation already runs ahead of reading, which the plan said this check depends on.

## In flight, not on main

This section describes branches and a worktree as they stood on 9 December 2026. Nothing here is on `main`, and it may change before it lands.

### S2: story memory (`feat/story-memory`)

State: 17 commits on top of `3c0cb25` (it has not merged `main` since), latest `5b9be26` ("Sol's eleventh review ..."). The code passed Sol in round 8 on condition that a 100-chapter stress run passes. Two full stress runs have failed so far, and a third is running. Migration `0008_story_memory` has not run on the shared database.

**Facts in the story log.** Memory lives in the story's own log, as new story operations in `src/story/state.ts`:

- `fact.record`: a fact the chapter established. It has an ID (`f12`), a kind (`detail`, `event`, `status` or `belief`), a holder and the facts it cites for a belief, whether the protagonist knows it, an importance of 1 to 3, and a quote of up to 400 characters from the chapter.
- `fact.retire`: a fact that stopped being true from a given chapter. The schema allows naming the fact that replaced it; the recorder always leaves that empty. Code checks, before appending, that the retirement quotes words that are really in the chapter; whether they show the change is the model's judgement.
- `finding.record`: a contradiction found by the check, with the quote and an explanation.
- `chapter.open`: used by scripted runs.

Luna at medium reasoning proposes the facts after each chapter (`story.memory.record` v4, `src/story/memory/record.ts`). Code accepts a fact only if: its quote appears in the chapter; its subject is named near the quote; it adds no number, colour or name the quote lacks; it does not flip a negation; and it does not repeat a fixed secret before the last chapter (`acceptFact`). Each memory job for a chapter has 120 seconds; a job that fails or times out is tried again later. A chapter may log at most 36 paid memory calls in all, counted from `model_call` (`MEMORY_CALLS_PER_CHAPTER`; about six is normal). Once another job would not fit under that, the chapter is given up and later chapters are remembered without it. `src/llm/call.ts` gains an optional abort `signal`, so a model call is cut off at the deadline (database work is not).

**Recall with pgvector.** Facts are embedded with OpenAI's `text-embedding-3-small` into `story_fact_embedding` (a `vector(1536)` column, rebuilt from the log at any time). Recall (`src/story/memory/recall.ts`) first keeps only facts that are true now and known to the protagonist, then ranks them 0.5 relevance, 0.3 importance and 0.2 recency (`WEIGHTS`). The writer (`telling.chapter` v7) gets the last two chapters word for word plus the top 15 recalled facts, each with its quote, instead of every earlier chapter in full.

**The contradiction check.** Luna at medium reasoning (`story.memory.check` v4) reads a chapter against the facts true now and flags clashes. Code verifies each finding only as far as code can: it must name a fact that is true now and quote words that are really in the chapter. Whether it is truly a contradiction is the model's judgement. (The fixed-secret check is on recorded facts, not on findings.) In live play a chapter is checked when it becomes the one being read: findings are recorded for grading and review, not repaired. Repair runs only offline, in the stress run and its recheck tool (`repairChapter` in `src/story/memory/repair.ts`, `story.memory.repair` v4): it rewrites the flagged paragraph with its neighbours, a rewrite that changes nothing is refused, and it gets three tries. Repairing before the reader sees a chapter is left to S4's "checked ahead of the reader" pass.

**Reader bots and grading.** `src/story/bots.ts` has five temperaments (cautious, reckless, cruel, completionist, staller), run with prose by `npm run bot-run`. `src/story/grade.ts` grades in layers: code first (length, the epilogue mark, a leftover placeholder, a leaked secret), then a strict Luna grader (high reasoning) and a lenient one (low), with disagreements marked for a person, stored in `story_grade`. The review loop (`src/story/review.ts`, `story.review` v1) reads a batch and proposes up to six changes to `eval/review/`; nothing is applied without a person. Its first proposal, `eval/review/2026-12-08-0002ba44.md`, waits for your decision.

**The stress run** (`npm run stress`, `scripts/stress.ts`, `eval/stress/run.ts`) writes, checks and records 100 chapters of one story. Separately, ten contradictions of three kinds (event, detail, status) are planted in copies of saved chapters, and the check must find them. It passes when every chapter is written, checked and recorded, no contradiction is left, and at least 8 of the 10 plants are caught.

| Run | Check | Repaired | Left | Plants caught | Cost | Result |
|---|---|---|---|---|---|---|
| `ef01e9da` | v2 | 20 | 12 | 10 of 10 | $0.394 | Failed |
| `669842ce` | v4 | 55 | 5 | 7 of 10 | $0.395 | Failed |

Since run 2, the repair was widened (paragraph plus neighbours, three tries) and repaired all five of run 2's leftovers on a recheck. The plant set was changed: six of the ten plants changed (`eval/stress/plants/669842ce-v2.json`, tightened at the branch tip `5b9be26`): the three ambiguous event plants were rewritten as retellings of the same occasion, and three other event plants were replaced by status plants, so the set mixes event, detail and status; whether that is fair is your call. No full run has passed yet: a run after these changes stopped at 98 chapters (its log is `eval/stress/runs/2026-12-09-5de3183f-aborted.log`, uncommitted), and another was running while this was written. Its report will be in `eval/stress/runs/` on that branch.

### W2: the rest of extraction

Relationships are on `main` (above). The rest of W2 in world-builder-build.md is not. State at about 11:30 IST on 9 December:

- **The format is committed on the branch, not on `main`.** `feat/world-builder-w1` at `f5ba49d` ("Facts, events, knowledge, rules and declared links in the world format, with projections") adds operations for facts (`fact.state`, `fact.revise`, `fact.remove`), events (`event.add` ...), knowledge (`knowledge.record` ...), rules, and declared link types (`vocab.declare`, beside core link types in code, `CORE_LINKS`), with their projections and a migration numbered 0008 provisionally. S2's memory branch also has a `0008`, so one of them will be renumbered when it lands.
- **Not built yet:** extracting facts, events and knowledge from the books and verifying them in four layers; the timeline outline; a time slider for the whole world (the pair page's "As of" already does this for one pair); and the world quality report (evidence pass rate, sampled precision, for which `sample_check` is ready, and coverage; answer-key recall already exists in `npm run key-recall`).

## Stories to vet

Five short stories, written on 9 December 2026 by the engine on `main` at `3c0cb25`, for you to read and judge. Each was planned with `npm run plan-story` (Terra high, with the same checks the pool uses) for a protagonist chosen for the test, then played with `npm run play -- --plan <file> --world "<world>" --choose <action>,<action>`. That drives the same writing and choosing code as the reading page, but starts the story directly rather than from the pool, and waits for all writing ahead to finish before each choice, so the telling times below are the time to write a whole story, not a reader's wait. The routes were picked so the five reach five different endings. Each file gives the world, the settings, the choices taken, the cost and time from `model_call`, what looked odd, and, folded at the end, the plan's secrets.

| # | Story | World | Protagonist, tone, person | Choices taken | Ending | Plan | Telling | Total | Time to write (plan + telling) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | [The Note in Blue Paper](stories-to-vet/1-holmes-solved.md) | Holmes | Tom Varley, cabman; grim; second | search the alley → accuse Hester | solved | $0.047 | $0.227 | $0.274 | 155 s + 307 s |
| 2 | [The Watch in the Drawer](stories-to-vet/2-holmes-wrong.md) | Holmes | Ruth Ashby, pawnbroker; dry and wary; third | question Bell → accuse Finch | wrong | $0.044 | $0.213 | $0.257 | 148 s + 286 s |
| 3 | [The Missing Delivery Receipt](stories-to-vet/3-holmes-escaped.md) | Holmes | Agnes Pell, typewriter girl; tense; third | examine the dock records → wait | escaped | $0.078 | $0.213 | $0.291 | 220 s + 256 s |
| 4 | [The Promise in the Writing Table](stories-to-vet/4-austen-caught.md) | Pride and Prejudice | Kitty Brandon, governess; warm; second | examine the writing table → search the luggage | caught | $0.072 | $0.212 | $0.284 | 191 s + 311 s |
| 5 | [The Letter on the Hall Table](stories-to-vet/5-austen-unproven.md) | Pride and Prejudice | Harriet Lowe, clergyman's niece; wry; third | question the household → accuse Frances | unproven | $0.067 | $0.229 | $0.296 | 199 s + 295 s |

Total spend for this document, counted from `model_call`: **$1.49 priced**, against this task's $5.00 cap (a separate thing from the reading page's own $5 daily limit), over 78 calls (20 planning calls for six plans, one of them discarded, and 58 telling calls). Six of the telling calls are title calls that failed to connect and have no price. They were most likely never billed. The reading page's daily limit counts every story call from `model_call`, these terminal runs included, and counts each unpriced one at $0.20, so these runs count for $2.69 of that limit while all 78 rows are inside its trailing 24-hour window, less as each row ages out.

What the five have in common, which no single story shows:

- **The plans are near-templates.** The shape is asked for: the playbook and the planner's prompt (`src/story/playbooks/mystery.ts`, `src/story/planner.ts`) ask for three courses of inquiry after chapter 1 and four to six actions after chapter 2, including both accusations and one that accuses nobody. All five plans took the minimum: seven actions each (three, then accuse the culprit, accuse the false suspect, wait, or one risky step; checked in the plan files, which are not in this repository). The contents repeat as well, and nothing asks for that. Four of the five wrongs are a paper or object taken from a locked drawer, desk or cabinet by someone who borrowed the key or had one copied from wax. Invented surnames repeat across plans: a Vale or Vane in four of the five plans (five different characters), a Finch in two, a Dacre in two, an Edwin in two. Both Austen plans hang the culprit on a blue thread from a glove or cuff (Kitty finds hers; Harriet's route never reaches it). The planner sees no other plan, so nothing pushes it away from the last one. The plan's own answer to sameness ("name lists", and beats drawn from a pool) is not built; a cheap first step is to give the planner the names and wrongs of the pool's existing plans as things to avoid, and to check names in code.
- **The truth has to arrive somehow.** The brief for the last chapter always says the central question is answered on the page. When the protagonist did not earn the answer (wrong, escaped, caught, unproven), the writer reaches for a document or steps outside the protagonist. Three endings turn on a written account: in story 1 Hester confesses aloud and Watson then reads her written statement out; in story 2 Ruth reads an anonymous letter that explains everything; in story 3 Agnes reads the culprit's letter, weeks later, alone. Stories 4 and 5 use a narrator's aside outside the protagonist's head. A rule for failed endings, such as "the truth is told only as far as the protagonist could learn it, and the rest goes in the epilogue", would belong in `briefFor`.
- **Choices are worded from the plan, not from the page.** Luna is sent the legal actions (key, label, risk, whether it accuses), the protagonist's name and the tone, but none of the chapter's prose, so a choice can name a person or place the reader has not met yet (story 2: "Question Bell with Vale present" before Vale appears; story 3: "Barlow may see you"). Passing the chapter's last paragraphs and the names already on the page to `wordChoices` would fix most of it.
- **Small drifts nobody checks.** A sum changes (seven pounds becomes seventeen pounds ten), a night watchman becomes a carter, an invented character is given a second role the plan left open, a conversation the reader did not choose is mentioned as if it happened. On `main` nothing checks prose, against the plan or against itself. S2's contradiction check (in flight) is a model check that can flag a later chapter contradicting an earlier one, such as a sum stated twice differently. It does not check prose against the plan (seven pounds in the plan, seventeen on the page; the plan's watchman), or against the route the reader took (the unchosen conversation). That would be a separate check, of each chapter against its brief and the cast.
- **Three of five first chapters are titled "Chapter 1".** Their title calls could not connect to OpenAI (two 10-second connection timeouts each, while three stories started at once), and code fell back to its own title as designed. The story calls have no fallback provider.
- **What works:** every ending is the one the rules gave; on a read-through, no chapter before the last named the culprit or explained a clue; the world's own people (Watson, Lestrade, Jabez Wilson, Miss Bingley, Mrs. Philips, Mrs. Hill) appear in character and stay within canon; detectives help but never solve it for the protagonist; failures cost something real (a place lost, a reference refused, an innocent woman dismissed).
