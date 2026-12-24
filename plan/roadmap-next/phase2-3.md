# ifstori · Phase 2 and Phase 3 task cards

Revised 22 December 2026 (fourth revision) against `main` at `2485307`. The working tree has the owner's uncommitted `AGENTS.md`; no card commits or edits it. Research only: no code, tests, paid calls, network calls, ledger reads or browser runs. The paths and cited lines were checked on that date. Phase 1 and Phase 4 edit several of these files first (for example `reading-report.ts` in P1-06, `Reader.tsx` in P1-07 and `pool.ts` in P1-01), so a builder finds each line again by its name before editing. **OWNER** marks steps only the owner may take.

## Decisions

1. **Phase 1.** `phase1.md` is in this folder (P1-01 to P1-09). Its privacy notice (`/privacy`, P1-04) and its chapter-reach report (P1-06, a funnel added to `npm run report:reading`) must be live before Phase 2. Section 2 of `docs/MANUAL-VERIFICATION.md` ("Phase 1, Get to the ending", line 33) is an earlier phase with the same name and is not evidence for this one. The owner's "per-chapter drop-off report" is the P1-06 report, which is titled "Report chapter reach without calling it abandonment" (`phase1.md:163`).
2. **Pilot bar (settled).** 3 of 5 finish a story within 168 hours of the first observed start, and 2 of 5 start a different story within 168 hours after that finish. The definitions are those of `src/story/reading-report.ts` (P2-02). This supersedes `docs/BETA-PILOT.md:32` and the B1 pilot-go line at `plan/roadmap/04-operations.md:55` for this pilot. `phase4-5.md` S2 (line 14) states the same bar in days.
3. **Money (separate envelopes).**
   - **Pilot readers, unchanged.** The $5 pilot limit (`docs/BETA-PILOT.md:3`) and the manual $4 stop (`:16`). No code enforces either. Only the $20 a month (`STORY_MONTHLY_USD`) and $2 per reader per day (`SITE_USER_DAILY_USD`) are automatic (`docs/BETA-PILOT.md:14`, `docs/DEPLOY.md:7,592,594`). The $4 stop reads the `Of which live (site set)` line, which counts only calls whose row has `site` set (`src/story/cost-report.ts:341`, `:480`). The deployed Worker sets `site` (`SPEND_SITE`, `docs/DEPLOY.md:7`). A local script sets it only when `SPEND_SITE` is in its environment (`src/llm/meter.ts:146`), and `scripts/cloud/env.sh` does not set it. So a lead run counts toward the stop when it runs on the live site or sets `SPEND_SITE`; otherwise its spend appears only under `copied or unspecified` (Open point 18). For each unpriced call the pilot doc adds $0.20 (`docs/BETA-PILOT.md:16`), and the monthly cap counts such a row at $0.20 (`docs/DEPLOY.md:620`).
   - **Lead-run live read-through (P3-03b).** Not an agent-paid call, and outside the agent-run envelope. Proposed (Open point 8): the lead books at most $1.50, runs it only when no pilot session is open, and reads the ledger before and after to show its own spend. It runs on the live site, so its spend counts in `Of which live (site set)` (Open point 18).
   - **Agent-run paid checks** (roadmap tooling, such as the tag backfill in P3-07): $3 for the roadmap, hard stop at $2.50. The agent-run total is the sum of the ledger differences the lead records for each such run, read before and after with `report:cost`. Proposed (Open point 5): no backfill batch starts while that total is $2.00 or more.
4. **Phase 4** is defined in `phase4-5.md`. If the bar is met, P4-00 (`phase4-5.md:59-65`) opens it. Its gate is S2 (`phase4-5.md:14`): the owner has recorded the five readers' results.
5. **Reviewers.** Luna's cards are reviewed by Haiku, and Haiku's by Luna. Never GPT Sol or Opus. This replaces the two reviewer rows of the model table in `plan/roadmap/EXECUTION.md` (lines 20-21), as `phase4-5.md` S1 (line 13) already does. `phase1.md` uses the same pairing.
6. **Base.** `plan/roadmap/EXECUTION.md` (lines 7-9) branches each card from its phase branch head, `roadmap/phase-N`. The heads are `roadmap/phase-1` (`41415ef`), `roadmap/phase-2` (`89778a4`) and `roadmap/phase-3` (`947af83`). The cited lines were checked on `main` at `2485307`. For each wave the lead confirms the base, re-checks the lines on it and checks ancestry before branching. A card that depends on a merged card branches after that merge.
7. **Phase 3 additions (owner decisions, this revision).** Shelf search and filters (P3-06). Tags for mood, pace and themes, from a small closed list, planned by the model, edited at the title desk, shown and filtered on the shelf (P3-07, P3-09). Save-for-later (P3-08, P3-10). Suggestions are a later gated card (P3-11), not part of the Phase 3 wave. Nothing else is added: no tag counts, no tag sorting, no other discovery features.

## Lead decisions (2026-12-22; they override any card text or open point that differs)

- **Missed bar (point 2).** Phase 3, including the discovery cards, is built during the pilot and is not held by the result. The pause is before Phases 4 and 5.
- **Read-through money (point 8).** P3-03b counts inside the one $3 budget for paid checks, stopping at $2.50.
- **Deploys during the pilot (point 14).** Allowed: the owner approved building Phase 3 while readers read. Record each deploy date for the pilot reading.
- **Week-later questions (point 15).** Settled by the owner: "Yes, I send three questions". The owner sends them.
- **Lead runs and the $4 stop (point 18).** Spend booked with `site` set counts toward the stop, and P3-07's real run refuses to start without `SPEND_SITE`.

## Conventions for every card

- **Builders:** Haiku (`anthropic/claude-haiku-5-5#max`) for bounded copy, docs and UI. Luna (`openai/gpt-6-luna#max`) for state, safety and cost logic. **Reviewer:** the other builder. No self-review.
- **Worktree:** as `phase1.md` and `EXECUTION.md` set it: `~/.local/share/opencode/worktree/086e12a83445aa629ad0ae9d586b75b45b207a47/rm-p<phase>-<nn>` on branch `roadmap/p<phase>-<nn>`, created with `git worktree add -b roadmap/p3-06 <path> roadmap/phase-3` (decision 6), then `cp -cR node_modules <path>/node_modules`. Never edit the main checkout. Never commit `AGENTS.md`.
- **Keys and databases.** Every test, build and browser command runs with provider keys and cloud variables unset: `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u DATABASE_URL -u CLOUD_DATABASE_URL -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE …`. Database tests then use the local default and create only their own `eoo_test_*` databases (`src/db/local-only.ts:15`, `tests/test-db.ts:9-10`). Never point a test at the shared or cloud database.
- **Forbidden to builders:** push, merge, deploy, migration or type generation (`npm run db:migrate`, `npm run db:types`), `package.json` or lockfile edits (report the line instead), real email, invitations, paid calls, network calls, and shared or cloud database access. No card in Phase 2 or Phase 3 needs a migration. A card that finds one needed stops and reports. The lead numbers any migration after `0045` (`phase1.md`, P1-03).
- **Next.js here has breaking changes.** Before editing an `app/` or `components/` file, read `node_modules/next/dist/docs/app/guides/rendering-philosophy.md`, then the guide for each API the card uses (`forms.md` for GET forms, `server-actions.md` for actions). Heed deprecation notices.
- **UI cards** (P3-01, P3-02, P3-04, P3-06, P3-09, P3-10) load the `impeccable` and `web-ui-verification` skills, keep the current visual design, and check in a browser only against a local fixture with keys unset. Do not submit a valid adult age in a browser check: it starts a paid story.
- **Checks:** named tests with `env -u … npm test -- <files>`; `env -u … npm run typecheck`; `env -u … npx eslint <changed files>`.
- **Stop and report** after two failed attempts, on any stop-and-ask condition, or when a check cannot run (mark it blocked, never passed).
- **Handoff:** `ID / ready for review | blocked / base / files / before → after / commands and results / browser evidence / unverified / rollback / next eligible ID`.

---

## Phase 2 · Five invited readers

The owner hands out five logins once Phase 1 is live. Agents contact nobody. No agent sends mail or invites anyone.

