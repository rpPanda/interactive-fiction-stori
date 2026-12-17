# The journeys build: what was built, how it works, what remains

As of main, 9 December 2026. Covers the two approved designs, [reader.md](reader.md) and [author.md](author.md).

## What was built, and how it works

### A world is ready for a story

- **What:** a world can be told stories in only once it has a rating and a page (a look).
- **How:**
  - Three logged world operations: `world.rating.set` (everyone / teens / adults), `world.ready`, and `world.unready` ("Take it off the shelf").
  - The reducer refuses `world.ready` unless a rating and a look are set.
  - `src/world/ready.ts` reads the latest of these operations straight from the operation log, without replaying the world. That gives `readiness(worldId)` and `readyWorlds()`, and every reader-facing list goes through them.
  - Beginning a story and asking for a title re-check readiness inside their own transaction, under the world's row lock, so neither can slip past "Take it off the shelf".

### Titles: real stories on the shelf

- **What:** what a reader sees on `/`, on a world page and on a back cover is a real story plan, not a catalogue sample.
- **How:**
  - A title is a free row in `story_plan_pool` whose plan carries `stakes`, `blurb` and `telling`.
  - `telling` is how the story is told: a mode plus a list of viewpoints, with "close on one character" the only mode today. One function, `tellingLine()`, turns it into the line readers see ("Through Eliza Fenwick's eyes"). No copy or data shape assumes a single protagonist.
  - The planner invents the viewpoint character per plan. The world's rating reaches the planner and the writer as one line each.
  - A title is listed only once its public text passes two spoiler checks and its chapter one is written. The public text is everything shown: title, hook, question, stakes, blurb, cast parts, viewpoint line and first sentence. A check in code catches any clue, secret, later beat or ending, and the model's spoiler check runs too.
  - `src/story/titles.ts` builds every read: `titleBySlug`, `titlesInWorld`, `readyWorldsWithTitles`, `worldPage`, `nextTitle`, and slugs that stay distinct when two worlds share a name.
  - **Tonight's three:**
    - The same for every reader each London night, ranked by a hash of the date.
    - Picked from titles listed before the night began; a short night fills with titles listed during it, oldest first, so earlier picks never change.
  - **Stories already written:** `npm run shelve -- --story <id>` turns an existing story into a title. It writes a cover (blurb and stakes) from public parts only, re-checks it, and reuses the story's chapter one.

### Beginning a story

- **What:** many readers can open the same title, and the first page shows at once.
- **How:**
  - `begin(slug, terms, beginKey)` copies the title's plan into a new taken row and story, so the title stays on the shelf.
  - The same begin key always gives the same story, even under concurrent requests. The hourly limit on begins still holds.
  - **Chapter one ahead:** each title keeps a template story, created with actor `shelf`, whose chapter one and choices are written once under the budget (`writeAhead`). A reader who begins on the title's default terms gets those rows copied, with no wait and no model call. Any other terms write chapter one fresh.
  - **Terms (Your edition):**
    - Short only; close to the books or free to depart; mood; a printed-for name.
    - Closeness reaches the writer as one line. The printed-for name is stored with the story and never sent to a model.
    - "Begins after they end" and other lengths are refused until S3.
  - The pool is kept at three titles per ready world. Only listed titles count toward that.

### Ask for another

- **What:** on a world page, a reader can ask for a title planned for them alone.
- **How:**
  - An ask is a pool row with begin key `ask/<key>`, taken from the start, so it is never on the shelf.
  - It moves from planning to ready (once chapter one is written) or to failed. The planning runs in the background under the budget and the hourly limit, re-checking readiness before each paid step.
  - The reader's browser keeps the ask. Your books and the world page both turn it into a normal book when it is ready.

### Picture covers

- **What:** one picture per place a cover opens in, drawn once per world and never per reader.
- **How:**
  - `src/plates` matches the plan's opening place against the world's places and aliases.
  - It draws with gpt-image-2.5-flare through plain `fetch`, square, webp, medium quality, using the world's look and its period ("nothing built after that time").
  - The prompt keeps the content rules first and last, and the place text in escaped reference blocks. No faces, nothing named, and a rating line.
  - Spend is recorded in `model_call` (stage `plate`). Each picture reserves a fixed $0.06 before it is sent, against a $2 cap, under one database lock, so two draws can't both pass the cap or draw the same place.
  - **Files:**
    - Stored in git-ignored `.data/plates/<world>/<place>.webp`, with a sidecar recording the rating it was drawn under.
    - Served by `/plates/...` with revalidation; a picture with no sidecar, or one drawn under a looser rating than the world's current one, is hidden.
    - The picture's address changes when its file changes.
  - The type-only cover shows whenever there is no picture.
  - `npm run draw-plates` draws missing ones, with `--dry-run`, `--redraw` and `--backfill-ratings`.

