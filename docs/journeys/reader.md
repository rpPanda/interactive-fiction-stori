# The reader's journey

Designed 9 December 2026 on branch `design/reader-journey`, for the owner's approval before anything is built.

**Status, 11 December 2026 (checked against `main` at `9a4080f`).** Part of this is built. Medium and novel are offered on the world page (`app/w/[world]/rules.ts`), and a length asked for there reaches the planner (`src/story/ask.ts`); the novel gate is not run, so the longer lengths are visible but unproven. The risk lines and loss endings below describe the 9 December state, and this pass did not re-check the reading page's choices or the edition page's settings (`app/t/[slug]/read/actions.ts`). The author's journey is designed in parallel in `docs/journeys/author.md`.

It builds on two pieces of work running at the same time: the reading-page session (no risk labels, choices as story moments, the journal as a reader's record, endings that differ in tone) and the rewrite of PRODUCT.md and PLAN.md (a novel with choices, not a game). Where this journey needs the reading page to change, it says so below; it edits none of their files.

The owner's steer on scope (9 December): core first, a world and then a story set in it; email, accounts and the like are later. So the core journey here is: choose a world, choose or ask for a story, your edition, read chapter by chapter with choices, the ending and what comes next, and the books on this device. Reading across devices is under [Later](#later).

Mockups are self-contained HTML in [`docs/journeys/reader/`](journeys/reader/). Open one in a browser; each lists its states in a footer marked "Mockup notes", which is not part of the design. Screenshots of every state at 1440 and 390 wide are in `/private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/journeys/reader/designed/`, and of today's app in `…/journeys/reader/now/`. The mockups are rebuilt from `docs/journeys/reader/src/` with `node docs/journeys/reader/src/build.mjs`.

Content in the mockups: titles, hooks, characters, first sentences, chapter titles and closing paragraphs are real story-engine output from [`docs/stories-to-vet/`](../stories-to-vet/); world descriptions, people and places come from the built worlds. Pictures are the synthetic sample place plates. The reader (Ines Hart), edition numbers, dates, the author world "The Saltmarsh Line" and a few lines of back-cover copy are synthetic or drafted, and each page says which.

## The journey in short

A reader with no world in mind opens Edition of One and finds three titles ready tonight: real stories the engine has already planned, each a cover with a hook and the world it is set in, and one sentence saying what this is. Below them are the worlds, each built from a book. A world's page shows what the place is like, a page set in its look, the people and places in it, and the titles ready there; "Ask for another" plans one for this reader alone. Turning a cover over shows the question, the people, how it is told, and the story's real first sentence. Under it, one line of defaults (a short story of about 20 minutes, close to the books, told through Agnes Pell's eyes) and "Open the book": the first page is two taps from the front page. "Make it yours first" leads to one page for changing length, how close to the books, mood, and the name it is printed for. The book opens into chapter one; the reader reads, chooses at each chapter's end, and if a chapter is not ready it is set before their eyes. They can leave at any time: Your books keeps every edition on this device, with its place. At the end the book is bound with no verdict or score. If the first chapter offered another choice, one italic road-not-taken line follows; then the reader can begin a new edition first, review who can read this edition or save a private edition card. The next title in the same world is offered first; if there is none, another title from tonight's shelf is offered when available. The reader's question and quiet ways on follow.

## As it is today

Walked on `main` at `77ee908`, port 3453, with the model key disabled so nothing could be spent. The live title was not begun (it would take a plan from the pool); the reading page was walked on the synthetic sample, which runs the same page. Screens in order (`now/1440-NN-*.png`, `now/390-NN-*.png`):

| # | Screen | Today | Where it breaks |
|---|---|---|---|
| 1 | `/` Tonight's titles (01) | Three covers, all synthetic samples. A colophon of "Demonstration states" links | No real story is reachable from the front page. The only live title is the fourth cover on `/commission/titles` |
| 2 | `/t/[slug]` back cover (02, 23) | A good object: question, stakes, blurb, cast, facts | The live title says "the story can be lost, and every choice states its risk", against the 9 December direction. "And you" casts the reader as a player |
| 3 | `/t/[slug]/cast` (03, 04) | Write yourself in: name required, three optional blanks | A whole page before any reading |
| 4 | `/t/[slug]/note` (05) | Tone, length, canon | Length and canon never reach the engine (REVIEW, accepted suggestion 3); the engine plans three chapters only |
| 5 | `/t/[slug]/title-page` (06) | Name and number printed; a checklist "Casting the roles, Drawing up the plan, Checking the plan against the world, Setting chapter one", "This can take a few minutes" | The machinery is shown, and the first page waits. Live: if the pool is empty, begin says to wait while a plan is made (about three minutes) |
| 6 | Opening, `/t/[slug]/read` (07, 08) | The flood, then chapter one | Live: first words about 50 s after begin (REVIEW) |
| 7 | Choices (09) | "What does Nell do?", each choice with a risk line, a margin note of what changed | Reads like a game. Being removed by the reading-page session |
| 8 | Waiting (10, 16, 17) | Ruled blanks, "Being set", a long-wait sentence, Try again | Works, and fits a book |
| 9 | Journal (12) | Where you are, What you chose (with what it changed), What you know, People | Being reworked into a reader's record |
| 10 | Ending (18, 19, 20) | Bound edition, "Ended well" / "Ended badly", an early "Caught" ending, tonight's synthetic titles, "Begin a new edition" | Win, loss and an early end are a game's. Being removed. The onward titles are synthetic |
| 11 | Back on `/` (13) | The current book as a spine, "Chapter 2 of about 3" | Only one book is remembered. Opening another title replaces it; a finished book disappears |
| 12 | Another device (14, 15) | "Continuing from another device" exists only as a demonstration state | The edition and the story id live in one browser's storage |
| 13 | `/commission` (21, 22) | World, genre, thread, tone, length | Every commission returns the same four titles; the terms are ignored. At 1440 the four covers overflow the page and "Covers developing: 0 of 4" contradicts "these three" |
| 14 | `/books` (24) | Not found | No library |

Every reading page also carries "Other states of this page, as samples", a developer's panel.

## Gaps against PRODUCT.md and the owner's direction

Ordered by how much they block the journey:

1. **No real story from the front door.** The primary reader "arrives with no world in mind"; today they meet synthetic samples, and the one live title is behind Commission, fourth cover.
2. **Choosing a world is buried.** Worlds appear only as one option group on the commission form. Nothing says what a world is, that it was built from a book, or what stories in it are like; and asking for a story in a world returns the same fixed titles.
3. **The way to the first page is long and can stall.** Five screens (back cover, cast, note, title page, opening) and, live, a wait for a plan and then about 50 s for chapter one. Principle 3: "a good first page, quickly".
4. **The reader's terms do nothing.** Length and canon are asked and dropped.
5. **Wanting the next story has nowhere real to go.** The ending's onward covers are synthetic.
6. **No library.** A second book replaces the first; finished books vanish. Success is "they finish a short story and want to start another", which needs somewhere their books live.
7. **Game language in the way in.** "Can be lost", "states its risk", "And you" (the book itself is being fixed by the reading-page session; the back cover and catalogue copy still say it).
8. **Developer surfaces in the reader's path.** Demonstration states on the front page and under every reading page.
9. **Nothing carries a story to another device** (PRODUCT: "a story has to continue from one to the other"). Deferred by the owner; see [Later](#later).

## The journey as designed

| Step | The reader | Screen | Mockup | Exists or new |
|---|---|---|---|---|
| 1 | Arrives with no world in mind | Tonight's titles, `/` | [01-front.html](journeys/reader/01-front.html) `#first` | Exists; changed |
| 1b | Comes back on this device | The same page, their book in progress standing first | 01-front `#returning` | Exists; changed |
| 2 | Chooses a world, and a story in it or asks for one | A world, `/w/[world]` | [02-world.html](journeys/reader/02-world.html) `#holmes`, `#asked`, `#slow`, `#author` | New; replaces `/commission` |
| 3 | Turns a cover over, and can open it from there | The back cover, `/t/[slug]` | [03-back-cover.html](journeys/reader/03-back-cover.html) | Exists; changed |
| 4 | Optionally makes it theirs | Your edition, `/t/[slug]/edition` | [04-edition.html](journeys/reader/04-edition.html) `#ready`, `#terms`, `#opened` | New; replaces cast, note and title page |
| 5 | Opens the book, reads the first page | Opening flood, then the reading page | Reading page (other session) | Exists |
| 6 | Reads chapter by chapter, choosing after each | Reading page | Reading page (other session) | Exists, being changed there |
| 7 | Waits for a chapter | Ruled blanks and "Being set" | Reading page | Exists |
| 8 | Reaches the ending | Bound edition, then the next title | [05-ending.html](journeys/reader/05-ending.html) | Exists; what follows the bound edition is new |
| 9 | Leaves and comes back here, wants the next story | Your books, `/books`, on this device | [06-library.html](journeys/reader/06-library.html) `#device`, `#empty` | New |

### Step by step

**1. Arriving.** Tonight's shared shelf shows every eligible title in a horizontal row, with no fixed cap on its size. Each caption gives kind and world ("Mystery · Sherlock Holmes's London") and length as time, "From about 20 minutes" (the five real stories ran about 4,400 words in three chapters). On a first visit one sentence above the covers names both paths: choose a ready title from tonight's shared shelf, or start your own in a world; every story offers a choice at the end of each chapter and a proper end. Below the fold, the worlds section is the second path: one ruled row per world with its picture, the book and author it was built from, two lines from its profile, how many stories are ready and who it is for. Opening a world lets the reader choose a ready title or ask for a personal story planned from that world. An author's world (W4) sits in the same list, "a novel shared by its author". The colophon keeps one link, Your books; the demonstration states move to `/samples`. A returning reader sees their book in progress spine-out before the covers, as today, and "Your books" in the masthead carries a count.

**2. Choosing a world, and a story in it.** The world page is the imprint's page about a series: the world's name; the book and author it was built from; its setting and period from the profile; three facts (kind of stories, who it is for, the book's status: public domain, or shared by its author with the readers they invite). Beside them, one page set in the world's own look with the real first lines of an edition, so the reader sees what reading here is like. Then Ready to read (the titles in this world, captioned by whose story it is), People you may meet ("as the book has them"), and Places. "None of these? Ask for another" plans a title for this reader alone: a blank cover develops in place ("Its first chapter is ready in a few minutes. If you go, it waits in Your books"; the time follows the story's length: a few minutes, about a quarter of an hour, a longer while), and if it takes longer the line says so and where it will appear. This replaces `/commission`; genre and a second thread return with S7, when there is more than mystery.

**3. The back cover.** The same object, with content from the plan: question, stakes and blurb; the cast without "And you"; a new fact, **Told**, saying how the story is told ("Through Agnes Pell's eyes"), because point of view and form belong to the story, like its plot; "It begins" with the story's real first sentence; no losing and no stated risk. Under it, the defaults as one printed line ("A short story of about 20 minutes, close to Doyle's stories, told through Agnes Pell's eyes") and **Open the book**, so most readers go from the front page to chapter one in two taps. "Make it yours first" leads to step 4.

**4. Your edition.** One page instead of today's three, on the title page's layout (the cover beside a title page being set), and every field already has a value:

- the terms as one printed line with Change, which opens Length, How close to the books ("Close to Doyle's stories", "May depart from them", "Begins after they end") and Tone, as the existing printed option groups;
- How it is told, printed, not editable: it is the story's;
- Printed for, the reader's own name, optional, and the edition number as a blank rule until the book opens.

Open the book prints the number on the cover and the page, then the existing opening flood runs into chapter one.

**5 to 7. Reading, choosing, waiting.** The reading page as the reading-page session is making it. A choice after a chapter belongs to whichever character the story is with at that point, or to where the story goes. What this journey asks of the page is listed under "What the reading page must change".

**8. The ending.** The bound edition keeps the ending in the story's own words, with Contents and the colophon "One copy, printed for …"; there is no verdict or score. If the first chapter offered another choice, one italic line follows: "A road not taken: “…”." The first action is "Begin a new edition", followed by the owner's "Review who can read this edition" link and a private edition card with only the title, imprint line, number, finish date and world name. The next title in the same world is offered first; if there is none, another title from tonight's shelf is offered when available. Then come the sample-sharing link, "Would you read another?" for the owner, and the quiet ways on: Browse tonight's titles, Your books and, for a real title, "Your world in <world>, as this story left it".

**9. Your books.** `/books` holds every edition opened in this browser: a bookplate ("Printed for Ines Hart. Three editions since 2 December. One finished. Kept in this browser, on this device."); Reading now, each with cover, number, world, the character it follows, "Chapter 2 of about 3" and "Last read yesterday at 23:10. Your place is kept", or "Chapter three is ready for you"; then Finished, with the ending's line, "Read it again" and "Begin a new edition". A title asked for on a world page appears here while it is planned. Empty, it says what will appear and shows tonight's titles. No account is needed.

**9a. "Email me once when this is ready" (O4).** Only a signed-in reader whose address is verified sees an unchecked box above "Ask for a story"; a signed-in reader without a verified address sees "Verify your email to get a ready email" linking to Account, and a signed-out reader sees nothing. Verification is on demand and never part of sign-up: Account's "Send verification link" mails a one-use link (an hour; three requests in ten minutes) to `/email/verify`, where one button confirms the address. A reset link does not verify an address. Ticking the box is consent for that one request, kept on the request with the address that was verified when it was made. While the request is planned, and while it waits as ready to open, Your books says "We'll email you when it is ready" with "Cancel ready email". Cancelling works only until the send begins. When the request is ready the server claims one attempt, rechecking that the request is still the reader's, consent stands, the address is the one consented to and still verified, the account exists, and the world is still ready and open to them. The message is neutral text, a link to `/sign-in?next=/books` (the existing safe return), with no title, prose or marketing. A mail failure never fails the story, and an attempt whose outcome is unknown is never sent again: the reader sees "could not be sent" and opens the book from Your books.

## Decisions taken in this design

Each was sent to the lead as one line, and later changed where the owner steered.

1. The front page shows real titles from the plan pool; synthetic titles leave the reader's path. Covers take a place picture from the title's world, type-only until those exist.
2. A world page replaces `/commission`; genre and thread wait for S7.
3. The back cover opens the book on defaults; Cast, Note and Title page become one optional page, Your edition.
4. How a story is told (whose eyes, by turns, a narrator, time jumps) is part of the story, shown on its back cover and Your edition, and not chosen or renamed by the reader. The owner's steer of 9 December replaced the first version, in which the reader renamed the protagonist.
5. The back cover shows the real first sentence and drops losing and risk.
6. A library at `/books`, on this device only.
7. After the bound edition, the reader's new-edition action comes first, with the optional road-not-taken line above it and owner-only sharing and a private edition card beside it; the next title in the same world is offered first, then a title from tonight's shelf if needed, followed by the owner's question and quiet ways on.
8. Demonstration states move to `/samples`.

New words for the product, flagged rather than settled: **Your books** (the library) and **Your edition** (the page for changing the terms). PRODUCT.md's term list has neither.

## The design critique

One pass, Impeccable's critique method: Assessment A by an Opus reviewer on every page and state at both widths, Assessment B by the mechanical detector. A scored the set 23 of 36 on Nielsen's heuristics and judged it specific to this product ("reads as a small press, not a game"), with copy as its weakest part. Applied:

- **One fact everywhere.** Captions give the cover's own length (its chapter count or range), matching the back cover; one edition number per book across pages; the returning reader's book is not also a fresh title on the same shelf.
- **No engine words.** "Canon" became "How close to the books", "Told tense" became "and tense", "Mood" became "Tone", "Rated 12+" became "For 12 and over", "titles ready" became "stories ready".
- **One threshold, not two.** The back cover opens the book on defaults; Your edition is optional.
- **The ending ends in a next book, not a menu.** Six onward options became one featured title and quiet links.
- **Rules, not boxes.** The dashed "Ask for another" box became a ruled slot; the page proof lost its shadow (it is not a book); one ink button per page in Your books; the chapter squares, which read as a progress bar, were dropped.
- **A missing state.** "Ask for another" taking longer.
- **From the detector:** placeholder text raised to 4.5:1 on greyboard; ink-2 text on a yellow cover (a class clash) fixed; the library's page heading is now a real heading; a skipped heading level on the world page removed.

Not applied: the detector's off-scale type sizes (they are the system's own sizes, recorded in DESIGN.md's prose but not its token ramp), the masthead band read as a "side tab", and the kit faces on the world page's page proof (a book object, like a cover). The card findings went with the card.

## Questions only the owner can answer

1. **Tonight's titles, the same for everyone each night?** With real titles, many readers then share a premise; each edition still differs by its choices. Recommended: yes.
2. **Spend for a quick first page and real covers:** writing chapter one ahead for each title on the shelf (a chapter costs roughly $0.03 at today's rates) and drawing one picture per place, once per world. Approve?
3. **Until S3 plans longer stories, may the edition page offer only "Short story"?** Settled in the design-review batches: Short story, Medium and Novel are all offered, and a longer story takes longer to plan. Showing Medium and Novel before the engine can plan them would repeat today's dropped terms. Recommended: yes.
4. **Going back to an earlier choice** stays undecided in PRODUCT.md. This design offers "Read it again" (the same edition from the start) and "Begin a new edition", and no rewind. Keep it so for now?

## What the reading page must change

For the reading-page session, in its files (`app/t/[slug]/read/*`):

- **After the bound edition,** show a first-choice road not taken when the offered choices support it, then put "Begin a new edition" first, followed by owner-only sharing and the private edition card. Show the next title in the same world first, then another title from tonight's shelf if needed; always keep the owner's "Would you read another?" question and the quiet links to tonight's titles and Your books, plus the real title's world page. The ending remains story text, with no verdict or score.
- **Arrival from the back cover or Your edition** instead of the title page.
- **No developer panel.** "Other states of this page, as samples" and "Sample prose, synthetic" stay only on `/samples` routes.
- **The way out** in the running head reads "Your books" once the reader has more than one book.
- **Choices name whoever the story is with,** not a fixed protagonist, once the engine writes more than one point of view.

## Build plan

Sizes: **S** under a day, **M** one to three days, **L** more. Slice 1 is the smallest journey that works end to end, world to story to ending; each later slice deepens one step.

| Slice | What the reader gets | Needs from the engine or database | Size |
|---|---|---|---|
| **1. World to story to ending** | `/` lists the built worlds, each with its ready titles (real, type-only covers). A back cover from the plan with Open the book on defaults (short, close to the books, tense, printed for "a reader"). The existing reading page. After the bound edition, the next title from the same world. The synthetic catalogue and demonstration states move to `/samples` | A title per ready plan: slug, title, hook, question, cast with public parts, how it is told (the plan's protagonist and person), from `story_plan_pool`. Two new plan fields, a back-cover blurb and stakes, through the plan's existing spoiler check. Begin copies a plan rather than consuming it, so a title can be opened by many readers; the pool kept at three or more per world | M |
| **2. Your edition** | `/t/[slug]/edition` replacing cast, note and title page (old routes redirect); Make it yours first on the back cover | `begin` takes length, canon, mood and the printed-for name (REVIEW, accepted suggestion 3). Lengths beyond short wait for S3 (question 3) | M |
| **3. The world page** | `/w/[world]` with profile, a page set in its look, titles ready, people, places; Ask for another; `/commission` redirects. Tonight's three titles and the worlds list on the front page | Published worlds and who may see them (decided with the author journey), the profile's setting and period, the major cast with a short spoiler-free public part from their sheets, places, and "plan one now for this reader" with a pending title | M |
| **4. Your books, on this device** | `/books`: reading now, finished, a planned title while it is made; the front page's spine and the masthead count read from it | Every `eoo:edition:*` record in this browser, not only the current one, with progress and the ending's line from `read(storyId)`. No new table | M |
| **5. A quick first page** | Chapter one is already set when the book opens | Write chapter one for each title on the shelf with the protagonist placeholder plans already use (`PROTAGONIST` in `src/story/pool.ts`) and the default mood; a changed mood writes it fresh and the reading page's being-set shows the wait. Spend: question 2 | L |
| **6. Covers from the world's pictures** | Each cover shows the place its story opens in | A plate per place, drawn once per world in its look's art direction (the W3 extra "native situations and place plates"); the plan names its opening place. Spend: question 2 | M |
| **7. Other ways of telling** | Back covers and Your edition say "By turns, through Agnes Pell and Inspector Lestrade", "Told by Dr. Watson", "Across twenty years"; choices name whoever the story is with | Engine work beyond S3's plans: point of view and form as plan data, the director's brief per point of view, and the writer and the choices following it. Today every story is written through one character's eyes | L |

## Later

Deferred by the owner on 9 December ("email and all of that... later questions"). Not in the build slices, and no mockups:

- **Reading across devices.** A reader's books and their place in each, on any phone or laptop. Needs an identity for the reader and the place saved on the server (today the chapter and passage reached live in the browser).
- **Accounts,** and the things that hang on them: a way to sign in (an emailed link was the first idea), claiming the books already in a browser, and S4's per-reader cost caps.
- **The reading page's "You last read this on another device"** line, which exists as a sample, becomes real only with the above.

## Not verified, and risks

- The live title was not begun, to spend nothing; the reading page was walked on the synthetic sample. Real waits (50 s to the first paragraph, about three minutes for a plan) are REVIEW's figures, not measured here.
- Reading times are estimated from five real stories of about 4,400 words.
- Back-cover blurbs and stakes do not exist in plans today; the mockup's are drafted from the real story.
- Making a plan shareable by many readers (slice 1) changes how the pool is consumed and how recent plans avoid repeats; the engine session should confirm it fits S3.
- The mockups were checked at 1440 and 390 for layout and overflow, and once by the detector; keyboard behaviour and band-colour contrast were not audited (no accessibility standard is chosen).