### P2-01 · Preconditions before the first login

- **Builder:** none. Lead and **OWNER** steps; the lead records the evidence.
- **Depends on:** Phase 1 merged and live, per `phase1.md`. **Wave:** before P2-03.
- **Checks, all must be ticked:**
  1. Phase 1 is live. The lead checks each acceptance item in `phase1.md` against the deployed commit and records the commit. In particular: `https://ifstori.website/privacy` loads before sign-in (P1-04); `npm run report:reading` prints the chapter-reach funnel (P1-06) when run read-only on the cloud ledger; the weekly cleanup is on the deployed Worker's schedule (P1-05), which the owner or lead confirms. No agent confirms it. The chapter-reach report is a command, not a page on the site. Stop if `phase1.md` is missing from the folder or any item is not live. Do not build or copy anything here.
  2. **OWNER** has read the featured stories (`docs/BETA-PILOT.md:10`, unticked).
  3. **OWNER** sends one test mail from another address to `hello@ifstori.website` and sees it arrive (`docs/BETA-PILOT.md:11`, unticked). P1-09 reconciles the reset statement at `:5` with the live check at `:8`; the lead checks it has merged.
  4. Baseline ledger, read-only, on the first login day before any login: `bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:cost -- --from <first login day> --to <tomorrow>'`. Record `Of which live (site set)`. The limits stay as they are: $5 (`docs/BETA-PILOT.md:3`), manual stop at $4 (`:16`), $20 a month (`docs/DEPLOY.md:7,592`).
- **Stop:** any box unticked, or the baseline at or above $4.
- **Out of scope:** building the privacy notice or the chapter-reach report; changing any budget.

### P2-02 · Pilot document states the settled bar

- **Builder:** Haiku. **Reviewer:** Luna. **Depends on:** P1-09 merged. P1-09 also owns `docs/BETA-PILOT.md` and forbids changing the pass rule; this change is the owner's decision and comes after it. **Wave:** before P2-03.
- **Owned:** `docs/BETA-PILOT.md`, only. Find each place by its quoted text, not its line number, because P1-09 moves the lines. The report's line numbers (`src/story/reading-report.ts`) are as of `2485307`; P1-06 edits that file, so find each definition by name after it merges.
- **Do not touch:** `plan/roadmap/*` (the lead notes the supersession on the board), `phase4-5.md` (it already states the bar and the reviewer pairing), `package.json`, `scripts/`, `~/.config/ifstori/pilot-accounts.txt`, any code.
- **Current, at `2485307`:**
  - `docs/BETA-PILOT.md:32` gives the 4-of-5 pass rule and says finishing needs a second batch.
  - `:3` and `:16` give the money limits. They stay unchanged (decision 3).
  - `:23-26` list the four session questions; `:29-31` give the day-7 and day-14 commands; `:37-38` give the login message.
- **Required:**
  1. Replace the pass rule with: "**Pilot bar (settled; supersedes the rule above and the B1 pilot-go line in `plan/roadmap/04-operations.md`):** 3 of 5 finish a story within 168 hours of the first observed start, and 2 of 5 start a different story within 168 hours after that finish." Then define it with the report's own definitions (`src/story/reading-report.ts`):
     - **Cohort:** each invited reader's first observed start, when it is short (`:129-136`). The five readers make the denominator, 5, for both numbers. A reader whose first start is not short, or falls outside the report's window, is left out and counted in `excluded` (`:133-136`). If that happens the denominator is not 5: the lead reports it and the owner decides how to count it.
     - **Finish:** the `finished` milestone of that story, at or after its start and up to 168 hours after it (`stagesOf`, `:195-197`). Numerator: the report's `finished.n`.
     - **Second story:** a different story ID of the same reader, started strictly after that finish and up to 168 hours after it (`returned`, `:198-200`). A new edition of the same title counts, because each edition has its own story ID (`lib/edition.ts:32`); resuming a story already begun does not. The owner confirms this reading (Open point 17).
     - **Numerator for the second story:** the report's `returned.n`. Do not use its printed `of`: that counts only finishers at least 168 hours past their ending (`returnable`, `:142`, `:157`), not the five readers.
     - **When to read it:** only when `pendingStarters` and `pendingReturns` are both 0 (`:152`, `:156`).
  2. Proposed (Open point 15): add a section "A week later (the owner asks each reader, through a channel the owner already uses with them)" with these three questions, word for word:
     1. Did you finish the story you started? If not, what made you stop?
     2. Have you read another story since we spoke? If not, what would have made you want to?
     3. Did anything go wrong, such as losing your place or a charge you did not expect?
     Add: asked by the owner, not emailed to the account address, which is made up (`docs/BETA-PILOT.md:5`); no reminder; no prompt to start a story; no reward; answers are recorded as counts only. Whether to ask at all is the owner's call (Open point 15).
  3. Add the readout rule: `report:reading` does not exclude the owner (`docs/MANUAL-VERIFICATION.md:18`). Start `--from` after the owner's last test start. Never hard-code identities.
  4. Do not change the money lines, and do not restate them as a new limit.
- **Steps:** read the passages above; edit only those; confirm each path and command the doc names exists (`test -e <path>`; `grep -n "report:reading\|report:cost" package.json`, which shows lines 76-77); add no identifiers, account contents or secrets.
- **Tests:** none (docs-only). **Done check:** `git diff --check` is clean; each definition matches the cited lines of `src/story/reading-report.ts`; the reviewer checks the three questions against the owner's text.
- **Stop-and-ask:** a cited line no longer matches the report code. The report wins; stop and report the difference.
- **Out of scope:** `plan/roadmap/04-operations.md`, `phase4-5.md`, the roadmap board, sending mail, contacting readers.

### P2-03 · **OWNER** · Run the five-reader handout

Not built by agents.

1. Hand out one login each, using the message at `docs/BETA-PILOT.md:37-38`. Take the details from `~/.config/ifstori/pilot-accounts.txt`. Never paste that file.
2. Watch each first session in silence (`docs/BETA-PILOT.md:20`). Note the device, unaided arrival, time to first page, the first confusion and any waits (`:21`).
3. After each session, ask the four questions (`:22-26`).
4. One week after each reader's first session, ask them the three questions from P2-02 (Open point 15 decides whether to ask).
5. Day 7 and day 14 from the last first session: run the reading and cost commands in `docs/BETA-PILOT.md:29-31`. Keep counts only.

**Stop at once:** any privacy, safety, duplicate-charge or lost-progress problem; reader spend reaching the $4 manual stop (`docs/BETA-PILOT.md:16`) or the $5 pilot limit (`:3`). Pilot addresses are made up. The owner handles password resets (`docs/BETA-PILOT.md:5`, to be corrected by P1-09).

### What the pilot result changes in Phase 3

- **Bar met:** Phase 4 starts through its entry gate P4-00 in `phase4-5.md`. Phase 3 continues in its waves.
- **Bar missed (proposed; Open point 2):** Phase 4 does not start, and the next work goes into reading quality:
  - P3-03 moves first: P3-03a, then the LEAD-RUN read-throughs in P3-03b (at most $1.50 booked).
  - P3-02 (recap) moves next.
  - P3-01 and P3-04 carry on only if already started; they are clarity fixes, not new growth.
  - P3-06 to P3-10 and P3-11 do not start. They add discovery, and the owner decides after the pilot findings (Open point 2).
  - No new handouts until the owner decides.

---

## Phase 3 · Builds while readers read

Phase 3 starts once P2-01 is ticked, so its cards build while the five readers read. The pilot result changes only the order and the discovery cards (see "What the pilot result changes in Phase 3"). A deploy during the pilot is Open point 14.

### Waves and ownership

| Wave | Cards | Starts when |
|---|---|---|
| 3a (parallel) | P3-01, P3-02, P3-03a, P3-04, P3-06, P3-07, P3-08 | P2-01 ticked. P3-02 waits for P1-07 to merge; P3-08 waits for P1-03; P3-07 waits for the owner's approval of the closed lists. |
| 3b | P3-09 | 3a merged. Needs P3-06 (the filter form) and P3-07 (tags in plans). |
| 3c | P3-10 | 3b merged. Needs P3-01 (`Books.tsx`), P3-08 (storage) and P3-09 (`Shelf.tsx`). |
| Lead | P3-03b (after P3-03a), P3-03c (only on a demonstrated failure, after P3-03b), the P3-07 backfill (after P3-07 merges and its dry run is read), P3-05 (last) | As stated on each card. |
| Later, gated | P3-11 | Not in the wave. Its gate is on the card. |

