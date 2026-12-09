# The author's journey

Design for phase 1, written 9 December 2026 on branch `design/author-journey`. Nothing here is built. It stops for the owner's approval before any code changes.

The author is anyone with their own book. They bring it in, watch it being read, recognise and correct the world that comes out, open it to readers, see the stories readers make in it, and bring in a new draft when the book changes. Today every step of that is a developer's job.

**Mockups:** [`docs/journeys/author/`](author/), starting at [`index.html`](author/index.html). Each file is self-contained (fonts inlined) and works at 1440 and 390 wide; open it in a browser. Pride and Prejudice stands in for an author's own book: its passages, people, findings, counts and costs are real, from its build on 9 December 2026. Everything else (accounts, later dates, edition numbers, allowances, a new draft's changes) is synthetic and labelled on the page.

**Screenshots of today** are in `/private/var/folders/2y/fvc2nn_n1rj4fcv3m1qnr3qw0000gn/T/opencode/journeys/author/now/` (`1440-*.png`, `390-*.png`), of the mockups in `…/journeys/author/designed/`. They are working files, not committed.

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
| 8 | Decide it's ready, publish | Nothing. `version.publish` exists; no page or script calls it. The rating is a paragraph in the profile, not a setting; there is no visibility setting | — | **Missing.** Stories read the live world, so an edit reaches a story half-way through |
| 9 | See readers' stories | Nothing. Two stories exist in this world's database rows; no page shows them to the author | — | **Missing** |
| 10 | Update when the book changes | Nothing. Ingesting a changed file makes a new work; extraction refuses to read a part twice | — | **Missing** |
| — | History | Every operation with its sequence number and actor ("Revised Mr. Collins extended kin of Kitty · builder:review") | `13-history` | Useful and honest; reads as a log, not as "what changed in my world" |

**Book or game?** The author side has no game vocabulary in the reader's sense, but it reads like a tool for engineers of a narrative system: "entry seats", "tensions", "invariants", "moments", "pairs", "material", "judge", "layer", "operation". An author thinks in people, chapters, scenes and what is true in their book.

## 2. Gaps, most blocking first

Against PRODUCT.md (users, constraints, principle 5: "the builder can see and correct everything"), plan/world-creator.md's W4 ("a friend builds a world from their own book without your help"), and the owner's direction of 9 December.

1. **No way in and no upload.** An author cannot start without a terminal. (PRODUCT: "uploaded books are private by default, and the uploader confirms the rights" — neither exists as a screen.)
2. **No accounts or ownership.** Nobody owns a world; "private" cannot mean anything yet. Blocks everything after step 1 for anyone but the owner. (S4.)
3. **No build runner.** The pipeline is nine scripts; no progress, no estimate, no cost cap, no resume, no notice when it's done.
4. **The review queue is not usable by a non-developer**, and it is split in two (Review, Proposals). This is W4's named deliverable.
5. **Nothing opens a world to readers.** No publish, no rating or visibility setting, stories don't pin to a version.
6. **No order to the work.** Nine equal tabs; nothing tells an author what matters before readers arrive or when they're done.
7. **The world speaks the builder's language.** Internal terms, record ids and model figures on author pages.
8. **Formats.** Only UTF-8 text; most authors have Word or EPUB.
9. **No view of readers' stories** and no way to report a story that contradicts the book.
10. **No new-draft flow.** Changed chapters can't be re-read; the plan's "only chapters whose hash changed" is not built.
11. **Quality is measured against answer keys** only the test books have. For an author's book the useful signal is their own answers and checks, not recall.

## 3. The journey as designed

One path, ten screens. "Exists" says what the screen reuses from `main`; "new" what it needs.

