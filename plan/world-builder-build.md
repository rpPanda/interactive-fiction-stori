# World creator: how W1 and W2 get built

Written 8 December 2026. This is the build plan for steps W1 and W2 of [Part 1](world-creator.md). The spec says what the builder does; this file says how, in what order, and how each step is checked. W3 is outlined at the end. W1, W2 and W3 are built on main (see [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) and the status note in [docs/REVIEW.md](../docs/REVIEW.md)); this file is the plan as it was written.

## Decisions for this build

| Question | Decision |
|---|---|
| Survey | Windowed: one pass per window cut at division boundaries, merged by code. A whole book is one window when it fits the budget |
| W1 scope | Registry only: characters, places, factions and items, each with passages. The world profile, vocabulary, timeline outline, candidate rules and scene breaks move to the start of W2 |
| Second test book | Pride and Prejudice, Project Gutenberg #1342 (the 1894 illustrated edition) |
| Database access | Kysely with migrations written as plain SQL files |
| Where the builder runs | A command-line process (`scripts/`), never inside a request. A job queue waits for W4, when other people upload books |
| Running TypeScript | Scripts run with `tsx`, which understands the scaffold's extensionless imports and its `@/*` path alias. Node's own type stripping does not |
| Existing scaffold | A Next.js app already scaffolded in the repo (npm, `package-lock.json`, TypeScript 5.9, ESLint) is extended, not replaced. The viewer's routes sit beside the reader pages under `app/` |
| Source text | Input, not world state. It lives in corpus tables outside the operation log. Operations change worlds; ingesting a book does not |

## Versions checked on 8 December 2026

From the npm registry and the AI SDK docs. Pin these in step 1 and re-check anything older than a month when it is used.

| Package | Version | Note |
|---|---|---|
| Node | 24.20.0 (installed) | `@types/node` in the scaffold is `^20`; raise it to `^24` to match |
| npm | the scaffold's package manager | |
| next, react | 16.5.1, 19.3.1 (in the scaffold) | Its `AGENTS.md` says to read `node_modules/next/dist/docs/` before writing Next code |
| typescript | 5.9.3 (in the scaffold) | 7.0.2 is the latest, a native compiler; staying on 5.9 avoids an unchecked pairing with Next |
| tsx | 4.23.15 | Runs scripts |
| ai | 7.1.1 | Structured output is `generateText` with `output: Output.object({ schema })`. `generateObject` is not used |
| @ai-sdk/openai-compatible | 3.0.100 | `createOpenAICompatible({ supportsStructuredOutputs: true, includeUsage: true })`. `strictJsonSchema` defaults to true. Truncation shows as a finish reason; parse failures throw `NoObjectGeneratedError` |
| zod | 4.6.7 | |
| kysely, kysely-codegen | 0.29.9, 0.20.0 | Row types are generated from the database |
| pg | 8.23.1 | Driver under Kysely |
| vitest | 5.1.2 | |
| @opentelemetry/sdk-node | 0.302.0 | For the builder process. Next has its own hook |
| Postgres image | `pgvector/pgvector:pg18` | pgvector is not used until retrieval; enabling it now proves the image |

## Test books

| Book | Gutenberg | Size | SHA-256 of the file used for this plan |
|---|---|---|---|
| The Adventures of Sherlock Holmes | #1661 | 107,558 words, about 140k tokens | `922e2a12ccb43a4c9544c260b2166c6ad2097aeb5957faeee113f173bb857cd0` |
| Pride and Prejudice | #1342 | 130,416 words with front matter, about 170k tokens | `3f6bb9d6f78e0293b56acd4714dd68cb7d6d1d293402031ce9d5a216bcaf9d75` |

The files go in `fixtures/books/`, checked by hash in a test, because Gutenberg revises files. What each book throws at ingest, seen in these files:

- **Adventures:** a contents list that repeats every story title; 12 story headings such as `I. A SCANDAL IN BOHEMIA`; inside some stories, bare section numerals (`I.`, `II.`).
- **Pride and Prejudice:** George Saintsbury's preface, which names the characters and must never reach the survey; a list of illustrations; 162 illustration captions; Chapter I's heading inside an illustration caption (`[Illustration: ... Chapter I.]`); some headings without a full stop (`CHAPTER XIII`); a printer's colophon after `THE END`.

Neither problem may be solved with a rule that names the book. Both are solved with general rules (below), and a small synthetic book in `fixtures/` reproduces each one in a unit test.

## Repository layout

```
app/worlds/, app/works/   Next.js routes for the viewer, beside the reader pages
src/corpus/           ingest: decode, block, find headings, address, hash
src/world/            operation schemas, reducer, log store, projections
src/builder/          stages and the pipeline runner (survey in W1; extract, verify, merge in W2)
src/llm/              providers, the call wrapper, prompts, prices
src/safety/           the scan for instruction-like text
src/db/               Kysely instance and generated types
db/migrations/        0001_init.sql, 0002_...
scripts/              ingest, survey, rebuild, report
fixtures/books/       the two Gutenberg files and the synthetic book
eval/keys/            answer keys written by a person
```

**No book-specific code, enforced:** a test fails if anything under `src/` or `app/` imports from `eval/` or `fixtures/`, or contains a test book's character or place names.

## Data model

### Corpus

| Table | Columns |
|---|---|
| `work` | id, slug, title, author, source URL, file SHA-256, rights basis (`public_domain_us` or `uploader_confirmed`), ingest version |
| `division` | id, work, parent, level (1 to 3), ordinal within parent, printed label, title, address, SHA-256 of its text |
| `block` | id, division, ordinal, kind (`paragraph`, `heading`, `caption`, `front_matter`, `back_matter`), text, SHA-256, scan flags |

**Addresses** use counted ordinals, never printed numbers: `pride-and-prejudice/13/p5`, `adventures-of-sherlock-holmes/1.2/p7` (story 1, section 2, paragraph 7). A missing full stop, a garbled numeral, or chapter numbers that restart in each volume cannot break an address.

**Hashes** are SHA-256 of NFC-normalised text, per block and per division. A revised manuscript re-extracts only divisions whose hash changed (W4).

Captions, front matter and back matter are stored, so a person can see what was cut, but are never sent to a model or used as evidence.

### World

| Table | Purpose |
|---|---|
| `world`, `world_source` | A world and its works, with publication order and in-world order |
| `operation` | The log. Key (world, seq), with seq gapless per world. Kind, schema version, payload (JSONB), layer (`extracted` or `curator`), actor (a stage name or a person), the proposal it came from, time. A trigger rejects every UPDATE and DELETE |
| `model_call` | Every model call, including failures: stage, prompt ID and version, provider, model, request hash, input, raw output, parsed output, finish reason, input, cached and output tokens, cost, latency, attempt, whether the fallback was used |
| `proposal` | What a stage proposed, before it became an operation: stage, unit (a division address), payload, status (`pending`, `accepted`, `flagged`, `rejected`) and the reason |
| `entity`, `entity_alias`, `entity_mention` | Projections, rebuilt from the log |
| `projection_state` | The seq a world's projections reflect, and a hash of the state |

**Appending:** inside one transaction, lock the world row, rebuild or load the state, validate the operation against it, insert with the next seq. One builder writes to a world at a time.

**Rebuilding:** the reducer is a pure function, `apply(state, op) → state`, that throws on an invalid operation. It reads no clock and makes no random choice; IDs are fixed in the payload when an operation is created. The projection writer replaces a world's projection rows in one transaction and records the state hash, computed over canonical JSON with sorted keys.

**Mentions are derived, not logged.** Where each entity is mentioned is computed by code from the corpus and the entity's aliases whenever projections are written. It is deterministic, so it needs no operation.

### Operations in W1

