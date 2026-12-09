# The journeys build: what is done and what remains

Written 9 December 2026, at main `e0dc516`. It covers the build of the two approved designs, [reader.md](reader.md) and [author.md](author.md). Nothing has been pushed.

## How it was built

- **Orchestration:** one orchestrating session. Every line of code came from implementer subagents (Sonnet 5.5), each on its own branch and worktree, with owned files and a done check. The orchestrator merged them into `build/journeys` and resolved the seams between them.
- **Review:** each landing had one Impeccable critique and polish pass (Opus) at 1440 and 390. After that, two rounds of code review by gpt-6.2-sol, then the full gates, then a fast-forward of main. Findings still open after round two were fixed without a third round, by agreement with the lead.
- **Order:** the owner changed it on 9 December, so the reader side landed first and the author side second.

| Landing | Main | Gates on the merged result |
|---|---|---|
| Design docs, and the S3 note in PLAN.md | `ca6ed48` | Docs only |
| Reader push (slices 1–6) | `561c005` | Build, typecheck, lint, 227/227 tests |
| Author push (C1–C4), with the proof fixes | `e0dc516` | Build, typecheck, lint, 349/349 tests |

Migration `0011_build_job` was applied to the shared database after it landed. It is the only schema change.

## Done: the reader

| Slice | What a reader gets | Where |
|---|---|---|
| 1. World to story to ending | Real titles on `/`: tonight's three, the same for everyone each London night, and the worlds below them. The back cover comes from the plan: question, stakes, blurb, cast, **Told** and "It begins". **Open the book** opens it on the default terms. After the bound edition comes the next title in the same world. Demonstration states moved to `/samples` | `app/page.tsx`, `app/t/[slug]/**`, `src/story/titles.ts`, `card.ts`, `shelf.ts`, `cover.ts` |
| 2. Your edition | `/t/[slug]/edition`: Short story only; close to the books or free to depart; mood; a printed-for name. Cast, note and title page redirect here. The terms reach the engine | `app/t/[slug]/edition/**`, `src/story/terms.ts` |
| 3. The world page | `/w/[world]`: the book it came from, a page set in its look, the titles, people and places, and **Ask for another** (planned for this reader alone). `/commission` redirects | `app/w/**`, `src/story/ask.ts` |
| 4. Your books | `/books`, on this device: reading now, finished, being planned. "Read it again" and "Begin a new edition" keep the old copy. Nothing on this page starts paid writing | `app/books/**`, `lib/edition.ts`, `lib/books.ts` |
| 5. Chapter one ahead | Every shelf title has chapter one and its choices written once. A reader on the default terms gets a copy with no wait and no cost | `src/story/service.ts` (`writeAhead`), `pool.ts` |
| 6. Picture covers | One picture per place a cover opens in, drawn once per world (gpt-image-2.5-flare, about $0.015 each) in the world's look, its period and its rating. The type-only cover is the fallback. There is a hard $2 cap, with each picture reserved before it is drawn. Pictures live in git-ignored `.data/plates/` and are served by `/plates/...` | `src/plates/**`, `app/plates/**`, `npm run draw-plates` |

**How a story is told** is plan data (`plan.telling`: a mode and its viewpoints), shown through one function, `tellingLine`. No copy assumes a single protagonist. Today the writer supports only "close on one character"; widening it is S3 (see PLAN.md).

## Done: the author

All author pages and actions sit behind `WORLD_EDITING=on`. With it off they are not found, and nothing of an uploaded manuscript can be read.

| Slice | What an author gets | Where |
|---|---|---|
| C1. Book to a story | **Bring in your book** (`.txt` or `.md`, up to 5 MB, three rights answers) leads to **Check we've read it right**: chapters, what was set aside, time and cost, the author's own cap (default $2.00). Then **Reading your book**: steps, chapters filling in, people found so far, and the cap and failure prompts. Then the **Overview**, and **Ready for a story**: choose the page, choose a rating, mark it ready ("Take it off the shelf" reverses it). Marking it ready plans the world's first titles and writes their chapter ones | `app/worlds/new/**`, `app/worlds/reading/**`, `app/worlds/[worldId]/page.tsx`, `ready/**`, `src/builder/job/**`, `src/corpus/upload.ts`, `src/world/ready.ts` |
| C2. Questions | One queue for flagged readings and the author's own requests. Each is worded by kind and answered on a scale, Yes/No, or "Keep all as read". Every answer has an Undo tied to that exact decision | `app/worlds/[worldId]/questions/**`, `src/viewer/questions.ts`, `src/builder/extract/answer.ts` |
| C3. People and places | Sheet-first pages, edit with Undo, "Not quite", and **This is <name>** (`entity.check`, undoable). Places add who is found there, where it sits, and "may be one place" | `app/worlds/[worldId]/people/**`, `places/**`, `src/viewer/people.ts`, `places.ts` |
| C4. The story | What happens in story order: before the book begins, and what is told later. Also ways in, unsettled matters and always true. Moving an event in time is an undoable correction | `app/worlds/[worldId]/story/**`, `src/viewer/story.ts` |

