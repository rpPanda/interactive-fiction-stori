# The author's journey

Design for phase 1, written 9 December 2026 on branch `design/author-journey`. Nothing here is built. It stops for the owner's approval before any code changes.

**Status, 11 December 2026 (checked against `main` at `9a4080f`).** Part of this is built. A book can be brought in on screen: the upload form asks the three rights answers (`bringIn` in `app/worlds/book-actions.ts`), and the build runs as a queued job (`src/builder/job/runner.ts`). Starting a build checks the work's owner (`authorizeWork`). The output check (H3 and J2) is on main for stories begun with the author controls. The "today" points that say there is no upload or no rights step describe 9 December. Not re-checked here: the mockups' screens and how usable the review queue is for a non-developer.

The author is anyone with their own book. **The core journey, built first:** they bring the book in, watch it being read (progress and cost), recognise and correct the world that comes out (questions, people, places, the story), and mark it ready so a story can be told in it. Today every step of that is a developer's job. **Later,** once accounts exist: a public way in for authors, opening a world to other readers with versions, seeing the stories readers make, and bringing in a new draft. Those are designed and kept (section 5) but are not in the build slices. This follows the owner's steer of 9 December: "Just focus on getting the world ready and then story based on the world, like those two experiences first, and then we can expand based on where we are at."

**Mockups:** [`docs/journeys/author/`](author/), starting at [`index.html`](author/index.html): nine core screens `01`–`09`, four later ones `L1`–`L4`. Each file is self-contained (fonts inlined) and works at 1440 and 390 wide; open it in a browser. Pride and Prejudice stands in for an author's own book: its passages, people, findings, counts and costs are real, from its build on 9 December 2026. Everything else (later dates, edition numbers, allowances, a new draft's changes) is synthetic and labelled on the page.

**Screenshots of today** are in `/private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/journeys/author/now/` (`1440-*.png`, `390-*.png`), of the mockups in `…/journeys/author/designed/`. They are working files, not committed.

**Who is an author (10 December 2026).** The author side is not for everyone who signs up. Readers are the default and never see it. An author is made by the superadmin's invitation (a link the superadmin sends; the invitee makes an account or signs in with that address and accepts) or by promotion, and builds on their own key unless the superadmin lets them use the site's. See `docs/AUTH.md`, "Revised 10 December 2026".

## 1. The journey today

Walked through on the running app (port 3455, `WORLD_EDITING=on`, model keys unset so nothing could spend), against the Pride and Prejudice world (`902907b5`).