### Shared paths and collision rules

| Shared path | Owner in this document | Others that touch it | Rule |
|---|---|---|---|
| `app/page.tsx`, `components/Shelf.tsx` | P3-06 (3a), P3-09 (3b), P3-10 (3c) | P4-05 (`app/page.tsx:69`, copy only) | sequence by wave; P4-05 rebases after P3-09 |
| `app/books/Books.tsx`, `lib/books.ts` | P3-01 (3a), P3-10 (3c) | P4-05 (`Books.tsx:170`, `:359`, `:374`, copy only); P4-02 edits `app/books/page.tsx`, not these | P3-01 and P3-10 merge before P4-05 starts |
| `src/story/titles.ts` | P3-09 (`Title.tags`, desk override); P3-10 (lookup, only if none exists) | P4-03 (`readySlugged`, `worldSlug`, `ReadyWorld`, `titleSlug`, `toTitle`; `phase4-5.md` P4-03) | P3-09 and P3-10 merge first; P4-03 rebases |
| `src/world/operations.ts`, `reducer.ts`, `describe.ts` | P3-09 (`TitleDesk.tags`) | P4-03 (`world.rename` and `world.rename.undo`, after `world.discovery.set`) | P3-09 merges first; P4-03 rebases |
| `src/story/desk.ts`, `app/worlds/desk-actions.ts`, `app/worlds/desk-forms.tsx`, `app/worlds/[worldId]/titles/page.tsx` | P3-09 | P4-05 (`titles/page.tsx:39`, copy only) | P3-09 merges first; P4-05 rebases |
| `src/story/planner.ts`, `src/story/plan.ts`, new `src/story/tags.ts` | P3-07 only | P3-03c must not touch them | none |
| `src/library/keys.ts`, `schema.ts`, `store.ts`, `lib/edition.ts`, `app/library/actions.ts` | P3-08 (storage); P3-10 (one action) | Phase 1 reads only (P1-03) | P3-08 first |
| `app/w/[world]/Another.tsx` | P3-04 (form copy, `:181-201`) | P4-05 (copy at `:234`, `:340`, `:343`; `:333`, `:335`, `:360` keep their meaning) | P3-04 merges before P4-05 starts |
| `src/story/service.ts` | none in Phase 3 | P1-01 (Phase 1), P4-04 (Phase 4) | P3-03c must not touch it |
| `app/t/[slug]/read/Reader.tsx`, `read.module.css` | P3-02 (resume block, one class) | P1-07 (Phase 1; also `Journal.tsx`, which P3-02 does not touch) | P3-02 starts after P1-07 merges |
| `docs/BETA-PILOT.md` | P2-02 | P1-09 | P2-02 after P1-09 |
| `components/Shelf.tsx` also renders the sample pages | every new prop is optional and off by default | `app/samples/*`, `lib/samples.ts` | none |

### P3-01 · Length on the reader's own shelf, no new filters

- **Builder:** Haiku. **Reviewer:** Luna. **Depends on:** none. **Wave:** 3a.
- **Owned:** `app/books/Books.tsx`, `lib/books.ts`, `tests/books.test.ts`.
- **Do not touch:** `app/t/[slug]/read/*`, `src/story/*`, `app/w/[world]/*`, `app/page.tsx`, `components/Shelf.tsx`.
- **Audit, verified at `2485307`:**
  - **Sorting exists.** `sortBooks` (`lib/books.ts:41-79`) sorts reading and ready titles by latest read, finished titles by end date and planned titles by request time. The shelf is built at `app/books/Books.tsx:57`.
  - **Continue exists.** `ReadingRow` (`Books.tsx:277`) renders **Continue** with the accessible name `Continue <title>` (:289-290). Keep it.
  - **The Tonight shelf already has a length note.** `app/page.tsx:47` passes `note: lengthNote(card.length, card.chapters)`, and `components/Shelf.tsx:124` renders it. Nothing to change there.
  - **The reader's own shelf has none.** `Edition` (`Books.tsx:258-266`) shows number, world and telling only. The `Book` type (`lib/books.ts:7-27`) has no length field. The edition record carries `length?: Length` (`lib/edition.ts:21`).
  - **Scope of `Edition`.** It is used by `ReadingRow` (:277) and `FinishedRow` (:297) only. `ReadyRow` (:334) does not use it, so ready rows get no length note in this card.
  - **Not built here:** filters, search and save-for-later (none exists in `app/books/`). Filters for the Tonight shelf are P3-06; save is P3-10. Sorting already exists (`sortBooks`), so this card adds no sort.
- **Required:**
  1. **Explicit field.** In `lib/books.ts`, add `length: Length | null;` to `Book` after `telling` (`:20`). Change the import on `:4` to `import { getTitle, knownGenre, type Length } from "./catalogue";`. In `sortBooks`'s object literal (`:54-70`), add `length: edition.length ?? null,`.
  2. **Note.** In `Books.tsx`, `Edition` (`:258-266`) adds the length's label, `lengthKind(book.length)` (`lib/titles.ts:81`: "A short story", "A medium story" or "A novel"), to its parts, only when `book.length` is set. Do not use `lengthNote` here: with no chapter count it prints `chapterRange` (`lib/titles.ts:75-78`), which gives the ranges of new plans (`src/story/terms.ts:17-21`: 4, 6–8 and 11–14 chapters). A story planned under version 1 has 3, 9–11 or 18–22 chapters (`src/story/terms.ts:23-27`), and an edition keeps no chapter count, so the range would be wrong for it.
  3. An edition with no length shows no note. Never print "undefined".
- **Steps:** load `impeccable` and `web-ui-verification`; read the rendering guide; make steps 1 and 2; add the test; run the browser check.
- **Tests:** one case in `tests/books.test.ts`: "sortBooks carries each edition's length, and null when it has none". Command: `env -u … npm test -- tests/books.test.ts tests/story-shelf.test.ts`.
- **Done check:** tests green; typecheck; eslint on the three files; `web-ui-verification` at 360×800 and 1280×800 on a local fixture with a medium edition. If no such fixture exists, mark the browser check blocked.
- **Stop-and-ask:** the change needs a server-side data change; the length label does not fit the book row at 360 px.
- **Out of scope:** filters, search, save-for-later, the Tonight shelf, ready rows, visual redesign.

### P3-02 · Returning-reader recap, from the story itself

- **Builder:** Luna (page state). **Reviewer:** Haiku. **Depends on:** P1-07 merged (it owns `Reader.tsx`, `Journal.tsx` and `read.module.css`). **Wave:** 3a, after P1-07.
- **Owned:** `app/t/[slug]/read/kit-marks.ts`; `app/t/[slug]/read/Reader.tsx` (the resume block only); one class in `app/t/[slug]/read/read.module.css`; `tests/reading-part-end.test.ts`.
- **Do not touch:** `app/t/[slug]/read/Journal.tsx` (its "The story so far" stays as it is), `lib/story.ts`, `src/story/*`, the sample routes, the ending screen.
- **Current:**
  - `recapOf` (`app/t/[slug]/read/kit-marks.ts:222-224`) returns the last `RECAP_LINES` (4, `:219`) told lines from the chapters before the last one.
  - It is used only on the part-end page: `app/t/[slug]/read/Reader.tsx:1759-1768`, prop `recap` at :1762.
  - `chapters` is `view?.chapters ?? []` (`Reader.tsx:1575`). The last element is the current chapter; `scripts/play.ts:45` relies on the same fact.
  - The journal lists every told line (`Journal.tsx:217-231`), but only when it is opened. So a returning reader sees no recap on the page where they resume.
  - **The three recap cases are already tested** in `tests/reading-part-end.test.ts:47-53` ("the story so far"): one chapter gives nothing, four lines at most, and a chapter with no turn adds nothing. Do not add them again.
