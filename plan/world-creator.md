# Part 1: World creator

Spec. The build-step table near the end is the plan; what is built, and the status of each step, is in [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md) and [docs/REVIEW.md](../docs/REVIEW.md) (status note).

Books go in, a world comes out. The world is a typed, versioned data set that can be viewed, checked against the text it came from, and changed only through logged operations.

**A world holds no decision about what story will be told in it.** It records the setting, the people, what happened in the books and how the books sound. Genre, tone, length and plot belong to [Part 2](story-creator.md). That separation is what lets one world carry a mystery, a romance or both.

## What comes out

| Group | Contents |
|---|---|
| Setting | Places and how they connect, factions, items that matter, the period, how the world works |
| People | Character sheets: traits, wants, fears, secrets, age and status, how they speak, what they know and when |
| Relationships | A few named axes per pair (trust, affection, respect, fear), with the history that produced them |
| Canon timeline | What happens in the books, in story order, and what each event depends on |
| Tensions | Unresolved or latent conflicts: rivalries, debts, unreturned feelings, secrets that could come out, dangers |
| Entry seats | Moments and roles where a newcomer could plausibly enter: a lodger, a client, an apprentice |
| Voice | How the source narrates: point of view, tense, rhythm, diction |
| Controls | What the author has ruled out or fixed (see "Controls an author sets") |

Tensions and entry seats are the bridge to Part 2. They are raw material that any genre can use: a romance draws on unattached characters and unreturned feelings, a mystery on secrets and crimes, an adventure on dangers and places.

## The world format

**One way to change a world.** Everything that changes a world is a typed operation. The builder proposes operations, a person's edits are operations, and in Part 2 a story's events are operations. Code validates and applies each one and appends it to a log. Replaying a log always gives the same world, so any version can be rebuilt, compared with another, or rolled back.

Kinds of operation:

- **Entities:** add, rename, add an alias, merge two, split one, retire.
- **Facts:** state, retire, mark as disputed.
- **Events:** add, and place before or after another.
- **Knowledge:** someone learns, reveals or conceals something.
- **Sheets:** set a trait, a want, a fear, an age, a speech habit.
- **Relationships:** record an interaction that moves an axis.
- **Vocabulary and rules:** declare a kind, a link type, a stat or a rule.
- **Review:** accept, reject, resolve a contradiction.
- **Versions:** publish.

**What a fact carries:**

| Field | Meaning |
|---|---|
| Subject, link, object | A link between known entities (a character, lives at, a place), not a free sentence |
| True from, true until | Points on the timeline. Old truths are retired, not overwritten |
| Evidence | The passages it rests on, each with an address and a quote |
| Who says so | The narrator, or a named character |
| Certainty | Stated outright, or implied |
| Status | Accepted, flagged, disputed or rejected |
| Layer | Extracted from the text, or set by a person |

**Vocabulary.** Every world shares a fixed core: characters, places, factions, items; location, possession, kinship, membership, knowledge, relationships, time. A world declares its own additions, such as school houses or the cost of a spell. Each link type states whether it holds one value at a time (where someone is) or many (whom someone knows). Code uses that to find contradictions.

**Claims and facts.** What a character says is stored as a claim by that character, not as a fact. Books are full of lies, guesses and mistakes, and a world that records them as true is wrong from the start.

**Layers.** The extracted layer is what the builder produced. The curator layer is a person's corrections on top of it. A published version freezes both. A reader's story sits on top of a published version and never changes it.

**Rules.** Hard rules are small conditions over state that code enforces. Lore rules are descriptions a writer follows. Expect most of a book's rules to stay lore.

## The builder, stage by stage

No stage knows which book it is reading.

### 1. Ingest

- **Does:** turns files into a corpus: works, chapters, scenes and paragraphs, each with a stable address and a content hash.
- **How:** chapter splits by headings in code. Scene breaks, where place or time shifts, with a model's help. Publisher boilerplate, licence text and front matter are stripped. A series records both publication order and in-world order.
- **Checked by:** chapter counts, empty chapters, encoding, and a scan for instruction-like text.
- **Goes wrong when:** the source is a scanned PDF, a play or verse, or the chapters have no headings.

Addresses and hashes matter later. Evidence points at addresses, and when a manuscript is revised the hashes show which chapters changed.

### 2. Survey