| # | Step | What the author meets | Screenshot (`now/`) | Where it breaks |
|---|---|---|---|---|
| 1 | Arrive | The reader's shelf at `/`. Nothing on it leads to worlds or to making one; `/worlds` is reached only by typing it | `01-home`, `02-worlds` | **Dead end.** No way in for an author. The worlds list's empty state says "Ingest a book with `npm run ingest`" |
| 2 | Bring the book in | No screen. `npm run ingest -- <file> --rights public_domain_us\|uploader_confirmed` reads UTF-8 text only (Project Gutenberg or plain) | `03-terminal` (reconstructed from `scripts/`) | **Needs a developer.** No upload, no Word or EPUB, rights is a command-line flag, no owner, nothing private |
| 3 | Watch it build | No screen. Nine scripts in order (survey, profile, relationships, frame, facts, chronology, derive, quality, then a dev server), the world id copied from one to the next. Cost is visible only in the `model_call` table | `03-terminal` | **Needs a developer.** No progress, no estimate, no cap; a failure is a stack trace. Measured on this book: about $1.00 and roughly 30 minutes |
| 4 | Recognise the world | Map: a presence chart of 67 people across 61 chapters with five kind tabs and four status glyphs. Entity page: names and mention counts first, "Added by The survey (extracted layer), operation 161", the character sheet far down. Pair, Timeline, Material ("Entry seats", "Tensions"), Profile | `04-map`, `06-entity-elizabeth`, `07-pair-elizabeth-darcy`, `08-timeline`, `09-material`, `10-profile` | The chart is strong and stays. Everything else is ordered for the person who built the builder: internal words, record ids, the sheet (what stories actually use) below the plumbing. Nine tabs of equal weight, no sense of what to do first |
| 5 | Correct it | Edit forms only when the server runs with `WORLD_EDITING=on`. "Ask for a change" on every page feeds a separate Proposals tab. Review lists flagged items with "Doubted because the judge found it partly: …" and Accept / Reject on each | `11-review`, `11b-review-with-flags` (127 items, a scratch build of this book), `11c-review-claims`, `12-proposals` | **Not usable by a non-developer.** Two queues for one job; items are claims in the builder's terms ("Elizabeth Bennet → Mr. Darcy: trusts, respects"), the judge's doubt is the only context, no grouping or bulk action, no "skip". On the real world the queue is empty because agents decided it with `npm run review:apply` |
| 6 | Judge quality | Quality: sampled precision, answer-key recall ("run `npm run quality -- --world 902907b5-…`"), evidence pass rate, coverage. Report: tokens, windows, model calls | `14-quality`, `15-quality-sample`, `05-report` | Developer measures. Answer-key recall needs a hand-written key per book, which no author's book has |
| 7 | Choose the look | A list on Profile: "Gilda Display headings, EB Garamond text; ink #1c1316 on #e9d3cc" | `10-profile` | Hex codes and font names instead of the page itself |
| 8 | Decide it's ready, publish | Nothing. `version.publish` exists; no page or script calls it. The rating is a paragraph in the profile, not a setting; there is no visibility setting | — | **Missing when this was walked through.** Stories read the live world, so an edit reached a story half-way through. **Built 10 December 2026:** the Ready page's Versions section publishes a version and rolls back to an earlier one; stories read the published version and keep it |
| 9 | See readers' stories | Nothing. Two stories exist in this world's database rows; no page shows them to the author | — | **Missing when this was walked through.** **Built 10 December 2026:** a reader's edition opened to everyone is read at `/e/<id>`; the author takes it down from there (see Author controls below) |
| 10 | Update when the book changes | Nothing. Ingesting a changed file makes a new work; extraction refuses to read a part twice | — | **Missing** |
| — | History | Every operation with its sequence number and actor ("Revised Mr. Collins extended kin of Kitty · builder:review") | `13-history` | Useful and honest; reads as a log, not as "what changed in my world" |

**Book or game?** The author side has no game vocabulary in the reader's sense, but it reads like a tool for engineers of a narrative system: "entry seats", "tensions", "invariants", "moments", "pairs", "material", "judge", "layer", "operation". An author thinks in people, chapters, scenes and what is true in their book.

## 2. Gaps, most blocking first

Against PRODUCT.md (principle 5: "the builder can see and correct everything"; uploaded books private, rights confirmed), plan/world-creator.md's W4 ("a friend builds a world from their own book without your help"), and the owner's direction of 9 December. The core gaps come first; the later ones are listed apart.

**Core**

1. **No way to bring a book in without a terminal.** No upload, no rights step on a screen.
2. **No build runner.** Nine scripts by hand; no progress, no estimate, no cost cap, no resume.
3. **Nothing makes a world one a story can be told in.** The story start finds a world by the name of a fixed catalogue title; a new world cannot host a story, and nothing plans its first stories ahead.
4. **The review queue is not usable by a non-developer**, and it is split in two (Review, Proposals). This is W4's named deliverable.
5. **No order to the work.** Nine equal tabs; nothing says what matters before a story can be told or when it's done.
6. **The world speaks the builder's language.** Internal terms, record ids and model figures on author pages; the character sheet, which stories actually use, sits below the plumbing.
7. **Formats.** Only UTF-8 text; most authors have Word or EPUB.
8. **Quality is measured against answer keys** only the test books have. For an author's book the useful signal is their own answers and checks.

**Later**

9. No accounts or ownership, so "private" means nothing yet and nobody else can be let in (S4).
10. No way in for authors from the reader's site.
11. Nothing opens a world to other readers; no versions, so a correction reaches a story half-way through. (Versions built 10 December 2026: a correction reaches new stories when the author publishes a version, and never a story already begun.)
12. No view of readers' stories and no way to report one that contradicts the book.
13. No new-draft flow; changed chapters can't be re-read.