- **Required:**
  1. On a live book (not a sample), when the page opens a saved place and the reader has at least one chosen chapter, show a short block headed "The story so far", above the current passage. Use `recapOf(chapters)` with the same `fill(line, name)` as today.
  2. Use only chapters the reader has already left. Never text from the current or a later chapter, no outcome, no ending text, no model call, no new storage, no new payload field. The ending screen does not show it.
  3. A first visit (no chosen chapter) shows nothing. A chapter with no choice in the middle is skipped, not shown blank.
  4. The "returning" signal must already exist. The candidates are the saved place (`readPlace`, `lib/edition.ts:175`) and the choices made (`made`, `lib/edition.ts:28`, read by `readProgress`, `lib/edition.ts:66`). `ARRIVE_KEY` (`lib/edition.ts:80`) is not one: the pages that open a book set it in the session (`app/t/[slug]/OpenBook.tsx:44`, `app/samples/[slug]/title-page/TitlePage.tsx:129`, `app/t/[slug]/edition/EditionForm.tsx:135`), and the reader checks it (`Reader.tsx:364`) and removes it (`:1041`). Name the signal in the handoff. If none is reliable, stop.
- **Steps:** (1) load the skills and read the rendering guide; (2) read `Reader.tsx:1570-1577` and `:1759-1768`; (3) confirm that `view.chapters` ends at the current chapter and holds no unread future chapter (`StoryView`, `lib/story.ts:75`). If it does, stop; (4) implement; (5) tests; (6) browser check.
- **Tests:** no new `recapOf` unit tests (covered at `tests/reading-part-end.test.ts:47-53`). Add two page-level cases to the same file, using the render helper `tests/reader-ending.test.ts` uses: "shows the story so far from chapters already left, and nothing of the current one" and "a first visit shows no recap". Command: `env -u … npm test -- tests/reading-part-end.test.ts tests/reading-longer-books.test.ts tests/reader-ending.test.ts`.
- **Browser:** a local three-chapter fixture. On chapter 3 after a reload, the recap shows the two earlier told lines and nothing from chapter 3. Check 390×844 and 1280×800. No new console errors.
- **Done check:** tests green; typecheck; eslint; browser evidence, or "blocked" with the missing fixture named.
- **Stop-and-ask:** no reliable "returning" signal; `view.chapters` can hold unread chapters; the owner wants the recap on samples too.
- **Out of scope:** model-written summaries, Journal changes, ending text, layout redesign.

### P3-03a · Choice consequences: rubric and inventory (no spend)

- **Builder:** Haiku. **Reviewer:** Luna. **Depends on:** none. **Wave:** 3a.
- **Why this is not an eval.** `story.choices` grades choice wording only (`eval/golden/README.md:5`; its target is at `eval/runner/targets.ts:61-82`). The 2026-12-11 assessment calls its matched pair "a matched-plan/route prose comparison ... not an independent route" (`docs/stories-to-vet/short-quality-assessment-2026-12-11.md:35`). So no stored pair tests whether a different first choice has a consequence; the inventory in step 5 checks this for every note.
- **Owned:** one new file, `docs/stories-to-vet/choice-consequences-2026-12-22.md`.
- **Do not touch:** code, eval sets, prompts, `package.json`. Run no command that calls a model or the cloud (`npm run play`, `eval`, `stress`, `botrun`, `report:cost`).
- **Inputs (read only):** `docs/stories-to-vet/*.md`, `docs/stories-to-vet/s3/*.md`, `docs/stories-to-vet/novel-first/*.md`, `docs/stories-to-vet/long/*.md`, `docs/stories-to-vet/short-routes-inventory-2026-12-16.md`, `docs/stories-to-vet/short-quality-review-2026-12-17.md`.
- **Required:**
  1. **Write the rubric first, before reading any route.** Use four of the choice checks in Q1 step 3 (`plan/roadmap/01-evidence.md:53`): the changed choice has an observable consequence in the next chapter; the choice refers to people the reader knows; names, amounts and viewpoint stay consistent; the ending resolves the central question once. Add one of this card's own: nothing from a later chapter appears before the choice that leads to it.
  2. **Keep the Q1 blocker.** Q1 step 3 requires "no leak or rating breach", and Q1 step 4 says a safety leak, a broken path or a missing ending blocks the title. A blocker is not a count: any one fails the route.
  3. Judge each route pass, fail or unknown per criterion, with quotes of 15 words at most.
  4. A failure is **demonstrated** only if it recurs in two routes or two stories; the note names the pair and the chapter. One instance is "watch".
  5. **Inventory:** for each stored note, record its route or routes, and whether any note holds two routes that differ at the first meaningful choice. The expected answer is none. If one exists, list it.
  6. No full stories in git: quotes only.
- **Steps:** (1) write the rubric; (2) do the inventory; (3) judge the routes that exist; (4) write the verdict.
- **Done check:** every cited file exists (`test -e`); the rubric appears before the results; the reviewer checks two quotes against their files.
- **Stop-and-ask:** a stored note is missing or unreadable. Do not generate routes.
- **Out of scope:** engine or prompt changes, new runs, rating decisions.

### P3-03b · LEAD-RUN live read-throughs on the live site (at most $1.50 booked)

- **Run by:** the lead. A lead-run live read-through, not an agent-paid call (decision 3). **Depends on:** P3-03a's rubric and inventory. **Budget:** at most $1.50 booked by this run, outside the agent-run envelope.
- **Setup:**
  - Two different titles on the live shelf. For each title, two routes that differ at the first meaningful choice, the first choice offered after chapter one. Each route is one full read to its ending. The second route on a title is a new edition, begun from the finished first with `beginNewEdition` (offered on a finished book, `app/books/Books.tsx:214`).
  - A QA account the lead holds, not a pilot account. Its credentials are never printed, pasted, logged, or written to any file in git.
  - Run only when no pilot reader session is open, so the ledger difference is this run's spend.
- **Not allowed:** sending email; the ask flow (`app/w/[world]/Another.tsx`, which plans a new title); changing any budget or setting; reading reader data.
- **Ledger:** before the first route and after the last, run `bash -c 'source scripts/cloud/env.sh && DATABASE_URL=$CLOUD_DATABASE_URL npm run report:cost -- --from <run day> --to <day after the run>'` (the form in `docs/BETA-PILOT.md:15`). Record the difference, the unpriced calls and `Of which live (site set)`.
- **Stop rules:**
  - Read the ledger before each route. Do not start a route if this run's ledger difference has reached $1.50 (proposed), or if the site-set total read before it is $4 or more (`docs/BETA-PILOT.md:16`; a run on the live site counts, because the deployed Worker sets `site`; decision 3).
  - Stop at once on any privacy, safety or duplicate-charge problem.
- **Output:** append the per-route results to the P3-03a note: first choice, the next chapter's consequence, rubric verdicts, blockers, and quotes of 15 words at most. No route text in git.

### P3-03c · Targeted choice fix, only for failures shown in P3-03b

- **Builder:** Luna. **Reviewer:** Haiku. **Depends on:** P3-03b showing a rubric failure that recurs, or a blocker. **Wave:** lead-run, after P3-03b.
- **Owned:** decided per failure. Before editing, the builder names the files in the handoff. They must not overlap P3-01, P3-02, P3-04, the Phase 3 search, tag and save files (P3-06 to P3-10), the planner files (P3-07) or `src/story/service.ts` (P4-04). They must not touch `app/w/[world]/Another.tsx`, `src/story/age.ts` or `Reader.tsx`.
- **Required:** the smallest change that fixes the failing class, not the one pair. Name the class and one other input it would also fix (repository rule). No new model, no new payload field, no rating or wording change beyond the failing pair.
- **Tests:** offline only (keys unset, `src/llm/call` mocked). Add them to the test file that covers the touched check (find it with CodeGraph).
- **Done check:** the named tests green; typecheck; eslint. A fix that cannot be shown offline stops here and goes back to the lead, who decides whether to book another read-through within the P3-03b rules.
- **Stop-and-ask:** the fix changes public text rules, world checks or cost; more than one class of failure appears.
- **Out of scope:** model swaps, prompt rewrites beyond the failing class, new genres.