| Kind | Payload |
|---|---|
| `entity.add` | entity ID, kind (`character`, `place`, `faction`, `item`), name, one-line description (200 characters at most), aliases |
| `entity.alias.add`, `entity.alias.remove` | entity ID, alias |
| `entity.rename` | entity ID, name |
| `entity.merge` | from, into. Leaves a redirect; undone by a later operation |
| `entity.retire` | entity ID, reason |
| `version.publish` | label |

Every operation passes three gates: its Zod shape, then the state (the entity exists and is not merged away, the alias is not already there), then the text (length caps and the safety scan). Splitting an entity waits for W2, because it has to move mentions and facts.

Entity IDs must survive a re-survey, because the curator layer is keyed by them. In W2, a re-survey matches its candidates to existing entities by name and alias before it emits operations; only unmatched candidates become new entities.

## Model calls

All model calls go through one function in `src/llm`:

1. **Prompt modules** have an ID, a version, a system text, a few borderline examples and a function that renders the input. Message order is fixed: system, examples, then the book text, so the prefix caches.
2. **Book text is data.** It is delimited and labelled, and the system text says that nothing inside it is an instruction.
3. **Schemas** put a short `notes` field first, mark every field required (nullable where needed, as strict mode wants), and stay small.
4. **Checks:** a `length` finish reason (truncated), empty output, and a parse failure each count as a failed attempt. One retry on the primary provider, then one on the fallback, then the unit fails and is recorded. Other units carry on.
5. **Every call writes a `model_call` row** before returning. Cost comes from a hand-kept price table per model, dated, with input, cached input and output prices.
6. **Tracing:** the AI SDK's telemetry option on, OpenTelemetry's Node SDK with a console exporter in scripts. A collector waits for hosting.

Configuration comes from the environment: primary and fallback base URL, key, and model per tier (`strong`, `small`). Keys are asked for through the secret tool and kept in `.env.local`, which is never committed.

**Provider:** OpenAI, `gpt-6-luna` with reasoning effort `high`, through the OpenAI-compatible adapter (decided 9 December 2026). It accepts strict JSON schema over chat completions and reports cached and reasoning tokens. Price on 8 December 2026: $0.10 input, $0.01 cached, $0.50 output per million tokens up to 272k input. Fallback: Anthropic's `claude-haiku-5-5` through its OpenAI-compatible endpoint, which accepts strict JSON schema and `reasoning_effort` ($0.10 input, $0.50 output per million tokens up to 100k, checked 9 December 2026). The wrapper retries the primary once, then tries the fallback once.

## Ingest (stage 1)

Each step is a general rule:

1. **Decode and clean:** UTF-8; CRLF to LF; NFC; remove zero-width characters, bidirectional controls and the Unicode tag block (U+E0000 to U+E007F). Count what was removed.
2. **Unwrap the container:** for a Gutenberg file, keep what lies between the `*** START OF` and `*** END OF` lines. This is a file format, not a book.
3. **Blocks:** split on blank lines, join hard-wrapped lines, trim indentation. An `[Illustration ...]` block becomes a caption, except that a heading-shaped line inside it is kept as a heading.
4. **Heading candidates:** short single-line blocks that match a heading shape: a word such as `CHAPTER`, `BOOK`, `PART`, `VOLUME`, `LETTER` or `STAVE` with a number; a numeral with a full stop and an optional capitalised title; a short all-capitals title set off by blank lines. Each candidate gets a signature, such as `CHAPTER <roman>`, `<roman>. <TITLE>` or `<roman>.`.
5. **Choose the structure:** for each signature, find runs whose numbers count up, allowing a restart at 1 after a higher-level heading and a missing or unreadable number. A run with almost no text between its headings is a contents list and is dropped. The run that covers most of the text is level 1; a run nested inside it is level 2; one that contains it is level 0 (volumes).
6. **Front and back matter:** everything before the first level-1 heading is front matter. After the last division, blocks after an end marker (`THE END`, `FINIS`) or a closing run of short all-capitals lines are back matter. The ingest report lists both, with word counts, for a person to check.
7. **Addresses and hashes,** as above.
8. **Scan** every block for instruction-like text and flag hits. Flagged blocks still go to the survey, because the survey's output is scanned too; the flag shows in the report.
9. **Idempotent:** the same file hash is a no-op. A different hash is a new ingest version, with divisions compared by hash.