## 3. The core journey as designed

Nine screens. "Exists" says what the screen reuses from `main`; "new" what it needs. The world's nav for authors regroups today's nine tabs into: Overview, Questions, People, Places, The story, Ready for a story, History. Quality and Report move to a Workings page only the people who run Edition of One see.

| # | Step | Screen | What the author does and sees | Exists | New |
|---|---|---|---|---|---|
| 1 | Bring in your book | [`01-bring-in.html`](author/01-bring-in.html) | Choose the file, confirm title and author, say who holds the rights (three plain options: I wrote it; I have written permission; public domain in the US). Told it isn't shown to readers or other authors, and that its text goes to the AI models we use. An unreadable file says why and what to do | `ingestBook`, the two rights values | Upload; the rights step on screen (the three options map onto today's two values, so no migration) |
| 2 | Check we've read it right | [`02-check.html`](author/02-check.html) | The ingest report as a person reads it: 61 chapters, what was set aside (the 1894 title page and preface) with "read it as part of the book instead", what was checked and fine; then time and cost before anything is spent, and the author's own cap | The ingest report (every figure already exists) | The estimate from word count; the cap; keeping front matter by choice |
| 3 | Reading your book | [`03-building.html`](author/03-building.html) | Seven stages in plain words; the current one shows chapters inking in; minutes so far and money spent; the people found so far, so recognition starts while waiting. Close the page and come back. Problems (a chapter that couldn't be read twice, the cap reached) are one sentence and one choice; when done, "See your world" | Every stage; `model_call` cost and unit per call | A runner that chains the stages, records progress, enforces the cap, retries at the end |
| 4 | Your world, first look | [`04-overview.html`](author/04-overview.html) | What we found: the chart of who is named where (12 most-named, ink density, a drawn tick on the ones you've checked), places, how it sounds, and "Before a story can be told in it" with what's left | Chart, places, voice | The checklist; the regrouped nav |
| 5 | Questions | [`05-questions.html`](author/05-questions.html) | Every doubt as a question over its passage, grouped by the people stories meet most. A feeling is answered on its own scale (hates … loves) with our reading marked; a name the check couldn't find becomes "Is 'his overpowering friend' Mr. Darcy?". "Keep all 6 as read" where only the strength of a word was doubted. Answers save with Undo. "Say it in your own words" feeds the same queue. Questions that can wait don't hold anything up | Flagged proposals, judge reasons, accept/reject/reopen, Ask for a change, importance order | One queue for both sources; question wording per kind (in code, no model); scale answers (revise then accept); bulk keep; "shape stories" vs "can wait"; later a "who has left where" kind (needs the held stays fix) |
| 6 | One of your people | [`06-person.html`](author/06-person.html) | The sheet first, as a stranger would read it, as of the end of the book: who she is, age, what she's like, how she speaks, wants, fears, secrets, each with its passage and "Not quite". Edit in place, see the change with Undo. "This is her" when it's right. How she stands with others, names she goes by, and the rare fixes (join, separate, disguise) last | Sheets, passages, standings, aliases, merge/split/persona, edit with undo | The "This is her" check; the order |
| 7 | Places | [`07-places.html`](author/07-places.html) | One place's page, sheet first, as a stranger would read it: what it is, who it belongs to, how it feels, what's there, how it connects, each with passages and "Not quite"; "This is Pemberley"; who is found there, where it sits, names it goes by; the other places beside it as the index. Real corrections shown: the sheet says the rooms aren't described when chapter 43 describes them; Pemberley is said to be in Derbyshire but no link records it; Gracechurch Street and Mr. Gardiner's house may be one place | Place sheets, mentions, facts (`part_of`, owns), aliases, merge, edits with undo | The "This is it" check; who is found there gathered from facts and events; a near-duplicate suggestion for places |
| 8 | The story | [`08-story.html`](author/08-story.html) | What happens in story order, chapter by chapter, with memories and letters marked where the book tells them later and "Before the book begins" for what happened earlier; the ways in where a reader's own character can step in; the unsettled matters still open between people; what is always true. Each with passages and an edit | Events in story order (`order.ts`), `event.revise`, seats, tensions, invariants and their edits (today split across Timeline and Material) | One page for all four; an event's place in time editable as a correction |
| 9 | Ready for a story | [`09-ready.html`](author/09-ready.html) | A sign-off sheet: rights, questions (optional), main people checked (optional), the page, the rating, always true, never in a romance (no story puts anyone in a romance unless the book shows they're grown; Lydia at fifteen and Georgiana at sixteen stay out). The three looks shown as real pages set with a test story's opening. "Mark Pride and Prejudice ready"; then "Begin a story in it", while its first story plans are made ahead (about 3 minutes, $0.045 each). A correction afterwards reaches new stories once the author publishes a version, and never a story already begun (decided 10 December 2026; this row first said it reached the unwritten chapters of stories begun) | Looks, `checkLook` and `look.set`; invariants; ages on sheets; the plan pool (`refillPool`) | A rating setting; a "ready" mark on the world; the story start offering ready worlds (reader side) |

### Author controls (built 10 December 2026, Engine H2 to H5 and H7)

What an author sets now reaches the story, and each control is checked by code:

- **Always true and hard rules (H2).** A confirmed invariant and a rule marked hard are held in every new story: the planner's plan is read against them (a small model call, only for the facts the plan touches, with code deciding the refusal) and a plan that goes against one is refused and planned again. A rule marked lore reaches every chapter's writer, in the voice sheet.
- **The rating (H3, with the output check J2).** Each chapter of a new story is read once before a reader sees it, for the rating, for a minor put in a romance and for what the plan keeps for its end. One repair, by rewriting only the flagged paragraphs and reading the chapter again; otherwise the chapter is held with one sentence saying why. Chapters are written ahead of the reader, which hides the wait; a chapter a reader was already reading is read once it is complete and, if the check finds something, it stands and the finding is listed on the title desk (for the author only while the story is shared, for the superadmin always). Stories begun before it are read as they were.
- **Defaults and limits (H4), on the Ready page.** The kinds of story the world offers; the mood and the closeness to the books a story starts at when a reader chooses none; how firm the books are (a fixed backdrop: only close; may be derailed: close or departing; after the books end: every story begins after them); people stories must keep to ("never the one the story's answer names", "never appears": a closed list, checked by code, not asked of the writer); how present people are when a reader asks nothing; the author voices readers may choose; whether new titles wait for approval. Saved as one operation of the world's log; it reaches the stories that begin after the next publish.
- **The title desk (H5), `/worlds/<world>/titles`.** Every title on the shelf as a reader sees it. Approve it, take it off the shelf, or put the author's own words on its back cover (held to the spoiler checks first, as the plan's own were). Titles that are not shown say why. One of the author's own stories can be put on the shelf from here.
- **Search engines (G4), on the Ready page.** Shown only while the owner has switched public listing on (`PUBLIC_DISCOVERY=on`). The author may let search engines list the world's sample stories: the ones anyone can already read without an account, listing their back covers (the first chapter stays open to anyone but is not listed), at most three a world. It needs the world ready for a story, rated, public and not taken down. Changing who can read the world, its rating, its ready mark or its books ends the choice until it is made again; a page drawn before such a change cannot renew it (reload and choose again). Untick it and the samples leave our sitemap at once; search engines may keep copies for a while. Only the author (or the superadmin) can choose, and the choice is a logged operation (`world.discovery.set`) that changes nothing a story reads.
- **Shared editions (H7), `/e/<id>`.** A reader (signed in) opens a finished edition to people with a link or to everyone; others read the chapters and the turns taken, never the name it is printed for or the choices on offer. A signed-in reader reports one (a reason from a closed list, one open report each, twenty a day); the world's author or the superadmin takes it down; only the superadmin restores it.

### Words on the author's screens

New user-facing terms. They name existing concepts for authors; code and docs keep the internal terms. They need the owner's approval (open question 1).

| Internal | On screen |
|---|---|
| review queue, flagged proposal, proposals | Questions |
| accept / reject | keep as read / change / skip |
| entity (character, place, faction, item) | people, places, groups, things |
| relationship moment, standing | how she feels about him; a moment between them |
| entry seat | ways in |
| tension | unsettled matters |
| invariant | always true |
| look | the page |
| survey, profile, facts, derive | reading your book |
| the judge | a second reading |
| ready for a story (new) | a world a story can be told in; later, "open to readers" and versions |
| search listing (new) | Search engines: let them list this world's sample stories |

## 4. Build plan: the core

Slices in order. Sizes are rough: S about a day of agent work, M two to three days, L about a week. Each ends with the screens working on a real book and the repository's checks green. Until accounts exist the builder stays as it is today: the owner's, behind `WORLD_EDITING=on`.

| Slice | Delivers | Screens | Needs from the engine and database | Size |
|---|---|---|---|---|
| **C1. Book to a story, end to end** (the smallest whole path) | Upload a text or Markdown file, confirm rights, see the check, start reading, watch it, see the world's front page, choose the page and rating, mark it ready, begin a story in it | 01, 02, 03, 04 (as a front page over today's tabs), 09 (page, rating, ready) | Upload route and file storage; a `build_job` table (stage, status, cost so far, cap); a worker that runs today's stage code in order (survey → profile → relationships → frame → facts → chronology → derive → look drafts), reading progress from `builder_run` and `model_call` (unit, cost) and stopping at the cap; look drafting keyed by builder world id instead of the catalogue's source book (`builderWorldFor`); `world.rating.set` and a `world.ready` operation; on ready, `refillPool` for the world; the reader side's story start offering ready worlds instead of looking a world up by a catalogue title's name (`begin` in `src/story/service.ts`; shared with the reader session). Check first that every stage runs on a third book with no changes (`tests/boundaries.test.ts` guards this) | L |
| **C2. Questions** | One usable queue | 05 | Review and Proposals merged in `src/viewer/review.ts`; question wording per proposal kind in code; scale answers as revise-then-accept; bulk keep for "partly" items; "shape stories" by main people | M |
| **C3. People and places** | Sheet-first pages; "This is them" | 06, 07 | Pages over existing projections; an undoable curator operation for "checked"; "who is found there" gathered from facts and events; joining two place entries (`entity.merge` exists) offered as a suggestion | M |
| **C4. The story** | One page for what happens, ways in, unsettled matters, always true | 08 | Today's Timeline and Material data and edits on one page; moving an event in story order as an undoable correction | S–M |
| **C5. Rounding the core** | Word and EPUB; keep front matter; retry at the end and the cap prompt; "who has left where" questions | 01–05 | A converter for `.docx` and one for `.epub` (each a new dependency, or a small EPUB unzip; needs approval); re-ingest with front matter kept; the held "stays that never close" fix before the new question kind | M |

C1 is the first slice because it is the shortest path from a book to a story: everything after it improves recognising and correcting a world that already works end to end. C2 to C4 can run side by side after C1.

## 5. Later (designed, not in the build slices)

Kept as mockups for when accounts and other readers come. Each needs accounts (S4) or versions first.

| Screen | What it is | Needs |
|---|---|---|
| [`L1-arrive.html`](author/L1-arrive.html) | The way in for authors from the reader's site: what happens to a book here, proved with real material, four steps, one action | Sign-in |
| [`L2-open.html`](author/L2-open.html) | Open to readers: who can read it ("only you", "people you send a link to"; "everyone" later and undecided), version 1, the link to send | Accounts, unguessable links (versions, and stories pinned to a version, are built) |
| [`L3-readers.html`](author/L3-readers.html) | Stories set in your world: each reader's edition, who appears, how it ended; full text only if the reader shares it; report a story that goes against the book | Other readers, a reader's share flag, story reports as proposals |
| [`L4-revise.html`](author/L4-revise.html) | A new draft: only changed chapters are read again; answers kept; stories begun stay on version 1 | Work revisions, paragraph re-addressing, extraction as a diff (versions are built) |

**What the later journey needs from accounts (S4):** sign-in by email link; an owner on each work and world, checked on every builder page and action; private by default, with an unguessable link for "people you send a link to"; a spend ledger per author for build cost and the cap; email ("your world is ready", "the cap was reached", "a reader shared an edition"); a reader's choice to share an edition with the author; the rights confirmation stored with who confirmed it and when.

## 6. Open questions only the owner can answer

For the core:

1. **The author's words** in section 3 ("Questions", "ways in", "unsettled matters", "always true", "Ready for a story", "a second reading"): approve, or name others.
2. **Can a world be marked ready with questions unanswered?** Recommended: yes; unanswered readings stay out of the world, so stories never lean on them.
3. **Is a rating required before a story can be told?** Recommended: yes; the builder already drafts one, so it is one click.
4. **A correction after "ready" reaches stories already under way.** Settled 10 December 2026: it does not. A story reads the version that was published when it began (the world as it stood then, while none is published), and a correction reaches new stories when the author publishes a version. The Ready page says so in one sentence; see build-status.md, "Versions".
5. **The default cost cap per book.** A 120,000-word novel cost about $1.00 once; the screens show $2.00 as an example.
6. **Formats:** text and Markdown in C1; Word and EPUB in C5, each a new dependency.

For later:

7. **Who pays for reading a book** once other authors come (free in a beta with an allowance, or the author pays).
8. **What we promise about an unpublished manuscript.** Reading it sends its text to model providers (OpenAI today, Anthropic as fallback), and the people who run Edition of One can open any world. The screens say only that, and that terms are not decided. Needs settling before anyone but the owner uploads.
9. **Can an author read the stories readers make in their world?** Recommended: title, who appears and how it ended; the full text only when the reader shares it.
10. **Who can a world be opened to,** can it be closed again, and do stories stay on the version they began with? Recommended: "only you" and "by link" first; yes; yes. (Stories staying on the version they began with is built.)

## 7. Critique

One pass with impeccable's critique, by an Opus subagent reading the sources and screenshots of the first ten mockups, before the owner's core-first steer (it could not spawn its own sub-reviewers, so it ran as a single context). Score 28 of 40 ("good"): status, error recovery and plain words strong; shortcuts and help weakest. Nothing read as a game; the remaining tool-like spots were the sign-off table's state squares, the live dollar figure and a few leftover terms. File names below are the current ones.

Applied, all of it:

- **P0, a false privacy promise.** L1 and 01 said nobody else could see the book, but reading it sends its text to a model provider and admins can see every world. Now: "It isn't shown to readers or other authors", plus one line saying the text goes to the AI models we use and that what they keep, and our own terms, are not decided (open question 8).
- **P1.** In L2, "Everyone on Edition of One" is shown disabled as "later, and not decided", and it gains the moment after opening; L3 no longer promises a listing date. The romance rule (L2 and 09) now matches PRODUCT.md: nobody is put in a romance unless the book shows they're grown; an author can give an age with its passage, and Lydia and Georgiana stay out because the book gives their ages.
- **P2.** 03 gains a "your world is ready" state; the spending cap on 02 is the author's own field with an example amount; one mark no longer means three things (a drawn tick for "checked" on 04, words only in the sign-off sheet's state column); the nav wraps on phones so its last item is never hidden; the feeling scale on 05 reads as one column from hates to loves on a phone; Yes/No answers show keyboard focus; naming "his overpowering friend" as Darcy no longer silently applies book-wide; Elizabeth's page (06) says it shows her as of the end of the book, and her marriage moved out of "Who she is"; leftover developer words went ("Workings" is no longer on the author's page; "couldn't read chapter XIV"; "Can wait" instead of "Small").
- **P3.** Heading levels, labels on chart cells, hidden decorative marks, a per-person bar for "who readers meet" (L3), and a quieter cost figure while who pays is undecided.

Kept, as the critique asked: L1's proof made of real data, checking before spending (02), the chapter strip and "found so far" (03), the question format (05), the sheet-first order (06), the real sample pages (09, L2), the reader owning their story (L3), and the promises of L4.

After the critique, the owner's core-first steer moved L1 to L4 out of the first build, added 07 Places and 08 The story to complete "recognise and correct", and turned "Open to readers" into 09 "Ready for a story". Those three screens were not in the critique pass.

Not done: a way to ask a person for help when stuck (heuristic 10) and keyboard shortcuts through Questions (heuristic 7). Both belong in the build (C2, and with accounts later), not in mockups.