| # | Step | Screen | What the author does and sees | Exists | New |
|---|---|---|---|---|---|
| 1 | Arrive | [`01-arrive.html`](author/01-arrive.html) | Reached from the reader's colophon ("Make a world from your book"). In one viewport: what happens to a book here, shown with real material (where Elizabeth is named across 61 chapters, her one-line page with its passage, a story set in her world), the four steps, the facts (formats, private, rights, time), one action | The way-in look; the presence data | The page; sign-in behind the action (S4) |
| 2 | Bring in your book | [`02-bring-in.html`](author/02-bring-in.html) | Choose the file (Word, EPUB, text, Markdown), confirm title and author, say who holds the rights (three plain options), told it stays private. An unreadable file says why and what to do | `ingestBook`, rights basis | Upload, `.docx` and `.epub` reading, a third rights value, the owner on the work |
| 3 | Check we've read it right | [`03-check.html`](author/03-check.html) | The ingest report as a person reads it: 61 chapters, what was set aside (the 1894 title page and preface) with "read it as part of the book", what was checked and fine; then time and cost before anything is spent, and a cap | The ingest report (every figure on the page already exists) | Keeping front matter by choice; a per-book cost cap |
| 4 | Reading your book | [`04-building.html`](author/04-building.html) | Seven stages in plain words; the current one shows chapters inking in; minutes and dollars so far; the people found so far, so recognition starts while waiting; close the page and get an email. Problems (a chapter that failed twice, the cap reached) are said in one sentence with one choice | Every stage, `model_call` cost and unit per call | A runner that chains the stages, records progress, enforces the cap, retries at the end, and emails |
| 5 | Your world, first look | [`05-overview.html`](author/05-overview.html) | The world's front page: what we found, the chart of who is named where (12 most-named, ink density, which ones you've checked), places, how it sounds, and "Before readers can step in" with what's left | Chart, places, voice | The checklist; "checked" per person; the regrouped nav (Overview, Questions, People, Places, The story, Open to readers, History; Quality and Report under "Workings") |
| 6 | Questions | [`06-questions.html`](author/06-questions.html) | Every doubt as a question beside its passage, grouped by the people readers meet most. A feeling is answered on its own scale (hates … loves) with our reading marked; a name the check couldn't find becomes "Is 'his overpowering friend' Mr. Darcy?". Bulk "keep all 6 as read" where only the strength of a word was doubted. Answers save with Undo. "Say it in your own words" feeds the same queue. Small questions can wait; the world opens without them | Flagged proposals, judge reasons, Accept/Reject/Reopen, Ask for a change, importance order | One queue for both sources; question wording per kind (in code, no model); the scale answer (revise then accept); bulk keep; "shape stories" vs "small"; a "who has left where" question kind (needs the held stays fix) |
| 7 | One of your people | [`07-person.html`](author/07-person.html) | The sheet first, as a stranger would read it: who she is, age, what she's like, how she speaks, wants, fears, secrets, each with its passage and "Not quite". Edit in place, see the change with Undo. "This is her" when it's right. How she stands with others, names she goes by, and the rare structural fixes (join, separate, disguise) last | Sheets, passages, standings, aliases, merge/split/persona, edit with undo | "This is her" check; the reordering |
| 8 | Open to readers | [`08-open.html`](author/08-open.html) | A sign-off sheet: rights, questions (optional), main people checked (optional), the page, rating, always true, never in a romance (by rule: Lydia at fifteen, Georgiana at sixteen, and everyone whose age the book doesn't give), who can read it. The three looks shown as real pages. Open, as version 1 | Looks and `checkLook`, invariants, ages on sheets, `version.publish` | Rating and visibility as settings; publishing; stories pinned to a version; the reader's catalogue listing open worlds |
| 9 | Stories set in your world | [`09-readers.html`](author/09-readers.html) | Each reader's edition: number, title, the reader's character, how it ended in words, which of your people appear, which way in. Full text only when the reader shares it. Who readers meet, which ways in they take. "Something in a story goes against your book?" becomes a question | Stories, plans, endings in the story log | A page; a reader's "share with the author"; story reports as proposals |
| 10 | A new draft | [`10-revise.html`](author/10-revise.html) | Bring the new file; see which chapters changed and what in the world rests on them; your answers and corrections are kept (two to look at again); only changed chapters are read, at a fraction of the cost; stories underway stay on version 1 | Paragraph and chapter hashes, curator layer keyed by entity | A work revision; re-reading changed parts as a diff of proposals; re-addressing moved paragraphs; version 2 |

### Words on the author's screens

New user-facing terms. They name existing concepts for authors; code and docs keep the internal terms. They need the owner's approval (see open questions).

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
| `version.publish` | open to readers; version 1, 2 |
| survey, profile, facts, derive | reading your book |
| the judge | a second reading |
| a reader's story | an edition (Edition of One · No. 0412) |

## 4. What the journey needs from accounts (S4)

- **Sign-in** by email link: an author arrives from the reader's site and must not need a password to try.
- **Ownership:** an owner on each work and world; every builder page and action checks it. Admins (the owner of Edition of One) see everything.
- **Private by default:** a world and its book visible only to its owner until opened; "people with the link" needs an unguessable link per world.
- **Spend:** a ledger per author for build cost, the per-book cap, and whatever allowance the owner decides.
- **Email:** "your world is ready", "the cap was reached", "a reader shared an edition with you".
- **Reader side:** a reader's choice to share an edition with the author, and a reader account to tie it to.
- **Audit:** the rights confirmation stored with who confirmed it and when.

## 5. Build plan

Slices in order. Sizes are rough: S about a day of agent work, M two to three days, L about a week. Each ends with the screens working on the real worlds and the repository's checks green.

| Slice | Delivers | Screens | Needs from the engine and database | Size |
|---|---|---|---|---|
| **A0. Accounts** (S4, shared with the reader side) | Sign-in, ownership, private worlds, spend ledger, email | 01's action | `user`, `session` tables; `owner_id` on `work` and `world`; ownership checks in `src/viewer/queries.ts` and every action; email sending | L (S4 owns it) |
| **A1. Bring in and check** | Upload, formats, rights, the legible ingest report | 01, 02, 03 | Upload route and file storage; `.docx` and `.epub` to text (a new dependency each, or a small EPUB unzip; needs approval); a third rights value (migration on `work_rights_basis_check`) and who confirmed; an option to keep front matter | M |
| **A2. The build runner** | One click starts the whole pipeline; progress, cost, cap, retry, email | 04 | A `build_job` table (stage, status, units done, cost so far, cap); a worker that runs survey → profile → relationships → frame → facts → chronology → derive → looks in order, with the existing CLI code as its steps; progress read from `model_call` (unit, cost); a cap checked before each call in `src/llm/call.ts`; failed units retried at the end | L |
| **A3. Front page, nav, people** | The world front page, regrouped nav, sheet-first person page, "This is them" | 05, 07 | Pages over existing projections; a curator operation for "checked" (undoable); Quality and Report behind "Workings" | M |
| **A4. Questions** | One usable queue | 06 | Review and Proposals merged in `src/viewer/review.ts`; question wording per proposal kind in code; scale answers as revise-then-accept; bulk keep for "partly" items; "shape stories" by main people; later the "who has left where" kind, after the held stays fix | M (+M for stays) |
| **A5. Open to readers** | Rating, visibility, publish, version pinning | 08 | `world.rating.set`, `world.visibility.set` operations; the publish action calling `version.publish`; `story.world_version` and reading the world as of that version (a projection at a log position, or a frozen copy at publish); the never-romance rule in code (already an S3 question); the reader's catalogue reading open worlds (reader-side session) | L |
| **A6. Readers** | Stories set in your world; reports | 09 | Stories by world and version; title, protagonist and ending from the story log; a reader's share flag; story reports stored as proposals | M |
| **A7. New draft** | Re-read only what changed | 10 | A work revision; division and paragraph hash diff (hashes exist); mapping evidence addresses on changed paragraphs to findings; extraction of changed parts as a diff of proposals instead of a refusal; re-addressing paragraphs that moved; version 2 through A5 | L |

**Order and the first real test.** A0 and A1 can run side by side; then A2; then A3 and A4 side by side; then A5. A0 to A5 meets W4's "a friend builds a world from their own book without your help", with "Only you" as the first visibility. A6 and A7 follow.

## 6. Open questions only the owner can answer

1. **Who pays for reading a book?** About $1.00 for a 120,000-word novel, measured once. Free in the beta with an allowance per author, or the author pays? The screens show the slot, labelled "not decided".
2. **Can an author read the stories readers make in their world?** Recommended: they see title, who appears and how it ended; the full text only when the reader shares it.
3. **Who can a world be opened to in the beta?** Recommended: "Only you" and "People you send a link to" first; "Everyone" later, and only for books the author holds the rights to or that are public domain.
4. **Can an author close a world again,** and do stories already begun still finish? Recommended: yes, and yes.
5. **Do stories stay on the version they began with?** Recommended: yes (also an open S3 question).
6. **Formats at first:** Word, EPUB, plain text and Markdown; PDF later. Word and EPUB need a new dependency each.
7. **Can a world open with questions unanswered?** Recommended: yes; unanswered readings stay out of the world, so stories never lean on them.
8. **The author's words** in section 3: approve, or name others.
9. **Show the author the cost of each build?** Recommended: yes, estimate before and actual after, whoever pays.

## 7. Critique

One design critique pass, run with impeccable's critique by an Opus subagent over all ten mockups. Its findings and what was applied are recorded below.

(Filled in after the pass.)