**Checks:** division counts; no empty division (fails the ingest); divisions under 300 words (warning); replacement characters (warning); kept text under 80% of the file (warning).

**Instruction-like text** (`src/safety`): phrases addressed to a model ("ignore previous instructions", "system prompt", "you are an AI"), role markers (`assistant:`, `<|...|>`), long base64 runs and leftover invisible characters. It runs at ingest on blocks and before saving on every short field; a hit on a field rejects the operation with a reason. Expected hits on the two test books: none. The synthetic book plants some.

## Survey (stage 2, W1 part)

1. **Windows:** consecutive level-1 divisions packed up to a budget of 16k tokens. A division over budget is split at its sections, or else at paragraph boundaries. This gives the Adventures one story per window (12 windows). Front matter, captions and back matter are left out.
2. **One structured call per window,** in parallel. Output: `notes`, then entities, each with kind, name as most often written, aliases exactly as they appear, a one-line description, and importance (`major`, `minor`, `mentioned`). The prompt excludes people outside the story (author, editor, printer), includes titles used as names ("the King of Bohemia"), and admits an item only if events turn on it. Windows do not see each other's results, so the outcome does not depend on order.
3. **Check every name and alias in code** against its window's text: case-sensitive, at word boundaries, treating curly and straight quotes alike, `Mr` and `Mr.` alike, and a possessive `'s` as a match. An alias that is not found is dropped and counted. A candidate whose name is not found keeps its most frequent found alias as its name, or is rejected if none is found.
4. **Merge across windows in code:** candidates of the same kind merge when their names match, or when they share an alias of two or more words, or one's name is the other's alias. A shared single-word alias (`Bennet`, `Lucas`) never merges; the alias is marked ambiguous and the pair is listed as a possible merge for review. No model call merges entities in W1.
5. **Attribute mentions** at projection time: scan narrative blocks matching the longest alias first, so `Mrs. Bennet` never counts as `Bennet`. A mention by an ambiguous alias is counted as ambiguous, not credited. This gives each entity a first appearance, a mention count and mentions per chapter. Counts miss pronouns and descriptions ("the old gentleman"), so they are lower bounds.
6. **Cross-check importance:** the model's `major` and `minor` against mention rank. Disagreements are listed in the report.
7. **Emit operations:** one `entity.add` per merged entity, layer `extracted`, actor `survey`, pointing back to its proposals. What was dropped or rejected stays as a proposal with its reason.

**The survey report,** per book: windows, calls, tokens, cost and time; entities by kind; aliases proposed, matched and dropped; ambiguous aliases; possible merges; rejected candidates; entities with no mention (must be zero); importance disagreements; recall against the answer key.

## Answer keys

`eval/keys/<work-slug>.yaml` lists the characters and places a reader of the book would name, marked major or minor, with a few aliases each. About 25 entries per book in W1; W2 adds around 50 facts per book. A draft can be written for the owner to correct; the owner, as the reader who must recognise the cast, has the final word. Keys are read only by tests and the report.

## The viewer in W1

Next.js server components read the projections through Kysely. Read-only; typed edits come in W2. The visual design is not part of this plan; plain, legible and accessible is enough for an internal tool.

| Route | Shows |
|---|---|
| `/worlds` | Worlds and their books |
| `/worlds/[id]` | Cast, places, factions and items, sorted by mentions, with counts |
| `/worlds/[id]/entities/[entityId]` | Name, aliases (ambiguous ones marked), description, the first-appearance passage, mentions by chapter, a few more passages |
| `/works/[slug]/[division]` | The chapter, with the cited paragraph highlighted by its address |
| `/worlds/[id]/report` | The ingest and survey report |

## W1 progress: done (9 December 2026)

Both books are surveyed, reviewed and browsable. Final worlds: The Adventures of Sherlock Holmes (`5350d4ee`) and Pride and Prejudice (`902907b5`). Superseded practice worlds are archived, not deleted.

| # | Task | Result |
|---|---|---|
| 1 | Scaffold | Compose database on port 54391 (`npm run db:up`), `npm run db:migrate`, `npm run typecheck`, `npm run lint`, `npm test` |
| 2 | Provider spike | One story: 12k tokens in, 10.8k out (8.8k reasoning), $0.0069, 91 s. Streamed text: first text after 1.5 s, usage present. Fallback to Anthropic checked end to end |
| 3 | World format | Replaying a log twice gives the same hash; UPDATE, DELETE and TRUNCATE on `operation` fail; invalid operations are rejected with a reason |
| 4 | Ingest | Adventures: 12 stories, plus 3 sections in the first. Pride and Prejudice: 61 chapters, preface and colophon cut |
| 5 | Survey | See the table below. Every first passage names its entity; answer keys fully found |
| 6 | Viewer | `/worlds`, cast and places, entity with passages, chapter reader that scrolls to the cited paragraph, build report with curator edits |
| 7 | End to end | For both books, a fresh world from stored outputs plus the curation file reaches the same state hash with no model calls |

| | Adventures | Pride and Prejudice |
|---|---|---|
| Windows, cost, time | 12, $0.075, 144 s | 13, $0.079, 151 s |
| Entities after review | 389 (119 characters, 209 places) | 144 (67 characters, 64 places) |
| Entities with no mention | 1 (Bengal, inside "Bengal Artillery") | 1 (Harriet Harrington, only ever "Harriet", shared with Mrs. Forster) |
| Answer key | 69 of 69, 33 of 33 major | 45 of 45, 18 of 18 major |
| Curator edits | 2 | 19 |

**Review.** Decisions live in `curation/<work>.json`, each with a reason, and `npm run curate` applies them as curator-layer operations. The Pride and Prejudice review was mostly one person under two names ("Bingley" and "Mr. Bingley", "Catherine" and "Kitty", "Charlotte Lucas" and "Mrs. Collins"). The code leaves these to a person on purpose, because a shared one-word name or title can be two people ("Wickham" is also the steward; "Harriet" is two women). The reviewer for W1 was the agent; the owner's own skim is still worth doing.

What the runs taught, now rules in code (each one general, with a unit test):

- Pronouns are never names; italics marks are stripped from names; possessive forms are not aliases.
- An alias with no capitalised word is a description, except for items; a minor entity known only by common nouns is rejected.
- Equal names join across windows. An alias joins entities only when it is a full name (two words besides titles): "Miss Bennet" may be any of five sisters.
- A one-word name joins the single fuller name ending in it ("Watson" into "Dr. Watson"), unless one window listed both separately ("Toller" and "Mrs. Toller").
- People whose given names differ never merge. Merge keys ignore a leading article ("the King of Bohemia"). A full name beats a one-word name as the entity's name.
- A shared name is credited to the one entity found in that part of the book ("Alice" in two stories).
- A name inside a longer name still counts when it is several words, a possessive, or an entity's own name after "of"; not the head word ("Star" in "Lone Star").
- One name with two kinds is settled only when one window gave both; across windows both stay ("Lee" the general and "Lee" the town).

**Operations.** Model calls trace through OpenTelemetry when `OTEL_TRACES_EXPORTER` or `OTEL_EXPORTER_OTLP_ENDPOINT` is set; spans carry usage and timing, never book text. A world that is not found still answers 200 with a `noindex` not-found page, because the page shell has already streamed (documented Next.js behaviour with Cache Components); a true 404 would need a database check in Proxy, not worth it for an internal tool.

## W1 tasks

| # | Task | Done when |
|---|---|---|
| 1 | Extend the scaffold: Vitest, tsx, Docker Compose with `pgvector/pgvector:pg18`, Kysely's migrator reading `db/migrations/*.sql`, kysely-codegen, and `typecheck`, `test` and `db:migrate` scripts | `npm run typecheck` and `npm run lint` pass; `npm run db:migrate` applies `0001_init.sql`, which enables the `vector` extension; one database test passes |
| 2 | Provider spike: one strict structured call (the survey schema on one story) and one streamed text call. Needs a key, asked for through the secret tool | Output parses with Zod; streamed text arrives in pieces, with time to first token logged; usage is present on the stream; both calls have `model_call` rows with cost |
| 3 | World format: operation schemas, reducer, log store with the append-only trigger, projection writer, `scripts/rebuild.ts` | A test replays a log twice and gets the same state hash; UPDATE and DELETE on `operation` fail; an invalid operation is rejected with a reason |
| 4 | Ingest, with the synthetic book's unit tests | The Adventures give 12 level-1 divisions and Pride and Prejudice 61; the report shows the preface, list of illustrations and colophon as cut; no empty division; ingesting again changes nothing |
| 5 | Survey and its report | No entity with an unmatched alias or zero mentions; every major key entry found, and 90% of all key entries; the owner skims both lists and notes the share of junk |
| 6 | Viewer | A test checks that every entity's first-appearance passage contains one of its aliases; the owner browses both worlds and opens passages |
| 7 | End to end | From an empty database, both books build with stored proposals and no model calls, and give the same state hashes as the first build |

Tasks 2 and 3 do not depend on each other; 4 needs 1; 5 needs 2, 3 and 4; 6 needs 5.

## Next: editing, before extraction (decided 9 December 2026)

The owner moved editing ahead of W2's extraction, so extracted facts later land in an editor that already works. Decisions:

- **Manual edits first, for what exists now:** names, aliases, merges and splits, entity descriptions, and the world's own description and setting. Each form writes a typed operation to the curator layer; every edit is logged and reversible. The `curation/*.json` files stay as the batch form of the same operations.
- **The world profile moves up:** period, setting, social order and how the world works are drafted by the model from the book, each line with its passages, then edited like anything else.
- **Prompt-based edits: the model proposes, the builder approves.** An instruction ("Watson is also called John") becomes typed operations from one structured call; code validates them against the state; the builder sees each as a before-and-after and accepts or rejects it. Nothing applies without a yes. The instruction, the model call and the decisions are stored with the operations.
- **Relationships** (W2): the plan's named axes per pair with their history; the builder gets a relationship view beside the presence map, and edits are typed operations like the rest.
- **Style and literary devices:** the world holds the book's own voice (point of view, tense, rhythm, diction, and devices the book itself uses, such as letters or a first-person chronicler), each with sample passages and all editable (W3's voice profile). Story devices (foreshadowing, cliffhangers, red herrings) stay in Part 2's playbooks and story settings, so a world still carries any genre.

### The editing round, confirmed (owner, 9 December 2026)

Confirmed as written, with all three recommended options:

- **Entity edits on the entity page:** rename; add or remove a name; edit the one-line description; merge (pick by name, mention counts before and after); split names off into a new entity; add a missed entity; retire and restore. Sections edit in place; saving leaves an undo line.
- **Profile tab:** the world's short description, period, setting, social order, how the world works, native genre, content rating, each line with one to three passages. **Voice** on the same tab: point of view, tense, rhythm, diction and the book's own devices, each with one to three sample passages; a sample is replaced by searching the book.
- **Drafting:** the model drafts profile and voice from the whole book (one survey-like pass, about 12 calls and $0.08 a book), then the builder edits.
- **Ask for a change** on every builder page, aware of the page (an entity page means that entity). One structured call per instruction; code checks every proposed change; the Proposals tab lists before and after with the model's reason, accepted or rejected one at a time and re-checked at acceptance.
- **History tab:** every edit newest first, its source (form, instruction, review file), time and Undo. Undo appends the opposite operation and names any later edit that blocks it.
- **Who can edit:** only where a server setting switches editing on (this machine). Elsewhere the builder is read-only and the server refuses edits. Accounts come later.
- **Underneath:** new operations for descriptions, unmerge, restore, split, profile lines, voice aspects and voice devices; same reducer checks and safety scan, curator layer, append-only log. Each edit rewrites projections (0.6 s measured for Pride and Prejudice). Instructions, model calls and decisions use the existing proposal tables. Samples are paragraph addresses checked by code.
- **Not in this round:** relationships (next, with W2), facts and timeline (W2), looks (W3), story devices (Part 2), changing an entity's kind, editing the book's text.

**Built (9 December 2026).** All of the above, behind `WORLD_EDITING=on`. Notes for later work:

- New operation kinds: `entity.describe`, `entity.split`, `entity.restore`, `world.profile.set`, `world.voice.set`, `world.device.set`, `world.device.remove`, `undo`. The world state gained `profile`, `voice` and `devices`, so every state hash changed once; projections were rewritten. A profile, voice or device line that changes nothing is refused, so the log holds only real edits.
- Undo carries before-and-after snapshots of what an operation changed and applies only while the world still matches the "after"; History names the later operation that blocks it.
- Profile drafting (`npm run profile -- --world <id>`): one call per 16k-token window noting evidence by paragraph number, then one combining call; citations resolve to paragraph addresses in code. Pride and Prejudice: 12 windows, 14 lines, about 1 minute, $0.02 to $0.03.
- Instructions: one call (`edit.propose` v1) with short refs (`e12`, `d2`) instead of IDs; a flat output schema that both providers' strict modes accept. A typical instruction took 4 s and under $0.001. The call runs after the response (`after`), so it is lost if the server stops; Proposals shows such a run as lost after five minutes.

## W2 design

Less detail than W1, because W1's numbers will change it.

**First, the rest of stage 2:** the world profile, the world's own vocabulary, the timeline outline and candidate rules, one call per window for the outline and one per book for the rest. Scene breaks are not built until extraction shows it needs them: the extraction unit is a division, split at paragraph boundaries above about 6,000 words.

**Vocabulary** is seeded by a `vocab.declare` operation that every world starts with, so it replays like everything else. The core link types, each with its domain, range and cardinality:

| Link | From → to | Holds |
|---|---|---|
| `located_at` | character or item → place | one at a time |
| `lives_at` | character → place | one |
| `owns` | character → item | many |
| `parent_of`, `sibling_of` | character → character | many |
| `married_to` | character → character | one |
| `member_of`, `employed_by` | character → faction or character | many |
| `knows` | character → character | many |
| `part_of` | place → place | one |
| `connected_to` | place → place | many |

**Operations added:** `fact.state`, `fact.retire`, `fact.dispute`, `claim.state`, `event.add`, `event.order`, `knowledge.learn`, `knowledge.reveal`, `knowledge.conceal`, `sheet.set`, `relationship.interact`, `vocab.declare`, `review.accept`, `review.reject`, `review.resolve`, `entity.split`.

**Extract:** four passes per unit (facts and events; people; knowledge; setting), each with its own small schema, in parallel across units with a concurrency limit. The input is the unit's text with paragraph markers (`[p12]`), the registry entries mentioned in it plus the major characters, and the vocabulary. Each proposal names registry IDs or proposes a new entity explicitly, and carries evidence (address and a quote of 300 characters at most), who says so (narrator or a character, which makes it a claim), and whether it is stated or implied.

**Verify,** cheapest first:

1. The quote is found, after normalising spacing and punctuation, in the cited block or the one either side. Otherwise rejected.
2. Each named entity has an alias in the cited block or within two blocks of it. Otherwise flagged.
3. The link fits the vocabulary's domain and range. Otherwise rejected.
4. A small model, which sees the passage and the proposal but not the extractor's notes, answers `supports`, `partly` or `no`, several proposals per call. `partly` and `no` go to review.

**Merge:**

- the same subject, link and object with compatible times become one fact with several pieces of evidence
- events default to chapter order, adjusted by before-and-after clues; a cycle goes to review
- a fact's "true from" and "true until" attach to events
- on a one-value link, overlapping facts are sorted in code: a claim stays a claim; facts that can be ordered are, retiring the older one at the later event; the rest go to review
- narration that confirms a claim makes it a fact; narration that refutes it marks it a lie, which is kept
- interactions move relationship axes by fixed steps, summed and clamped, giving each axis a value over time

**Time slider:** a fact holds at position *t* when its start is at or before *t* and its end is after it. Positions are event order numbers, with chapter order as the fallback.

**Review queue:** flagged proposals, contradictions, possible merges and thin chapters, ordered by consequence: how major the entities are, weighted by link type.

**Typed edits:** viewer forms emit curator operations through server actions, validated by the same reducer. Undoing an edit is another operation.

**Quality report:** evidence pass rate; sampled precision (a page where a person marks 50 random accepted facts per book as holding or not); answer-key recall (key facts matched by resolved entity IDs, near misses decided by a person); coverage (facts per 1,000 words per chapter); open flags by severity; cost and time per book.

**Choosing the extraction model:** run two or three candidates on three chapters of each book, then use the cheapest that holds precision on full books.

**Rough token budget per book,** an estimate to replace with measured figures: survey about 0.2M input tokens; extraction about 2M (four passes over the text plus registry and vocabulary each time); verification about 1M. So a few million input tokens per book for each model tried.

W2 is done when, as the spec says, both books become browsable worlds with no book-specific code and the owner accepts the measured precision and recall.

## W3 in outline

Derive, in this order: character sheets with evidence (age and status required for major characters), places, the voice profile, entry seats, then tensions, canon dependencies and proposed invariants. Done when the owner recognises each major character from the sheet alone. Planned in detail once W2's numbers are in.

**A world's look** (owner's decision, 9 December 2026): each world's look is generative data that only the builder edits; readers cannot restyle a world. The reading-page work (branch `feat/reading-page`, commit `00fef6d`) provides `lib/look.ts` with `LookSchema` (Zod 4), `checkLook()` (contrast at least 4.5:1, fonts from the curated list with the weights needed, bounded sizes) and `platePrompt(look, subject)`; `lib/font-catalog.json` with 42 self-hosted families; and the look editor at `/looks/[world]`. W3 adds:

- one structured call that drafts a world's first look, ideally three candidates, from the world profile and a few source passages, with `LookSchema` as the strict output schema; any candidate `checkLook` fails is rejected;
- an optional steer prompt from the builder;
- look changes as logged operations (such as `look.set`), so a look versions and publishes with its world;
- a plate per place, prompted with `platePrompt` from the place entity, with its provenance recorded.

Builder routes stay clear of `/looks` and `/t`.

## Risks and open questions

- **Two sessions share this repo.** The reader pages and the builder both touch `package.json` and `app/`. Builder routes stay under `/worlds` and `/works`; dependency changes are made in one place at a time.
- **Heading detection** will fail on books without headings. For W4 that needs a way for a person to mark divisions, kept as ingest settings, not operations.
- **Survey recall for minor characters**, and whether parallel windows name the same person differently, are unmeasured. The merge rules and the report are built to show it.
- **Shared surnames** (the Bennets, the Lucases, the Bingleys) make many single-word aliases ambiguous, so mention counts for those families will be low.
- **Hosting** is still open. It blocks nothing until W4.