The build runner chains survey, profile, relationships, frame, facts, chronology, derive and look drafts in the Next server process, or from `npm run build-book`. Its safeguards:
- the cap is enforced at the model-call layer: each call is reserved against an output ceiling, and reservations and releases are serialised;
- one job per book, under a fenced lease;
- each stage's outcome is saved;
- a chapter counts as read only when every call it needed succeeded;
- a failed stage is retried once.

**Proof** (the C1 rule: a third public-domain book, through the pages). *The Mysterious Affair at Styles* was uploaded and checked (13 chapters, 56,380 words; estimate about $0.48). It built in about 18 minutes for $0.40 under the $2.00 cap. It got a page and a "Teens and up" rating, was marked ready, and got three titles with chapter one ahead. One of them, *The Red Envelope at Styles*, was read from `/w/the-mysterious-affair-at-styles` to its bound edition. The proof also found and fixed two bugs: `/worlds/new` was being built as a static 404, and two-line chapter headings were not recognised.

## State of the shared database

- **Ready worlds:** Holmes ("Teens and up") and Pride and Prejudice ("For everyone") were made ready by logged operations under actor `owner:journeys-build`. Styles was made ready through the Ready page.
- **Shelf:** three titles per world, each with chapter one written.
  - **Holmes:** *The Altered Order* (from an existing story), *The Silent Bindery*, *The Refuge Ledger*.
  - **Pride and Prejudice:** *The Warning at Lucas Lodge* (from an existing story), *The Spoiled Sampler*, *The Account at Hunsford*.
  - **Styles:** *The Red Envelope at Styles*, *The Order on the Board*, *The Silent Motor at Styles*.
- **Pictures:** 7 drawn, in `.data/plates/` of the main checkout and of the integration worktree. A fresh clone shows type-only covers until `npm run draw-plates` is run.

## Spend

Counted from `model_call` since 12:48 UTC on 9 December, including the owner's own reading while testing:
- **Text:** $1.54 of the $3.00 cap. The Styles build was $0.40.
- **Pictures:** $0.104 of the $2.00 cap.

## How to run it

```
npm ci
npm run db:up && npm run db:migrate
npm run build
WORLD_EDITING=on STORY_DAILY_USD=10 npm start -- --port 3457
```

- `WORLD_EDITING=on` opens the author pages at `/worlds`. Without it the builder is read-only, and uploaded manuscripts are hidden.
- `STORY_DAILY_USD` raises the existing per-day story spend limit (default $5). When that limit is reached, the reader sees "Being set" with no message.

## Remaining

### Known gaps in what landed
- After Mark ready, the first title takes 10–15 minutes, not the "about 3 minutes" the page says: plans are made one after another, then their chapter ones.
- When the daily story limit refuses a chapter, the reader sees only "Being set".
- Worlds are named after their books ("The Adventures of Sherlock Holmes", not "Sherlock Holmes's London").
- *The Retraction* is not on the shelf: its viewpoint line gives the culprit away. Proposed fix: a public "about" line written for the cover.
- An unknown `/t/<slug>` shows not-found with status 200 (streamed).
- The chapter-one memory step runs again for each reader (a small cost).
- Questions: "Skip for now" is not kept between visits.
- Memories and letters share one "told later" flag.
- Missing actions: adding an event or a way in, and dismissing a "may be one place" suggestion.
- History wording such as "Revised X extended kin of Y" comes from `src/world/describe.ts`.
- The "For everyone / Teens / Adults" suggestion is a text heuristic.
- Your books lives in one browser.

### Follow-ups from the reviews
- **Reader:**
  - Tonight's third slot can swap if two titles finish chapter one at the same instant, and removing a pick recomputes the night (B9).
  - Paraphrased clues on covers are caught only by the model's spoiler check.
  - Viewpoint per chapter (B12, with S3).
- **Author:**
  - A runner taking over after a missed heartbeat does not carry the old runner's in-memory reservations, and stage writes are not fenced (A3).
  - A crash between a stage's work and its saved outcome reruns that stage, and survey and profile calls are not reused on a retry (A4).
  - Retry happens per chapter, not per unit, and Derive is not refreshed after an upstream retry (A5).
  - A suffixed world slug could collide with another world's natural slug (A12).
  - Corrections reach stories planned after them, not the unwritten chapters of stories already begun (the copy says so).
  - The no-romance rule is enforced only from S7, when plans can have romantic roles.

### Not started (out of scope for this build)
- Author C5: Word and EPUB uploads, keeping front matter by choice, the "who has left where" question kind (needs the held stays fix).
- Reader slice 7: other ways of telling (alternating voices, a narrator, letters, time jumps). This is S3 engine work.
- Everything marked Later in both designs: accounts and sign-in, email, reading across devices, opening a world to other readers, versions, readers' stories shown to authors, revising a book (author L1–L4).
- "Begins after they end" and the Medium and Novel lengths wait for S3 plans that can honour them.

### Housekeeping
- The worktrees and `build/*` branches under `~/.local/share/opencode/worktree/086e12a83445aa629ad0ae9d586b75b45b207a47/` are still there and can be removed. Every one of them is merged into main.
- `docs/ARCHITECTURE.md` does not yet describe titles, the shelf, chapter one ahead, picture covers, the build runner or `build_job`.
