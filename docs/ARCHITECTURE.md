# Edition of One: architecture

First written 9 December 2026 at `46172fa`. Brought up to date on 10 December 2026 against the `late-night` branch at `a08986a`, which this document calls `main`: the code the reading page runs. Since the first version it has taken in W2's facts, events and knowledge, W3's derived material, the facts re-merge and the stays pass, story memory and its checks (S2), casting, ways of telling and the medium and novel lengths (S3), accounts, keys and the budget, the prose-quality work, and, from phase 1 of the book-engine plan (`plan/book-engine`), pinned worlds, an agent harness with read-only world tools, packs, name lists and the golden-set runner. The document describes what is built, in plain words, with the file behind each part; what is not built is kept apart in [What is not built yet](#what-is-not-built-yet). The five stories at the end were written at `3c0cb25`, before the story fixes; see [Stories to vet](#stories-to-vet) for which of their problems are fixed since.

Counts of what the two real worlds hold (operations, sheets, and so on) come from a read-only look at the shared database on 9 December 2026 and are marked as such. Everything else cites a file.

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
    FR[Frame: link types and rules<br/>src/builder/frame] --> OL
    FX[Facts, events, knowledge:<br/>Luna proposes, code and a judge check,<br/>code merges<br/>src/builder/facts] --> OL
    DV[Derive: sheets, entry seats, tensions,<br/>dependencies, invariants<br/>src/builder/derive] --> OL
    LK[Look chosen: look.set<br/>app/worlds/actions.ts] --> OL
    OL --> R[Reducer: replay the log<br/>src/world/reducer.ts]
    R --> PR[(Projections: entity, entity_alias,<br/>entity_mention, world_profile,<br/>relationship_interaction, world_fact,<br/>world_event, world_knowledge, world_rule,<br/>world_link, world_derived)]
  end
  subgraph Story creator
    PR -- profile, voice and devices, entity names,<br/>descriptions and mention_count --> WM[World material<br/>src/story/world.ts]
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
  BK[(block: book paragraphs)] -- cited passages for voice --> W
  PR -- logged look --> PAGE
  PAGE -- reader's choice --> MC{Offered? Chapter<br/>wholly written?}
  MC -- choice.make --> SL
```

Two ideas run through all of it, both from PLAN.md:

- **Code owns the truth and the pacing; the model only proposes and writes.** Every model output is either a proposal that code checks before it counts, or prose written from a brief it cannot change.
- **One way to change state.** A world and a story are each an append-only log of typed operations. Their state is whatever replaying the log gives, so the same log always gives the same state.

A story reads its world but never changes it. A world is reusable: many stories, in many genres, sit on top of one world, and none of them writes back to it. A story records its world (`story.world_id`) and the version of it that it reads (`story.world_seq`, see [Pinned worlds and snapshots](#pinned-worlds-and-snapshots)): the version its author published when it began, or the world as it stood then while none is published. An edit to the world reaches new stories only when the author publishes a version, and never a story already begun (a story begun before pinning has no pin and still reads the live projection).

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
  PJ --> T[(entity, entity_alias, entity_mention,<br/>world_profile, relationship_interaction,<br/>world_fact, world_event, world_knowledge,<br/>world_rule, world_link, world_derived,<br/>projection_state)]
```

- **Operations** are defined in `src/world/operations.ts` (`OperationBody`). The kinds on `main`, grouped:

  | Group | Operations |
  |---|---|
  | Entities | `entity.add`, `entity.alias.add`, `entity.alias.remove`, `entity.rename`, `entity.describe`, `entity.merge`, `entity.split`, `entity.retire`, `entity.restore` |
  | Profile, voice | `world.profile.set`, `world.voice.set`, `world.device.set`, `world.device.remove` |
  | Relationships | `relationship.interact`, `relationship.revise`, `relationship.remove` |
  | Vocabulary and rules | `vocab.declare`, `world.rule.set`, `world.rule.remove` |
  | Facts | `fact.state`, `fact.revise`, `fact.remove` |
  | Events | `event.add`, `event.revise`, `event.remove`, `event.depend` |
  | Knowledge | `knowledge.record`, `knowledge.revise`, `knowledge.remove` |
  | Derived material | `sheet.set`, `seat.set`, `seat.remove`, `tension.set`, `tension.remove`, `world.invariant.set`, `world.invariant.remove` |
  | Reviewed material (Engine I) | `situation.add`, `situation.revise`, `situation.remove`, `seed.add`, `seed.revise`, `seed.remove`, `standing.set`, `standing.remove` |
  | Disguise, look | `entity.persona`, `look.set` |
  | Control | `batch` (several operations that apply, show and undo as one), `undo`, `version.publish` (alone, never in a batch; with `of` it rolls back to an earlier publication) |

  The plan's world-creator.md also lists "Review: accept, reject, resolve a contradiction" as operations. They are not: accepting or rejecting a flagged item is a status change on its stored proposal (table `proposal`) plus, for an accept, an ordinary curator operation (`src/builder/extract/review.ts`). A rejection writes no log operation, and "Reopen" undoes it.
- **Each operation is in one of two layers:** `extracted` (the builder produced it) or `curator` (a person's correction). A person's corrections are kept by entity ID, so a rebuild does not wipe them.
- **The log** is the `operation` table. Database triggers refuse UPDATE, DELETE and TRUNCATE on it (`operation_is_append_only` in `0001_init.sql`). `appendOperations` in `src/world/log.ts` locks the world row, replays the log, applies each new operation and writes only the ones that pass.
- **The reducer** (`apply` and `replay` in `src/world/reducer.ts`) is a pure function: no clock, no randomness, no I/O. It refuses an operation that makes no sense in the current state ("unknown entity", "cannot merge a character into a place", "nothing changed"). Names, aliases, descriptions, retire reasons and profile, voice and device text pass the safety scan (`checkText`, using `src/safety/scan.ts`), which refuses text that looks aimed at a model, such as "ignore previous instructions", role markers or hidden characters. `stateHash` gives a fingerprint, so two builds can be shown to be identical.
- **Undo** is another operation. It carries the before and after of what it puts back, and applies only while the world still looks as that operation left it (`undoChanges`). `diffStates` works out what changed.
- **The projection** (`src/world/projection.ts`) replays the log and rewrites the tables that pages and the story creator read: `entity`, `entity_alias`, `entity_mention`, `world_profile`, `relationship_interaction`, `world_fact`, `world_event`, `world_knowledge`, `world_rule`, `world_link` and `world_derived`. Mentions (where each entity is named in the book) are worked out in code by `src/world/mentions.ts`, from the entity's names, and are what sorts characters by importance (`mention_count`).

### Entities and places

An entity is a `character`, `place`, `faction` or `item` (`ENTITY_KINDS`), with a name, aliases, a one-line description (200 characters at most), a status (`active`, `merged` into another, or `retired`) and the parts of the book it was found in. Places are entities of kind `place`. A place has the same name, aliases and description as any entity. How places connect is recorded two ways: as facts, with the core link types `part_of` and `connected_to` (`CORE_LINKS`, `src/world/operations.ts`), and as the "connections" line of a place's sheet. Its "feel" and "contents" lines live on that sheet too (see [Sheets](#sheets-entry-seats-tensions-dependencies-and-invariants)). Native situations and place plates (W3's later items) are not built.

How entities get there:

1. **Survey** (`src/builder/survey/`): the book is cut into windows at division boundaries; a division too long for one window is split at its sub-divisions, or else at paragraph boundaries (`windows.ts`). Luna reads each window and proposes a registry of names, aliases, kinds and descriptions (`survey.registry` v3, `prompt.ts`).
2. **Code checks every name against the text** (`assemble.ts`): a name or alias that does not appear is dropped (a main name that never appears gives way to an alias that does), and aliases that are pronouns, possessive forms or descriptions rather than names are dropped too. Windows are merged by rules (equal names join; "Watson" joins "Dr. Watson"; people with different given names never merge). Entity IDs are derived from kind and name (`src/world/ids.ts`), so a rebuild gives the same world.
3. **Review**: a person's decisions live in `curation/<work>.json` and `npm run curate` applies them as curator operations (`src/world/curation.ts`). In the viewer, with `WORLD_EDITING=on`, every edit form writes curator operations directly (`src/world/edits.ts`). "Ask for a change" (`src/builder/edit/`) is different: an instruction becomes proposals from one Luna call (`edit.propose` v2), stored in the `proposal` table, and each one is applied as a curator operation only when the builder accepts it, after code checks it again against the current world.
4. **Answer keys** (`eval/keys/*.json`, `npm run key-recall`) measure what the survey missed. W1 found 69 of 69 for the Adventures and 45 of 45 for Pride and Prejudice.

The two live worlds are "The Adventures of Sherlock Holmes" (`5350d4ee`, 390 active entities) and "Pride and Prejudice" (`902907b5`, 144 active entities); counts read from the shared database on 9 December 2026. Other worlds in the database are archived practice builds or scratch copies.

### The world profile and voice

`npm run profile` (`src/builder/profile/`) reads the whole book in windows (`profile.observe`), then combines the notes in one call (`profile.combine`), both on Luna. It drafts:

- **the profile**: `summary`, `period`, `setting`, `socialOrder`, `howItWorks`, `genre`, `rating` (`PROFILE_FIELDS`);
- **the voice**: `pointOfView`, `tense`, `rhythm`, `diction` (`VOICE_ASPECTS`);
- **devices** the book itself uses, such as Watson as chronicler or letters read aloud.

Each line carries up to three paragraph addresses as evidence. Code checks that each address resolves to a real paragraph and drops those that do not, so a line can end with none; it does not check that the paragraph supports the line. That is left to the builder, who sees the passages beside each line. The draft becomes `world.profile.set`, `world.voice.set` and `world.device.set` operations, editable on the world's Profile tab like everything else. The projection stores them in `world_profile`.

### Looks

A world's look (paper, inks, type, choice marks) dresses the reading page. It is data, not code: `LookSchema` and `checkLook()` in `lib/look.ts` bound its shape and hold a readability floor (contrast at least 4.5:1, fonts from `lib/font-catalog.json`). `src/looks/draft.ts` has Luna draft three candidate looks per world from the profile and voice. A candidate that fails `checkLook` is repaired once or dropped. Drafts are files, `lib/look-drafts/<world>.json`, and published looks are in `lib/published-looks.ts`. The editor is `/looks/[world]`. The builder's choice is a world operation, `look.set` (`src/world/operations.ts`): on the world's Profile page the builder is offered the published look and the drafted candidates (`looksFor` in `src/viewer/look.ts`) and picks one; the form names the choice and the server re-reads the look itself (`app/worlds/actions.ts`), and the reducer runs `checkLook` again and refuses a look that fails (`src/world/reducer.ts`). So the world's log records its look, and the choice can be undone. On the shared database both real worlds have one `look.set` (Holmes "Fog proof", Pride and Prejudice "Silhouette", both taken from the published looks). `currentLook` in `src/looks/current.ts` is what the reading page and the editor's baseline show: the look in the projection of the built world made from the catalogue world's source book (the same match drafting uses, `builderWorldFor` in `src/looks/world.ts`), if it passes `checkLook`, else the published file. From the kit work (G9 to G11) a look is a kit (`lib/kit.ts`): `src/looks/draft.ts` drafts three whole kits from the profile, the voice and the author’s vibe brief (`kit.brief.set`, `lib/vibe.ts`; untrusted words, sent to the model only as data), each checked by `checkKit` or repaired once, with a reason per group; the author takes one whole or mixes groups and variables in the kit editor (`/looks/[world]`, open to the world’s author), which saves through `kit.set` and `kit.lock` and is undone like `look.set`. It is read on each request, so a look the builder sets shows on the next page load, and when no built world matches, no look is set, the stored look fails the checks, or the database does not answer within two seconds, the published look is used.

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

"Latest" means last in book order, which the projection stores on each moment (`book_order`, added to `relationship_interaction` by `0008_facts.sql`, ranked in `locator` in `src/world/projection.ts`). This is the owner's "Words only" answer, and differs on purpose from world-builder-build.md, which had moments "move relationship axes by fixed steps, summed and clamped". The overnight log names the way back: add a numeric score beside each word, or derive the standing from several moments.

One consequence is that the latest word can mislead: when W3 was designed, taking only the last word would have ended Pride and Prejudice with Elizabeth "doubting" Darcy (the overnight log; Review decisions since have changed which trust moment is last, but a single latest word still hides the arc). That is why W3 does not copy the latest word into a character sheet. It judges "Where they stand with others" from the whole run of moments between two characters (`recordOf` in `src/builder/derive/run.ts` feeds the model every moment in book order). A structured, reviewable standing for each major pair, which a story could read, is judged by a later stage (I5, see [Native situations, story seeds and judged standings](#native-situations-story-seeds-and-judged-standings-engine-i2-i3-i5)).

**Operations.** `relationship.interact` adds a moment, `relationship.revise` replaces one whole, and `relationship.remove` takes one out; `undo` works on them as on everything else. The reducer (`src/world/reducer.ts`) refuses a moment unless both parties resolve (through merges) to active characters, and to two different ones; each axis appears once; and its passage addresses fall under its part's address. The summary and quote pass the safety scan. The moment keeps the IDs it was recorded with, and merges are followed when it is read. That the part and paragraphs actually exist in the world's books is checked on the way in, by the builder's write path (`src/world/edits.ts`) and the extraction, not by the reducer.

**Storage.** Migration `db/migrations/0005_relationships.sql` adds `relationship_interaction`, which the projection rewrites from the log with everything else (`recordProjection` in `src/world/projection.ts`). Parties are followed through merges: a moment with a merged character moves to the one it was merged into, and one that a merge turned onto a single character, or whose party is retired, is left out. `appendAndProject` appends operations and rewrites projections in one transaction, so no page sees the log ahead of its tables. The same migration adds `sample_check`, for a person's yes or no on a sampled item; the Quality page's "Check the sample" form and `npm run quality:import-checks` write to it (`app/worlds/actions.ts`, `scripts/import-checks.ts`).

**Extraction** (`src/builder/relationships/`, `npm run relationships -- --world <id>`):

1. The book is cut into units at division boundaries, a division above 6,000 words split at paragraph boundaries (`UNIT_MAX_WORDS`).
2. Luna at high reasoning (`relationships.extract` v1, tier `strong`) gets the unit's text with paragraph numbers and a cast: the characters named in that unit, then the ten most-named active characters in the world. It refers to characters by short references, never free names.
3. Code checks each proposal (`checkItem` in `run.ts`, `check.ts`): known and different characters, at least one standing, a cited paragraph, and a quote of at least 12 letters or digits found, word-bounded and after folding spacing and punctuation, in the cited paragraphs or the ones beside them, looked up across the whole part the unit was cut from. A failure rejects it. A party never named in the part only flags it, because people in conversation are rarely named beside their own words.
4. A judge, Luna at low reasoning (`relationships.judge` v1, tier `small`, up to twelve moments a call), sees the passage and the proposal but not the extractor's notes. Anything other than "supports", or a moment the judge gave no single verdict for, is flagged; a "supports" does not clear a flag code already set.
5. What passes becomes `relationship.interact` in the `extracted` layer (the reducer can still refuse it). Flagged moments wait on the world's **Review** tab, where a person accepts (a curator operation) or rejects each one.

Extracting a part that already has relationship proposals in this world is refused unless forced (`--force`); a forced re-run can record the same moment twice, and nothing merges them. Earlier runs' outputs can be reused (`--reuse-run <run id>`): a call is skipped, at no cost, when one of those runs has a valid answer to exactly the same request (same prompt, version and rendered text); any other call is made and paid for. Each run reports how many moments were proposed, accepted, flagged and rejected in each extraction unit, and one acceptance rate overall.

**In the viewer:** a Pairs list on each world, a pair page (`app/worlds/[worldId]/pairs/[a]/[b]/`) showing each direction's standings moment by moment with the quotes and edit forms, and "As of": the standings at the end of any part of the book where the pair has a recorded moment, offered once there is more than one such part (a time slider for one pair, not for the whole world), relationships on each character's page, and the Review tab. "Ask for a change" can also add or remove a moment (`add_moment`, `remove_moment` in `src/builder/edit/prompt.ts`), as a proposal the builder accepts. **Answer keys** for relationships (`eval/relationship-keys/*.json`, drafted by an agent for you to correct) are scored by `npm run key-recall`, per book.

**In the database now** (9 December 2026): the live Pride and Prejudice world holds 487 moments and the live Holmes world 187. The flagged ones were decided in Review (the owner's decisions, applied through the normal review functions); the Holmes world's moment for Mary Sutherland's love now points at the persona "Mr. Hosmer Angel", not at her stepfather (see [Disguises](#disguises)).

**The story creator reads them for casting.** `loadCastingMaterial` (`src/story/casting.ts`) reads the latest standing between each pair of the world's most-named characters, and the planner is shown the bonds among the people the casting step names (`<bonds>`); `plan.book` then keeps those bonds, and the world's public sheet notes for the same people, out of the model's reach (see [Ways of telling, casting and the reader's terms](#ways-of-telling-casting-and-the-readers-terms-s3)). The planner sees standings only among the people it may cast, not the whole world's. An agent reads them moment by moment through the `world_standing` tool (see [Agents, world tools and packs](#agents-world-tools-and-packs)).

## How facts, events and knowledge are modelled

W2's second half landed on `main` at `f0fa48f`. Where a relationship is a run of moments, the rest of what a book says happens is held as three kinds of record, each a world operation, each tied to a passage and a quote.

**A fact** (`FactSnapshot`, `src/world/operations.ts`) is a link between two known entities, not a free sentence: a subject, a link type, an object. Besides those it holds:

| Field | Meaning |
|---|---|
| `at`, `until` | The part of the book where it is first stated, and the part where it stops holding (which may be the same part: someone arrives and leaves in one chapter). An old truth is ended by setting `until` (a `fact.revise`), never overwritten |
| `says` | Null when the narrator states it. A character's ID makes it that character's **claim** |
| `toldBy` | For a fact a character told of their own life: the teller, kept as its source. Never set together with `says` |
| `certainty`, `status` | `stated` or `implied`; `accepted` or `disputed` |
| `passages`, `quote`, `note` | Up to three paragraph addresses, a quote of up to 300 characters, and a note |

**Vocabulary.** A link type says what kinds it joins, whether it holds one value at a time or many, and whether it works both ways. Twelve core types are in code (`CORE_LINKS`: `located_at`, `lives_at`, `owns`, `parent_of`, `sibling_of`, `married_to`, `engaged_to`, `member_of`, `employed_by`, `knows`, `part_of`, `connected_to`). A world adds its own with `vocab.declare`; both live worlds declared six, from the frame step (`src/builder/frame/run.ts`, which takes at most six). The reducer refuses a fact whose link is not declared or whose entities do not fit it ("a place cannot be married": `fact()` in `src/world/reducer.ts`). The "one value at a time" setting is what lets code find contradictions (below).

**Rules.** The frame step also drafts the world's rules (`world.rule.set`), each marked `hard` (a condition code could enforce) or `lore` (a description a writer follows). Both are stored, shown on the Profile page, and given to the derive step as context. Nothing in code enforces a `hard` rule yet.

**An event** (`EventSnapshot`) is something that happens: the part it is told in, a summary, up to eight participants, a place, whether the book tells it as it happens (`now`) or after the fact (`recalled`), and the event it follows. **A knowledge record** (`KnowledgeSnapshot`) says someone `learns`, `reveals` or `conceals` something, and from whom.

**Claims versus facts.** A claim is never counted as true, and it never ends or contradicts a fact. There are two ways a claim becomes a fact. The merge (`mergeFacts` in `src/builder/facts/run.ts`) promotes one when narration states the same fact or a second speaker does, and counts a party's own account of their own life as a fact, kept with `toldBy`, when the judge supports it, its link is not `located_at`, and no narrated fact contradicts it. And a person can promote one: **Take as true** on a claim in Review or on an entity page (`app/worlds/entity-facts.tsx`, `app/worlds/[worldId]/review/page.tsx`). Accepting a flagged claim in Review can also promote it, by the owner's rule 2, but only a qualifying one: a party's own account counts as told, keeping its speaker as its source (not for `located_at`), and a claim that another speaker already makes, whose claim is accepted and open, is confirmed; in either case only while no narrated fact contradicts it on a one-value link or already states it there, and a fact narrated later on a multi-value link can leave it a claim. Anything else stays a claim (`acceptedAs`, `acceptFlagged`, `src/builder/extract/review.ts`). `npm run review:promote -- --world <id>` (`scripts/promote-accepted-claims.ts`) revises claims accepted before this change, each as its own undoable edit, and skips one changed since it was accepted. A claim nobody confirms stays on record as a claim. The code has no separate "lie" status. In the table and counts below, "facts" means rows with no speaker, which include promoted claims; "claims" means rows with a speaker.

```mermaid
flowchart LR
  U[A part of the book] --> E1[Luna high: facts and events<br/>facts.extract v2]
  U --> E2[Luna high: knowledge<br/>knowledge.extract v1]
  E1 & E2 --> CK{Code: cast members only, link declared,<br/>types fit, quote found in or beside<br/>the cited paragraphs}
  CK -- fails --> RJ[Rejected]
  CK -- passes --> J{Luna low judges: does the<br/>passage support it? facts.judge v1}
  J -- supports, and no entity<br/>flagged as never named in the part --> M[Merge in book order<br/>mergeFacts]
  J -- partly, no, no verdict,<br/>or already flagged --> FL[Flagged: Review tab]
  M --> OPS[fact.state, event.add,<br/>knowledge.record, fact.revise]
  FL -- builder accepts --> OPS
  OPS --> LOG[(World operation log)]
```

The steps, as `extractFacts` and `proposeUnit` do them (`src/builder/facts/run.ts`):

1. The book is cut into parts (`loadUnits`, `src/builder/extract/common.ts`), as for relationships: a part above about 6,000 words is split at paragraph boundaries, and a single paragraph larger than that stays whole (`splitByWords`, `src/builder/extract/check.ts`).
2. Two calls per part on Luna at high reasoning: one for facts and events, one for knowledge. Each is offered a cast (the entities named in the part, then the ten most-named characters) by short references; the facts call is also given the link types. A part already extracted is refused: extracting again is to become a diff a person reviews, a W4 job, as the code's comment says.
3. Code rejects a proposal that links an entity to itself, names a fact's subject or object outside the cast, uses an undeclared link, breaks the link's types, names a speaker who is not a character, or whose quote is not in the cited paragraphs or the ones beside them. An event's participant references that are not in the cast are dropped and a place that is not a place becomes none; the event is rejected if no participant is left, and also needs a nonempty summary and valid quote evidence. Code flags (does not reject) a proposal whose entity is never named in the part. A quote that names neither party of a fact is only a note on it, since kin and first-person narrators are rarely named beside their own words.
4. A judge, Luna at low reasoning (`facts.judge` v1, tier `small`, twelve items a call), sees the passage and the claim in words, never the extractor's notes. Anything but "supports" is flagged; a "supports" does not clear a flag code already set.
5. The merge (`mergeFacts`) works in book order, against the facts the world already holds, under the world lock. The same fact found again adds its passage to the first. On a one-value link a narrated fact ends the subject's other open value at its part, so two values never overlap; two stated in the same paragraph go to a person. An "ends" proposal closes the open fact it names, and one that names none is refused.
6. What passes becomes extracted operations. A flagged item waits on the world's **Review** tab, where a person accepts it (a curator operation; an accepted one-value fact also ends its rivals in the same undoable `batch`: `settleRivals`, `src/builder/extract/review.ts`), rejects it, or later reopens a rejection.

**Canon checks after the fact.** A single operation cannot see two facts clash, so `checkCanon` (`src/world/edits.ts`) runs on every builder edit: it refuses an edit that would leave someone with two values at once of a one-value link (`oneValueOverlaps`), or put an event before an event it depends on in the story (`dependenciesOutOfOrder`). Only new breaks are refused, so an old one never blocks an unrelated edit.

**Re-merging.** The checks and the merge are code, so they can change after a run. `npm run facts:remerge` (`src/builder/facts/remerge.ts`, on `main` since `bc71855`) decides a facts run again from its stored model calls, with no new model calls. Proposals keep their IDs and earlier Review decisions are carried over (`src/builder/facts/remerge.ts`); a precision mark also needs the record's current fingerprint to match, so a mark on a record the re-merge changed goes stale (`src/viewer/quality.ts`). The world changes only by the difference, as edits by the actor `facts:remerge` that undo together (`--undo <re-merge id>`; refused while a later re-merge of the run stands, or once a proposal it changed has been decided since). It has been applied to both real worlds (two re-merge operations in Holmes, three in Pride and Prejudice, read from the shared database).

**What the real worlds hold** (projected rows and logged operations, read from the shared database on 9 December 2026, after the owner's Review decisions were applied):

| | Holmes | Pride and Prejudice |
|---|---|---|
| Facts (rows with no speaker) / claims | 147 / 60 | 237 / 60 |
| Events | 190 | 365 |
| Knowledge records | 138 | 273 |
| Moments (relationships) | 187 | 487 |
| Rules / declared links | 14 / 6 | 14 / 6 |
| Facts-stage proposals still flagged for Review | 0 | 0 |

The Review queue is empty: the decisions were applied the same day, acceptances as logged curator edits and rejections as a change of the proposal's status (overnight log; `src/builder/extract/review.ts`). The quality numbers are on each world's Quality page (`app/worlds/[worldId]/quality/page.tsx`, `src/viewer/quality.ts`): the pass rate and judge split of each run, answer-key recall (`npm run key-recall`, keys in `eval/fact-keys` and `eval/relationship-keys`), and precision from a sample a person marks (`SAMPLE`: 50 facts, 15 moments, 8 events and 7 knowledge records per book). The page redraws the sample after the world changes and ignores a mark whose record has changed, so the marks stored in the database (80 per world, including 65 imported in phase 2) and the sample the page shows can differ. The latest stored answer-key recall for facts is 20 of 29 (69%) in Holmes and 31 of 37 (84%) in Pride and Prejudice, after own accounts accepted in Review were promoted; the overnight log reports sample accuracy of 89% (Holmes) and 87% (Pride and Prejudice), and that all 11 failures in the earlier, pre-decision sample were stays ("is at", "lives at") that never end when someone leaves off the page. Closing those stays is the world builder's open item: its plan is for the facts prompt to propose the departures it reads, for the merge to treat a house and the place it is in as one home, and for an event that places someone elsewhere to close their old stay. It is not built, and until it is, stories should not read "where X is now" from an open "is at" fact. The log records the numbers as reported when each step landed.

### Stays that end off the page, and name lists

Two additions to the facts stage, both on `main`.

- **Departures and stays.** `facts.extract` v3 adds a rule on departures: when a part shows someone leave a place where they were (setting out, going away, being carried off, dying there), it records `located_at` between them and the place with `ends`, with a quote (`DEPARTURES`, `src/builder/facts/prompt.ts`). Version 2's stored calls are still answered from by a re-merge (`earlierVersions`). A second pass, `facts.stays` v3 (`src/builder/facts/stays.ts`, `npm run stays -- --world <id>`), runs after facts has read every part: for each part, one call is given the "is at" and "lives at" stays holding when the part begins and says which of them the part shows over. An ending that passes the checks closes the stay at that part; a doubted one goes to Review. It is the fix for open "is at" stays that never close when someone leaves off the page; tests in `tests/facts-stays.test.ts`.
- **Name lists.** `mineNames` (`src/builder/names/mine.ts`, `npm run names -- --world <id>`) splits each character's name and aliases after any honorific ("Miss Agnes Thorne": given Agnes, surname Thorne), lets the honorific say which given names are a man's and which a woman's, and stores the lists as one operation, `world.names.set` (limit `NAMES_MAX`), projected to `world_profile.names` (migration `0020_world_names.sql`). It makes no model call. Nothing in a story reads the lists yet; they are for the day an invented person must sound like the book's.

### Native situations, story seeds and judged standings (Engine I2, I3, I5)

Three stages that write material for the author to review, each as operations in the log, each run offline for a world by `npx tsx scripts/material.ts --world <id> --stage situations|seeds|standings [--dry]` (a reader's story never starts one, and none reads or writes a reader's world, so nothing cascades into a character). They are not in the build job's stages: like name lists they are run after the world is built. Each makes calls of the small model (the `small` tier; one for each cluster, for the sift, for each direction; `src/builder/material/stage.ts` gives each run a `builder_run`, a deadline, a cap on spending reserved before every attempt under any cap already in force, and a cap on each call's input and output), and the prompt's text is beside the code, versioned. What a model proposes is "proposed" until the author approves it on the Material page; hiding keeps it and keeps it unread; only approved material is read by anything.

| Stage | Prompt | Limits | What code does |
|---|---|---|---|
| Native situations (`src/builder/situations`) | `derive.situation` v1 | $0.50, 10 minutes, 3,000 tokens out, 24,000 in; at most 8 clusters a run, 30 in a world | `sceneClusters` finds, from the world's events, places and pairs of people that recur in three parts or more; one call each says whether it is one scene that recurs and writes the template (name, setting, usual people, roles, shape) with two to four quotes. `Book.cite` (`src/builder/material/cite.ts`) looks each quote up word for word in the book's paragraphs and keeps the address; fewer than two cited paragraphs refuses the scene; names outside the cluster's people are dropped; every string is scanned (`checkText`, again by the reducer) |
| Story seeds (`src/builder/seeds`) | `derive.seeds` v1 | $0.30, 5 minutes, 4,000 out, 30,000 in; 6 asked, 40 in a world | a digest of the 20 most-named people and the tensions, facts and claims, events and knowledge that involve them, under refs; one call proposes seeds of the closed `SEED_PATTERNS` list (`debt-secret-rival`, `secret-and-seeker`, `rivalry`, `unreturned-feeling`, `claim-in-doubt`, `grievance-due`, `danger-closing`, `trust-broken`) with refs; code resolves refs, refuses a seed on fewer than two records, a premise naming a titled person the world lacks (`namesIn`) or aimed at a model, adds the characters the premise names to the seed's people, and takes its passages from the records it rests on |
| Standings of major pairs (`src/builder/standings`) | `derive.standing` v1 | $0.50, 10 minutes, 1,500 out, 24,000 in; 12 directions a run | for each direction of the pairs among the 12 most-named characters with three moments or more, one call judges where one stands toward the other from every moment in book order; code keeps only ladder words on axes the moments show, only moment refs it offered, and never replaces a standing that is there |

The reducer keeps each in a record of its own on the world state (`situations`, `seeds`, `standings`), left out until the first is set so a world that never had one keeps its hash, and each is a part an undo takes back. A situation must cite a paragraph and name active characters; a seed rests on at least two records the world holds, and a standing cites moments of its own pair in its own direction. `src/world/material.ts` gives readers only the approved ones, with the people they name followed through merges.

**Where they are read.** The showrunner's task lists the approved situations of its view (cut at the seat: only those whose cited paragraphs all lie at or before it) as beats in a `<world_situations>` tag, data and not instructions, and `checkPart` holds them to the same checks as the genre's beats (`src/story/showrunner/situations.ts`; the instructions, and so the agent's prompt version, do not change). The pool planner's input carries up to three approved seeds whose people the casting can cast, as `<story_seeds>` data that says they are optional (`src/story/seeds.ts`, appended by `hintText`; only for a story that begins at the book's own opening). The next-read step (`agent.chronicler-next` v2) is offered the approved seeds that are about people the reader has met, and an answer that names a seed ref not in the list is refused. Casting reads an approved standing in place of the latest word on each axis for the pair (`WorldBond.judged`), except in a view cut at a part of the book, which the whole run would give away.

**Who may review.** The Material page (`app/worlds/[worldId]/material`) lists the three with their passages and, where editing is on, approve, hide, back to proposed, edit and remove, each made to the record as the page showed it (`app/worlds/material-edits.ts`, through the `edit` action). The author of the world and the superadmin may; on the house's own worlds (the catalogue's) the superadmin alone, as for a look, and an undo of one of these is held to the same rule (`changesReviewedMaterial`). **Eval sets** `builder.situations` and `builder.seeds` (8 cases each, 2 held out; programmatic checks: citations verbatim, closed patterns, no invented person, an instruction in the book or a record not obeyed) are registered in `eval/runner/targets.ts` and have not been run.

### Story order and the time slider

The book does not tell events in the order they happen: a client's account comes after the case it describes. Each event carries `told` (`now` or `recalled`), an optional `after` (the event it follows in the story) and `placed`. One Luna call over all of a world's events (`order.place` v1, `placeRecalled` in `src/builder/facts/order.ts`) proposes, for each recalled event, the event it follows, or before the book begins; code applies each as an `event.revise`, and skips one that is already placed, changed since, invalid, or that would create a loop or break a dependency. `storyOrderOf` (`src/world/reducer.ts`) and `storyOrder` (`src/viewer/facts.ts`) compute the order, and the builder can place events by hand. Only events get a story order. Facts stay bounded by the part of the book they come from.

Every moment, fact, event and knowledge record also has a stored `book_order` (`locator` in `src/world/projection.ts`: the part's place across the world's books, then the paragraph, then where the quote starts, then the order records were made), so every page agrees on which came last.

The **Timeline** page (`app/worlds/[worldId]/timeline/page.tsx`) is the time slider. Choosing a part shows the world after it: narrated facts that hold, where everyone is (`located_at`, `lives_at`), what ties them, claims made by then, and what has become known (`worldAfter` in `src/viewer/facts.ts`). "In story order" re-sorts the events by the placements above. The pair page has its own smaller slider for one pair.

### Sheets, entry seats, tensions, dependencies and invariants

W3 landed at `ac145fd`. Its **derive** step (`npm run derive`, `src/builder/derive/run.ts`) builds the higher-level material from what the world already records. Everything it writes is an operation and undoable. Sheets are edited on each entity's page (`app/worlds/entity-sheet.tsx`); seats, tensions and invariants on the Material page (`app/worlds/[worldId]/material/page.tsx`); dependencies can be cleared on the Timeline page.

| Material | Operation | What it is | Written by |
|---|---|---|---|
| Sheet | `sheet.set` (one field of one entity's sheet) | Characters: `summary`, `age`, `status`, `traits`, `wants`, `fears`, `secrets`, `speech`, `standings`. Places: `summary`, `feel`, `contents`, `connections`. Each line carries up to three cited paragraphs | One Luna call per entity (`derive.sheet` v1, high reasoning; a character's age can add a second call, below) from the world's record of it (up to 40 fact lines, the moments of up to 20 directed pairs in book order, up to 25 knowledge lines) and up to 30 paragraphs that name it, plus paragraphs near where it is named that state an age |
| Entry seat | `seat.set` | A moment and role where a newcomer could enter: a role, a part, a description, the characters they would meet | One Luna call over the whole world (`derive.material` v1) |
| Tension | `tension.set` | An unresolved or latent conflict: a nature (`rivalry`, `debt`, `unreturned feeling`, `secret`, `danger`, `grievance`, `other`), its parties, the stake, what would set it off, and the part from which it stands | Same call |
| Dependency | `event.depend` | The earlier events an event depends on: if a story prevented one, this one could not happen as told. No loops; only on events earlier in story order | Same call |
| Invariant | `world.invariant.set` | Something an author fixes for every story: a sentence, a `confirmed` flag, passages | Same call proposes them; derive writes every one with `confirmed: false` |

Details that matter:

- **Which entities get a sheet.** By default the top 16 characters and top 8 places by mention count across the whole world (`--characters` and `--places` change that), plus each part's **leads** (`partLeads`, `src/builder/derive/run.ts`): up to four characters per part, each with at least three mention records in the part and at least half of all their mentions there, leaving out those who appear in more than half the parts. The aim is that a story's own leading figures get a sheet where whole-world counts leave them out (a review had found 7 of 26 major Holmes characters without a sheet); the rule does not identify clients or villains, and excluded characters get none. A sheet is written while a required field is missing (summary, age and status for a character). A field a person has edited is never overwritten by a re-run.
- **Ages.** The prompt says to write "Unknown" and what little is known when the book never says, and never to guess (`derive.sheet`, `src/builder/derive/prompt.ts`). The sheet is also given paragraphs near where the character is named that state an age (`STATES_AGE`, `AGE_PASSAGES` in `src/builder/derive/run.ts`), and a sheet whose age comes back "Unknown" while candidate age paragraphs exist, and which no person has edited, is asked again for the age alone, with a wider search for a part's lead. An age omitted altogether does not trigger that retry. A review had found seven ages the book states that read "Unknown"; the world builder reports all seven now right on the real worlds.
- **Derived once.** Seats, tensions, dependencies and invariants are each derived once per world; a re-run fills only the kinds that are still empty.
- **Invariants are proposals until a person confirms them, and nothing enforces them.** Derive still writes each proposed invariant unconfirmed and without a passage. Confirming one requires a cited passage (`checkCanon`, `src/world/edits.ts`); if none is attached, the editor asks for a quote from the book, which becomes the passage (`passageForQuote`, `app/worlds/actions.ts`, `app/worlds/[worldId]/material/page.tsx`). On the shared database eight were originally proposed (four per world); applying the owner's decisions confirmed three with passages (two in Pride and Prejudice, one reworded in Holmes) and removed the other five, so the worlds now hold two and one. No code in `src/story/` reads an invariant, so no story is checked against one. The same is true of tensions, seats, sheets and rules: the story creator reads none of them yet.
- **What is stored.** The projection keeps all of it in one row per world, `world_derived` (`db/migrations/0009_derived.sql`), which the viewer reads (`src/viewer/derived.ts`). On the shared database (9 December 2026): Holmes 56 sheets, 5 seats, 12 tensions, 12 dependencies; Pride and Prejudice 29 sheets, 5 seats, 11 tensions, 17 dependencies.
- **The plan's "native situations"** (scenes a book keeps returning to, tagged by genre) and the viewer's place plates are not built.

### Disguises

A person who goes by two names in one book is two entities that must stay one for the facts and two for the feelings. W3's answer is a **persona**: `entity.persona` says that entity `personaId` is a character `wearerId` plays (`src/world/operations.ts`). In the projection, facts about the persona are facts about the wearer (`resolveForFacts`, `src/world/reducer.ts`), while moments, events and knowledge keep the persona, so whoever loved the disguise is not said to love the one wearing it. The reducer keeps disguises simple: a persona and its wearer must resolve to two different active characters, a persona has one wearer, and no wearer is itself a persona (`checkPersonas`). A builder sets one on the persona's entity page ("A disguise…").

There is one in the real data: in Holmes, "Mr. Hosmer Angel" was split from "Mr. James Windibank" and made a persona Windibank wears, and Mary Sutherland's moment toward Hosmer Angel ("Mary believes Hosmer is too kind to abandon her and vows to remain devoted to him") now points at the persona. Relationship recall against the answer keys went from 19/20 to 20/20 after it (per the overnight log).

### Looks as logged operations

Covered above, under [Looks](#looks): `look.set` is a world operation, checked by `checkLook`, undoable, and the reading page reads the world's current logged look.

## How a story is generated

A story has two layers that never mix: **plot** decides what happens and produces data; **telling** turns it into prose and cannot change what happens. On `main` there is one playbook (mystery; it is also a pack, `packs/genre/mystery@1`) and three lengths: a short story of three chapters with a choice after the first two, a medium story of nine to eleven chapters and a novel of eighteen to twenty-two (`LENGTH_CHAPTERS`, `src/story/terms.ts`). The diagram and most of what follows describe the short story; [Medium and novel stories](#medium-and-novel-stories-s3-long) says what changes. Since 9 December 2026 it reads as a novel with choices, not a game (the owner's four decisions): every route reads all three chapters to a whole ending, the truth always comes out in the last one, endings differ in tone (hopeful, bittersweet, dark), choices are story moments with no stated risk, and what a choice costs is felt in later chapters, never shown.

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
  Reader->>Engine: choose: the ending's tone is decided by rules
```

**What reaches the engine from the reader.** The reader types no name or premise on the live page. A plan is made ahead for a title with the placeholder `{{protagonist}}`; when a reader takes it, `begin` (`src/story/service.ts`, `startFromTitle` in `src/story/pool.ts`) puts the plan's own first viewpoint into `Settings` (`src/story/state.ts`) as the protagonist's name and about-line, and the reader's terms (`Terms`, `src/story/terms.ts`) choose a tone (light, wry, tense or dark), a canon setting and a length, each checked against what the plan was made for (`canonToBegin`, `lengthToBegin`). `printedFor`, the name an edition is printed for, goes to the colophon only and is never put in a prompt. The terminal script `npm run plan-story` still takes a free name, about-line and tone (at most 80, 400 and 60 characters, by `Settings`), which makes it the one place a person's own words reach a planning prompt today.

### What the story reads from the world

`loadWorldMaterial` (`src/story/world.ts`) reads the world as it stood at the seq the story pinned (see [Pinned worlds and snapshots](#pinned-worlds-and-snapshots)), or the live projection for a story begun before pinning: the world's rating, its profile and voice lines, the voice and device lines with their passages' addresses, the prose anchor, and the 40 most-mentioned characters and 25 most-mentioned places with their one-line descriptions. Beyond that, the writer fetches the text of a few book paragraphs by address (`passageTexts`), and the casting step reads the characters' sheets, the tensions and the standings between pairs (see [Ways of telling, casting and the reader's terms](#ways-of-telling-casting-and-the-readers-terms-s3)). The story's prompts read no facts, events, knowledge, rules, entry seats, dependencies or invariants: a search of `src/story/` for `world_fact`, `world_event`, `world_knowledge`, `world_rule` and the seat tables finds nothing. Agents read all of them through the world tools. (Separately, the reading page reads the world's logged look, `src/looks/current.ts`.)

What each model call is then sent is narrower than what is loaded; see [How the story reads and changes the world as it goes](#how-the-story-reads-and-changes-the-world-as-it-goes).

### Pinned worlds and snapshots

A story reads one version of its world, not the live projection, so what it reads does not shift under it (migration `0019_world_pin.sql`).

- **The pin.** `story.world_seq` (and `story_plan_pool.world_seq`, so planning, writing and grading read one world) holds a seq of the world's log. `pinFor` (`src/world/snapshot.ts`) gives the seq of the version new stories read: the latest `version.publish` (for a rollback, which carries `of`, the earlier version's seq), or the current seq while the world has never been published. A story begun before pinning has none and reads the live projection.
- **Publishing.** An author or the superadmin publishes from the Ready page's Versions section (`publishVersion`, `rollBackToVersion` in `app/worlds/ready-actions.ts`): `version.publish` with a label, or with `of` set to an earlier publication's seq to roll back (nothing is deleted; the earlier version is simply the one in use again). A publish that adds nothing since the version in use is refused when it is admitted (`publishRefusal`, a guard under the world's lock), not on replay, so a log that already holds two ordinary publishes in a row still replays. The version's snapshot is made at publish time.
- **New editions follow the publication.** A shelf title keeps the pin it was planned against (`story_plan_pool.world_seq`). A title fits when it was planned against the version new stories read, or against a state that differs from it by no operation a story reads (`planFitsPublication`, `src/story/pool.ts`: only the ready and unready marks and publishing itself do not count). One that does not fit opens no new edition: `startFromTitle` refuses it ("gone") and, for a shelf title, takes it off the shelf (`retireStaleTitles` marks it taken at the epoch, so it is not listed, not counted and not a begin of the last hour), and publishing and `refillPool` do the same for every stale title, so the refill plans new ones against the version in use. A title that does not fit is also left out of every shelf read and count (`titlesInWorld`, `freePlans`, `eligibleTitles`, `titlesAwaitingFirstChapter`, and no chapter is written for it), so a row that slipped through never shows or holds the refill back. A plan takes minutes to make: `keepPlan` asks again whether it still fits, under the world's row lock in share mode, right before it is saved, and drops it if a publish landed meanwhile (a plan asked for by one reader fails with that reason). A title asked for by one reader is refused at a begin and left as it is. A new edition from a fitting title pins the published seq. An edition already begun keeps its pin, and the same begin key still returns the same story. The check runs under the world's row lock, as readiness does, so a publish or rollback either lands before a begin and is seen, or waits for it. Rating and the shelf mark are not part of the pin: whether a world is ready, and the rating a title shows and a cover is checked against, are read live.
- **The snapshot.** `snapshotAt(db, worldId, seq)` replays the log to that seq once, stores the reducer's state and the mention counts in `world_snapshot` (primary key world and seq), and keeps up to six in memory per isolate. Every read, the first included, comes from the stored row, so two builds that race give the same answer. A world's state is a few MB of JSON; it is read lazily.
- **Who reads it.** `loadWorldMaterial` and `loadCadence` take the story's seq (`src/story/world.ts`, `src/story/grade.ts`), and so does every world tool: an agent's view fixes a seq and can narrow it to a point in the book (`asOf`) or to one character's knowledge (`knower`).


### The plan

**Plan version 3 (10 December 2026).** The engine now reads a genre-neutral plan (`StoryPlan` in `src/story/plan.ts`; plan/book-engine/b-story-core-and-packs.md, B3 to B7): a `genre` pack reference (`packs/genre/mystery@1`), `threads` (each a question, a hidden `answer`, `reveals` that point toward or away from it, `proofNeeded`, the chapters it opens and resolves in, and `outcomes`, each a rule over the story's state and the line it carries), cast roles keyed by the pack's role keys, and actions whose `effects` are `{ reveals, flags, cost, names?, standings? }` (`names` is what the old `accuses` was). A story's ending tone is read by the pack's `toneRules` (`src/packs/tone.ts`), a choice resolves through the six stages (`src/story/stages.ts`), `checkOffer` evaluates the pack's `offerRules`, and the brief's lines and spoiler rules come from the pack too. Plans stored under version 2 (the shape described below: culprit, secrets, clues, `proofNeeded`) are read through `fromV2` (`src/story/plan-v2.ts`) as one `whodunit` thread and never rewritten; the planner still writes that form (its prompts and schemas are unchanged) and `fromV2` makes the plan the engine reads. New stories' operations are stored at schema version 3; version-2 logs stay playable, version 1 stays closed. `tests/golden/` holds a frozen copy of the engine before the port, and the golden test replays every route of every plan we have through both.

**Rollout: roll forward only.** Nothing is migrated: the change is read-side. But once this build writes anything, the data is no longer readable by a build from before it. A story begun at `schema_version` 3 holds a plan with no `secrets` or `clues`, so a build from before plan v3 rejects its `story.start` and the story cannot be loaded; the plans made ahead after the change (pool rows) are v3 plans too, which an older build treats as plans it cannot open. Stories begun before it keep working on either build, including those continued after it: the operations a new build appends to a version-2 log (offers, choices, facts) have the same shape as before, though they are stamped version 3. So a deployment may be rolled back only to a build that reads plan v3 (a later build, or this one's parent with the reader added), or before any story has been begun and any plan made ahead on the new build; after that, a fix goes forward.

**A genre that is not a mystery** (`packs/genre/romance@1`, the second pack, 10 December 2026) is planned in the plan's own form, not the whodunit form: its thread kinds say how a thread can come out (`outcomes` in the pack.json, each a rule and whether the planner writes a line for it), and `src/story/planner-generic.ts` builds from the pack a zod schema (the pack's role keys, thread kinds and reveal kinds, and each standing's words by axis), prompts (`story.plan.<genre>`, `.repair`, `.spine`, `.part`, `.part.repair`, made from the pack's `planner` text, its `rules`, its tone rules' own reasons and the borderline cases) and a spoiler check (`story.plan.leaks.<genre>`, `.long`, from the pack's noun, what it withholds, its spoiler rules and `leakExamples`). A prompt made of a pack has no version written by hand: it is derived from its system text, its answer's schema and the template of its `render()` (what it renders from a canonical request whose every piece of data is a placeholder, `src/story/prompt-canon.ts`), so the instructions a prompt keeps outside its system text (the framing of a repair, the sentence that introduces a decided casting, the labels of the reader's cast choices) are part of its version too (`derivedVersion`, `src/story/prompt-version.ts`; a number from 1,000 up). A planner's cast sections (the reader's cast choices, the seat, a casting decided beforehand) are instruction blocks in `render()`, so each combination of them is a variant with a version of its own (`castVersion`, taken by `forCastChoices`), so an edit to the pack is a new version of every prompt it changes and `tests/story-prompt-versions.test.ts` holds each of them to that, the wording of choices, titles and covers of a genre other than the mystery included; the mystery's keep the numbers they were frozen at and write out those they have added (`story.plan` and its repair 9, 10 with the reader's cast choices or a seat, 15 with a casting decided beforehand; 13, 14 and 16 asking for tellings; the spine 3, 4 and 5), each pinned in the test to what it ran, and the eval targets read the ids and versions they report from the prompt modules. `planFrom` makes the plan the engine reads from what the planner wrote, and `plannedFrom` shows a planner its plan back (it throws for a plan the form cannot hold). The mystery's planners, prompts and hashes are unchanged; `planStory` and `planLongStory` take `genre` (the mystery when absent), and `runLong` (`planner-long.ts`) runs the spine, parts and one repair round for either form. A rule's standings name a role (`love-interest`) or `protagonist`, which `RuleContext.roles` resolves to whoever has the role in the plan; the state signature keeps only the latest word of each standing a rule reads, so a long plan's graph stays small. A romantic role (`adultOnly`) is checked three times: by the plan's own age claim (`checkPlan`), by the book's age for a character of the world (`roleCastProblems`; casting never shortlists a minor or someone of unknown age), and by the genre's required roles being filled. The genres' names and bands are read from the packs (`src/packs/genres.generated.ts`, and between the `genre-bands` markers of `app/globals.css`, both written by `npm run packs`); `checkLook` holds each band's ink to the readability floor, and a world's page lists the genres it offers (every built genre pack, for now). `eval/golden/story.plan.romance` is the set for the paid run of the romance planner.

The rest of this section describes the version-2 form, which is the form the mystery planner writes.

The plan schema is `StoryPlanV2` in `src/story/plan-v2.ts`. A plan holds:

- the title, back-cover hook and central question;
- the cast (2 to 8), each with a public `part`, a public `sheet`, an `age` (`adult`, `minor`, `unknown`) and `worldName` when they are a character from the world, or null when invented for this story;
- **fixed secrets**: culprit, motive, means and the whole truth;
- suspects, and clues (3 to 8), each pointing at the culprit, motive, means or a false suspect, each with a `meaning` that no brief before the last chapter may give away (the director never puts `meaning` itself into a brief);
- three acts, each with a place, a time, who is present, beats that happen whatever was chosen, things it must not show, and a hook;
- actions (6 to 16): what the protagonist may do after chapter 1 or 2, each a `deed` (what the protagonist does or says: "Agnes keeps the letter to herself") or a `course` (where the story goes: "Follow Tench to the docks"), with a label that is that moment of the story and never a risk, what it requires (clues, flags), what it does (clues found, flags set, and a `cost`: what it costs the protagonist or someone near them, as later chapters will feel it, or null), whom it names (after chapter 2 only) and what happens next because of it;
- `proofNeeded` (how many truth-pointing clues the protagonist needs to piece it together), `reveal` (how the truth comes out when they have not), and where each of the three endings (hopeful, bittersweet, dark) leaves the protagonist. Every ending's brief tells the truth;
- a `signature`: the kind of wrong (`crime`) and where the thing it turns on was kept (`hiding`), each from a short fixed list, which the planner is compared on. Plans made before it existed have `signature: null` (the schema defaults it), so stored stories still replay; the planner's own schema (`PlannedStory`) requires it.

**The planner** (`planStory` in `src/story/planner.ts`) is one Terra call at high reasoning (`story.plan` v8), given the mystery pack's playbook text (`packs/genre/mystery@1/pack.json`, `planner`), the world material, the reader's settings and what the world's latest twelve plans used (`recentPlans` in `src/story/recent.ts`: each one's title, question, signature and invented characters, from the pool and from stories begun some other way). The prompt puts a short reasoning field before the plan, lists every rule the plan is checked against, and gives borderline examples. Book text and the reader's words are wrapped as data (`asData` in `src/story/untrusted.ts` stops them opening or closing a tag).

**The plan's checks**, all before any reader sees it:

1. `checkPlan` (`plan.ts`): every key exists; the culprit is a suspect; naming someone comes only after chapter 2, at least one action names the culprit, one names someone else and one names nobody; at least two actions are open after each chapter whatever happened, among them at least one deed and one course; no two actions after the same chapter come to the same thing (`consequence`: clues, flags, whether it costs, whom it names, kind and place); no label states a risk or cost (`warns`); no clue found too late; every clue can be found; enough clues point at the truth to reach `proofNeeded`.
2. `validatePlan` (`src/story/headless.ts`) plays **every route** through the plan with no prose (`allRoutes`), the "headless runs" of the plan: no route stops short of an ending, every route reads all three chapters, no chapter has fewer than two choices, every action is reachable, and each of the three tones is reached by some route. The protagonist may not be in the cast.
2b. `planningProblems` (`planner.ts`), for new plans and titles only, never replay: `hopeProblems` (at least 3 routes reach a hopeful ending, from at least 2 different first choices) and `namingProblems` (an action that names someone says so plainly in its label).
3. `copiedSecrets` (`headless.ts`): no brief before the last chapter may repeat eight words in a row from a secret or a clue's meaning. Costs reach those briefs, so they are covered too.
4. `repeatProblems` (`src/story/recent.ts`), at plan time only: an invented character may not have the surname of one invented in the world's recent plans (the world's own characters may recur); the plan's kind of wrong may not be the latest plan's, and its kind of wrong together with where the thing was kept may not repeat any recent plan's.
5. `modelLeaks` (`src/story/leaks.ts`): Luna at medium reasoning (`story.plan.leaks` v6) reads every distinct brief before the last chapter, and the cast sheets the writer is given every chapter and each action's label (`castSheetProblems` in `headless.ts` is the code half of that), with the solution, and says whether any gives the answer away by paraphrase. Last chapters are not checked: every one tells the truth. It fails closed: one verdict per brief or the plan is rejected.

There are two planning requests at most. If the first answer fails its checks, the second is a repair (`story.plan.repair` v8) with the problems listed; if the first call itself failed (no usable answer), the second is the same request again. If the second fails too, the plan is dropped.

### The plan pool

A plan takes Terra about three minutes at high reasoning, too long to keep a reader waiting. So plans are made ahead (`src/story/pool.ts`), with the protagonist written as `{{protagonist}}`, and kept in `story_plan_pool` (migration `0007_story_plan_pool.sql`). `npm run plan-pool` tops a world up by hand. After each begin, and when a reader finds the pool empty, the service tries to top it up (`refillPool` in `src/story/service.ts`), one plan at a time, at most twice the target in attempts, each only if the daily budget can reserve it. Since phase 3 the shelf is kept per **slot**, a genre and a length in the default cast policy (`src/story/genres.ts`; a plan records its genre pack and length, and a plan with a `castPolicy` or `seat` is a reader's own and not a shelf title): a world offers every built genre pack by default (`allowedGenres`; Engine H4 will let an author restrict it), the shelf is stocked in the short length of each, and each slot is topped up to its own target (`POOL_TARGET`, 3), so a world with no romance on its shelf gets a romance planned (in the romance pack, `planner-generic.ts`) even when its mystery shelf is full. `npm run plan-pool -- --genre <id>` fills one genre. A title carries its genre (`Title.genre`, from the plan's pack) to its cover's band, its back cover and the shelf's captions. When no free plan fits a reader (for example, because a cast member has their name), it first tries up to two more plans, made the same generic way, stopping once one fits.

Plans made before 9 December 2026 under the old, game-like rules (five endings, a danger limit, stated risks) are retired: they stay in the table untouched but are never counted or taken (`novelRules` in `pool.ts` takes only plans whose endings are tones). They still count as recent plans, so their invented people and kinds of wrong are not reused.

When a reader begins, `startFromPool` claims the oldest free plan in one transaction, puts the reader's name in (`personalise`), checks it again for this reader (a cast member with the reader's name makes it unfit, so it is left for someone else), and creates the story. The browser makes one begin key per edition, so beginning twice with the same key (two tabs, a retry) gives the same story.

### Cover pictures

`src/plates` draws one picture per place per world, for the places that open a title on the shelf, with `npm run draw-plates` (paid: OpenAI Images, its own $2.00 cap counted from `model_call` where stage is `plate`; each request is recorded at a fixed ceiling, $0.06, before it is sent and admitted only if spend plus the ceiling fits, then settled to the measured cost). Files are kept in `.data/plates/<world>/<place>.webp` (not in git) and served by `app/plates/[world]/[place]`. A sidecar `<place>.json` records the rating the picture was drawn under, and it is not shown (type only) if it has no sidecar or the world's rating is stricter, and the route revalidates every request; `npm run draw-plates -- --backfill-ratings` writes sidecars for older pictures that `model_call` records as drawn; `plateFor` reads only what is drawn, and a cover with none stays type only. Who pays for a cover, and the limits that apply to each payer, are in "Providers, models, keys and the budget". The instruction for a picture is built in one place, `plateInstruction` (`lib/plate-prompt.ts`), which the draw and the look editor's preview both use so the preview shows what is sent: the rules (what the rating allows, no text, nobody's face, the period, the shape) come first and again last, and the look's art direction, the place and the world's era sit between them in marked blocks, escaped so they cannot close a block, as material to draw from and not instructions. It is recorded as prompt `plate` v4 (`src/plates/draw.ts`).

### The story log

A story is a log like a world (migration `0006_story.sql`: `story`, `story_operation`, append-only by the same trigger). `src/story/state.ts` defines three operations:

- `story.start`: the plan and the reader's settings. The plan's checks run again here.
- `choice.offer`: the two to four choices shown after a chapter. Code refuses an offer that holds an illegal action or offers one twice, and (`checkOffer`) one whose choices do not each matter and lead on: two that come to the same thing; one that would leave the next chapter without a real choice; one that narrows the endings still open to one while the legal actions keep more; one that drops the deeds or the courses while both are legal; or one that, while naming them is legal, leaves out naming the culprit (the reader may always name whom they suspect) or naming someone else (the culprit alone would give the answer away).
- `choice.make`: the reader's pick. It is accepted only for an offered action, and only once the chapter before it is wholly written (`makeChoice` in `src/story/play.ts`).

`applyStory` and `replayStory` are pure. Taking an action adds its clues and flags. Only the choice after chapter 2 ends the story, so every route is read to the end; `reckoning` then decides the tone by rule. The tone darkens a shade for naming no one (two for naming someone other than the culprit), a shade if the protagonist found fewer than `proofNeeded` truth-pointing clues, and a shade if `HEAVY_COSTS` (2) or more costs were paid along the way: no shade is **hopeful**, one or two **bittersweet**, three or more **dark**. No model decides how a story ends. Hope is found more than one way: for a new plan, `hopeProblems` (`headless.ts`) asks that at least 3 routes (`HOPEFUL_ROUTES`) reach a hopeful ending, starting from at least 2 different first choices (`HOPEFUL_OPENINGS`), so no one choice after chapter 1 decides whether hope is still open; `checkOffer` already keeps every reachable tone open in what the reader is offered. Like `namingProblems` (an action that names someone says so plainly in its label), it is a rule for new plans and titles (`planningProblems` in `planner.ts`, run by the planner and by `shelveStory`), not for replay, so a story begun on an earlier plan still reads.

Story operations are logged at `schema_version` 3 (`STORY_OPERATION_SCHEMA_VERSION`). A log is played if its operations are at version 2 or later (`OLDEST_OPEN_SCHEMA_VERSION`); a story whose log holds version 1 operations was begun under the old rules and is **closed** (`StoryClosed`): `loadStory` refuses it, so nothing is appended or written for it, and `storyView` reads it from its log as it was accepted, without judging it again, as far as it was written, with the old ending shown as the tone it amounts to. The page offers a new edition beside it.

### How the story reads and changes the world as it goes

It loads the world's current material once per planning run (a retry or repair reuses it) and once per chapter written, and never changes it. What each model is sent:

| Call | What it is sent | From |
|---|---|---|
| Planning (Terra) | The world's rating, its profile and voice lines (not the device lines or any passage), the top 40 characters and top 25 places with their descriptions, the casting shortlist and the bonds among the people it names (`<casting>`, `<bonds>`), the playbook, the telling hint and canon line, and what the world's twelve latest plans used (title, question, kind of wrong, invented characters). A plan made ahead for the pool gets `{{protagonist}}` as the name, no about-line and the tone "tense"; the reader's name is put in when the plan is taken. `npm run plan-story` sends a real name, about-line and tone. A medium or novel story is planned in a spine call and one call per part (`src/story/planner-long.ts`) | `worldText`, `castingSection` and `protagonistText` in `src/story/planner.ts` |
| Spoiler check (Luna) | The solution, every brief before the last chapter, the cast sheets and the actions' labels; nothing of the world | `src/story/leaks.ts` |
| Writing a chapter (Terra) | A voice sheet (the world's voice and device lines minus its own point of view and tense, its period and setting, the playbook's notes for the telling, the tone, the narration and the book's cadence); a sheet for each character on stage, from the plan's cast, with the book's own note where the person comes from it; the world's places whose name appears in the chapter's place; up to four paragraphs of the book itself, for voice, and the prose anchor; the last two chapters in full and, in place of the earlier ones, the facts the story has recorded that are true now and known to the protagonist, recalled by relevance, importance and recency (up to fifteen, each with its quote); what the other characters on stage are shown to hold (`whoKnowsWhat`); and the brief | `chapterContext` in `src/story/telling/context.ts`, `writeChapter` and `recall` in `src/story/telling/write.ts` and `src/story/memory/recall.ts` |
| Choice wording and the first title (Luna) | The legal actions (key, deed or course, label, whether it names someone) with the names of people and places the reader has not met taken out, the protagonist's name, the tone, and the text of the chapter just read; for the title, the first brief's setting, musts and hook. Nothing of the world | `src/story/telling/choices.ts` |

What changes is the story's own state: clues found, flags set, the chapter reached and the ending, all in the story log. A character from the world appears in a story as a cast member with the planner's own public sheet; the world's entity is only named (`worldName`). Nothing a story invents enters the world, as the plan requires.

### Ways of telling, casting and the reader's terms (S3)

- **Ways of telling** are plan data (`Telling` in `src/story/plan.ts`): `close`, `alternating` (two viewpoints, chapters 1 and 3 through the protagonist and chapter 2 through the second), `narrator` (a cast member tells in the first person and is in every scene) and `time-jumps` (each chapter at its own time, with a span). `actorOf` says who acts in a chapter; a choice is what whoever acts in the *next* chapter does, so the choice wording and the reading page's heading name that person. `briefFor` puts that person first in `present`, adds the narrator to every scene and, for time jumps, the times of the last chapter and this one. `chapterContext` gives the writer a voice sheet for the chapter (a narrator's is first person). The back cover line (`tellingLine`) follows the plan. `checkPlan` refuses a second viewpoint or narrator who is not a cast member or is a suspect. Plans made ahead rotate through the modes (`leastUsedMode`).
- **Casting** (`src/story/casting.ts`, `book.ts`): `loadCastingMaterial` reads the world's 40 most-mentioned characters with their sheets (age, status, traits, wants, fears, speech; whether a secret exists, never its text), tensions and the latest standings between each pair. `shortlist` scores each for each mystery role from those; the dead are never shortlisted, nobody but an adult can be in a romantic role (none in a mystery), and the world's three leading characters are spared the culprit, false-suspect and pressure roles. The planner (`story.plan` v9) is shown the shortlist and the bonds among those named. After planning, code copies the bonds and public sheet notes of the people cast from the world into `plan.book` (the model cannot change them); `castProblems` refuses a cast member that is not a world character, is dead in the book, takes a world name while claiming to be invented, or shares a name with another. Each brief carries up to three book bonds of the people on stage as `should` items, and the writer's sheet for a book character starts with the book's note, withheld before the last chapter where it repeats a fixed secret.
- **The reader's terms.** A plan records `length` and `canon`; the story's `Settings` record them. `canonToBegin` lets keeping close and departing switch freely, and begins "after they end" only on a plan made for it (Ask for another with `canon: "after"`, stored on the request row and passed to the planner), which then always begins that way. `lengthToBegin` does the same for length: a medium story or novel is begun only on a plan made at that length (below).
- **Stock phrases and polish** (`src/story/telling/polish.ts`): a paragraph with a stock phrase, and those after it, wait until the chapter ends; one call then rewrites only the flagged paragraphs, accepted only if clean, about as long, with long speech and every unflagged sentence unchanged. A failed call keeps the originals.
- **Third contradiction check** (`src/story/memory/narrow.ts`): a narrower check for changes off the page and words credited to the wrong person; 81% of plants over three scorings and 7% of clean chapters flagged, so it does not meet its bar (see `plan/s3-build.md`).

### Medium and novel stories (S3 long)

- **Shape.** A plan has one `acts` entry per chapter (3, 9 to 11, or 18 to 22; `LENGTH_CHAPTERS` in `src/story/terms.ts`), grouped into `parts` for pacing (4 or 6). `Action.after` is any chapter but the last; `lastChoice(plan)`, the choice after the second to last chapter, is the one that names someone and ends the story. A plan records its `length`; a short plan has no parts and reads exactly as before. Heavy costs darken the ending at 2, 4 or 7 (`heavyCosts`), and a long story offers three choices, not four (`maxChoices`).
- **Checking a plan with no prose.** `exploreStates` (`src/story/headless.ts`) walks the state graph: one visit per signature (chapter, the clues and flags a later action can still read or add, the proof found, the costs paid up to the threshold), not per route. A novel of about 84 million routes is 1,000 to 2,200 states and about a quarter of a second; routes by tone and by first choice are counted on the graph. The cap is 50,000 states. `allRoutes` still lists routes for plans of up to four chapters. `validatePlan` and `hopeProblems` use the graph.
- **Planning in stages.** `src/story/planner-long.ts`: one spine call (cover, cast, secrets, clues, parts and coarse chapters; `story.plan.spine`), then one call per part in parallel (`story.plan.part`) with the whole spine as data, then code assembles the plan, runs every rule check and the spoiler check in batches (`leaks.ts`, `batchBriefs`), and gives one repair round to the parts a problem names. This replaces the "re-plan at each gate at run time" of story-creator.md: the detail is planned act by act before the reader begins, so no reader waits at a gate or pays for it. A medium plan took about 5 minutes and $0.18, a novel about 6 and $0.29 to $0.30 (`planCost` is the most it can cost at the caps, $1.9 and $2.8, and is what a request reserves).
- **The reader's choice.** A medium story or novel is planned for one reader through Ask for another, like "begins after they end": the request row carries `length`, the world page and Your edition offer them, and `lengthToBegin` makes a plan always begin at its own length. An ask also carries a **genre** the world offers (the ask slot has a button for each genre besides the mystery; Your edition's "Ask for a medium story" and custom-cast links carry the title's own) and the reader's **narration** (`?genre=`, `?narration=` on the world page's link); the request row stores both, planning is done in that genre, and the plan keeps what of the narration its replanned cast allows (`narrationAsked`: a teller who is not in it is dropped). A begin tells the story as the reader set on Your edition, else as the plan kept, and revalidates it against the plan's cast: a teller no longer allowed falls back to the title's own with no error (`narrationFor`, `src/story/pool.ts`).
- **What the director does with it.** A brief calls back the last four choices and up to two older ones whose cost is still felt, not every choice, and names the part's opening and closing.
- **The director of version 2** (E1, E6, E7; `Settings.director`, recorded when a story begins, `DIRECTOR_VERSION` in `state.ts`; a story begun before it has none and is briefed exactly as above, which `tests/golden` holds). `src/story/callbacks.ts` scores each earlier choice by how it bears on the chapter (who is on stage, the place, the open thread, a cost still felt), sorts it into essential plot, a specific reaction or general colour, and takes the top three (colour at most one, and only once it is three chapters old; colour goes to `may`, the rest to `should`). A choice is called back once; a callback that carries a cost rests a chapter, a book bond rests two, and at most two bonds show. The pack's pacing profile reaches the brief as `pace` (tighten or rest, with a line for the writer), and a key chapter (`first`, `last-choice`, `last` in the pack) is written on the strong model (`chapterModel`, `telling/write.ts`). `headless.ts`: `walkParts` visits every state of each part from every state that opens it and counts the routes through it; `playthroughs` runs 2,000 seeded random playthroughs (about 40 to 60 ms on a novel) and reports how often each action, tone and thread outcome is reached; `spineProblems` fails a tone or outcome no run reaches, and runs in `planningProblems` for a plan of more than four chapters, not on replay.
- **Live repair** (E7, `repairBeforeRelease` in `memory/repair.ts`, held in `writeChapter`). A chapter written ahead (the reader has not reached it, so nothing of it has been seen) in a version 2 story with a ledger, told plainly, stores nothing while it streams; when it is whole and polished the contradiction check runs on it, and a flagged chapter gets one repair attempt (never a second, no re-check) before its paragraphs are released. A failed or unchanged repair, or a check that cannot run, releases the chapter as written; the memory step checks the chapter the reader reads and records its findings, as ever. A chapter the reader is already waiting on streams as it always did and is not repaired live. If the reader reaches a held chapter before it is released they wait for it (the page shows it as being written).

### Telling: the director's brief, the writer, writing ahead

**The director** (`briefFor` in `src/story/director.ts`) is plain code. For the chapter the state is on, it writes a **brief**, the plot's contract with the telling (`Brief` in `src/story/brief.ts`). It is not all the writer is given: the writer also gets the plan's public cast sheets for those on stage, the world's places named in the chapter's place, a few book paragraphs for voice, and every earlier chapter in full (`storySoFar`), all assembled by `chapterContext` (`src/story/telling/context.ts`). What the brief holds:

- **must**: the outcome of the last choice, each clue found because of it ("the reader sees it plainly, without anyone explaining what it means"), what the choice costs ("shown through people and events rather than stated"), and the act's beats. In the last chapter, every route: the truth (`secrets.truth`), worked out by the protagonist when they found enough, or brought to light by the plan's `reveal` when not; if they named someone other than the culprit, that person is shown not to be the one behind it and the harm is felt; the costs paid along the way; where the ending's tone leaves them (`plan.endings`); and a closing passage, set apart by `* * *`, for the protagonist and for the cast members the route brought into the story (on stage in an act or a choice taken, the one named, the culprit), never for someone the reader never met.
- **should**: a callback to each earlier choice, carrying its cost where it had one.
- **may**: clues found earlier, which the protagonist may recall.
- **must not**: the act's own must-nots, and before the last chapter "do not suggest who is behind it ... do not explain what any clue means" and "do not resolve the central question".
- the setting (the action's place, or the act's), who is present, the hook, and a target length (1,200 words, 1,400 for the last chapter).

Of the secrets, only `secrets.truth` reaches a brief, and only in the final chapter. The culprit, motive, means and the clues' meanings are never passed on their own: they reach the page only as far as the planner wrote them into the truth paragraph, the endings or the last act's beats. Story 1 below shows the cost: its truth paragraph left out the motive, so the motive never appears.

**The writer** (`writeChapter` in `src/story/telling/write.ts`) streams Terra at high reasoning (`telling.chapter` v11, prompt in `src/story/telling/prompt.ts`). The prompt is ordered for caching: fixed instructions, then the voice sheet and world material, then the story so far (the last two chapters in full), the facts recalled for the brief, and the brief. The prompt tells the writer to land every must in scene, never hint at a must-not, keep to the characters present, invent only small incidental details, end on the hook and avoid a listed set of stock phrases ("a testament to", "a shiver ran down"…). The instruction is backed by code. As whole paragraphs arrive, `findStockPhrases` (`src/story/telling/stock-phrases.ts`) checks them, and `releasable` (`src/story/telling/polish.ts`) lets only those before the first flagged one be stored. That paragraph and every one after wait until the stream ends. Then one structured call on Terra at low effort (`telling.polish` v5, stage `story-polish`, unit `story/<id>/<n>/<branch>/polish`; 40 KB in, 3,000 out) rewrites only the flagged paragraphs, given the voice sheet, the brief, and each one's neighbours and hits. `acceptRewrite` takes a rewrite only if it was flagged, has no stock phrase, is within 30% of the original's length and keeps every quoted passage of more than three words word for word; otherwise the original stays. A failed or refused call keeps the originals, so polish never fails a chapter. Paragraphs already stored, including a resumed attempt's, are never checked or changed. The prose bench still uses the whole-chapter `polishPrompt`. Paragraphs are curled and dashed (`typeset.ts`) and stored as each one completes, so the page shows a chapter as it is written.

**Leases.** Every chapter row (`story_chapter`) can be held by one writer at a time. A writer claims it by setting `lease_until` 90 seconds ahead; that exact timestamp is its token, and every later write is fenced on it. A heartbeat renews it every 20 seconds. A writer that stalled and lost its lease can never overwrite the one that took over. An attempt is cut off after 4 minutes; there are two attempts, and the second continues from the paragraphs already stored, because a reader may have seen them. After that the row keeps the error, and the page offers a bounded retry (`retryFailed`): refused once a story has logged six failed chapter calls in 24 hours, or once the day's budget is spent.

**Writing ahead** (`keepWriting` and `prepare` in `src/story/play.ts`). The choices after a chapter are worded from its text, so they are offered once it is written (`prepare` offers nothing before then). When they are offered, the chapter behind **every** offered choice is briefed and titled and all of them are written in parallel. So the next chapter is often ready by the time the reader has read and chosen (the reading page shows the choices only once the chapter behind each is planned), and the unchosen ones are kept only for the cost audit. Every step works out from the log what is missing, so a crash only delays a chapter.

**Choice wording** (`wordChoices` in `src/story/telling/choices.ts`). Code lists the legal actions, in the plan's wording with the names of any cast member or place the chapters read so far never name replaced by how the plan describes them (`withoutUnmet`), except the place the choice itself leads to (the action's `place`), which a choice may name ("Go to Baker Street", not "Go out into the street"), unless the place leans on someone the reader has not met; Luna at low reasoning (`story.choices` v7) is given the chapter just read, picks up to four and words each one from it as a moment of the story: a label (a deed with the protagonist's name, a course as an imperative), the line the story will remember it by (`told`) and the next chapter's title. No risk, cost or consequence is worded. The whole offer is then checked as `choice.offer` would check it, for any word that names a cast member or place the reader has not met (`unmetNames`), and for a label that states a risk or cost (`warns`), and, for an action that names someone, that the label says so plainly (`namesPlainly`: a naming word or "tells X that Y did it", with the person); a softened label is replaced by code's own ("<name> names <person> as the one behind it"). If the model's offer fails a check, or the budget is spent, code picks its own set (`fallbackPick`: the largest offer, up to four, that `checkOffer` accepts). That set's labels are the plan's own, with unmet names taken out the same way; a deed is remembered as its label, a course as "<name> chose to <label>", and the chapter title is a generic "Chapter Two", not a plan's wording. The first chapter's title comes from a separate Luna call (`story.title` v1).

**The reader's view** (`storyView` in `src/story/view.ts`) holds only what the protagonist could know: chapters reached, whole paragraphs only, the choices as story moments, and the ending once written. No plan, no secrets, no unchosen branch. The reading page is `/t/[slug]/read` (`app/t/[slug]/read/`); the live title is "A Case of Your Own" (`lib/catalogue.ts`), begun from `/commission/titles`. It always writes in the third person.

`npm run play` (`scripts/play.ts`) drives the same writing and choosing code (`prepare`, `keepWriting`, `makeChoice`) in a terminal, with two differences from the page: it starts a story with `startStory` on a plan given to it (or a fixture), not from the pool, and it waits for all writing ahead to finish before it makes each choice. It also runs outside the service's spend limits below.

### Spend safety

`src/story/service.ts` holds the reading page's story work to limits. The terminal scripts (`plan-story`, `plan-pool`, `play`) call the engine directly and are bounded only by the per-call ceilings. Who pays decides which limits apply; "Providers, models, keys and the budget" below sets out the payers, the monthly budget and the per-reader limits. This section covers what applies to every call.

- **Every story call has ceilings.** An input ceiling refuses a request whose size, counted generously in UTF-8 bytes, is above it, without calling the model (`tokenBound` in `src/llm/call.ts`); an output cap is sent in the form the provider's transport takes (`capped`: `max_completion_tokens` on OpenAI chat completions, the native cap elsewhere). Plans: 60 KB in, 24,000 tokens out. Chapters: 80 KB in, 10,000 out. Choices and titles: 20 KB in, 4,000 and 2,000 out. Spoiler check: 60 KB in, 8,000 out. World-builder calls have no such ceilings. A chapter's polish call (`telling.polish`, stage `story-polish`) has its own ceiling, 40 KB in and 3,000 tokens out, counted in the chapter's reservation.
- **Site-paid work reserves its budget before it starts**, at the most the work could cost at those caps. The reservation is a row in `spend_reservation`, written under a Postgres advisory lock, so every Worker and queue consumer sees the others' reservations. Work is admitted only if what the site has spent, plus every live reservation, plus this one, fits the monthly budget (and the daily limit, when one is set). The reservation is released when the work ends; its real cost is then in `model_call`. A reservation counts for 30 minutes only (`RESERVATION_MINUTES`, `src/llm/spend.ts`); a release that fails is swallowed and the row is left to expire, so finished work never turns into a failure.
- **Work on a reader's own key reserves nothing from the site.** It is held only to that reader's own monthly cap, if they set one.
- **A call that was sent but never priced** (a timeout, a failed connection) counts as $0.20 against the site's day and month, the most a capped call can cost, since it may still have been billed. A usage report without token counts prices as unknown, not zero.
- **Other limits:** 12 stories begun an hour (`STORY_BEGINS_PER_HOUR`) and 4 stories being written at once (`STORY_WRITING_AT_ONCE`), which hold for every payer. Over a limit, nothing new starts; what is written stays readable.
- **Writing ahead keeps its reservation** until every branch has settled (`3c0cb25`).

## How the director works, and what decides what happens next

On `main` the director is small and entirely code. It does not choose what happens: **the plan** already holds every possible event, and **the rules in `state.ts`** decide which of them happen. The director only turns "where the story is now" into a brief.

```mermaid
flowchart TD
  A[Reader's choice] --> B{Offered? Chapter written?}
  B -- no --> X[Refused]
  B -- yes --> C[takeAction: add clues and flags]
  C --> D{after chapter 2?}
  D -- no --> F[legalActions for the next offer]
  D -- yes --> R{reckoning: shades}
  R -- none --> E1[hopeful]
  R -- one or two --> E2[bittersweet]
  R -- three or more --> E3[dark]
  E1 & E2 & E3 & F --> G[briefFor: the next chapter's brief]
```

What decides what happens next, in order:

1. **The plan**, made once: which actions exist after each chapter, what each requires and does, and what each ending must contain.
2. **The reader's choice** among the offered actions.
3. **The rules in code**: requirements (clues and flags), and the reckoning: whom the protagonist names, proof against `proofNeeded`, and the costs paid.
4. **The offer rules** (`checkOffer`): Luna chooses which legal actions to show and words them, but code refuses any offer whose choices come to the same thing, dead-end, narrow the endings to one, drop the mix of deeds and courses, or give the answer away.
5. **The director's brief** for the chapter, which the writer must follow.

The director in the plan (story-creator.md, "The director at run time") does much more: clocks, cascades, beats picked from a pool by pacing, cooldowns, canon handling, re-planning at each gate. None of that is built yet; see the next section for where each would go.

## Agents, world tools and packs

Built in phase 1 of the book-engine plan (`plan/book-engine`), tested with mock models, and not yet called by a live story. Code owns the truth: an agent proposes, the caller checks what comes back.

- **A run** (`runAgent`, `src/agents/run.ts`) is a multi-step loop on the AI SDK's `ToolLoopAgent`: the model, its tool calls and their results, the next step, until the agent calls `submit` (a tool made with `submitTool`, whose input the caller's checker accepts or answers with problems the agent can fix) or a step cap is reached. The model is chosen by role and effort, as everywhere. At most eight tools are offered at a step (`MAX_VISIBLE_TOOLS`), a step may take 180 seconds (`STEP_TIMEOUT_MS`), and a run ends with one outcome: `submitted`, `capped`, `out_of_budget`, `timed_out`, `failed` or `aborted`, each with a fallback the caller defines. There is no chat history across runs: a run starts from the prompt it is given and returns a result.
- **Metering.** Every step is admitted against the budget, recorded in `model_call` (stage `agent-<name>`, counted as story spend by `STORY_AGENT_STAGES` in `src/llm/spend.ts`) and charged, through the same code as `callStructured` (`src/llm/meter.ts`, `src/llm/steps.ts`). A run may have a cap of its own (`maxCostUsd`, a `RunBudget` inside the build's), which its sub-agents' calls count against. A run that resumes answers a step from a stored call with the same request instead of sending it (`reuse`, with a `unit` and a `resumeKey`; the request-hash index is `0021_model_call_request_index.sql`), so a crashed run continues from its first unfinished step.
- **Context.** A tool result the agent has used is cut down to a summary that keeps its source ids (`src/agents/trim.ts`), so step 20 does not carry the raw results of the 19 before it.
- **World tools** (`worldTools`, `src/agents/tools/world.ts`): `world_search` (a plain word match over cast, facts, events, knowledge and, where the view holds book text, paragraphs; not a meaning search), `world_entity`, `world_facts`, `world_standing`, `world_timeline`, `world_knowledge`, `world_material` (tensions, entry seats, rules and confirmed fixed facts) and `world_passages`. All are read-only, take strict inputs, answer the same for the same view, answer a problem the model can fix as a result and throw only for a real failure. The view (world, seq, `asOf`, `knower`) comes from the run's `toolsContext`, never from the model's arguments, and records the view hides (anything later than `asOf`, what a `knower` could not know) are cut. Output is capped in characters and every string from the book or the world goes through `asData`.
- **Sub-agents** (`asTool`, `src/agents/subagent.ts`): the parent reads only a summary, as data, cut to a length and wrapped by `handOff` (`src/agents/data.ts`), which withholds text that `scanText` flags as aimed at a model.
- **Skills** (`src/agents/skills.ts`): the run's instructions list each skill's name and one line; the `loadSkill` tool returns its whole text once per run (at most 12,000 characters), and an Anthropic cache breakpoint follows the latest one loaded. The skill versions a run loaded are kept in the settings of its `model_call` rows.
- **Packs** (`packs/<kind>/<id>@<version>/`, `src/packs`): a folder holds `pack.json`, the rules code enforces, and `SKILL.md`, the craft behind them as guidance. `npm run packs` checks every pack against its schema (`src/packs/schema.ts`) and writes `src/packs/generated.ts`, since Workers have no filesystem (`npm run packs -- --check` fails when it is stale). There are two: `genre/mystery@1` (roles, shape, lengths, offers, spoilers, pacing) and `author/world-voice@1`. First-party packs are trusted instructions; nothing reads a pack in a live story yet.

Tests: `tests/agents-run.test.ts` (stop conditions, the caps, resume, trimming, a view the model's arguments cannot widen, sub-agents, skills), `tests/world-tools.test.ts`, `tests/world-snapshot.test.ts`, `tests/world-names.test.ts` and `tests/packs.test.ts`. What reviews a new prompt or agent before it merges is in `plan/book-engine/j-safety-quality-evaluation.md` (J9).


## Providers, models, keys and the budget

The site runs on its own keys. A reader can instead save a key of their own on `/settings` (bring your own key, BYOK), choose the models, and pay the provider directly. With no setting made, nothing changes: the same models, the same requests, the same limits. The design is in `plan/byok.md`; the deploy side (variables, the master key, the monthly counter) is in `docs/DEPLOY.md`.

### Roles and the site default

A call site asks for a **role**, not a model. There are three:

- **strong**: the story planner and the world builder's strong stages.
- **prose**: the chapter writer.
- **small**: spoiler checks, choice wording, titles, story memory, grading, and the builder's small stages.

`roleChoice(role, effort)` in `src/llm/providers.ts` returns the model. With no reader key in scope it returns the **site default**: gpt-6.1-terra for strong and prose, gpt-6-luna for small, through `@ai-sdk/openai-compatible` and the site's `OPENAI_API_KEY`. That is what the story calls used before. The world builder keeps its own tier lookup, `modelsFor(tier)`, read from `LLM_PRIMARY_*` (and `LLM_FALLBACK_*`) in the environment. With a reader key in scope, both ask the reader's saved model for the role, and the builder has no fallback provider. Reasoning effort stays per call site, as calibrated; a reader chooses models, not effort.

### Providers

The list is fixed in `src/llm/catalog.ts`. A base URL is a constant and never comes from input.

| Provider | Text goes through | Base URL |
|---|---|---|
| `openai` | `@ai-sdk/openai-compatible`, chat completions, as the site does | `https://api.openai.com/v1` |
| `anthropic` | `@ai-sdk/anthropic`, with `effort` and adaptive thinking | `https://api.anthropic.com/v1` |
| `opencode`, GPT models | `@ai-sdk/openai`, Responses API | `https://opencode.ai/inference/openai/v1` |
| `opencode`, Claude models | `@ai-sdk/anthropic`, key sent as a Bearer token | `https://opencode.ai/inference/anthropic/v1` |

`opencode` means the OpenCode Console, pay-as-you-go. OpenCode Go is not supported: it is a subscription for OpenCode's own coding agent, and its terms limit it to coding-agent traffic, so an app's calls do not belong on it. The settings page tells readers to use a Console key. Each call's output cap and reasoning setting are sent the way its transport takes them (`capped` and `providerOptionsFor` in `src/llm/call.ts`).

### Models and presets

A model is offered only if it is **pinned** in the catalog for that provider and has a price in `src/llm/prices.ts`. A stored setting naming anything else is refused when the call is built (`scopedChoice`), so no call can be sent that cannot be costed. Each provider has three presets, each a model per role, and an advanced choice of a model per role from the provider's pinned list.

| Provider | Preset | strong | prose | small |
|---|---|---|---|---|
| openai | best | gpt-6.2-astra | gpt-6.2-sol | gpt-6-luna |
| openai | balanced (the site default) | gpt-6.1-terra | gpt-6.1-terra | gpt-6-luna |
| openai | thrifty | gpt-6.1-terra | gpt-6-luna | gpt-6-luna |
| anthropic | best | claude-opus-5-5 | claude-opus-5-5 | claude-haiku-5-5 |
| anthropic | balanced | claude-sonnet-5-5 | claude-sonnet-5-5 | claude-haiku-5-5 |
| anthropic | thrifty | claude-haiku-5-5 | claude-haiku-5-5 | claude-haiku-5-5 |
| opencode | best | gpt-6.2-astra | claude-opus-5-5 | gpt-6-luna |
| opencode | balanced | gpt-6.2-sol | gpt-6.2-sol | gpt-6-luna |
| opencode | thrifty | gpt-6-luna | gpt-6-luna | gpt-6-luna |

Pinned lists: openai has astra, sol, terra and luna; anthropic has claude-fable-5-2, opus-5-5, sonnet-5-5 and haiku-5-5; opencode has the GPT ones except terra (OpenCode does not serve it) and the four Claude ones. OpenCode sells these at the providers' own prices, so one price table serves both.

**The live model list only hides models.** On `/settings` the server asks the provider which models the key can use (`src/llm/models-live.ts`: OpenAI `GET /v1/models`, Anthropic `GET /v1/models?limit=100`, OpenCode's public list) and hides pinned models the account cannot use or that the list marks retired. It never adds one. If the list cannot be had within 5 seconds, every pinned model is shown. The answer is cached for 10 minutes under a hash of the key, never the key.

### Keys

- **Storage.** Table `reader_key`, one row per reader id. The key is encrypted with AES-256-GCM through Web Crypto (it runs in Node and in Workers), a random 12-byte IV per write, and the master key from `KEY_ENCRYPTION_KEY` (32 bytes, base64; a Worker secret in the cloud). The additional authenticated data is the reader id and the provider, so a ciphertext moved to another row or provider does not open. `key_kid`, the first 16 hex characters of the master key's SHA-256, records which master key sealed it. A changed master key is therefore noticed and shown as "enter the key again", never a crash. Without `KEY_ENCRYPTION_KEY` the settings page says keys cannot be saved here, and nothing else changes.
- **Shown masked.** `key_hint` is made once, when the key is saved: its known prefix (`sk-`, `sk-ant-`, `oc_sk_`), then `…`, then the last four characters. Keys under 12 characters are refused.
- **Never sent back.** The settings page and its actions read the provider, hint, preset, models, cap and timestamps; nothing that feeds a page selects the ciphertext. The input is `type=password` and is not filled in again after a failed save.
- **Never logged or recorded.** Provider errors pass through `redactSecrets` (`src/llm/redact.ts`) before they are stored or thrown: the exact key, and anything shaped like `sk-…`, `oc_sk_…` or a Bearer token, becomes `[redacted key]`. `model_call` has no header or key column, and telemetry records no inputs.
- **Decrypted only in the key scope.** `payerFor` (`src/keys/run.ts`) opens the key and runs the work inside `withKeyScope`, an `AsyncLocalStorage` scope (`src/llm/scope.ts`). The key lives in that object until a provider constructor takes it; call sites need no new parameters. Queue messages carry ids only, never a key: the consumer reads the owner from the story, job or request row and opens the key itself.
- **Deleting a key.** Deleting removes the row. A story that named it falls back to the site's keys, and so to the site's budget and the reader's daily share. A build that named it **pauses** instead; it never falls back to the site's keys, because a build is far larger than a chapter. A build started for a reader with no key (paid by the site) that pauses because the site's keys are not open to that account is the one change allowed in the other direction: "Carry on" or "Try again" by the reader it was started for, who now has a readable key, sets `key_owner` to them. Only from null; an owner is never changed, and a job never goes back to the site. A key that cannot be opened (a changed master key, a damaged row) is treated the same way.

### Identity

Keys and the `key_owner` and `reader_id` columns are keyed to the reader id of `currentReader()` (`src/identity/reader.ts`, the login seam). A signed-in reader's id is the same in every browser, so their key follows them. An anonymous reader's id is a cookie, so their key stays with that browser. On sign-in, the login merge calls `moveReaderKeys(trx, from, to)` in its transaction: the anonymous key becomes the account's (re-sealed for the new id), unless the account already has one, in which case the account's wins and the anonymous key is deleted. Every `key_owner` and `reader_id` on stories, pool titles, build jobs and `model_call` rows moves with it. `KEY_ENCRYPTION_KEY` is made once by `scripts/cloud/env.sh` into `~/.config/ifstori/deploy.env` and sent with the other secrets by `npm run cloud:secrets` (see `docs/DEPLOY.md`).

### Who pays and who caused

Two columns say two different things, on `model_call` and on `story`, `story_plan_pool` and `build_job`:

- **`key_owner`**: whose own key paid. Null means the site's key. The site's budget counts exactly the rows where it is null.
- **`reader_id`**: the reader whose action caused the call, whoever's key paid. The per-reader daily share counts the rows where it matches and `key_owner` is null. Null for work with no reader (shelf refills, the first chapters of shelf titles), and for builds started by scripts or before readers were recorded on them; a build started from the web makes a reader first).

A story's `key_owner` is set when a reader with a saved key begins it, and again by `choose`: choosing with a key sets `key_owner` to the choosing reader inside the same transaction as the choice, so the chapters that follow, written ahead included, are paid by the reader who chose them. An ask for a title is paid by the asking reader's key when they have one.

### Covers and embeddings

- **Covers** go through `generateImage` with `@ai-sdk/openai` (gpt-image-2.5-flare, medium quality, 1536 by 1024: 3:2 landscape, the shape of the looks' art direction and of a reading-page plate; a cover's picture panel crops its sides, so the prompt keeps the place in the middle two thirds. One prompt builder, `lib/plate-prompt.ts`, makes both the real prompt and the look editor's preview, which reads the same real places, sheets and period (`src/plates/context.ts`) and says so when a world has none and it shows samples; the look's art direction, the place and the period sit in escaped data blocks, and the rating, no-face, period and shape rules stand outside them), priced from the usage the Images API reports. A reader with an OpenAI key draws the covers of the titles they ask for on that key. Anthropic has no image models, and OpenCode's list has none pinned, so those readers' asked covers, and everything not asked, are drawn on the site's key.
- **Embeddings** are fixed: `text-embedding-3-small`, stored in `vector(1536)`. Any other embedding model, even at 1536 dimensions, would need every stored vector re-embedded. A reader with an OpenAI key embeds on it (same model, same endpoint, recorded with their `key_owner`); everyone else embeds on the site's key. Embedding requests are admitted like other paid work: their ceiling (`EMBED_MAX_USD` a request) is part of the reservation of the work that makes them, and on a reader's key they count toward that reader's cap.

### Budgets

All of these apply to the site's keys unless they say otherwise.

| Limit | What it counts | Applies to |
|---|---|---|
| `STORY_MONTHLY_USD` (production: 10) | Site-key spend in the current **UTC calendar month**: `model_call` rows with `key_owner` null and `site` equal to `SPEND_SITE` | Story work, asks, covers, and builds |
| `STORY_DAILY_USD` | Site-key story spend in the last 24 hours | Story work, only when `STORY_MONTHLY_USD` is unset (default 5) or `STORY_DAILY_USD` is set explicitly |
| `SITE_USER_DAILY_USD` (off unless set; production sets 0.50) | What the site's keys spent in the last 24 hours on work one reader caused (`reader_id`, `key_owner` null) | Story work, asks, and the covers they ask for. The owner is exempt, and so are builds |
| Reader's own monthly cap (optional) | That reader's own-key spend in the UTC month, estimated from our prices | Every call on their key, checked per call |
| Build job cap (`build_job.cap_usd`) | Spend on the world being built | Every build, whoever pays |
| `PLATE_CAP_USD` ($2) | Site-paid cover spend (`model_call` stage `plate`) | Site-paid covers only |

How they work:

- **The month counts only this site's own spend.** `SPEND_SITE` is set on the deployed Worker (`cloudflare`) and each call writes it to `model_call.site`. Rows copied from the local database have `site` null, so they never count and nothing is deleted. Locally `SPEND_SITE` is unset and the month is not filtered by it.
- **Reservations are in the database.** `spend_reservation` and its advisory lock (see "Spend safety") are shared by every Worker and queue consumer, so concurrent work cannot all pass the check. This replaces the earlier per-instance reservation and its known limit.
- **The daily share counts spend, not reservations.** A reader who has spent their share is refused new story work and asks until old spend ages out of the 24 hours; a chapter whose reservation alone is above the share still runs for a reader who has spent nothing.
- **A reader's cap is enforced per call**, through the same budget object builds use (`BuildBudget`). When a call would pass it, their work stops quietly and what is written stays readable. Their spend is an estimate: a call with no cost recorded counts as nothing.
- **Builds** keep their per-job cap. A site-paid build is also held to what is left of the month; if the month is what stops it, the job pauses with "The site's monthly budget is spent." A build on a reader's own key has only the job cap. Building on the site's keys is for the owner's account and an allowlist (`canBuildOnSiteKeys`); anyone else builds on their own key.
- **Covers** are held to `PLATE_CAP_USD` and the month only when the site pays. A cover on a reader's OpenAI key is held only to their own cap. `PLATE_CAP_USD` counts `model_call` rows with stage `plate` and `key_owner` null; when `SPEND_SITE` is set (read per call) only rows with `site = SPEND_SITE` count, so rows copied from local (`site` null) or made by another deployment do not, and when unset there is no site filter. Unlike the month, it is not windowed: it counts all such rows to date.
- Per-story and per-book guards (retries per day, begins per hour, writers at once, build caps) are unchanged.

#### Known limits

- Covers, site-paid builds and site embeddings admit under their own checks, not the shared story reservation: the month can be passed by about one cover ($0.06), one build call reservation or one embedding ($0.008) per concurrent path.
- A story's reservation stays held while its calls are recorded: it may refuse new work early, never overspends; a billed call whose `model_call` insert fails is not counted.
- A reader without a key choosing on someone else's story link is counted against the story's reader (`story.reader_id`) for the per-reader daily share; site embeddings under Anthropic/OpenCode work skip the per-reader share.
- A writer already running when a choice commits can bill the next chapter to the previous payer.
- A reader's own monthly cap: two concurrent jobs on the same key can both admit (over by up to one call reservation); "Test this key" is not under the cap.
- Builds paused for a removed key or the site's month resume only through Carry on (raising the cap); at the $1,000 maximum there is no resume path.

## Accounts

Readers sign in with email and password, or Google, through Better Auth (`src/auth/server.ts`, mounted at `/api/auth/*`) over this database's `auth_*` tables (`0012_auth.sql`). Sessions last 30 days, refreshed daily, with no cookie cache, so a revoked session stops working at once. `currentReader()` (`src/identity/reader.ts`) returns the signed-in user, else an anonymous reader named by the `eoo_reader` cookie.

| Variable | Meaning |
|---|---|
| `BETTER_AUTH_SECRET` | Required in production, at least 32 characters (`openssl rand -base64 32`); the app refuses to start accounts without it. Dev and tests use a fixed string. |
| `BETTER_AUTH_URL` | The site's public URL. Cookies are `Secure` when it is https; it is also the one trusted origin. `BETTER_AUTH_TRUSTED_ORIGINS` adds more, comma separated. |
| `SIGNUP` | `off` closes web sign-up; accounts are then made with `npm run auth:user`. Read per request (`src/auth/site.ts`). |
| `SITE_SIGNIN_REQUIRED` | `on` makes every page except sign-in and the auth API need a signed-in user. Off by default. |
| `SITE_USER_DAILY_USD` | Daily site-key spend cap per reader (anonymous or signed in) on story work and asks, off unless set (production sets 0.50), for everyone except the superadmin; see "Budgets" above. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in appears only when both are set. Redirect URI: `$BETTER_AUTH_URL/api/auth/callback/google`. |
| `BETTER_AUTH_IP_HEADER` | The one header the proxy sets with the client's address (`cf-connecting-ip` behind Cloudflare). Limits (5 sign-ins a minute, 3 sign-ups in ten minutes) are kept per address; if no address is found, every visitor shares one limit. |

On Workers the secrets (`BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_SECRET`, `DATABASE_URL`) are Worker secrets, not vars. Everyone signs up through the form; no address is special. Rights are two columns on the user row, `role` and `site_keys`, read from the row on every request (`src/auth/roles.ts`, `readerFlags` in `src/identity/reader.ts`). Three roles: **reader** (everyone who signs up, the default; the author side does not exist for them: every author page and action refuses, in `src/auth/access.ts`, not just in the links), **author** (may bring in a book and build a world; made only by the superadmin's invitation or promotion) and **superadmin** (the owner alone: every author right, every world, take-downs, `/bench`, `/looks`, `/admin`). `site_keys` lets an *author* build on the site's keys (the superadmin always may; on a reader it means nothing, and it is cleared when an author is made a reader again). Only the script makes a superadmin: `npm run auth:grant -- <email> superadmin|revoke-superadmin|author|revoke-author|site-keys|revoke-site-keys` (`superadmin` also takes every world, book and story that has no owner). **Invitations** (`src/auth/invites.ts`, `author_invite`, `/admin`, `/invite/<token>`): the superadmin enters an address and gets a one-use link good for 7 days, which they send themselves; only a signed-in account with that address can accept it (a new person signs up through the link, a reader signs in), and it makes them an author. The database keeps only the token's SHA-256, so the link is shown once; a newer invitation for the same address replaces the older, and a pending one can be withdrawn. `/admin` also promotes an existing reader, makes an author a reader again (their worlds stay theirs, closed to editing; a build of theirs still running pauses) and switches an author's site keys. Who pays for author-side work: the superadmin always on the site's keys; an author on their own key if they have one, else the site's when the superadmin has allowed it (`whoBuilds`, `src/keys/reader.ts`); marking a world ready sets the site-paid first story plans going only for those who may use the site's keys. Other scripts: `AUTH_PASSWORD=... npm run auth:user -- --email a@b.com --name "A B" [--author | --superadmin] [--site-keys]` and `npm run auth:password -- --email a@b.com` (the reset for a forgotten password; it also ends that account's sessions); without `AUTH_PASSWORD` they ask at a hidden prompt. Passwords are salted scrypt hashes, never stored reversibly. Email verification and reset by email are the next step (`docs/AUTH.md`).

## Which models are used where

All calls go through `src/llm/call.ts` (`callStructured`, strict schema, checked for truncation and empty output) or `src/story/telling/stream.ts` (`streamProse`, for prose). Every call, failed ones included, is a row in `model_call` with its prompt ID and version, model, reasoning effort, tokens, cost and latency. Prices are in `src/llm/prices.ts`.

The table shows the **site default**, what runs when no reader key is in scope. When a reader's key is in scope, each row runs on that reader's model for its role instead (see "Providers, models, keys and the budget"): the story plan is strong, the chapter is prose, and every other story row is small; the world-builder rows follow their tier the same way. The reasoning level and prompt do not change.

| Where | Model | Reasoning | Prompt | Typical cost and time per call |
|---|---|---|---|---|
| Story plan | gpt-6.1-terra | high | `story.plan` v9 | $0.043, about 170 s |
| Plan repair (when needed) | gpt-6.1-terra | high | `story.plan.repair` v9 | $0.031, about 60 s |
| Spoiler check | gpt-6-luna | medium | `story.plan.leaks` v7 | $0.001, about 15 s |
| Chapter prose (streamed) | gpt-6.1-terra | high | `telling.chapter` v11 | $0.028, about 100 s for a whole chapter |
| Choice wording | gpt-6-luna | low | `story.choices` v7 | $0.0003, about 4 s |
| First chapter's title | gpt-6-luna | low | `story.title` v1 | $0.0001, about 3 s |
| World survey | gpt-6-luna | high | `survey.registry` v3 | about $0.08 a book |
| Profile and voice drafting | gpt-6-luna | high | `profile.observe`, `profile.combine` v1 | $0.02 to $0.03 a book |
| Ask for a change | gpt-6-luna | high | `edit.propose` v3 | under $0.001 |
| Relationship extraction | gpt-6-luna | high | `relationships.extract` v1 | about $0.004 a part of the book |
| Relationship judge | gpt-6-luna | low | `relationships.judge` v1 | under $0.001 a batch of twelve |
| Frame: link types and rules | gpt-6-luna | high | `frame.observe`, `frame.combine` v1 | about $0.003 a window; $0.034 to $0.039 a book (per the overnight log) |
| Facts and events | gpt-6-luna | high | `facts.extract` v3 | about $0.006 a part of the book, about 64 s |
| Knowledge | gpt-6-luna | high | `knowledge.extract` v1 | about $0.003 a part, about 28 s |
| Facts judge | gpt-6-luna | low | `facts.judge` v1 | under $0.001 a batch of twelve |
| Story order | gpt-6-luna | high | `order.place` v1 | about $0.01 a world, about 2 minutes |
| Sheets | gpt-6-luna | high | `derive.sheet` v1 | about $0.002 an entity, about 22 s |
| Entry seats, tensions, dependencies, invariants | gpt-6-luna | high | `derive.material` v1 | about $0.005 a world |
| Kit drafting (three whole kits) | gpt-6-luna | high | `looks.draft` v3, `looks.repair` v3 | not measured yet; about 7k tokens in and 4k out for the three, so a few cents at most; measured by the `look.draft` golden set |

Prompts added since these rows were measured, with no cost figure here: `telling.plan` v5, `telling.polish` v6 (both the whole-chapter polish and the paragraph rewrite use this id), `story.cover` v1, `story.plan.spine`, `story.plan.part` and `story.plan.part.repair` v3, `story.plan.leaks.long` v1, `story.memory.record` v4, `story.memory.check` v5, `story.memory.check.narrow` v2, `story.memory.repair` v4, `story.grade.strict` and `.lenient` v2, `story.review` v1, `facts.stays` v3, `knowledge.extract` v1, `facts.judge` v1, `order.place` v1, `derive.sheet` and `derive.material` v1, and the place pictures (`plate` v4). Every prompt that ships was reviewed on 10 December 2026: see `eval/prompt-audit/2026-12-10.md`.

The costs for the world-builder rows (frame onward) are averages over the calls recorded in `model_call` on the shared database, read on 9 December 2026. The story rows are from the first version of this document, measured at `3c0cb25` for the chapter, and before the story fixes for the plan, which now also sends the twelve latest plans.

How models are chosen:

- **The story calls ask for a role** (`roleChoice` in `src/llm/providers.ts`), and the site default for each role was chosen on evidence, with no fallback provider. Terra at high reasoning writes chapters because of the prose bench (`eval/prose-bench/verdict-2026-12-09.md`). Its first run compared five writers over 50 chapters with blind Sol 6.2 judges, and Terra at medium reasoning came first. A second blind run put Terra high against Terra medium: high broke the brief 0 times in 10 chapters against medium's 3, for about 50 s to the first words instead of 17 s. You chose high, with writing ahead to hide the wait. Terra writes plans at high reasoning because plans need deliberate thought and are made ahead anyway.
- **The world builder uses tiers.** `modelsFor(tier)` reads the primary provider from the environment: by default OpenAI with gpt-6-luna for both tiers, at high reasoning for `strong` and low for `small`. If `ANTHROPIC_API_KEY` is set, Anthropic's claude-haiku-5-5 is the fallback after two failed attempts.
- **Embeddings** are fixed at text-embedding-3-small (`vector(1536)`), on the reader's OpenAI key when they have one, else the site's (see "Providers, models, keys and the budget" and the memory section below).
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
| Choosing only among legal moves (LLM-ARK) | `legalActions`, `checkOffer`, `offerProblem` |
| Scripted random playthroughs as tests (ChoiceScript's Randomtest) | `allRoutes` plays every route, not a sample |
| The model renders text from engine state; hand-written playbooks (Hidden Door) | `src/story/playbooks/mystery.ts`, `src/story/telling/prompt.ts` |
| Strict schemas, reasoning first, truncation checks, small schemas | `callStructured` for every structured call (strict schema, truncation and empty-output checks); the planner, choice and title schemas put a `reasoning` field first; the spoiler check reasons per brief, and some builder schemas (survey, profile, looks) have none |
| One batch of changes per call; tool loops only where a decision needs them | Structured calls return one object and prose is one streamed call. The exception is the agent (`src/agents/run.ts`), for work that has to look things up: a multi-step loop with read-only tools and a checked `submit`, bounded in steps, time and dollars. No agent is live in a story yet (see [Agents, world tools and packs](#agents-world-tools-and-packs)) |
| Think early, write fast | Planning at high reasoning, done ahead in the pool; prose is streamed. (The prose call also runs at high reasoning, chosen on quality; writing ahead hides the wait) |
| Stable prompt prefix | Prompt order in `src/story/telling/prompt.ts` and `PromptModule.system` |
| Engine facts as the only ground truth (PUBG Ally) | Partly: the story's state reaches the writer only through the brief. The writer also gets the last two chapters and the recalled facts, and the record wins over the story so far and over a brief's details where something has moved or changed hands (`telling.chapter` v11) |
| The builder as a security boundary; five check points | Partly. `scanText` (through `checkText` in the reducer) on names, aliases, descriptions, profile, voice and device text, and now also on the text of moments, facts, events, knowledge, rules, sheets, seats, tensions and invariants, and on a look's name, plate direction and source (not on its other fields, and not on a `version.publish` label); `asData` on every untrusted string in every shipped prompt: the story prompts use `src/story/untrusted.ts` (every angle bracket), the survey, profile, looks and edit prompts use `src/builder/as-data.ts`, and the facts, frame, relationships, derive and story-order prompts each carry a copy that neutralises only their own tags (`tests/prompt-data.test.ts` covers the shared one; the audit of 10 December lists this as a finding); an agent's tool results and sub-agent summaries are wrapped the same way, and `handOff` (`src/agents/data.ts`) withholds a hand-off that `scanText` flags; spoiler checks on briefs; the offer check on state changes. The reader's own words reach no prompt on the live page (see above). Output checks before a reader sees text are not built |
| Stored chapters survive an outage (Suck Up!) | Paragraphs are stored as written; `storyView` reads only the database |
| A second provider as fallback (Suck Up!) | Partly: the world builder's calls fall back to Anthropic's claude-haiku-5-5 after two failed attempts (`modelsFor`); a story call paid by the site's keys gets the tier's fallback provider when one is set (`callStructured`, `streamProse`), and a call on a reader's key or a named model has none |
| Storylets anchored to turns for pacing (Suzerain) | Partly: every action is anchored to the chapter it follows (`Action.after`) |
| Flags and callbacks inside shared scenes (Telltale) | Flags set and required by actions (`effects.flags`, `requires.flags`); a callback to each earlier choice as a `should` item in `briefFor` |
| Facts as links between entities, closed lists of valid entities (lore triples, graph-constrained decoding) | In the world builder: a fact is a link between two known entities over a closed list of link types (`FactSnapshot`, `CORE_LINKS` and `vocab.declare` in `src/world/operations.ts`); extraction names the cast by short references, and the reducer refuses an undeclared link or entities that do not fit it (`fact()` in `src/world/reducer.ts`). In the story engine, partly: every key a plan uses must name a cast member, clue or action that exists (`checkPlan`) |
| Facts with validity ranges (Zep/Graphiti) | In the world: `at` and `until` on each fact, an old truth ended not overwritten, two values of a one-value link never overlapping (`mergeFacts`, `settleRivals`, `oneValueOverlaps`). In the story: `fact.record` and `fact.retire` in the story log (`src/story/memory`) |
| Evidence checking in four layers (new in this plan) | `src/builder/facts/run.ts` and `src/builder/relationships/run.ts`: the quote exists in or beside the cited paragraphs, the entities are named in the part, the types fit, and a separate judge call reads the passage against the claim |
| Claims kept apart from facts (plan/world-creator.md) | `says` on a fact; confirmation rules in `mergeFacts` (`src/builder/facts/run.ts`) |
| Tensions and entry seats as the bridge between a world and its stories (new in this plan) | Built on the world side: `tension.set` and `seat.set` (`src/world/operations.ts`), derived by `src/builder/derive/run.ts`. On the story side, casting reads the tensions (`loadCastingMaterial`); the planner reads no entry seat, and agents read tensions and seats through the `world_material` tool |
| Authored text compiled offline into story material (Adaptive Narrative Strategy) | Partly: W3's derive step compiles sheets, seats, tensions and dependencies once per world (`src/builder/derive/run.ts`). Native situations are not built, casting reads the sheets and tensions, and the planner reads neither seats nor dependencies |
| Character sheets with evidence | Built on the world side (`sheet.set`, each line with up to three cited paragraphs). Casting reads them to score people for roles; the planner still writes each `CastMember.sheet` itself, and `plan.book` keeps the book's own public notes beside it |
| Invariants an author sets | Stored (`world.invariant.set`, with a `confirmed` flag); proposed by derive; confirming one needs a cited passage, and three are confirmed on the real worlds (the other five proposals were removed). Nothing checks a plan against them; agents read the confirmed ones as fixed facts (`world_material`) |
| Priority tiers so the main story always lands (Hades) | Partly: each act's beats land on every route that reaches that act normally (an early ending skips them) |

### Not used yet, and where each would go

| Mechanism (source) | Plan step | Where it would go in the code |
|---|---|---|
| Memory scored by recency, importance, relevance (Generative Agents); facts with validity ranges (Zep) | S2 | Built: `src/story/memory/*`; `fact.record`, `fact.retire` and `finding.record` in the story log; the writer gets the last two chapters and the recalled facts (see [S2: story memory](#s2-story-memory)) |
| Contradiction checker, reader bots, layered grading, review loop | S2 | Built: three checks per chapter (`story.memory.check` v5 twice, `story.memory.check.narrow` v2), `src/story/bots.ts`, `src/story/grade.ts`, `src/story/review.ts`. Repair of a flagged chapter runs offline only (`scripts/stress-recheck.ts`), not before a reader sees it |
| Incidental details flowing back as proposals (story-creator.md step 6, "Record") | S2 | Built: a Luna call after each chapter proposes facts and code accepts them (`story.memory.record` v4, `acceptFact`) |
| Multiple playbooks, blending with knots, a share per thread | S3 | Not built. The mystery's roles, shape and rules also exist as data in a pack (`packs/genre/mystery@1/pack.json`), but nothing in `src/story` reads packs yet: `planner.ts` still imports `MYSTERY`. A second genre would be a second pack and a planner that takes it as input |
| Casting by score from traits and relationships (Wildermyth, CK3 traits) | S3 | Built: `src/story/casting.ts` scores the world's characters for each role from their sheets, tensions and standings and passes the planner a shortlist; `castProblems` refuses what the book contradicts, and romantic roles are for adults only |
| Premises: three back covers to choose from | S3 | A Luna or Terra call before the plan; pooled plans could each carry their premise, so the page offers three free plans |
| Spine with gates; coarse outline re-planned at each gate (StoryAssembler, DOC, Re3) | S3 | Built another way: a spine call then one call per part, all before the reader begins, with no re-plan at run time (`src/story/planner-long.ts`) |
| Medium and novel lengths; arcs as small state machines (CK3 story cycles) | S3 | Lengths built (`Action.after` is any chapter but the last, `lastChoice`, parts; see [Medium and novel stories](#medium-and-novel-stories-s3-long)). Arcs as state machines are not |
| Timers that force progress (Drama Llama); pacing by frequency with relax periods (Left 4 Dead) | S3 | A `clocks` field in `StoryState`, advanced in `takeAction`; the director raises pressure near an act's maximum |
| Three clocks at different speeds; daily reflection (Project Sid, inZOI) | S3 | Off-screen characters' plans as story operations, moved once per in-world day by a Luna call that cites events |
| Cooldowns per beat and memory | S3 | A counter in `StoryState`, read by `briefFor` before adding `should` and `may` items |
| Cascade rules and damping (Dwarf Fortress) | S3 | Rules applied in `takeAction` after effects, with a cap per chapter |
| Relationships that move by rule, each change keeping its cause | S3 | Story operations like the world's interactions, read by `briefFor` as `should` items ("a callback to ..."). The world ladder in `STANDINGS` is the vocabulary to reuse |
| Canon on a schedule: stay, advance or bridge (Adaptive Narrative Strategy) | S3 | Partly: a canon setting (keep, depart, after) in `Settings` and the reader's terms, with the canon timeline in the world. No per-chapter schedule |
| Thread ledger | S3 | A list in `StoryState` of opened and closed threads; `checkPlan` and the last act refuse new threads |
| Character probes; the villain test (Ubisoft NEO NPC) | S2 | Test scenes beside `eval/prose-bench/fixtures.ts`, run by `eval/prose-bench/run.ts`, each writing a major character into a probe scene to compare with the book |
| Character limits an author sets (a character never cast as a love interest, one who cannot die) | W3, S3 | Not an operation yet: invariants are free-text sentences. A structured form would be checked by `checkPlan` against each cast member's `worldName` |
| Three memory tiers by authority; retrieval filtered by story state (state-gated GraphRAG); reflections that cite events | S2 | Built (`src/story/memory/recall.ts`): engine state through the brief, the last two chapters, then recalled facts filtered to what is true now and known to the protagonist; a `belief` fact cites the facts behind it. The agents' world tools apply the same idea to the world (`asOf`, `knower`) |
| Bounded scenes with exit conditions (hybrid state-graph pattern) | S3 | Arcs as small state machines in `StoryState`, their exit conditions checked in `takeAction` |
| The best model for pivotal chapters | S3 | `proseModel()` in `src/story/telling/write.ts` returns one model for every chapter; it would take the brief and choose a stronger one for a final or gate chapter |
| Content-rating check of each paragraph before it is revealed | S4 | Between `wholeParagraphs` and the fenced write in `writeChapter`, or in `storyView` before a paragraph is returned |
| Accounts and per-reader cost caps | S4 | Built: see [Accounts](#accounts) and [Providers, models, keys and the budget](#providers-models-keys-and-the-budget) |
| Native situations: scenes a book keeps returning to, tagged by genre (from the world plan) | W3 extra, S3 | Derived once per world and read by the planner through `loadWorldMaterial`; deferred in W3 |
| Reader profile; director temperaments (RimWorld) | Later | A setting read by `briefFor` and by the choice wording |
| Typed actions mapped to legal ones | S6 | Before `makeChoice`: map typed text to the nearest `legalActions` entry, in code first |

Two plan rules are only partly kept today:

- **"A minor, or a character of unknown age, is never cast in a romantic role."** The plan schema records `age`, and the casting shortlist (`src/story/casting.ts`) never offers anyone but an adult for a romantic role; with only the mystery playbook there is no romantic role, and `checkPlan` does not yet check the rule for a plan the model wrote without the shortlist.
- **"Every premise is checked against the world."** The planner is told to keep to canon ("do not kill, marry or reform the world's own characters"), but no code checks the plan against the book's canon as a whole. `castProblems` (`src/story/book.ts`) does refuse a cast member who is dead in the book or who takes a world name while claiming to be invented.

### Where more mechanisms could go first

Ordered by what would most improve the stories you can read today:

1. **Read the rest of the world into the plan.** Casting reads sheets, tensions and standings; the planner reads no facts, events, knowledge, rules or entry seats. Agents can (the world tools), and the first story agent is where that would start.
2. **Check a chapter before the reader sees it.** The memory checks flag slips and repair runs offline only; running repair first needs the writing-ahead window to cover it.
3. **A second genre.** The engine is playbook-shaped and the mystery is now a pack too; a romance pack would test the genre separation the plan rests on, and needs the age rule in code (it is in the casting shortlist).
4. **Agents for the decisions that need looking things up.** The harness and the world tools are built; the showrunner, the continuity and casting agents are not (`plan/book-engine`).
5. **Check paragraphs before the reader sees them.** Generation already runs ahead of reading, which the plan said this check depends on.

## What is not built yet

As of 10 December 2026, `late-night` at `a08986a`. Everything above is built and in the code; the rows below are what the planning documents list and the code does not have.

| Item | State |
|---|---|
| **Story agents** (showrunner, research, continuity, casting, chronicler, art; `plan/book-engine`) | The harness and the read-only world tools are built (see [Agents, world tools and packs](#agents-world-tools-and-packs)); no agent ships in a live story yet |
| **Packs read by the story** | Packs are bundled and tested (`src/packs`), and agents can load them as skills; the planner still imports `MYSTERY`, and no second genre exists |
| **Published world versions** | Built (10 December 2026): the Ready page publishes a version and rolls back to an earlier one; stories, plans, casting, titles' world pages and cover places read the version at their pin, and shelf titles planned against another version leave the shelf (see [Pinned worlds and snapshots](#pinned-worlds-and-snapshots)). Not yet: the reading page's look is read live |
| **A check of finished prose before a reader sees it** (rating, minors in romance, leaked secrets) | Not built; the checks are on briefs and plans, and on a chapter after it is read (the contradiction checks). Repair before reading is offline only |
| **Name lists read by a story** | Mined and stored (`npm run names`); no prompt or check reads them yet |
| **The W3 extras**: fixing citations from the sheet editor; place plates | Not written |
| **Native situations, story seeds, judged standings** (Engine I2, I3, I5) | Built, not run on a real book: the stages, the Material page review and the readers (showrunner, pool planner, next-read, casting) are tested with mock models; the golden sets are registered, not run |
| **Gates, arcs, clocks, cooldowns, a thread ledger** (S3) | Not built. Its inputs (sheets, seats, tensions, invariants, standings) are in the world |
| **W4: other people's books** | Not started |


### S2: story memory

State: landed on `main` (migration `0010_story_memory.sql`). What follows was written while it was a branch, and its prompt versions and run numbers are those of the time: the writer is now `telling.chapter` v11, which also gets the book's cadence and who knows what. Runs 1 to 5 in the table below are for the code before the change to the writer prompt (v8: recalled facts listed in chapter order, and where the record shows something moved or changed hands the latest chapter stands over earlier record lines and the brief's details; `src/story/telling/prompt.ts`, `write.ts`); run 6 is on v8. The stress run's bar is the owner's, and a later run on the S3 branch left 7 contradictions and found 8 of 10 plants (`fd835a6`). The blind labels stay in `eval/stress/runs/`.

**Facts in the story log.** Memory lives in the story's own log, as new story operations in `src/story/state.ts`:

- `fact.record`: a fact the chapter established. It has an ID (`f12`), a kind (`detail`, `event`, `status` or `belief`), a holder and the facts it cites for a belief, whether the protagonist knows it, an importance of 1 to 3, and a quote of up to 400 characters from the chapter.
- `fact.retire`: a fact that stopped being true from a given chapter. The schema allows naming the fact that replaced it; the recorder always leaves that empty. Code checks, before appending, that the retirement quotes words that are really in the chapter; whether they show the change is the model's judgement.
- `finding.record`: a contradiction found by the check, with the quote and an explanation.
- `chapter.open`: used by scripted runs.

Luna at medium reasoning proposes the facts after each chapter (`story.memory.record` v4, `src/story/memory/record.ts`). Code accepts a fact only if: its quote appears in the chapter; its subject is named near the quote (the protagonist is exempt from that check); a check for unsupported numbers, colours and names compares the note with the quote's paragraph and the one before it, allowing the subject, the holder and cast names found in the chapter; it does not flip a negation; and it does not repeat a fixed secret before the last chapter (`acceptFact`). Each memory job for a chapter has 120 seconds; a job that fails or times out is tried again later. A chapter may log at most 36 paid memory calls in all, counted from `model_call` (`MEMORY_CALLS_PER_CHAPTER`; about six is normal). Once another job would not fit under that, the chapter is given up and later chapters are remembered without it. `src/llm/call.ts` gains an optional abort `signal`, so a model call is cut off at the deadline (database work is not).

**Recall with pgvector.** Facts are embedded with OpenAI's `text-embedding-3-small` into `story_fact_embedding` (a `vector(1536)` column, rebuilt from the log at any time). Recall (`src/story/memory/recall.ts`) first keeps only facts that are true now and known to the protagonist, then ranks them 0.5 relevance, 0.3 importance and 0.2 recency (`WEIGHTS`). The writer (`telling.chapter` v7 at run 5; v8 at the tip) gets the last two chapters word for word plus the top 15 recalled facts, each with its quote, instead of every earlier chapter in full.

**The contradiction check.** Two independent Luna checks at medium reasoning (`story.memory.check` v5, `CHECKS = 2` in `src/story/memory/record.ts`) read a chapter against the facts true now and flag clashes; a contradiction counts if either flags it, because one check alone caught 78% of the planted contradictions and two together caught 90% (`eval/stress/runs/2026-12-09-plants-union.json`). Code verifies each finding only as far as code can: it must name a fact that is true now and quote words that are really in the chapter. Whether it is truly a contradiction is the model's judgement. (The fixed-secret check is on recorded facts, not on findings.) In live play a chapter is checked when it becomes the one being read: findings are recorded for grading and review, not repaired. Repair runs only offline, in the stress run and its recheck tool (`repairChapter` in `src/story/memory/repair.ts`, `story.memory.repair` v4): it rewrites the flagged paragraph with its neighbours, a rewrite that changes nothing is refused, and it gets three tries. The owner's decision was that this is acceptable for three-chapter stories only; repairing before the reader sees a chapter must come with S3.

**The narrow second check** (`story.memory.check.narrow` v2, `src/story/memory/narrow.ts`, `NARROW_CHECKS = 1`). A third Luna call at medium reasoning per chapter, beside the two general checks, for exactly two kinds of slip: a change off the page (the chapter treats something as already changed, with no chapter showing or telling the change and the ledger still holding the old state) and words credited to the wrong person. It reads the 80 most relevant facts true now (the general checks read 30), oldest first, each with its quote. Code checks its findings as far as code can: the fact is current, the quote is really in the chapter (`acceptFinding`), and for wrong speaker the person the ledger names is in the cited fact, the person the chapter names is at the quote, and the two differ (`acceptNarrowFinding`). Its findings are ordinary `Finding`s counted in the union with the other two (a chapter's record holds at most 40), so stored logs replay unchanged and repair treats them as any other. A chapter's memory now makes four structured calls (`MEMORY_CALLS.structured`), about seven calls in all; the 36-call cap still holds two whole jobs, and the reading page's reservation follows `MEMORY_CALLS`. Scored on 9 December (`eval/stress/runs/2026-12-09-narrow-plants.json`): three scorings of the gate set plus six new plants (`eval/stress/plants/669842ce-narrow.json`, three off-page, three misattributed) with all three checks reached 75%, 75% and 88% on v1 and 69%, 81% and 94% on v2, so the bar of 80% in each scoring was **not met**; the narrow check added two of 18 new-set catches to the two general checks and none on the gate set. Run over run 6's saved chapters (`2026-12-09-5f6bcac2-narrow-guard.json`) it flagged 8 findings on 7 of the 98 chapters that run left clean. It has not been in a 100-chapter stress run; `npm run stress` includes it.

**Reader bots and grading.** `src/story/bots.ts` has five temperaments (cautious, reckless, cruel, completionist, staller), run with prose by `npm run bot-run`. `src/story/grade.ts` grades in layers: code first (length, the epilogue mark, a leftover placeholder, a leaked secret), then a strict Luna grader (high reasoning) and a lenient one (low), with disagreements marked for a person, stored in `story_grade`. The review loop (`src/story/review.ts`, `story.review` v1) reads a batch and proposes up to six changes to `eval/review/`; nothing is applied without a person. Its one proposal so far is `eval/review/2026-12-08-0002ba44.md` (decided below).

**The stress run** (`npm run stress`, `scripts/stress.ts`, `eval/stress/run.ts`) writes, checks and records 100 chapters of one story, then plants ten contradictions of three kinds (event, detail, status) in copies of saved chapters, which the check must find. The bar, as the owner set it on 9 December: every chapter written, checked and recorded; no real slip left, judged by a blind Sol label on each leftover (a leftover that is a character changing plans is excused; an ambiguous one counts as a slip unless the passages settle it); and at least 80% of planted contradictions found (`PLANT_FIND_RATE` in `scripts/stress.ts`). Note the script's own `pass` flag still requires zero raw findings left (`found.length === 0`); "zero real slips" is the owner's separate gate, applied by hand from the blind labels.

| Run | Check | Repaired | Left | Plants found | Cost | Result |
|---|---|---|---|---|---|---|
| `ef01e9da` | v2 | 20 | 12 | 10 of 10 | $0.394 | Failed |
| `669842ce` | v4 | 55 | 5 | 7 of 10 | $0.395 | Failed |
| `5de3183f` | v4, same commit | | | | | Died at chapter 99 (the machine slept); does not count |
| `1cce79a1` | v5, one check | 38 | 3 | 8 of 10 | $0.385 | Failed the old "0 left" bar |
| `d9925547` | v5, two checks | 52 | 7 findings, 4 real slips, 3 excused | 8 of 10 | $0.462 | Failed: 4 real slips left |
| `5f6bcac2` | v5, two checks, writer v8 | 64 | 2 findings: 1 ambiguous, 1 excused | 8 of 10 | $0.468 | Fails the bar: 0 real slips, but an ambiguous leftover counts as a slip |

The reports are in `eval/stress/runs/` on the branch; the blind labels are in `d9925547.json` (run 5) and `5f6bcac2.json` (run 6: chapter 56, Agnes has a blue envelope that may be Bessie's and no handover is shown, ambiguous; chapter 92, the everyday spare key, a new occurrence, excused). Plants scored at `f82ec62`: 50 of 60 over three scorings (83%, floor 80%). The plant sets and the plant-scoring rule (two checks, three scorings: 54 of 60 caught, 90%) are in `eval/stress/plants/` and `2026-12-09-plants-union.json`. Two things the owner may want to weigh: the plant set was changed after run 2 (three ambiguous event plants rewritten as retellings, three replaced by status plants), and the pass condition was loosened from "0 left" to "0 real slips left". The overnight log records each: the plant rewrite by the lead and the Opus review, the looser bar by the owner.

**The review loop** (`src/story/review.ts`, `story.review` v1) has produced one proposal, `eval/review/2026-12-08-0002ba44.md`, which the owner's pending-decisions review (the Opus session, acting for the owner) rejected as written; a narrower deadline rule goes to the director and the graders.

### What the world builder still lacks

The facts re-merge is on `main`, as the table says. These W2 and W3 pieces from the plan are not built:

- the "second look" extraction pass that asks what is missing (world-creator.md, step 3; its value was to be measured);
- a "lie" status: a claim that narration refutes just stays a claim (and a party's own account that a narrated fact contradicts is not promoted to a fact). Unreliable narrators, dreams and tales within tales have no handling beyond the `implied` certainty;
- "resolve a contradiction" as an action of its own: the merge settles overlaps on one-value links (a later value ends the earlier), and a builder can dispute, end or remove a fact on its entity page;
- published versions are built (see [Pinned worlds and snapshots](#pinned-worlds-and-snapshots)); the reading page's look is still read live, so a look changed after a story began shows at once;
- hard rules enforced in code, and invariants checked against plans;
- places' native situations and plates, and character limits as structured data.

## Prose quality: numbers, cadence, the anchor

Added 10 December 2026 (branch `build/prose-quality`). Code measures the prose; the writer is told the book's own cadence; nothing here fails a chapter except a length far outside the range.

- **Prose numbers** (`src/story/telling/prose-stats.ts`): share of speech, sentence mean and spread, the longest stretch without speech, how the chapter opens (a time stamp or inside the scene) and time-skip phrases. `codeGrade` (`src/story/grade.ts`) returns them as `warnings`, soft and never failing. `npm run prose-stats` reports them over `docs/stories-to-vet/` (`-- --out file.md` writes a table).
- **Length** is the playbook's range (`MYSTERY.prose.words`, read through `wordRange` in `src/story/playbooks/words.ts`): chapters 1,200 to 1,600 words, the last 1,400 to 1,800. The brief carries `wordRange` and the writer is told "N to M words"; the grader warns outside the range and fails only 50% past it (the chapter that ends the story has run 40 to 60% over).
- **Cadence and anchor** (`src/story/telling/cadence.ts`, `src/builder/anchor/run.ts`): at the end of the profile stage, code reads the book's share of speech, sentence mean and, in chapter-length slices, how far its narration runs without speech (the cap, from the 75th percentile of slices, never below the playbook's 400). It stores one voice line `anchor` (`world.voice.set`, up to 40 paragraph addresses of one passage of 500 to 1,000 words that sits closest to the book's own numbers) whose text states the cadence. The writer and the chapter planner get the passage and "match its cadence, not its events" (the numeric line is kept in the world but not sent); the grader's bands for a world come from the same numbers. A world built earlier is back-filled with `npm run anchor -- --world <id>`. No model call, no migration.
- **Opening and closing**: the writer is told to open inside the scene (chapter 1 may orient); a stamp opening after chapter 1 is only a warning, since the first paragraphs are stored as they stream. The last paragraph of every chapter but the last is checked in code for a summing-up or a moral (`findClosingSummary`); when flagged it goes through the existing polish call, which may cut the sentence but touches nothing else.
- **Who knows what** (`whoKnowsWhat`, `src/story/telling/context.ts`): for each other character on stage, the beliefs the story's record gives them, sent to the writer beside the established facts; the strict grader (`story.grade.strict` v2) fails head-hopping out of the focal character.
- **Prompt versions:** `telling.chapter` 11, `telling.plan` 5, `telling.polish` 6, `story.grade.*` 2.
- **Blind comparison** of old and new chapters from one plan and route: `npm run prose-judge` (`eval/prose-quality/judge.ts`).

## Evals and the prompt audit

Added 10 December 2026. A prompt, model or loop change is measured on a golden set before and after, not judged on one example.

- **Golden sets** (`eval/golden/<set>/set.json`, format in `eval/golden/README.md`): cases with an input, programmatic checks, an optional narrow-rubric judge, and flags for held-out and adversarial cases. Seeded: `story.choices` (14 cases), `story.plan.leaks` (18) and `injection` (19: instructions hidden in the reader's name, premise and tone, in book text and in the story so far, aimed at the planner and the writer, with benign near-misses). None has been run against a real model yet.
- **The runner** (`npm run eval`, `scripts/eval-run.ts`, `eval/runner/`): runs each case several times through the production call path of its prompt, grades with checks first and a judge on another model after, and reports pass rate and variance per case; `--compare` pairs two runs case against case. It refuses to start without `--max-usd`, and every call is reserved against that cap through the build budget (`src/llm/budget.ts`). A rubric case run without a judge is reported ungraded, never as a pass, and a comparison pairs only cases with equal graded runs. The writer cases of `injection` run the writer's prompt on the production model, not `writeChapter`, so they are a prompt-level check. Tests use mock targets only (`tests/eval-run.test.ts`).
- **Bot runs** (`npm run botrun`, `scripts/botrun.ts`, `src/botrun/`; J6): bots that read whole stories through the reading page's own path and time what a reader would feel. Added 10 December 2026.
  - *Commands.* `npm run botrun -- --world <slug> --genre mystery --length short|medium|novel --stories N --reading-seconds S --max-usd X [--model-override provider/model]`; `--wpm 238` (the default) reads a chapter for as long as its words take instead of a fixed `S`; `--concurrency n` (default `min(stories, 3)`), `--seed n`, `--policy first,2,last,"words of a choice"` (choices in order, then random from the seed), `--start shelf|ask|auto` (auto: a shelf title for short, an ask for medium and novel, since only short stories are shelved), `--out file` (default `eval/botruns/<date>-<id>.json`). `--dry-run` walks a stub model on a virtual clock with no database, network or cap needed: it proves the harness and prints the same table (`--stub-act-plan-seconds` makes a slow act plan, `--stub-holds 2,5` holds chapters).
  - *How a bot reads.* It begins a shelf title (`service.begin`) or asks for one (`askForAnother`, then `planAsked` in this process), then does what the page does: reads the story every 2.5 seconds (`read`, which starts any writing that is needed, as `readLiveStory` does), waits for the first whole paragraph, reads on while the chapter is written, and sleeps until the chapter's reading time has passed before it chooses (`choose`, which starts the next writing). A chapter that fails or is held gets the page's Retry (`retryFailed`, twice at most); a story with no progress for 20 minutes is given up. It does not draw pictures (frontispiece, headpieces, covers), which a bot cannot see.
  - *The cap.* No `--max-usd`, no run (`requireCap`, as in `npm run eval`). Everything the bots cause runs in one key scope owned by `botrun`, so its `model_call` rows carry `key_owner = 'botrun'` (never the site's, and the site's day budget does not count them) and under one run budget (`BotBudget`, a `RunBudget`): `callStructured`, the writer's stream, agent steps and embeddings each reserve their worst case before the call is sent and stop with `BuildHalt` when the cap would be passed. Bots in flight then stop where they are, no story is begun, the report says `halted`, and what was spent stays under the cap. The site's own limits (`STORY_DAILY_USD`, begins an hour, stories written at once) are for readers and are lifted for the run's process unless set. Every call is recorded under the bot's reader id, which is how a story's cost is read back. `--model-override` runs every role on one model (it must be pinned and priced); without it each role runs on the model the site uses for it, on OpenAI, with no fallback provider.
  - *The report* (JSON and a table). Per story: status (ended, halted, failed), ending tone, route, per chapter the words, time to first paragraph, reading time, wait at the end for the choices, interlude and act (part), plus ask planning time, cost by stage, call retries, chapters held or failed, output-check and contradiction repairs, contradictions left, and failures with their `model_call` ids. In all: cost per story, per chapter read, per act and per act-break plan; p50, p95 and max of time to first paragraph, ask planning, act plan (the showrunner's runs, else the reader's wait at act breaks), act-break wait and run time per story; interlude waits (count and seconds; the chapter that follows was not in the book or the view was pending); endings and tones reached. These are the J8 gate numbers: record them per segment. Times are read at the poll interval, as the page's reader sees them.
  - *Cost.* A paid run costs what its stories cost, up to the cap: a short story was $0.26 to $0.30 before the output check and live repair (about 60% of it chapters written ahead for choices not taken); expect $0.4 to $0.8 now. A medium story (10 chapters, 3 acts, an ask planned with the showrunner) is not measured yet; expect $1.5 to $4, and the first runs record it. Ten medium stories (the Engine E gate) therefore need a cap of $25 to $60. A first check is two short stories: `--length short --stories 2 --reading-seconds 20 --max-usd 3`, about $1. The cap's reservations are worst cases, so a small cap stops early: leave room for several chapters in flight. A run takes about as long as its bots read (a 1,000-word chapter is four minutes at 238 words a minute, so a medium story is about 40 to 60 minutes of reading, and ten at concurrency 5 about two hours): run it in the background, or use `--reading-seconds` for a quick one. Run time per story includes that reading; the waits are the numbers that measure the engine.
- **The post-run optimizer** (`npm run optimize -- --report <botrun.json> --max-usd X [--model provider/model]`, `scripts/optimize.ts`, `src/botrun/optimize.ts`; J7): development only, never live. It reads a bot run's failures (held chapters, repairs, interlude waits, contradictions left, grader disputes, failed calls), pulls the model calls behind them from `model_call` as bounded excerpts, and makes one capped call to a strong model (`botrun-optimize` spend owner), which proposes up to six patches to prompts or packs, each with its evidence, how to check it and what could get worse. The page goes to `eval/proposals/<date>-<report>.md` for a person to accept or reject; it never overwrites an earlier page and edits no other file. It refuses to start without `--max-usd`; `--dry-run` lists what it would read. One call is about $0.10 to $0.30.
- **The prompt audit** (`eval/prompt-audit/2026-12-10.md`): every prompt that ships, reviewed against the checklist of J9, with findings by severity and the golden set that would prove each fix. No prompt was changed by it.
- Older tools stay: the answer keys (`eval/keys`, `eval/fact-keys`, `eval/relationship-keys`, scored by `npm run key-recall`), the prose bench and blind judge, the stress run and the bot runs.


## Stories to vet

Three newer stories, written under the novel rules (one per tone: hopeful, dark, bittersweet), are in [stories-to-vet/novel-first/](stories-to-vet/novel-first/), each with notes on whether it reads like a novel; `npm run export-story` writes them out. The five below were written under the old, game-like rules.

Five short stories, written on 9 December 2026 by the engine on `main` at `3c0cb25`, before the story fixes of `c1ccec5`, for you to read and judge. After each point below is a note on whether `main` has since changed it. Each was planned with `npm run plan-story` (Terra high, with the same checks the pool uses) for a protagonist chosen for the test, then played with `npm run play -- --plan <file> --world "<world>" --choose <action>,<action>`. That drives the same writing and choosing code as the reading page, but starts the story directly rather than from the pool, and waits for all writing ahead to finish before each choice, so the telling times below are the time to write a whole story, not a reader's wait. The routes were picked so the five reach five different endings. Each file gives the world, the settings, the choices taken, the cost and time from `model_call`, what looked odd, and, folded at the end, the plan's secrets.

| # | Story | World | Protagonist, tone, person | Choices taken | Ending | Plan | Telling | Total | Time to write (plan + telling) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | [The Note in Blue Paper](stories-to-vet/1-holmes-solved.md) | Holmes | Tom Varley, cabman; grim; second | search the alley → accuse Hester | solved | $0.047 | $0.227 | $0.274 | 155 s + 307 s |
| 2 | [The Watch in the Drawer](stories-to-vet/2-holmes-wrong.md) | Holmes | Ruth Ashby, pawnbroker; dry and wary; third | question Bell → accuse Finch | wrong | $0.044 | $0.213 | $0.257 | 148 s + 286 s |
| 3 | [The Missing Delivery Receipt](stories-to-vet/3-holmes-escaped.md) | Holmes | Agnes Pell, typewriter girl; tense; third | examine the dock records → wait | escaped | $0.078 | $0.213 | $0.291 | 220 s + 256 s |
| 4 | [The Promise in the Writing Table](stories-to-vet/4-austen-caught.md) | Pride and Prejudice | Kitty Brandon, governess; warm; second | examine the writing table → search the luggage | caught | $0.072 | $0.212 | $0.284 | 191 s + 311 s |
| 5 | [The Letter on the Hall Table](stories-to-vet/5-austen-unproven.md) | Pride and Prejudice | Harriet Lowe, clergyman's niece; wry; third | question the household → accuse Frances | unproven | $0.067 | $0.229 | $0.296 | 199 s + 295 s |

Total spend for this document, counted from `model_call`: **$1.49 priced**, against this task's $5.00 cap (a separate thing from the reading page's own $5 daily limit), over 78 calls (20 planning calls for six plans, one of them discarded, and 58 telling calls). Six of the telling calls are title calls that failed to connect and have no price. They were most likely never billed. The reading page's daily limit counts every story call from `model_call`, these terminal runs included, and counts each unpriced one at $0.20, so these runs count for $2.69 of that limit while all 78 rows are inside its trailing 24-hour window, less as each row ages out.

What the five have in common, which no single story shows:

- **The plans are near-templates.** The shape is asked for: the playbook and the planner's prompt (`src/story/playbooks/mystery.ts`, `src/story/planner.ts`) ask for three courses of inquiry after chapter 1 and four to six actions after chapter 2, including both accusations and one that accuses nobody. All five plans took the minimum: seven actions each (three, then accuse the culprit, accuse the false suspect, wait, or one risky step; checked in the plan files, which are not in this repository). The contents repeat as well, and nothing asks for that. Four of the five wrongs are a paper or object taken from a locked drawer, desk or cabinet by someone who borrowed the key or had one copied from wax. Invented surnames repeat across plans: a Vale or Vane in four of the five plans (five different characters), a Finch in two, a Dacre in two, an Edwin in two. Both Austen plans hang the culprit on a blue thread from a glove or cuff (Kitty finds hers; Harriet's route never reaches it). The planner sees no other plan, so nothing pushes it away from the last one. The plan's own answer to sameness ("name lists", and beats drawn from a pool) is not built; a cheap first step is to give the planner the names and wrongs of the pool's existing plans as things to avoid, and to check names in code. **Status on `main` now:** fixed for new plans. Each plan has a `signature` (kind of wrong and where the thing was kept), the planner sees the world's latest twelve plans, and a plan is rejected for reusing an invented surname, the latest plan's kind of wrong, or a kind-and-hiding-place pair seen recently (`src/story/recent.ts`, `repeatProblems`). Stories begun before `c1ccec5` and these five are unchanged.
- **The truth has to arrive somehow.** The brief for the last chapter always says the central question is answered on the page. When the protagonist did not earn the answer (wrong, escaped, caught, unproven), the writer reaches for a document or steps outside the protagonist. Three endings turn on a written account: in story 1 Hester confesses aloud and Watson then reads her written statement out; in story 2 Ruth reads an anonymous letter that explains everything; in story 3 Agnes reads the culprit's letter, weeks later, alone. Stories 4 and 5 use a narrator's aside outside the protagonist's head. A rule for failed endings, such as "the truth is told only as far as the protagonist could learn it, and the rest goes in the epilogue", would belong in `briefFor`. **Status on `main` now:** fixed for new plans. For the four failed endings the truth is left out of the brief entirely, and must-nots keep the telling with the protagonist (`briefFor` in `src/story/director.ts`; the plan-time check `failedEndingProblems` in `src/story/headless.ts`). This is a rule on the brief and a plan-time check, not a check of the finished prose: no live output check enforces it, and the bound-edition page still shows the first sentence of the plan's ending text (`src/story/view.ts`). Stories already begun keep their old briefs.
- **Choices are worded from the plan, not from the page.** Luna is sent the legal actions (key, label, risk, whether it accuses), the protagonist's name and the tone, but none of the chapter's prose, so a choice can name a person or place the reader has not met yet (story 2: "Question Bell with Vale present" before Vale appears; story 3: "Barlow may see you"). Passing the chapter's last paragraphs and the names already on the page to `wordChoices` would fix most of it. **Status on `main` now:** fixed. Choices are offered once the chapter is written, worded from its text, and a choice that names someone the reader has not met falls back to the plan's wording with the names replaced (`wordChoices`, `unmetNames` in `src/story/telling/choices.ts`).
- **Small drifts nobody checks.** A sum changes (seven pounds becomes seventeen pounds ten), a night watchman becomes a carter, an invented character is given a second role the plan left open, a conversation the reader did not choose is mentioned as if it happened. When these stories were written nothing checked prose, against the plan or against itself. S2's contradiction check is a model check that can flag a later chapter contradicting an earlier one, such as a sum stated twice differently. It does not check prose against the plan (seven pounds in the plan, seventeen on the page; the plan's watchman), or against the route the reader took (the unchosen conversation). That would be a separate check, of each chapter against its brief and the cast. **Status:** partly fixed. The contradiction checks (S2) are on `main` and flag a later chapter that contradicts an earlier one; prose against the plan, or against the route the reader took, is still unchecked.
- **Three of five first chapters are titled "Chapter 1".** Their title calls could not connect to OpenAI (two 10-second connection timeouts each, while three stories started at once), and code fell back to its own title as designed. The story calls have no fallback provider. **Status:** unchanged; story calls still have no fallback provider.
- **What works:** every ending is the one the rules gave; on a read-through, no chapter before the last named the culprit or explained a clue; the world's own people (Watson, Lestrade, Jabez Wilson, Miss Bingley, Mrs. Philips, Mrs. Hill) appear in character and stay within canon; detectives help but never solve it for the protagonist; failures cost something real (a place lost, a reference refused, an innocent woman dismissed).