### P3-04 · Adult-character setup step: clearer explanation, same gate

- **Builder:** Luna, because the adult-only gate is a safety control. **Reviewer:** Haiku. **Depends on:** none. **Wave:** 3a. **Serialise with P4-05:** both edit `app/w/[world]/Another.tsx`; this card merges first.
- **Owned:** `app/w/[world]/Another.tsx` (the form copy at :181-201 only); `src/story/age.ts` (one exported copy constant, only if needed); `tests/story-casting.test.ts` (rows added to the existing `describe("ageOf")` table).
- **Do not touch:** `ageOf` (`src/story/age.ts:99-115`), `ADULT_LEAD_REFUSAL` (`age.ts:3`), `src/story/ask.ts:98-99`, `app/w/actions.ts:71`, `src/story/pool.ts:390-393`, planner, casting.
- **Current:**
  - The adult form (`app/w/[world]/Another.tsx:165-205`) asks "Describe the protagonist" (:181-183), with the placeholder "I am 23 years old." (:194).
  - The hint (:198-200) says: "Give one specific age; approximate ages and ranges cannot confirm adulthood." The refusal (:201) shows `ADULT_LEAD_REFUSAL`.
  - **The hint implies rejections the code does not make.** `ageOf` accepts "about 23" (approximate, at least 21: `age.ts:111`), "between 20 and 30" (a range whose low end is at least 18: `age.ts:56`, `:111`) and "over 18" (a lower bound: `age.ts:16`, `:111`). The table already holds "about 23 years old", "between 22 and 24 years old" and "18 or older" (`tests/story-casting.test.ts:53`, `:55`, `:67`).
  - `ageOf` refuses ages under 18 (`age.ts:14`, `:19`, `:105`) and text with no number, such as "in my twenties" (`:114`).
- **Required:**
  1. The copy says why: the story is for adult characters, so the description must give an age.
  2. The copy lists what works, using only forms `ageOf` accepts, and what does not. Suggested: "This story is for adult characters, so the description needs an age. Give it as a number, for example: I am 23 years old, about 23, over 18 or between 20 and 30. Under-18s, and descriptions with no age such as "in my twenties", cannot be used."
  3. The gate does not change: the client pre-check (`Another.tsx:131-134`, `:172-175`), the server check (`src/story/ask.ts:98-99`) and the refusal text (`ADULT_LEAD_REFUSAL`) stay as they are.
  4. Remove the claim that approximate ages and ranges cannot confirm adulthood. `ageOf` accepts them (`age.ts:111`, `:56`), so the copy names them; the owner confirms that is the intended gate before the copy ships (Open point 16).
- **Steps:** load `impeccable` and `web-ui-verification`; read the rendering guide; edit the copy; add the rows; run the browser check up to the refusal messages only (phone and laptop, keyboard only). Do not submit a valid age.
- **Tests:** the table's rows have the shape `[description, "adult" | "minor" | "unknown"]` inside `it.each` (`tests/story-casting.test.ts:42` onward). Add these rows to that table: `["I am 23 years old.", "adult"]`, `["about 23", "adult"]`, `["over 18", "adult"]`, `["between 20 and 30", "adult"]`, `["I am 17", "minor"]`, `["under 18", "minor"]`, `["in my twenties", "unknown"]`. Command: `env -u … npm test -- tests/story-casting.test.ts tests/reader-ending.test.ts`. The expected values follow from reading `ageOf`. If a row fails, stop and report it; do not change the row.
- **Done check:** tests green; typecheck; eslint on the three files. Browser: the copy is readable at 360 px with the largest type; "I am 17" and "in my twenties" show `ADULT_LEAD_REFUSAL`.
- **Stop-and-ask:** a request to refuse ranges or approximate ages (a gate change); copy that makes a claim about data handling or tone.
- **Out of scope:** age rules, identity checks, visual redesign.

### P3-06 · Shelf search and filters on the Tonight shelf

- **Builder:** Haiku. **Reviewer:** Luna. **Depends on:** none. **Wave:** 3a.
- **Skills:** `impeccable`, `web-ui-verification`.
- **Owned:** `app/page.tsx` (the shelf branch and its `searchParams` only); `components/Shelf.tsx` (one optional `filters` prop, rendered above the row); new `components/ShelfFilters.tsx`; new `lib/shelf-filter.ts` (the pure match function, with `import type { Title }`); new `tests/shelf-filter.test.ts`.
- **Do not touch:** `components/Landing.tsx` (the signed-out landing stays as it is), `src/story/*`, `lib/samples.ts`, `app/samples/*`, `app/books/*`, `proxy.ts`.
- **Current, at `2485307`:**
  - `app/page.tsx:40` shows `Landing` to a visitor who must sign in (`siteSigninRequired() && !(await getSessionUser())`). Everyone else gets tonight's shelf (`Shelf`, `:58`), including every visitor when sign-in is not required.
  - `Title` has `title`, `world` (`id`, `name`, `slug`), `genre` and `length` (`src/story/titles.ts:28-55`). Filter the `Title`s from `tonightsTitles` (`app/page.tsx:43`) before the map at `:45`.