### The reader's pages

- **`/`:** tonight's three covers, and below them the worlds, each with its book, setting, title count and who it is for. A returning reader's book stands first.
- **`/w/[world]`:**
  - What the world is, from its profile, and a page set in its own look with a real first sentence.
  - Its titles, people and places as the book has them.
  - Ask for another, which develops in place.
  - It replaces `/commission`.
- **`/t/[slug]`:**
  - The back cover: question, stakes, blurb, cast, **Told**, "It begins".
  - The default terms as one printed line, then **Open the book**, or **Make it yours first** to `/t/[slug]/edition`.
- **`/t/[slug]/read`:**
  - The reading page, in the world's look.
  - The choice heading names whoever the story is with, from `telling`.
  - After the bound edition comes the next title in the same world, then tonight's titles and Your books.
- **`/books`:**
  - Every edition in this browser, read from `localStorage`: reading now, ready for you, being planned, finished.
  - "Read it again" and "Begin a new edition", which saves the old copy before replacing anything.
  - It reads progress through a read-only action, so it never starts paid writing.
- **`/samples`:** the synthetic catalogue and demonstration states, moved out of the reader's path.

### Bringing a book in and building its world

- **What:** an author uploads a book and watches it become a world. The author pages sit behind `WORLD_EDITING=on` and, since the invitation work, behind the author role (a reader gets 404); with the switch off they are not found, and an uploaded manuscript's world is neither listed nor readable.
- **How:**
  - **Upload (`/worlds/new`):** `.txt` or `.md`, up to 5 MB, treated as untrusted.
    - The parser divides it into chapters. Markdown headings become divisions, and two-line "CHAPTER I." / title headings are recognised.
    - Contents lists and front matter are set aside.
    - An unreadable file gets one plain sentence saying why.
    - The three rights answers map to the two stored values; the exact answer is kept on the job.
  - **Check (`/worlds/new/[work]`):**
    - What was found and set aside.
    - Time and cost estimated from the word count, calibrated on Pride and Prejudice.
    - The author's cap, $2.00 by default.
  - **Build (`build_job`, migration 0011):**
    - The runner chains survey, profile, relationships, frame, facts, chronology, derive and look drafts.
    - It runs in the Next server process (started on Start, resumed by the reading page's poll) or from `npm run build-book`.
    - One job per book, held by a fenced lease.
    - Each stage's outcome is saved. A chapter counts as read only when every call it needed succeeded. A failed stage is retried once, and a retry that adds records reruns the stages after it.
  - **The cap:** enforced at the model-call layer (`src/llm/budget.ts`).
    - Each call reserves against an output ceiling and a byte-based input bound.
    - Reservations and releases are serialised.
    - When the cap is reached the job pauses. "Carry on to $X" applies exactly the offer that was shown, once. "Stop here" keeps what was read.
  - **Reading your book (`/worlds/reading/[job]`):** the steps in plain words, chapters filling in, minutes and money so far, and the people found so far.
  - **Prompts:** text from the book reaching builder prompts is escaped as data.

### Correcting the world

- **Overview (`/worlds/[id]`):** who is named where, places, how the book sounds, and what is left before a story can be told.
- **Questions:**
  - One queue for flagged readings and the author's own requests ("Say it in your own words", "Not quite").
  - Each is worded by kind, in code.
  - Answers: on a scale for feelings, Yes/No, or "Keep all as read" for doubts about strength only.
  - Each answer is one undoable edit. Its Undo is bound to that exact decision, and refuses if a later answer superseded it.
  - Grouped into those that shape stories and those that can wait.
- **People and Places:**
  - The sheet first, each line with its passages. Edit with Undo, and "Not quite".
  - **This is <name>** is `entity.check`, a new undoable operation.
  - Places add who is found there and where it sits, and suggest when two entries may be one place (merge with Undo).
- **The story:** what happens in story order, with what happened before the book and what it tells later. Moving an event is an undoable `event.revise`. Also ways in, unsettled matters and always true.
- **Ready for a story:**
  - **The sign-off sheet:** rights, questions (optional), main people checked (optional), the page shown as real pages, the rating with the book's own reading and a suggestion, always true, and the no-romance rule.
  - **Mark ready:** it plans the first titles and writes their chapter ones.
  - "Take it off the shelf" reverses it.
  - A correction reaches new stories when the author publishes a version (next section); until one is published, it reaches stories planned or begun after it.

### Versions: what a story reads of its world

- **What:** a story reads the world as it stood when it was planned or begun, never the live world, so a correction never reaches a story half-way through. An author decides which version new stories read.
- **How:**
  - **The pin:** `story.world_seq`, and `story_plan_pool.world_seq` for a plan made ahead. `pinFor` (`src/world/snapshot.ts`) gives the seq of the latest published version, or the world's current seq while none is published. A plan copies its pin to the story begun from it.
  - **What reads it:** the writer, the grader, the planner's material and its casting (`loadCastingMaterial`), the world's page and cards (`src/story/titles.ts`), and the place a cover picture is drawn for (`src/plates`). Each reads the snapshot at the pin (the world replayed to that seq, kept in `world_snapshot`). A row with no pin (made before pins) reads the live projection.
  - **Publish:** the Ready page has a Versions section: "Publish this version" with a name, the versions published so far with their dates, and "Roll back to this version". It is `version.publish`, an operation of its own (never in a batch); the author or superadmin who may edit the world may publish, as for every edit form. Publishing with nothing changed since the version in use is refused.
  - **Roll back:** `version.publish` with `of`, the seq of an earlier published version. Nothing is deleted; `pinFor` returns that earlier seq, so stories begun from then on read it. A later publish moves on again.
  - Stories already begun keep the version they began with. A title opens a new edition only if it was planned against the version in use (or a state equal to it as far as a story reads); otherwise it leaves the shelf and the refill makes a new one.

### Where it stands now

- **Ready:** Holmes ("Teens and up"), Pride and Prejudice ("For everyone"), and *The Mysterious Affair at Styles* ("Teens and up"). Styles was uploaded and built through the pages: 13 chapters, about 18 minutes, $0.40.
- **Titles:** three per world, each with chapter one written.
- **Pictures:** seven drawn, stored in `.data/plates/` of the main checkout.
- **To run:** `npm run build`, then `WORLD_EDITING=on STORY_DAILY_USD=10 npm start -- --port 3457`. `STORY_DAILY_USD` raises the existing $5-a-day story limit.

## What remains

### Gaps in what landed
- After Mark ready, the first title takes 10–15 minutes, not the "about 3 minutes" the page says: the three plans are made one after another, then their chapter ones. Plan and write them in parallel, or list each title as soon as its own chapter one exists.
- When the daily story limit refuses a chapter, the reader sees only "Being set". Say why, and when it will come.
- Worlds are named after their books ("The Adventures of Sherlock Holmes", not "Sherlock Holmes's London"). This needs a world name or display-name operation.
- *The Retraction* stays off the shelf because its viewpoint line gives the culprit away. Give shelved titles a public "about" line written for the cover.
- An unknown `/t/<slug>` shows not-found with status 200 (streamed).
- The chapter-one memory step runs again for each reader. Copy its facts with the chapter.
- Questions: "Skip for now" is not kept between visits.
- Memories and letters share one "told later" flag.
- Missing actions: adding an event or a way in, and dismissing "may be one place".
- History wording such as "Revised X extended kin of Y" comes from `src/world/describe.ts`.
- The rating suggestion is a text heuristic.
- Your books lives in one browser.

### Follow-ups from review
- **Reader:**
  - Two titles finishing chapter one at the same instant can swap tonight's third slot, and removing a pick recomputes the night. Fix by assigning each night's slots once, under a lock.
  - Paraphrased clues on a cover are caught only by the model's spoiler check.
  - Choices name one viewpoint per story; per-chapter viewpoints come with S3.
- **Author:**
  - A runner taking over after a missed heartbeat does not carry the old runner's in-flight reservations, and stage writes are not fenced.
  - A crash between a stage's work and its saved outcome reruns that stage. Commit them together. Survey and profile calls are also not reused on a retry.
  - Retry happens per chapter, not per unit, and Derive does not refresh sheets after an upstream retry.
  - A suffixed world slug could collide with another world's natural slug.
  - Publishing or rolling back takes the shelf titles planned against another version off the shelf (they open no new edition), and the refill plans new ones against the version in use. Editions already begun keep their version.
  - A pinned story's reading page and font links wear the kit at its version pin, so a later save does not change it (`tests/reading-first-paint.test.ts`). Stories begun without a pin still read the live look.
  - Whether a world is on the shelf, and the rating a title shows and a cover picture is checked against, are read live, by design: taking a world off the shelf or tightening its rating takes effect at once. The writer reads the rating at the story's pin.
  - The no-romance rule is enforced only from S7, when plans can have romantic roles.

### Not started
- **Author C5:** Word and EPUB uploads, keeping front matter by choice, and the "who has left where" question (needs the held stays fix).
- **Reader slice 7, other ways of telling:** alternating voices, a narrator, letters, time jumps. This is S3 engine work.
- **With S3:** the Medium and Novel lengths, and "Begins after they end".
- **Later in both designs:** accounts and sign-in, email, reading across devices, opening a world to other readers, readers' stories shown to authors, revising a book.
- **Docs:** `docs/ARCHITECTURE.md` does not yet describe titles, the shelf, chapter one ahead, picture covers, the build runner or `build_job`.
- **Clean-up:** the merged worktrees and `build/*` branches from this work can be removed.