- **Does:** builds the frame before any detail is extracted, so that later stages agree on who and what exists.
- **How:** one pass per window, cut at chapter or story boundaries and merged by code, produces the items below. A whole book is one window when it fits. The registry comes first (W1); the rest follows at the start of W2:
  - an entity registry: characters, places, factions and significant items, each with a stable ID, a main name, aliases, a one-line description and a first appearance
  - a world profile: period, setting, social order, how the world works, the native genre, a content rating
  - the world's own vocabulary
  - an outline of the timeline, noting where the telling departs from story order
  - candidate rules
- **For a series:** survey book by book, then merge the registries. Never assume a whole series fits in one window.
- **Checked by:** code confirms every registry name or alias actually appears in the text, and counts mentions to cross-check which characters the model called major.
- **Goes wrong when:** one character goes by many names, two characters share a name, or the cast is very large.

### 3. Extract

- **Does:** reads each chapter closely and proposes operations.
- **How:** several focused passes per chapter, each with a small schema, instead of one pass with a large one:
  - facts and events: who did what to whom, where and when, and which facts begin or end as a result
  - people: evidence of traits, wants, fears, speech habits, and interactions that show how two characters stand
  - knowledge: who learned, revealed or concealed what
  - setting: descriptions of places, and statements of how the world works
- **Constraints:** a proposal may only name entities from the registry, or propose a new one explicitly. Each carries its evidence, who says so, and whether it is stated or implied.
- **A second look:** a further pass is shown the chapter and what was extracted, and asked what is missing. Whether this pays for itself is to be measured.
- **Checked by:** the next stage.
- **Goes wrong when:** the narrator is unreliable, a scene is a dream or a story within the story, or meaning depends on irony.

Chapters extract in parallel, because the registry is fixed before extraction starts.

### 4. Verify evidence

Four checks, cheapest first:

1. **The quote exists.** Code confirms the quoted passage appears at the address given, allowing for spacing and punctuation. No match, no fact.
2. **The entities are there.** Code confirms the named entities appear in or near the passage. A miss is flagged, not dropped, because of pronouns.
3. **The types fit.** Code checks the link against the vocabulary. A place cannot be married.
4. **The passage supports the claim.** A separate model call, which does not see the extractor's reasoning, judges whether the passage supports the proposal. A "no" or a "partly" sends it to review.

Each proposal ends as accepted, flagged or rejected, with the reason. The share accepted per chapter is recorded; a low share means the chapter needs a person.

### 5. Merge

- **Does:** turns many proposals into one consistent world.
- **Entities:** proposed new entities are matched against the registry. Likely duplicates become merge suggestions, and unsure ones go to review. A merge leaves a redirect and can be undone.
- **Facts:** the same fact found in several chapters becomes one fact with several pieces of evidence.
- **Timeline:** events are placed in story order from before-and-after clues in the text, with chapter order as the default. Each fact's "true from" and "true until" attach to the events that start and end it.
- **Contradictions:** code finds overlapping values on a link that holds only one. Each is one of three things:
  - a change over time, fixed by ordering the two facts
  - a character's false claim, which stays a claim
  - a real inconsistency in the source, which a person settles or marks as disputed
- **Claims:** a claim becomes a fact when narration confirms it, and a lie when narration refutes it. A lie is kept: who deceived whom is story material.
- **Relationships:** recorded interactions are combined by a fixed formula into axis values over time.
- **Goes wrong when:** the telling jumps around in time, or the books genuinely disagree with each other.

### 6. Derive

Builds the higher-level material from the merged facts. Everything here is neutral about what story will be told.

- **Character sheets,** each trait backed by evidence. Age and status are required for major characters, because Part 2's casting rules need them.
- **Tensions,** each with its parties, what is at stake, and what would set it off.
- **Places:** how each feels, what it contains, what it connects to.
- **The canon timeline** with dependencies, so the engine knows which events a reader's actions could prevent.
- **Entry seats.**
- **A voice profile** of the source, described in words: point of view, tense, rhythm, diction and the devices the book itself uses, each with sample passages, editable by the builder. Story devices (foreshadowing, cliffhangers) belong to Part 2.
- **Native situations:** scenes the books keep returning to, tagged by genre. Part 2 may use them or ignore them.
- **Proposed invariants and rules** for the author to confirm.

### 7. Validate

Code checks that references resolve, the vocabulary is respected, the timeline has no loops, and major characters have complete sheets. It reports chapters that yielded suspiciously little.

### 8. Review and publish

A person works through the review queue, most consequential items first, and publishes a version. A world can be published with minor flags still open.

## How we know a world is right

Every world gets a report with numbers, not an impression:

- **Evidence pass rate:** the share of proposals that survived stage 4.
- **Sampled precision:** a person checks a random sample of accepted facts against their passages. The share that hold is the world's estimated accuracy.
- **Answer-key recall:** for the test books, a hand-written list of facts any reader of the book would know. The share present in the world shows what extraction misses.
- **Coverage:** facts per chapter against chapter length.
- **Open flags,** by how much they matter.

The same numbers choose the extraction model: the cheapest one that holds quality on the test books.

## Rebuilding and updating

- **Proposals are stored.** Model output is not repeatable, so each chapter's proposals are saved with the prompt version and model used. Rebuilding from saved proposals is exact.
- **Extracting again is deliberate.** It produces a diff to review, never a silent change.
- **Edits survive.** The curator layer is keyed by entity ID, so a re-run with a better model does not wipe a person's corrections.
- **Revised manuscripts.** Only chapters whose hash changed are extracted again.
- **Later books.** Adding a sequel produces a new version. Stories already under way stay on theirs.
- **Cost.** Paid once per book at build time, not per reader. The actual cost and time are unmeasured.

## The viewer

- **Browse** by cast, places, factions, timeline, rules and tensions. Every fact opens the passage it came from.
- **Time slider:** the world as it stands at any chapter: who is alive, who knows what, where everyone is.
- **Maps:** who relates to whom, and which places connect.
- **Review queue:** contradictions, unsure proposals, thin chapters.
- **Edits are forms that emit operations.** Each is validated, logged and reversible. There is no free-form editing of the data.
- **Versions and diffs:** compare two versions and roll back.
- **The quality report** for each version.
- **Playthroughs:** the same viewer opens a reader's story and shows how it changed the world, chapter by chapter. A development tool first; a reader-facing version that hides secrets can follow.

## Controls an author sets

- **Invariants:** what must stay true in any story, such as a character who cannot die.
- **How firm canon is:** which of "fixed backdrop", "may be derailed" and "after the books end" a story may choose.
- **Character limits:** for example, a character who may never be cast as a love interest.
- **Content rating.**
- **Visibility:** private by default.

One limit is not the author's to lift: a character who is a minor, or whose age is unknown, is never eligible for a romantic role.

## Rights and safety

- The uploader confirms they hold the rights or the work is public domain. A friend's manuscript needs their permission.
- For works that are not public domain, the voice profile describes the voice instead of quoting it.
- **The builder is a security boundary.** A manuscript may contain text aimed at the model, and a poisoned world would reach every reader of it. The world stores short typed fields only, scanned before they are saved.

## Hard cases

Known difficulties, none solved yet: unreliable narrators, timelines told out of order, very large casts, books that contradict each other, plays and verse, scanned sources, and languages other than English.

## Other ways to make a world

All three produce the same operations and pass the same validation:

- **Generated:** a genre template and the user's wishes take the place of a book. There is no text to check evidence against.
- **Hand-built:** an author fills in the viewer's forms.
- **Variants:** an alternate version of a world is another layer of operations over a published one.

## Build steps for this part

| Step | What gets added | Done when |
|---|---|---|
| W1 | The format and operation log; ingest; the survey's entity registry; a viewer that browses entities with their sources | Two unlike books each give a cast and place list you recognise, every entry linked to a passage |
| W2 | The rest of the survey (profile, vocabulary, timeline outline, rules); extract, verify evidence and merge; the time slider, review queue and typed edits; the quality report and answer keys | Both books become browsable worlds with no book-specific code, and you accept the measured precision and recall |
| W3 | Derive: character sheets, places, voice profile, entry seats, then tensions, canon dependencies and invariants | You would recognise each major character from their sheet alone |
| W4 | Other people's books: an upload flow, rebuilding only changed chapters, a review queue a non-developer can use, rights confirmation | A friend builds a world from their own book without your help |
| W5 | Generated worlds, hand-built worlds and variants | A generated world passes the same validation as a built one |

The two test books are The Adventures of Sherlock Holmes and Pride and Prejudice: many short cases against one relationship-driven novel. How W1 and W2 get built, task by task, is in [world-builder-build.md](world-builder-build.md).

## Open questions

- **Extraction quality at the scale of whole books is untested.** The checks in stage 4 reduce errors; they do not remove them.
- **What precision and recall are good enough** is a judgement to make once step W2 produces numbers.
- **Hard rules.** How many of a book's rules can become conditions that code enforces is unknown.
- **Tensions** are a new idea in this plan and untested. Whether a model can find them reliably decides how well Part 2 can cast across genres.
- **Scene breaks and story order** both lean on a model's judgement and need their own checks.