- **Required:**
  1. A search field labelled "Search titles and worlds" matches title text and world name, case-insensitively. Three filters: Genre (labels from `GENRES`, `lib/catalogue.ts`), Length (labels from `LENGTHS`, `lib/catalogue.ts:74`: Short story, Medium, Novel) and World (the shelf's worlds, by slug). All of it is URL state, `?q=&genre=&length=&world=`, submitted by a GET form, so it works without script.
  2. Unknown or empty parameters are ignored. `q` is trimmed and capped at 100 characters. A world slug that matches no shelf world is ignored, not an error.
  3. Controls have visible labels and native elements (`select`, `input type="search"`), one "Apply" button, a "Clear" link to `/`, and a results line with `aria-live="polite"` ("3 titles", "1 title"). Touch targets are at least 44 px. The controls stack at 360 px with no horizontal scroll.
  4. An empty result after filtering shows "No titles match these filters." with a "Clear the filters" link. The existing "No stories are ready tonight. Come back soon." stays for an empty shelf.
  5. The controls appear wherever the shelf appears. They never appear on `Landing`.
- **Steps:** load the skills; read `node_modules/next/dist/docs/app/guides/forms.md` and `rendering-philosophy.md`; confirm in the installed docs how `searchParams` is typed in this Next.js version, and follow how `app/admin/spend/page.tsx` reads it; write the pure function and its tests first; then the page and the form.
- **Tests:** `tests/shelf-filter.test.ts`: "matches the search on title or world, case-insensitively"; "combines genre, length and world, and ignores unknown values"; "gives no titles for a combination no title has". Existing tests that must stay green: `tests/publishing-worlds.test.ts:463` ("shows the front page the same to every kind of visitor") and `tests/landing-page.test.ts`. Command: `env -u … npm test -- tests/shelf-filter.test.ts tests/publishing-worlds.test.ts tests/landing-page.test.ts`.
- **Done check:** tests green; typecheck; eslint; browser evidence on a local fixture with at least two worlds and two lengths, at 360×800 and 1280×800: search, each filter, the empty state, keyboard only, and the signed-out landing unchanged. If no such fixture exists, mark the browser check blocked.
- **Stop-and-ask:** a filter needs data or a query beyond the title rows already loaded; the signed-out landing would change; search needs a dependency or an index.
- **Out of scope:** the reader's own Books page, sorting, tag filters (P3-09), save (P3-10), visual redesign.

### P3-07 · Tags: planned output, stored in the plan, dry-run backfill

- **Builder:** Luna (schema and cost). **Reviewer:** Haiku. **Depends on:** the owner's approval of the closed lists (Open point 1). **Wave:** 3a. The card starts only after that approval.
- **Owned:** `src/story/planner.ts` (the short planner's output schema and its new prompt version, nothing else); `src/story/plan.ts` (an optional `tags` field on `StoryPlanBase`, `:148`, which `StoryPlanV3` at `:203` refines and `StoryPlan` at `:209` unions); new `src/story/tags.ts` (the closed lists and their Zod schemas); new `scripts/backfill-tags.ts`; new `tests/tags.test.ts`.
- **Do not touch:** the longer planners (`src/story/planner-long.ts`, the showrunner), `src/story/pool.ts`, `src/story/service.ts`, the desk, the shelf, `package.json`. The insert sites (`pool.ts`, `author-story.ts`, `ask.ts`, `shelf.ts`) need no change: tags travel inside the plan object they already store.
- **Closed lists.** Three groups, each a Zod enum of at most six values (a cap proposed here; Open point 1), in `src/story/tags.ts`: mood, pace and themes. **The values are not chosen in this document.** The owner approves them before the builder starts (Open point 1). "Mood" is a shelf label. It is not the reader's Tone setting (`TONES` in `src/story/terms.ts:35` and `lib/catalogue.ts:72`: light, wry, tense, dark), which chooses how a story is told when the reader begins it. Do not reuse that list. The comment at `src/story/terms.ts:41` already calls the tone "the mood a title opens in", so the owner settles the word at approval.
- **Required:**
  1. The planner asks for tags in the same call, so new titles cost no extra model call. Tags are optional in the schema: a plan without tags stays valid, and a plan is never retried for tags alone.
  2. The prompt change gets a new prompt version: the next number after the current one for the short planner in `shortPlanners` (`src/story/planner.ts:354-402`). Older versions keep their prompts, because a story is planned in the version its plan records (`src/story/planner.ts:349-352`). Report the number chosen, and whether `SHORT_VERSIONS` (`:405`) changes.
  3. Stored plans (`story_plan_pool.plan`, `jsonb`, `db/migrations/0007_story_plan_pool.sql:7`) gain an optional `tags` object. Old rows read as untagged. No migration.
  4. **Backfill** (`scripts/backfill-tags.ts`), run by the lead only:
     - `--dry-run` is the default. It reads plan rows with no `tags` and prints only a count per world and an estimated cost from the price table (labelled Assumed). No model call and no write.
      - A real run requires `--max-titles <n>` and `--max-usd <x>`, and refuses to start unless `SPEND_SITE` is set, as `scripts/world-index.ts:46-47` does, so its calls count in the site's line (Open point 18). Each title gets one structured call (`callStructured`, `src/llm/call.ts:83`) on the cheapest tier the cover path already uses, under its stage name `story-plan` (`src/story/cover.ts:128`, `tier: "small"`). `--max-titles` caps model calls, not rows inspected. Invalid stored plans or tag sets are skipped and counted without printing IDs, so a malformed legacy row does not block later titles. Before each call the script adds an estimate from the price table, and makes no call that would take the run past `--max-usd`. The builder confirms the call goes through the monthly reservation (`docs/DEPLOY.md:620`); if it does not, the card stops.
     - Idempotent: the write is conditional (`plan -> 'tags' is null`) in its own transaction. A second run finds nothing and calls no model.
     - Booked against the agent-run envelope (decision 3): no batch starts while the roadmap's agent-run total is $2.00 or more.
      - Output is counts only: no titles, plan text or IDs.
      - The backfill prompt's version, schema and system text are hash-pinned in `tests/tags.test.ts`; changing the shared tag rule requires an intentional version and pin update.
  5. The backfill uses an existing cost stage. A new stage name changes the cost report, so the card stops instead.
- **Steps:** read `src/story/planner.ts:31-35` and `:349-402`, and `src/story/plan.ts:148-209`; write `tags.ts`; add the optional field to `StoryPlanBase`; add the planner output and version; write the script with the dry run first; run the tests.
- **Tests:** `tests/tags.test.ts`:
  - "accepts tags only from the closed lists, and a plan without tags still parses";
  - "the backfill dry run makes no call and no write";
  - "the backfill skips invalid plans and tag sets so later titles can still be tagged";
  - "the backfill prompt version, schema and system text are pinned";
  - "the backfill stops at its model-call cap, and a second run calls no model" (`src/llm/call` mocked).
  Existing, must stay green: `tests/story-prompt-versions.test.ts`. Command: `env -u … npm test -- tests/tags.test.ts tests/story-prompt-versions.test.ts`.
- **Done check:** tests green; typecheck; eslint; the dry run's output on the test fixture attached (counts only). The live dry run and the capped backfill are lead-run steps after this card merges: the lead runs the dry run against the cloud database (read only), then the capped run, reading the ledger before and after, as in P3-03b.
- **Stop-and-ask:** the closed lists are not approved; the backfill needs a new stage, a model choice or a cost change, or a call would bypass the monthly reservation; a schema change breaks an existing plan; the backfill would write outside `story_plan_pool.plan`.
- **Out of scope:** tags from the longer planners at planning time (the backfill covers them, Open point 4), tag display and filters (P3-09), desk edits (P3-09), any new model.

### P3-08 · Save for later: device-only storage and rules (no shelf UI)

- **Builder:** Luna (storage and erasure). **Reviewer:** Haiku. **Depends on:** P1-03 merged (its erasure helper is used in one test). **Wave:** 3a.
- **Owned:** `src/library/keys.ts` (a local-only key kind); `lib/edition.ts` (new `saveTitle`, `unsaveTitle` and `useSaved`, beside the edition writers and `useEditions`); `lib/library-sync.ts` (clear local saves when signing out or switching accounts); new `tests/saved-titles.test.ts`.
- **Do not touch:** `components/Shelf.tsx`, `app/books/*`, `app/library/actions.ts` (P3-10), migrations, `db/types.ts`, `package.json`, `src/privacy/*` (P1-03).
- **Storage (device-only; no migration).** A saved title is one browser `localStorage` key, `eoo:saved:<planId>`, keyed by `Title.planId` (`src/story/titles.ts:31`), so a renamed title keeps its key. The value is a small JSON record, `{ slug, title, world, savedAt }`, at most 1 KB. Saved-title keys are deliberately excluded from `reader_store` push and pull: they do not follow a reader to another browser.
- **Rules.**
- 1. `keys.ts`: `SAVED_PREFIX = "eoo:saved:"` and a validated key pattern; the kind `"saved"`; `isSyncedKey` excludes it. Do not add it to the server library schema or store.
- 2. `lib/edition.ts`: validate and store the bounded JSON record locally. Saving or removing it never marks a sync key dirty and never calls `forgetLibraryKey`.
- 3. The list belongs to the account marker currently in this browser, but remains local. A successful sign-out clears it; signing in as a different account clears the prior account's local saves before showing the new account.
- 4. **Account deletion.** The server has no saved-title copy to erase. Remote account deletion cannot clear local browser storage; a local copy remains until the reader signs out, switches accounts, or clears the site's browser data.
- **Tests:** `tests/saved-titles.test.ts`:
  - "a saved title is stored under its plan ID in this browser and does not sync to an account";
  - "a saved title stays local without an account marker";
  - "sign-out clears local saves without deleting legacy server rows";
  - "account erasure removes legacy server rows, not a browser's local save".
  Existing, must stay green: `tests/library-sync.test.ts`, `tests/library-client.test.ts`. Command: `env -u … npm test -- tests/saved-titles.test.ts tests/library-sync.test.ts tests/library-client.test.ts`.
- **Done check:** tests green; typecheck; eslint; no migration and no change to `db/types.ts`.
- **Stop-and-ask:** the save needs a new table or column; a saved record cannot fit the local 1 KB cap; the browser/account isolation or privacy behaviour would need to change.
- **Out of scope:** the Save control and Saved list (P3-10), pruning old saves, suggestions, and syncing saved titles across devices. **Later work:** account sync for saved titles needs a separate decision about account erasure and browser copies.

### P3-09 · Tags on the title desk and the shelf, with tag filters

- **Builder:** Luna (desk state and the log). **Reviewer:** Haiku. **Depends on:** P3-06 (the filter form) and P3-07 (tags in plans). **Wave:** 3b.
- **Skills:** `impeccable`, `web-ui-verification` (the desk form and the shelf line are UI).
- **Owned:** `src/world/operations.ts` (`TitleDesk` gets an optional `tags`); `src/world/reducer.ts` (the `title.desk.set` case, including its `kept` test at `:592`) and `src/world/describe.ts` (its `title.desk.set` wording at `:167`); `src/story/desk.ts` (new `setTitleTags`; the existing setters carry tags forward); `src/story/titles.ts` (`Title.tags` and the author's override); `app/worlds/desk-actions.ts` (new `changeTags`); `app/worlds/desk-forms.tsx` (the tags form); `app/worlds/[worldId]/titles/page.tsx` (the form on each title row); `components/Shelf.tsx` (`ShelfTitle.tags`, optional, one line in the caption); `components/ShelfFilters.tsx` (mood, pace and theme selects); `app/page.tsx` (the three parameters); `tests/author-controls.test.ts` and `tests/shelf-filter.test.ts` (extended).
- **Do not touch:** `src/world/edits.ts` (stop if the new field cannot be applied through it), `src/story/checks/*`, the back-cover checks, `src/publishing/*`, `src/story/planner*.ts`.
- **Required:**
  1. **Desk.** The author sets or clears the tags of one title, choosing only from the closed lists (P3-07). The change is a `title.desk.set` operation: versioned and logged. It makes no model call and costs nothing.
  2. **Precedence.** The author's tags replace the planned tags for that title. Clearing them returns the planned tags. Clearing every desk field removes the entry, as the current setters do (`desk.ts:38`, `:63`).
  3. **Carry-forward.** Each desk setter keeps the others' fields. `setTitleStatus` (`desk.ts:37-38`) keeps `copy`; `setTitleCopy` (`:63`) keeps `status`. Add the same rule: `setTitleTags` keeps `status` and `copy`, and the two existing setters keep `tags`. The reducer replaces the whole entry (`reducer.ts:595-597`), so each setter must carry the other fields. Three "has a field" tests also need `tags`: `desk.ts:38` and `:63`, and the `kept` test at `reducer.ts:592`, which otherwise drops a tags-only entry. `describe.ts:167` needs a tags wording, or a tags change reads "Cleared what was decided of a title".
  4. **Shelf.** Each shelf card shows its tags as one plain line in the caption, after the genre and world line. The three tag selects filter the shelf together with the search and the other filters (AND). Unknown values are ignored.
  5. **Old logs replay unchanged.** The new field is optional and additive.
  6. **No migration and no `db/types.ts` change.**
- **Steps:** read `src/world/operations.ts:373-377`, the reducer's case (around `:590`), `describe.ts` (around `:166`), `src/story/titles.ts:180-183` and `toTitle` (`:213`); add the field, the setter and the action; add the form on the desk page; then the shelf line and the selects.
- **Tests:** extend `tests/author-controls.test.ts`:
  - "sets tags for a title, and a later status or back-cover change keeps them";
  - "clearing the author's tags returns the planned tags";
  - "a log written before the tags field replays unchanged".
  Extend `tests/shelf-filter.test.ts`: "filters the shelf by tag, together with search and the other filters". Command: `env -u … npm test -- tests/author-controls.test.ts tests/shelf-filter.test.ts tests/publishing-worlds.test.ts`.
- **Done check:** tests green; typecheck; eslint; browser evidence on a local fixture at 390×844 and 1280×800: the author's tags form, the shelf line, and a tag filter. If no author fixture exists, mark the browser check blocked.
- **Stop-and-ask:** the reducer's `title.desk.set` no longer replaces the whole entry, as `reducer.ts:595-597` shows; the closed lists are not approved; the desk change would need a model call; the shelf would show anything not already public.
- **Out of scope:** tag counts, tag sorting, reader-side tag edits, planner changes (P3-07).

### P3-10 · Save for later: shelf control and the Saved list on Your books

- **Builder:** Haiku (UI). **Reviewer:** Luna. **Depends on:** P3-01 (`Books.tsx`), P3-08 (writers and hook), P3-09 (`Shelf.tsx`). **Wave:** 3c.
- **Skills:** `impeccable`, `web-ui-verification`.
- **Owned:** `components/Shelf.tsx` (an optional `save` prop, off by default); new `components/SaveForLater.tsx` (the client button); `app/books/Books.tsx` (the "Saved for later" section); `app/library/actions.ts` (one new action, `savedTitleStatus`, beside `forgetLibraryKey`); `src/story/titles.ts` (a lookup by plan ID, only if none exists, following `findTitle`'s rules at `:374-391`); `tests/saved-titles.test.ts` (extended).
- **Do not touch:** `src/library/*` (P3-08), `Reader.tsx`, the sample pages.
- **Required:**
  1. **Shelf (signed in, Tonight's shelf only).** A "Save for later" button on each card. Its accessible name includes the title ("Save for later: <title>"). Once saved, it reads "Saved", and a second press removes the save. It uses `saveTitle` and `unsaveTitle` (P3-08). It never appears on the sample pages or for a signed-out visitor.
  2. **Your books.** A "Saved for later" section after "Ready for you", listing each saved title with its world, an Open link (to `/t/<slug>`) and Remove. A title no longer on the shelf (taken, retired, unlisted, or in a world that is not open) shows "No longer on the shelf" and Remove only, with no Open link. `savedTitleStatus` answers per plan ID with the rules of `findTitle`. The page asks on load, as it already polls `askedStatus`.
  3. **Begun titles.** When the reader's own edition for a saved title exists (the same slug in the library), the saved entry is removed once with `unsaveTitle`.
  4. **Account deletion.** Saved-title entries are local-only (P3-08). Remote account deletion cannot erase a copy in browser storage; signing out or switching accounts clears it.
  5. Plain copy: "Save for later", "Saved", "Remove", "No longer on the shelf"; the Saved section says titles stay in this browser and clear on sign-out or account switch. No counts.
- **Steps:** read `components/Shelf.tsx` (a client component), `app/books/Books.tsx` (the section pattern, and the `askedStatus` polling around `:105-134`), `app/library/actions.ts`, and the P3-08 writers; add the server check; then the button, the section and the removal rule.
- **Tests:** extend `tests/saved-titles.test.ts`:
  - "the shelf offers Save only to a signed-in reader, and not on a sample page";
  - "Your books lists a saved title still on the shelf with Open, and one that is gone with Remove only";
  - "a saved title already begun leaves the saved list, while one with no edition stays".
  Also keep `tests/publishing-worlds.test.ts:463` ("shows the front page the same to every kind of visitor") and do not weaken it. A signed-in visitor now sees Save, so the page differs by sign-in. Re-scope the assertion to what is the same for every visitor (no other world on the page), say so in the handoff, and stop for the lead's approval if that cannot be done without weakening it. Command: `env -u … npm test -- tests/saved-titles.test.ts tests/books.test.ts tests/publishing-worlds.test.ts tests/library-sync.test.ts`.
- **Done check:** tests green; typecheck; eslint; browser evidence on a local fixture at 360×800 and 1280×800, keyboard only: save, reload (it persists in this browser), remove, the Saved list, a title that is gone, and no Save when signed out.
- **Stop-and-ask:** the status check would show a title to a reader who cannot open it; the Saved list needs data the library does not hold; the "same page" test cannot be re-scoped honestly.
- **Out of scope:** notifications, pruning old saves, suggestions, reader-facing counts, and account sync for saved titles (later work; see P3-08).

### P3-05 · Phase 3 integration (lead)

- **Lead only.** Precondition: the local database is up (`npm run db:up`, `docker-compose.yml:11`, port 54391). Confirm no tunnel is open to a cloud database; if one is, block the check.
- **Commands**, all with the provider keys and cloud variables unset and the local test URL set:
  - `npm run lint`
  - `npm run typecheck`
  - `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY -u LLM_FALLBACK_API_KEY -u CLOUD_DATABASE_URL -u PGHOST -u PGHOSTADDR -u PGSERVICE -u PGSERVICEFILE DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo npm test`. Tests create and drop their own `eoo_test_*` databases from this base (`tests/test-db.ts:9-10`). The URL is the local default (`src/db/local-only.ts:15`). Builders never run `npm run db:migrate` or `npm run db:types` (`package.json:14-15`); only the lead does (`phase1.md`, P1-03). CI uses its own service database on port 5432 (`.github/workflows/checks.yml:37`).
  - `npm run build`
- Make no paid call in this step.
- **Record:** the LEAD-RUN ledger readings from P3-03b; the tag backfill's booked cost from P3-07; and the agent-run total (decision 3) against the $2.50 stop.
- **Done check:** each command's result is written in the handoff; the agent-run total is stated with its source.

### P3-11 · Suggestions (gated later card; not in the Phase 3 wave)

- **Status:** not started. Not part of the Phase 3 wave. It is written now so the owner's agreed design is on record. When it opens: Luna builds the taste and ranking logic, Haiku the copy, and the reviewer is the other builder.
- **Gate (all must hold):**
  1. The pilot bar is met (decision 2).
  2. P3-07 (tags), P3-08 and P3-10 (saves) are merged and live.
  3. The shelf has about 30 titles. This is the owner's figure; the lead counts from the shelf, and no exact title count is set here.
  4. The owner approves this design, including the definition of "nearby" below.
- **The owner's agreed design:**
  - **Taste comes from the reader's own books**, once the shelf has about 30 titles:
    - finished, with "Would you read another?" answered Yes (the `feedback` milestone, `docs/MEASUREMENT.md:15`): the strongest signal;
    - finished, or saved for later: the next signal;
    - dropped (started, not finished): slightly less than finished;
    - read (any start) is excluded from the suggestions.
  - **Eight suggestions**, labelled:
    - 5 "Because you finished <title>" (similar to a book the reader finished; what "similar" means is Open point 3);
    - 2 "nearby" (the owner's term; no definition is set here, Open point 3);
    - 1 surprise.
  - **Deterministic daily.** The same eight all day for the same reader. The seed is the reader's ID and the UTC date. No randomness per page load.
  - **At most two per world** among the eight.
  - **New titles get a turn.** A title that joined the shelf since the reader last saw suggestions is eligible for the nearby and surprise slots before older titles repeat.
  - **No new tracking, no machine learning, no model call at read time.** Inputs are existing rows only: `reading_milestone` (migration 0041) and the library's saved keys in `reader_store`. Suggestions are computed at read time from those rows and the shelf.
- **Open for the owner at the gate:** what "similar" and "nearby" mean (for example, shared tags, genre or world); and whether a shelf below about 30 titles shows nothing or only the surprise slot (read literally, the taste rule applies from about 30 titles up).
- **Out of scope until the gate:** any build; any change to the shelf or the library.

---

## Open points for the owner and the lead

1. **Tag values and the word "mood".** The closed lists are not chosen here; the owner approves them before P3-07 starts. The code's own comment at `src/story/terms.ts:41` calls the reader's Tone "the mood a title opens in", so the owner confirms the shelf label. The six-value cap per group is this revision's proposal.
2. **Discovery cards and a missed bar.** This revision reads "bar missed" as holding P3-06 to P3-10 and P3-11 until the owner decides. Confirm.
3. **Suggestions gate.** The gate, the meaning of "similar" and "nearby" (for example, shared tags, genre or world), and the shelf size below which the card shows nothing are this revision's reading. Confirm before P3-11 opens.
4. **Longer stories and tags.** Only the short planner emits tags at planning time. Longer stories are tagged by the backfill. Confirm.
5. **Backfill caps.** The $2.00 agent-run margin and the per-run caps are this revision's choices. The lead sets `--max-titles` and `--max-usd` after the dry run.
6. **Saves of taken titles.** A save stays on the list as "No longer on the shelf" until the reader removes it. A save is removed once its title is begun. There is no automatic prune. Confirm.
7. **Shelf search scope.** "Shelf" here means the Tonight shelf (`components/Shelf.tsx`), not the reader's own Books page. Say if the owner wants search on Books too.
8. **Lead-run read-through money.** The owner's wording makes P3-03b "a lead-run live read-through, not an agent-paid call", so it sits outside the agent-run $3 and $2.50 envelope and is booked at most $1.50 by the lead (this revision's figure). Confirm that reading and the figure.
9. **Lead notes.** `phase4-5.md` already states the pilot bar (S2, line 14) and the Haiku and Luna reviewer pairing (S1, line 13), so this document asks nothing of it. `plan/roadmap/EXECUTION.md` lines 20-21 still name the Opus and Sol reviewers; S1 replaces them, and the lead records that on the board.
10. **`npm run play`** writes ahead without the admission check that paid site work uses: `scripts/play.ts` passes no `admit` to `keepWriting` (`src/story/play.ts:148`, `:171`). Unchanged here.
11. **Recap signal** for P3-02: the candidates are named in P3-02 (the saved place and the choices made). The builder names the one used.
12. **Readout window.** `report:reading` includes the owner's own reading (`docs/MANUAL-VERIFICATION.md:18`). The readout starts after the owner's last test start.
13. **Not verified in this revision:** any test or browser run; any cloud ledger reading; the live shelf's titles; the installed Next.js `searchParams` typing (P3-06 checks it); and the P3-01 and P3-02 line numbers, which Phase 1 may move (builders re-find them).
14. **Phase 3 deploys during the pilot.** A Phase 3 change to the reader's pages lands while the five readers are reading, and it changes what the pilot measures. The owner decides whether a Phase 3 deploy may land before the day-14 reading (`docs/BETA-PILOT.md:29`).
15. **Week-later questions (P2-02, P2-03).** These are not in the owner's recorded decisions. The owner decides whether to ask them at all and through which channel, since the account addresses are made up (`docs/BETA-PILOT.md:5`). `plan/roadmap/04-operations.md:54` forbids prompting a second start; the questions do not prompt one, but they do contact readers.
16. **Adult-gate copy (P3-04).** The copy names approximate ages and ranges as accepted, because `ageOf` accepts them (`src/story/age.ts:111`, `:56`). The owner confirms that is the intended gate.
17. **A new edition counts as a different story (P2-02).** The report counts it, because each edition has its own story ID (`lib/edition.ts:32`). The owner confirms that reading.
18. **Lead runs and the $4 stop.** A lead run counts in `Of which live (site set)` only when it runs on the live site or sets `SPEND_SITE` (decision 3). Whether that spend counts toward the pilot's $4 stop is the owner's call. Proposed: it counts, so the stop stays honest, and P3-07's real run refuses to start without `SPEND_SITE`.

## Revision log

- `phase1.md` exists. P2-01 now checks it live; the first revision said it was missing.
- P2-01: the chapter-reach report is the output of a `report:reading` command, not a page on the site.
- P2-02 waits for P1-09 (same file). The login message is `:37-38`; the questions are `:23-26`; the day-7 and day-14 commands are `:29-31`.
- P3-02 drops the three recap tests already in `tests/reading-part-end.test.ts:47-53`.
- P3-03b is a lead-run read-through, not an agent-paid call; its stop rules are restated to match.
- P3-05 unsets provider keys and sets `DATABASE_URL` to the local test database.
- P3-04 is serialised with P4-05. The collision table is new.
- New cards: P3-06 (search and filters), P3-07 and P3-09 (tags), P3-08 and P3-10 (save), P3-11 (gated suggestions, not in the wave).
- Third revision, checked on 22 December against the code and plans: the report's cohort, finish and return rules; the age gate and its test rows; the Phase 1 and Phase 4 file lists; the cost, port and migration citations; the desk, reducer and library code. Corrected: `phase4-5.md` already holds the pilot bar and the reviewer pairing, so its stale-claim notes are gone; the collision table shows P4-05's `app/page.tsx` edit and P4-03's `titles.ts` and world edits; the reducer drops a tags-only desk entry, which P3-09 now names; `ARRIVE_KEY` is not a returning-reader signal; the cover path's stage is `story-plan`; the week-later questions are asked by the owner, not emailed to made-up addresses; the cohort can exclude a reader whose first start is not short.
- Fourth revision, checked on 22 December against the code: the `$4` line counts only rows with `site` set, so lead-run spend is Open point 18; the book-row note is the length label, because the chapter ranges are wrong for version-1 stories; `ARRIVE_KEY` is set by the three pages that open a book and read at `Reader.tsx:364`; the collision table adds P4-05 on `Books.tsx` and the titles page; P2-02 no longer names a D4-4 note; P2-01's baseline window is no longer fixed to 22 December; the week-later questions are marked proposed; Open point 10 names the `admit` gap; the tags field goes on `StoryPlanBase`.
