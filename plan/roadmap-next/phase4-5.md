# ifstori · Phases 4 and 5: implementation cards

Revision 4, 22 December 2026. Luna's review is applied in one round and checked against the code. Revision 4 re-checks revision 3's citations and fixes the ones that were wrong. Every settled decision is applied unchanged. Checks ran on `main` at `2485307`. That is 334 commits past the roadmap baseline `511a367` (`plan/roadmap/README.md:3`, `plan/roadmap/EXECUTION.md:7`). EXECUTION.md says phase 0 branches from `511a367`, so the owner confirms the base before the first branch is cut. No card has started. The main checkout's only uncommitted change is the owner's `AGENTS.md`, which no card touches.

**Scope.** Phase 4: builder clarity, world display-name editing with undo, stable addresses, and an earlier first readable title with honest progress copy. Phase 5: an opt-in "Stories set here" on world pages, a cost-per-finished-story report, and a pricing decision document. Not in either phase: EPUB, chapter control, multi-book, payment code, longer-book work, a new brand system, owner counts. Keep the current visual design.

**Start gate (both phases).** The same five invited readers: the first five of B1 (`plan/roadmap/04-operations.md`, B1 step 3). Pass: at least 3 of the 5 finish their first story within 7 days of starting it, and at least 2 of the 5 start a different story within 7 days of that ending. A reader who never starts counts against. The owner records the result. `npm run report:reading` (`package.json:77`, `scripts/report-reading.ts`) corroborates only. Its `finished` and `returned` ratios use the same two windows (`src/story/reading-report.ts:62-66`). It never decides the gate. B1 step 5 (`plan/roadmap/04-operations.md:55`) sets other pilot thresholds: 4 of 5 reach the sample, and 6 of 10 finish. This gate governs Phases 4 and 5 only and does not change B1. The owner decides whether B1 needs the same wording.

## Settled decisions

| # | Decision |
|---|---|
| S1 | Reviewers: Haiku reviews Luna's cards, and Luna reviews Haiku's. This replaces the two reviewer rows of the model table in `plan/roadmap/EXECUTION.md` (lines 20-21). The other rows stand. |
| S2 | Start gate: as stated above. |
| S3 | Addresses persist independently of the display name. A world's address is stored in `world.address`, assigned at first ready, and backfilled for existing ready worlds to the address they resolve to today, including collision suffixes. A rename never changes an address. |
| S4 | Rename: logged with the old and new value. An explicit undo restores the name in one transaction. Old logs still replay. |
| S5 | Listing: one eligibility predicate, used at opt-in and at query. Opt-out always works. Consent is cleared in the same transaction on edition withdrawal and on world withdrawal. Nothing is restored automatically. The predicate is in P5-02, and Known consequences 1 names where it differs from the existing rules. |
| S6 | Owner control copy: "Show this edition under Stories set here on its world's page. Readers who cannot open it can see its title and cover. Readers who can already open it can also see its progress or ending. This does not change who can read it." |
| S7 | Labels: the table in P4-02. |
| S8 | Write-ahead: after each slot is filled, its first chapters are written. The trailing call is removed. A refused reservation waits for a later refill. |
| S9 | One "Being prepared" state covers planning and writing. The queued, long-wait, ready and failed states stay. |
| S10 | Owner counts are removed. P5-05 is not built, and its ID is not reused. |
| S11 | Spend per finished short = all known spend of the short-start cohort ÷ the cohort's finished shorts. Unfinished starts stay in the spend. Zero finishes prints "no finished short in this window". |
| S12 | Pricing decision document: `docs/pricing-decision.md`. |

## Defaults where the settled text is silent

The settled text does not decide these. Each card uses the default below. The owner may change one before its card starts. None reopens a settled decision.

| # | Default |
|---|---|
| D1 | **Owner decision:** renaming changes only the displayed world name. `world.rename` and `world.rename.undo` do not make prepared titles stop fitting, trigger paid replanning, or replace titles. A prepared story may keep the old world name. Keep this title-fit classification in one shared place. |
| D2 | The listing predicate also requires the world to be not archived and to have at least one source. Both come from the existing signed-out gate (`src/publishing/visibility.ts:33`, `:36`). They narrow the listing. |
| D3 | An unready world keeps its address. Today it releases its slug, because `readyWorlds` lists only ready worlds (`src/world/ready.ts:45-68`). |
| D4 | Rename and its undo run inside the shared `edit` action (`app/worlds/actions.ts:353`; its `submit` is at `:362`), not in new server actions. Every Undo control already posts `intent=undo` there: `app/worlds/edit-form.tsx:68`, `app/worlds/last-edit.tsx:40`, `app/worlds/[worldId]/history/page.tsx:84`. |
| D5 | Copy that promises a fixed time loses the time at every site listed in P4-05, and nowhere else. Chapter-level progress keeps its wording (D7). |
| D6 | In this card, "listed" means shown under Stories set here, the term `storyListed` already documents (`src/publishing/visibility.ts:102`). World search listing is a different concept: `world.discovery.set`, `setDiscovery`, `discoveryConsent` and `listingBlocks` in `src/world/ready.ts:106-155`. No card reuses or renames those names. |
| D7 | Chapter-level progress inside a story already begun keeps its wording: "The rest of the chapter is being set." and its neighbours (`app/t/[slug]/read/Reader.tsx:89-91`, `:1610`), `lib/books.ts:161`, `app/t/[slug]/read/kit-marks.ts:228`, and "Reading: a chapter being set" (`app/samples/page.tsx:17`). S9 covers the story-level planning and writing states only. The owner may widen this before P4-05 starts. |

## Rules for every card

- **Reviewer:** S1. Each card names its builder and reviewer.
- **Spend:** no paid model call and no live spend (`EXECUTION.md`, Hard limits). Every command runs as `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY …`. A live check waits for the operator's approval of budget and limits (`plan/roadmap/README.md:16`).
- **Never** edit `package.json` or a lockfile, touch the shared `eoo` database, merge, push, deploy, or read production. Tests use throwaway databases, which are dropped afterwards (`EXECUTION.md`, item 3 of "Running a wave").
- **Migrations** are named without numbers, for example `db/migrations/_world_address.sql`. The lead assigns the number and runs `npm run db:migrate` on a scratch database. The latest existing migration is `0044_price_failed_calls.sql`.
- **Generated types.** `src/db/types.ts` is generated, and `npm run db:types` names the shared `eoo` database (`package.json:15`). A builder writes the new field by hand to match its migration. The lead runs the generator against a scratch database and confirms that the only change is that field.
- **Worktrees** follow `EXECUTION.md` (lines 8-11): `git worktree add -b roadmap/pN-<id> <path> roadmap/phase-N`, then `cp -cR node_modules <path>/node_modules`, under the harness worktree directory. Never edit the main checkout.
- **UI cards** load the `impeccable` and `web-ui-verification` skills before editing, and report browser evidence, marked as emulated where it is.
- **Reader-facing copy** is British, plain and brief. No score, rank, risk label, streak, or choice popularity. Keep "ifstori" and the edition number on the cover (`plan/roadmap/README.md:7`).
- **Next.js.** This app uses the App Router. Before writing any code, read the relevant guide under `node_modules/next/dist/docs/`, and heed its deprecation notices. Start with `node_modules/next/dist/docs/app/guides/upgrading/version-16.md`. Then read `node_modules/next/dist/docs/app/guides/server-actions.md` (every action is an untrusted POST endpoint: authorize and validate inside it) and `node_modules/next/dist/docs/app/guides/forms.md`. For metadata changes, read `node_modules/next/dist/docs/app/api-reference/functions/generate-metadata.md`. The Pages Router guides under `node_modules/next/dist/docs/pages/` do not apply.
- **Stop** and report after two failed attempts at the same check, or after 20 minutes without a log line. Stop at once on a stop condition in the card.
- **Handoff** uses the format in `plan/roadmap/README.md:80`: `ID / ready for review | blocked / base revision / files / observed before → after / commands and results / browser or report evidence / unverified cases / rollback / next eligible ID`. Show counts, not personal data.
- **Concurrency.** Cards in the same wave do not share a file.

---

## Phase 4 · Builder clarity, names, and first readable title

### P4-00 · Start gate (lead)

Builder: none. The lead records the check.

Gate: S2. The owner has recorded the five readers' results. Counts only; no names in the repository.

Stop: the record is missing. Do not open P4-01.

### P4-01 · Assumptions to re-verify

Builder: Haiku. Reviewer: Luna. Depends on P4-00. Wave 0. Read-only; no owned files.

**Checked in review at `2485307`.** Each line is confirmed again at build time. A correction that changes a card's scope stops the phase.

- Author tabs: `app/worlds/room.tsx:44-53`. "The story" is `:49` (→ `/story`); "Stories" is `:51` (→ `/stories`).
- "Your worlds" links: `room.tsx:94-98` (masthead, text at `:96`, → `/worlds`); `components/AccountMenu.tsx:103-109` (text at `:106`, → `/worlds`); `app/admin/page.tsx:256-260` (text at `:258`, → `/worlds`); `app/books/page.tsx:53-65` (the reader's own worlds, label at `:55`, → `/w/<slug>/yours`).
- Display name: `world.name` is a column. Reducer state holds no name (`src/world/reducer.ts:61-100`). The `world` table (`src/db/types.ts:545-557`) has no address column. No rename operation exists (the kinds are in `src/world/operations.ts:417-542`; `SingleBody` is `:417-506`, `OperationBody` is `:512-542`). `createWorld` (`src/builder/job/runner.ts:227-231`) calls `createWorldFor`.
- Addresses: `readySlugged` derives every address from the name on each call (`src/story/titles.ts:149-157`). `slugWords` is `:74`, `baseSlug` `:85`. The collision suffix is `base-<first 8 hex characters of the id>` (`:153`), taken oldest ready first. `readyWorlds` (`src/world/ready.ts:45`) lists ready worlds, oldest ready first. It excludes archived worlds and keeps taken-down ones.
- `readySlugged` callers: `src/story/titles.ts` at `:149` (its definition), `:161` (`worldSlug`), `:288`, `:296`, `:305`, `:337`, `:388`, `:451`, `:497`, `:522` (`worldBySlug`) and `:562`; `src/story/discovery.ts:26`; `app/w/[world]/yours/data.ts:78`; and `app/s/[key]/route.ts:16`, the share-link route that anyone holding a world's link reaches. `worldSlug` (`titles.ts:160`) is also called by `app/e/[id]/page.tsx:72` and `app/worlds/[worldId]/ready/page.tsx:77`. `worldBySlug` (`titles.ts:521`) is called by `app/w/actions.ts:62`, `app/w/[world]/page.tsx:67`, `app/w/[world]/yours/page.tsx:60`, `app/w/[world]/yours/actions.ts:17`, `scripts/botrun.ts:157` and `scripts/plan-asks.ts:115`. Tests of these are in `tests/story-titles.test.ts`, `tests/story-ask.test.ts`, `tests/private-asks.test.ts` and `tests/publishing-worlds.test.ts`.
- The title's world slug at `src/story/titles.ts:223` falls back to `baseSlug(world.name)` when no slug is set. `ReadyWorld` (`:139-142`) makes `slug` optional, so the fallback is reachable.
- First ready and unready: `markReady` (`src/world/ready.ts:85-88`) is the only production path that appends `world.ready`. It is called by `markWorldReady` (`app/worlds/ready-actions.ts:58`, call at `:62`). `unmarkReady` (`ready.ts:91`) is called by `takeOffShelf` (`ready-actions.ts:68`, call at `:70`). `setRating` (`ready.ts:76`) is called by `chooseRating` (`ready-actions.ts:47`, call at `:49`).
- `operation.kind` is `text not null` with no check constraint (`db/migrations/0001_init.sql:119-123`).
- Generation triggers, migration `0042_guest_edition_consent.sql`: world visibility, removal and archive changes (`:10-23`); operation inserts of `world.rating.set`, `world.ready` and `world.unready` (`:25-39`); source changes (`:41-68`); work rights changes (`:70-94`). Story consent clearing: trigger `story_clear_guest_edition_consent_on_withdrawal` (`:97-110`), on reader change, visibility leaving `public`, and `removed_at` being set.
- Archive: `scripts/archive-world.ts:15` sets `archived_at`. No app code does.
- Refill: `refillPool` (`src/story/service.ts:441-446`) runs `fillShelf` for every slot (`:444`), then one trailing `writeAhead(worldId, slots)` (`:445`). `fillShelf` is `:448-461`; `writeAhead` is `:419-433`.
- Copy that promises a time or names a state (the full inventory for P4-05): `app/w/[world]/Another.tsx:234`, `:340` and `:343`; `app/page.tsx:69`; `app/worlds/[worldId]/stories/page.tsx:43-44` and `:90`, which feeds `stories-forms.tsx:18`, `:24` and `:64`; `app/worlds/[worldId]/ready/page.tsx:498` and `:519` ("about 3 minutes", twice); `app/books/Books.tsx:170`, `:359` and `:374`; `app/t/[slug]/edition/terms.ts:25` and `:38`, shown at `EditionForm.tsx:297`; `app/samples/[slug]/title-page/TitlePage.tsx:159`; and `app/worlds/[worldId]/titles/page.tsx:39`. Each time phrase comes from `planningTime` (`lib/titles.ts:71`, `:87`).
- Before P4-03, `src/story/pool.ts:94` and `src/world/reader-world.ts:325` each had a local `NOT_CONTENT` list of `[world.ready, world.unready, world.discovery.set, version.publish]`, used at `pool.ts:109` and `reader-world.ts:328`. D1 now requires one shared classification that also excludes `world.rename` and `world.rename.undo`, so prepared titles remain fitting.
- Author states: `app/worlds/[worldId]/stories/page.tsx:40-46`.
- Owner controls on an edition: `app/e/[id]/page.tsx:68` (`canManage`); the owner block from `:140`; the `canManage` control at `:151-158`.
- Cost: `usdPerFinishMicros` (`src/story/cost-report.ts:438`) = `percentMicros(knownUsdMicros, readerObservedFinishes)`. Every start's spend is added (`:416`), finished or not. Finishes are counted at `:415`. The default is null (`:366`). `usd` prints null as "—" (`:471`), and the table row prints it at `:506`.
- Tests exist: `tests/world-page.test.ts`, `tests/story-genre-shelf.test.ts`, `tests/story-ask.test.ts`, `tests/story-shelf.test.ts`, `tests/story-budget-pause.test.ts`, `tests/story-titles.test.ts`, `tests/books.test.ts`, `tests/builder-material.test.ts`.
- `node_modules/next/dist/docs/` exists, with `app/` and `pages/` guides.

**Done check.** A table with one row per line: confirmed, or corrected with the new location.

**Out of scope.** Any code, copy or test change.

### P4-02 · Labels

Builder: Haiku. Reviewer: Luna. Depends on P4-01. Wave 1. Skills: `impeccable`, `web-ui-verification`.

**Settled labels (S7):**

| Site | Now | Becomes |
|---|---|---|
| Tab → `/story` (`app/worlds/room.tsx:49`); page heading `app/worlds/[worldId]/story/page.tsx:176`; page title `:23` | The story | Story so far |
| Tab → `/stories` (`room.tsx:51`); page heading `app/worlds/[worldId]/stories/page.tsx:80`; page title `:21` | Stories | Story requests |
| Masthead link to `/worlds` (`room.tsx:96`); author menu link (`components/AccountMenu.tsx:106`) | Your worlds | Worlds you build |
| Admin link to `/worlds` (`app/admin/page.tsx:258`) | Your worlds | All worlds |
| Reader's list on `/books` (`app/books/page.tsx:55`) | Your worlds: | Worlds you’ve read in: (the colon stays, as the punctuation that introduces the list) |

**Owned files:** the sites above, and any test that asserts an old author label. The search `rg -l "The story|Your worlds|>Stories<" tests` also matches code comments and the reader's own "The story so far" heading (`app/t/[slug]/read/Journal.tsx:218`, `KitParts.tsx:110`). Those are not author labels: leave them. If the search finds no assertion of an old author label, no test is owned here.

**Do not touch:** route paths, `TABS` keys, `aria-current`, `WORKINGS_TABS` (`room.tsx:55`), access checks, data, the masthead's default "World builder" label (`room.tsx:64`), the section heading "Your stories in {world.name}" (`stories/page.tsx:95`), and the reader's "The story so far" headings above.

**Required behaviour.** The author's list and the reader's list do not share a label. Admin's "All worlds" and the author's "Worlds you build" point at the same route for different people; that is intended. No route, link target, `aria-current` or access changes.

**Steps.**
1. Apply the table to the owned sites.
2. Update any test that asserts an old string. Do not delete a test to get green.
3. Run `rg -n "The story|Your worlds|Stories" app components lib` and confirm each remaining hit is intended.

**Tests.** `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY npm test -- tests/world-page.test.ts tests/books.test.ts tests/auth-gate.test.ts`, plus each file the step 2 search finds. Then `npm run typecheck` and `npx eslint` on each changed `.tsx`.

**Done check.** All checks pass. Browser evidence with an author fixture: the eight tabs on a world page at 390×844 and 1280×800, keyboard-only, none truncated. No fixture means the browser check is blocked, and the handoff says so.

**Stop:** a label would need a route or access change; a test enforces a policy rather than a label.

**Out of scope.** Merging or reordering tabs, new pages, other copy.

### P4-03 · Display name, stable addresses, and rename undo

Builder: Luna. Reviewer: Haiku. Depends on P4-01. Wave 1. Skills: `impeccable`, `web-ui-verification`.

**Owned files:**
- `db/migrations/_world_address.sql` (new; the lead numbers it). Contents: `alter table world add column address text;` and `create unique index world_address_key on world (address) where address is not null;`. Nothing else.
- `src/world/address.ts` (new, pure). Holds `slugWords` and `baseSlug`, moved from `src/story/titles.ts:74-85`, and `addressFor(name, id, taken)`, the collision rule. It imports nothing from `titles.ts` or `ready.ts`. The reason is an import cycle: `titles.ts` already imports `readyWorlds` from `ready.ts` (`titles.ts:11`), so `ready.ts` cannot import the rule from `titles.ts`.
- `src/db/types.ts`: the `World` interface (`:545-557`) gains `address: string | null`, written by hand (see the generated-types rule).
- `src/story/titles.ts`: `readySlugged` (`:149-157`) and its doc comment (`:144-148`), which describes the first-to-hold rule and must be rewritten; `worldSlug` (`:160-162`); the `ReadyWorld` type (`:139-142`), which gains `address` and whose `slug` becomes required, so the name-derived fallback at `:223` is removed. Two stand-ins for a world that is not ready are built at `:291` (`eligibleTitles`) and `:340` (`deskTitles`). Each takes the world's stored `address`, or `''` when it has none, and nothing may build a link from a stand-in: the builder stops and reports if one does. `titleSlug` (`:87`) imports `slugWords` from the new file. A new `assignAddresses(db)` is added.
- `src/world/ready.ts`: `markReady` (`:85-88`), the first-ready path, whose readiness check (`:86`) moves inside the lock; and `readyWorlds` (`:45-68`), which selects `world.address` so `readySlugged` can see a missing address. The backfill locks missing world rows and rereads names before assigning permanent addresses.
- `src/story/pool.ts` and `src/world/reader-world.ts`: use the one shared `NOT_CONTENT` classification, including rename and rename undo per D1, so both shelf and reader-world checks preserve prepared titles.
- `src/world/operations.ts`: two kinds added to `OperationBody` after `world.discovery.set` (`:533`), not to `SingleBody` (`:417-506`). `:514-518` states that outer-group kinds never sit in a batch or an undo, and the rename kinds must not either. The `name` schema (`:71-76`) is module-private, so export it for `world.rename`.
- `src/world/describe.ts`: cases after `world.discovery.set` (`:162-163`).
- `src/world/reducer.ts`: cases after `world.discovery.set` (`:575-576`), returning `next({})` as that case does.
- `src/world/edits.ts`: the history builder's "it changed nothing" check (`:286-294`) and `undoBody` (`:311-320`) must not refuse a rename entry for that reason. The `undone` map in `editHistory` (`:277`) reads only generic `undo` operations, so it must also read `world.rename.undo { seq }`. Without that, an undone rename still shows as undoable.
- `app/worlds/actions.ts`: a `rename` branch and an undo-of-rename branch in `submit` (`:362`). The builder chooses the exact placement, before `bodyFor` (`:527`) for the undo. Each branch returns `undoSeq` for the rename's own sequence, as the generic path does (`:524`), so the Status line's Undo works.
- `app/worlds/[worldId]/page.tsx` (exists): the name field on the overview, through `Editable` (`app/worlds/edit-form.tsx:101-161`) with `intent="rename"`.
- `app/worlds/ready-actions.ts`: only if a change is needed. None is expected.
- Tests: `tests/story-titles.test.ts` and `tests/builder-material.test.ts`. `tests/world-page.test.ts` holds the reader page's copy tests and is not owned here.

**Do not touch:** story text or planning (`src/story/world.ts` may keep reading the current world name for new plans); other migrations; `package.json`; `src/publishing/*`. D1 overrides the original `NOT_CONTENT` instruction: keep one shared operation-kind classification, and ensure `world.rename` and `world.rename.undo` do not make prepared titles stop fitting.

**Current behaviour.** See P4-01. The generic undo (`edits.ts:311-320`) puts back state changes. A rename changes no state, so the generic undo refuses it with "changed nothing". The shared edit path appends under the world row lock (`src/world/edits.ts:145`). `setDiscovery` (`src/world/ready.ts:140-155`) shows the pattern for an outer-group kind inside one transaction.

**Required behaviour (settled, plus D3 and D4):**

1. **Address at first ready.** `markReady` takes `withAdvisoryLock` from `src/db/lock` with `wait: true`, as `src/llm/spend.ts:153` does. Inside that callback's transaction it runs `applyEditsInTransaction` for `world.ready`, and it writes `world.address` only when that is null. It throws `OperationRejected` on a rejection, as `append` does (`ready.ts:70-73`). Base: `baseSlug(name)`. If a stored address already equals the base, use `base-<first 8 hex characters of the id without dashes>`. Stored addresses of every world count, ready or not (D3). The readiness check moves inside the lock, so a repeat call still changes nothing.
2. **Locks.** Both paths, first ready and the backfill, take the same advisory lock before any world row lock, so they cannot deadlock. The unique index is the backstop.
3. **Backfill.** `assignAddresses(db)` gives every ready world with a null address the address the current rule gives it: walk `readyWorlds` in order, with the taken set = every stored address plus those assigned in this run. It runs under the lock from step 2, and a second run changes nothing. `readySlugged` calls it only when a ready world has a null `address`, so the steady state adds no query. The first read after deployment fills the missing addresses, which can include one made by the share-link route at `app/s/[key]/route.ts:16`.
4. **Addresses never change.** A rename, an unready, or a repeat ready leaves `world.address` as it is. `readySlugged` returns the stored address as `slug`.
5. **Rename.** The `rename` branch in `submit` runs after `authorizeEdit` (editing switch and `authorizeWorld(…, "edit")`, `app/worlds/actions.ts:347-351`). It refuses a taken-down world (`removed_at`, as `setWorldVisibility` checks `allowed.row`, `ready-actions.ts:158`). In one transaction it reads the stored name with `forUpdate`, validates the new name, appends `world.rename` `{ from: stored name, to: new name }` through `applyEditsInTransaction`, and sets `world.name = to`. The new name is trimmed, 1 to `NAME_MAX` characters, and contains a letter or digit: the `name` schema at `src/world/operations.ts:71-76`. `from` is the stored name, unvalidated. Refusals are one plain sentence and write nothing.
6. **Undo.** An `undo` whose target is a `world.rename` takes the same path. In one transaction under the world row lock, it refuses unless `world.name` still equals the rename's `to` and no `world.rename.undo` exists for that `seq`. On success it sets `world.name = from` and appends `world.rename.undo { seq }` (outer group, no state change). Refusals are one plain sentence and write nothing. The history builder treats a rename entry as undoable through this path, not as "changed nothing", and marks it undone once a `world.rename.undo { seq }` exists. The Status line, the edit form and history all post `intent=undo` to `submit`, so one branch covers all three (D4).
7. **Replay.** Both kinds pass through `replay` and the reducer with no state change. A log with no rename replays exactly as before.
8. **Describe.** Plain wording, such as "Renamed the world from X to Y" and "Undid the rename to X". The builder writes the final words within the copy rules.

**Steps.**
1. Write the migration. Do not run it.
2. Create `src/world/address.ts`, move `slugWords` and `baseSlug` into it, and write `addressFor`.
3. Hand-write `World.address` in `src/db/types.ts`.
4. Add `assignAddresses` in `titles.ts`, the new `readySlugged`, the stand-ins at `:291` and `:340`, and remove the fallback at `:223`. Select `address` in `readyWorlds` (`ready.ts:49`).
5. Change `markReady` to the locked, transactional form.
6. Add the two kinds to `OperationBody`, and their describe and reducer cases.
7. Add the rename and undo branches in `submit`, and the history and `undoBody` changes in `edits.ts`.
8. Add the name field on the overview.

**Tests.** New cases in existing files:
- `tests/story-titles.test.ts`: "backfill gives each ready world the address the rule gave it before, including a collision suffix" (two ready worlds with one name; expected values from the old rule); "a second backfill changes nothing"; "a world made ready after a backfill takes the suffix when its base is a stored address"; "the address does not change with the name"; "a world that becomes unready keeps its address when it is ready again".
- `tests/builder-material.test.ts`, through the `intent` helper at `:318`: "renames a world and shows the new name at once"; "undo restores the logged name once; a second undo, or an undo after the name changed again, is refused"; "refuses an empty name, a name with no letter or digit, a taken-down world, and a non-editor"; one focused regression that a prepared title still fits across a rename and its undo, without replacement or replanning. The existing `tests/world.test.ts:715` replay/projection test covers a log with no rename; do not duplicate it.

Command: `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY npm test -- tests/story-titles.test.ts tests/builder-material.test.ts`. Then `npm run typecheck` and `npx eslint` on the changed files.

**Done check.** Tests pass. The handoff lists the fixture's addresses before and after the backfill. Browser evidence on a fixture world at 390×844 and 1280×800, keyboard-only: rename; the masthead and page show the new name; the URL is unchanged; Undo restores the name. No fixture means blocked.

**Rollback.** Revert the code. The column and index stay dormant. Before any rename has happened, reverting changes no address. After a rename, a build that predates these operation kinds cannot replay that world's log; it would also derive a different address from the new name, changing links. Do not roll back to a build without `world.rename` and `world.rename.undo` support after a rename; use a forward fix or a rollback that retains those operation kinds. The handoff says so before any rename is made on a deployed build.

**Stop:** a rename would need an undo mechanism beyond the two kinds; the lock order in step 2 cannot be kept; more than two failed attempts.

**Out of scope.** Renaming characters or places (`entity.rename` is separate), the book's title, publishing, planned story text.

### P4-04 · First readable title sooner

Builder: Luna. Reviewer: Haiku. Depends on P4-01. Wave 1. Cross-module cost logic, so Luna builds it.

**Owned files:** `src/story/service.ts`: `refillPool` (`:441-446`) and the last sentence of its doc comment (`:435-440`), which describes the trailing write this card removes. `tests/story-genre-shelf.test.ts` (one new case).

**Do not touch:** the bodies of `fillShelf` (`:448-461`) and `writeAhead` (`:419-433`); `reserve`, `planReserve`, `COST`, `LIMITS`, `POOL_TARGET`; `src/story/pool.ts`; `src/story/shelf.ts`; `scripts/plan-pool.ts`; the UI.

**Current behaviour.** `refillPool` retires stale titles, runs `fillShelf` for every slot (`:444`), then runs one trailing `writeAhead(worldId, slots)` (`:445`). The first chapter of the first title waits for every slot to be planned. With no `slots`, that trailing call writes pending openings in every slot, including slots the world no longer offers.

**Required behaviour (S8):**
- `refillPool` calls `writeAhead(worldId, [slot])` straight after `fillShelf(worldId, slot, target)`, for each slot.
- The trailing `writeAhead(worldId, slots)` is removed.
- Signature and meaning are unchanged. With no `slots`, every offered slot is still stocked.
- A refused reservation waits for a later refill. `writeAhead` already returns when `reserve` refuses (`:424-425`).
- Unchanged: the reservation keys (`pool/…`, `ahead/<planId>`), the `target * 2` attempt cap (`:451`), and the error behaviour (a failed first write leaves that title unlisted and does not stop the next slot).
- Consequence, settled (Known consequences 2): a pending opening in a slot the world no longer offers is written only when that slot is refilled. The handoff reports how many such titles the fixture has.

**Steps.** Change `refillPool`, fix its doc comment, and add the one new test.

**Tests.** `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY npm test -- tests/story-ask.test.ts tests/story-genre-shelf.test.ts tests/story-shelf.test.ts tests/story-budget-pause.test.ts`. The new case, "writes the first chapter of a slot before planning the next slot", uses the existing stubbed model calls. No live call.

**Done check.** Tests pass. The stub shows the call order: plan slot 1, first chapter slot 1, plan slot 2. The handoff reports the call counts before and after.

**Stop:** the stubs cannot show order; more than two failed attempts.

### P4-05 · Honest progress copy

Builder: Haiku. Reviewer: Luna. Depends on P4-02 and P4-04. Wave 2. Skills: `impeccable`, `web-ui-verification`.

**Owned files and sites:**
Every site below loses its fixed time. Where it names a planning or writing state, it uses "Being prepared" (S9). Text is British, plain and brief.
- `app/w/[world]/Another.tsx`: `:234` and `:343` (time sentences); `:340` (state line: "Your book is being prepared." or "Being prepared for you."). Keep the slow-wait route to Your books and the ready copy; do not promise a "Try again" control on Books, where none exists.
- `app/worlds/[worldId]/stories/page.tsx`: `stateWord` (`:43-44`: writing, and planning with work running, become "Being prepared"; planning with no work keeps "Waiting to be planned"), and the `time` argument at `:90`.
- `app/worlds/[worldId]/stories/stories-forms.tsx`: the `time` prop (`:18`, `:24`) and its copy at `:64`.
- `app/worlds/[worldId]/ready/page.tsx`: "about 3 minutes" at `:498` and `:519`.
- `app/worlds/[worldId]/titles/page.tsx`: `STATE_WORD` at `:39`, where "Being written" becomes "Being prepared".
- `app/page.tsx`: the sentence at `:69`.
- `app/books/Books.tsx`: "Being planned" at `:170` (section label) and `:359` (state) becomes "Being prepared"; `:374` loses its time.
- `app/t/[slug]/edition/terms.ts`: `planNote` (`:25`) and `castNote` (`:38`) lose "in {planningTime}". `EditionForm.tsx:297` shows them unchanged.
- `app/samples/[slug]/title-page/TitlePage.tsx`: `:159` becomes "Your edition is being prepared." with no time.
- `app/w/[world]/rules.ts`: the comment at `:6` only. Its thresholds (`:7-8`) stay.
- Tests that assert the copy: `tests/world-page.test.ts` (`:27-36`), `tests/edition-terms.test.ts:39`, `tests/story-cast-pool.test.ts:181`, `tests/books.test.ts:18`, and the Ready-page copy in `tests/world-versions.test.ts`; plus any other file that `rg -il "planned|being set|being written|quarter of an hour|a few minutes|about 3 minutes|a longer while|taking longer" tests` finds.
- Not changed: the chapter-level wording of D7. `lib/catalogue.ts:350` is sample content, not a state label.

**Do not touch:** `lib/titles.ts` (if `planningTime` has no caller afterwards, the handoff says so, and removing it is a separate cleanup); polling; planning and writing code; layout.

**Required behaviour (S9, plus D5):**
- One state, "Being prepared", covers planning and writing. On the reader's ask it is one sentence ("Being prepared for you."; for the reader's own book, "Your book is being prepared."). On the author's page, `planning` with work running and `writing` both show "Being prepared". The author's title desk and the reader's books page use the same words for the same states.
- `planning` with no work running keeps "Waiting to be planned", the queued state.
- "Taking longer than usual." stays for the long wait. Its thresholds in `rules.ts` stay, and the comment at `:6` no longer says the threshold must agree with a promised wait.
- Ready and failed copy stays.
- No fixed time or zero-wait promise in any of these strings or sites. No minute count appears unless it is measured.
- Keep the visual design. No new component.

**Steps.**
1. List each time phrase with `rg -n`, and map each to its state or site.
2. Rewrite each within the rules above. Remove the time argument chain (`stories/page.tsx:90` → `stories-forms.tsx:18, :24, :64`).
3. Update the comment at `rules.ts:6`.

**Tests.** `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY npm test -- tests/world-page.test.ts tests/edition-terms.test.ts tests/story-cast-pool.test.ts tests/books.test.ts tests/story-ask.test.ts tests/story-genre-shelf.test.ts`, and the files the search finds. Update asserted strings; do not delete a test.

**Done check.** Tests pass. An impeccable critique of the ask slot. Browser evidence at 390×844 and 1280×800, keyboard-only, reduced motion on, for asking, being prepared, taking longer, ready and failed, on fixtures; no live call. Unreached states are listed as not reached.

**Stop:** the server cannot tell two states apart; a stated behaviour needs a time to make sense.

### P4-06 · Phase 4 browser and state evidence

Builder: Haiku. Reviewer: Luna. Depends on P4-02 to P4-05. Wave 3. No code.

**Required behaviour.** Run the browser matrix in `plan/roadmap/02-reader.md` (lines 60-72) for the pages changed in Phase 4, on local fixtures only: Phone 360×800 and 390×844; Laptop 1280×800 with keyboard and 200% zoom; signed-out and signed-in states; recovery (slow network, one dropped request). Report route, state, observed result, and any untested device.

**Done check.** A table of pass, fail or blocked. A simulated viewport is not device evidence, and static rendering is not a screen-reader test. Say so.

**Evidence attempt (2026-12-23):**

| Route or state | Result | Evidence |
|---|---|---|
| `/sign-in`, signed out, 390×844 | Blocked | The isolated local server returned HTTP 200, but the browser snapshot had no text or elements; capture timed out after 20 seconds. |
| P4-02 author labels and P4-03 world rename/address, signed-in author | Blocked | Not reached because the browser panel exposed no page DOM. |
| P4-04 shelf and P4-05 preparation states | Blocked | Not reached in the browser. |
| Phone 360×800; laptop 1280×800, keyboard and 200% zoom | Blocked | No browser-visible layout or keyboard evidence. Only the 390×844 viewport was selected; it is not device evidence. |
| Different-reader access; slow network, dropped request, refresh and back/forward | Blocked | Not reached. |

The server used a newly migrated scratch database with temporary fixture accounts; the server was stopped and the scratch database dropped. No browser-visible state or screenshot was verified.

---

## Phase 5 · Stories set here, cost and pricing

### P5-00 · Start gate (lead)

Gate: S2 is met, and Phase 4 is merged to `roadmap/phase-4`. The lead has assigned the migration numbers.

### P5-01 · Assumptions to re-verify

Builder: Haiku. Reviewer: Luna. Depends on P5-00. Wave 0. Read-only.

**Checked in review at `2485307`:**
- `storyListed` (`src/publishing/visibility.ts:102-104`) has no callers. A repo-wide search finds only its definition. Its rule: the edition is public and not taken down, and the world is not private and not taken down. It checks nothing about readiness, rating, sources, archive or public address.
- `guestEditionEligible` (`visibility.ts:26-38`) requires `rating === "everyone"` (`:34`), `published` (`:30`) and `finished` (`:38`). That is the signed-out rule. The P5-02 predicate asks for a rating but not "everyone". See Known consequences 1.
- `publicAddress` (`src/publishing/guest-editions.ts:53`) is a valid `public_id`. `setStoryVisibility` (`src/publishing/stories.ts:23`) sets `public_id` for any non-private edition (`:54`) and `published_at` for a public one (`:57`).
- Signed-out consent: `setGuestEditionAccess` (`stories.ts:67-110`), with its action at `app/e/actions.ts:31`. The guest loader is `guestEditionStatus` (`guest-editions.ts:10-65`: reads at `:13-48`, the gate at `:50-65`).
- `docs/journeys/publishing.md:23` and `:49` say a public edition is listed automatically. `:146` (item 8) covers unlisted worlds.
- Owner block: `app/e/[id]/page.tsx:68` (`canManage`), from `:140`, with `GuestEditionControl` at `:151-158`. Actions in `app/e/actions.ts`: `shareEdition` (`:19`), `setGuestEditionAccess` (`:31`), `takeDownEdition` (`:62`). `ShareControl` is `app/e/forms.tsx:23`, `GuestEditionControl` `:123`.
- World visibility: `changeVisibility` (`app/worlds/ready-actions.ts:128-144`, one transaction at `:129`); `setWorldVisibility` (`:151`).
- World takedown and restore: `src/publishing/moderation.ts`: `takeDownWorldIn` (`:17-33`, sets `removed_at` at `:21`), `takeDownWorldFromReport` (`:39`), `restoreWorld` (`:50`). Edition takedown and restore: `src/publishing/stories.ts:130` and `:138`.
- Archive: `scripts/archive-world.ts:15` is the only writer of `archived_at`.
- Readiness: `readiness` (`src/world/ready.ts:28`). `readyWorlds` (`:45`) excludes archived worlds and keeps taken-down ones. Sources and rights: `src/publishing/guest-editions.ts:39-47`.
- Cost: `src/story/cost-report.ts:415` (finishes), `:416` (every start's spend), `:438` (the figure).
- Reading report: `src/story/reading-report.ts:55`; `finished` `:63`; `returned` `:66`.

**Done check.** A table. A false claim that changes scope stops the phase.

### P5-02 · Listing opt-in: data, owner action, and rules

Builder: Luna. Reviewer: Haiku. Depends on P5-01. Wave 1.

**Owned files:**
- `db/migrations/_story_world_listing.sql` (new; the lead numbers it). Contents: `alter table story add column listed_at timestamptz, add column listed_generation bigint check (listed_generation >= 0);`, and a trigger that mirrors `story_clear_guest_edition_consent_on_withdrawal` (`0042:97-110`): it sets both listing columns to null when `reader_id` changes, `visibility` leaves `public`, or `removed_at` becomes set. No backfill: every existing row stays null.
- `src/db/types.ts`: the `Story` interface (`:364-385`) gains `listed_at: Timestamp | null` and `listed_generation: Int8 | null`, written by hand (see the generated-types rule).
- `src/publishing/visibility.ts`: replace `storyListed` (`:102-104`) with `listingEligible(gate)`, and a listing gate type beside `GuestEditionGate` (`:9-24`).
- `src/publishing/guest-editions.ts`: the listing gate shares the reads of `guestEditionStatus` (`:13-48`) and its gate (`:50-65`), rather than copying them. `guestEditionStatus`'s output does not change.
- `src/publishing/stories.ts`: `setStoryListing(db, storyId, ownerId, listed)`, modelled on `setGuestEditionAccess` (`:67-110`).
- `app/worlds/ready-actions.ts`: `changeVisibility` (`:128-144`). When the new visibility is `private`, clear that world's edition listings in the same transaction. It already runs one under the world row lock (`:129-141`).
- `src/publishing/moderation.ts`: `takeDownWorldIn` (`:17-33`). Clear that world's edition listings in the same transaction as `removed_at` (`:21`). `restoreWorld` (`:50`) re-lists nothing.
- `app/e/actions.ts`: `setStoryListing(storyId, listed)`, modelled on `setGuestEditionAccess` (`:31`): zod validation, `authorizeStoryOwner`, the db function, `refresh()`. Import the db function under an alias, as `setGuestEditionAccess` is.
- Tests: extend `tests/story-publishing.test.ts` and `tests/publishing-worlds.test.ts`.

**Do not touch:** `setDiscovery` and its names in `src/world/ready.ts` (D6); `Reader.tsx`; reader pages; `proxy.ts`; auth config; the signed-out permission's rules.

**The predicate (S5, plus D2).** Used by both opt-in and query. It is stricter than `storyListed`, which it replaces, and narrower than `guestEditionEligible` (Known consequences 1):
- Edition: `visibility = 'public'`, `removed_at` null, and a valid `public_id` (`publicAddress`). `setStoryVisibility` sets it for every public edition, so this is a guard, not a new rule.
- World: visibility `public` or `unlisted`; `removed_at` null; `archived_at` null (D2); ready (`readiness`); rated (a rating is set); at least one source (D2), and every source's rights confirmed (`sourceCount > 0`, `unconfirmedSourceCount = 0`).
- Generation: opt-in stores `listed_generation = world.guest_edition_generation`, and the query requires it to equal the world's current value. Migration 0042 bumps that value on every visibility, removal, archive, rating, ready, source and rights change (`0042:10-94`), so a listing never returns on its own.

**Required behaviour.**
- Opt-in sets `listed_at = now()` and `listed_generation` only when the predicate holds. Otherwise it is refused in one plain sentence.
- Opt-out (`listed = false`) needs only ownership. It always works and clears both columns.
- A non-owner cannot set it. A repeat opt-in changes nothing.
- Nothing is listed automatically: not on migration, not on restore, not on becoming eligible again.

**Steps.**
1. Write the migration. Do not run it.
2. Update `src/db/types.ts` by hand.
3. Write `listingEligible` in `visibility.ts`, its gate loader in `guest-editions.ts`, and `setStoryListing` in `stories.ts`.
4. Add the clears in `changeVisibility` and `takeDownWorldIn`, inside the transactions they already have.
5. Add `setStoryListing` to `app/e/actions.ts`.

**Tests.** Test names:
- "an existing public edition is not listed after the migration"
- "the opt-in is refused unless the edition and its world pass the predicate, in one plain sentence"
- "opt-out works when the world is no longer eligible"
- "leaving public, taking the edition down, making the world private, and taking the world down each clear the listing"
- "unready, a rating change, a rights change, going public → unlisted and back, or a restored world does not bring a listing back"
- "a non-owner cannot set the listing"

Command: `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY npm test -- tests/story-publishing.test.ts tests/publishing-worlds.test.ts`. Then typecheck and eslint.

**Done check.** Tests pass. Every withdrawal path is listed with file:line and its clearing mechanism: the trigger (edition leaves public, is taken down, or changes reader); `changeVisibility` (world made private); `takeDownWorldIn` (world taken down); and the generation check alone for an archived world (`scripts/archive-world.ts:15`, which is not in S5).

**Rollback.** Revert the code. The columns and trigger stay dormant. Never delete an edition or a listing as a shortcut.

**Stop:** a withdrawal path not covered above (report it, and add it to the same transaction); a second writer of the listing columns; more than two failed attempts.

### P5-03 · Owner control

Builder: Haiku. Reviewer: Luna. Depends on P5-02. Wave 2. Skills: `impeccable`, `web-ui-verification`.

**Owned files:** `app/e/[id]/page.tsx` (the owner block under `canManage`, `:68`, `:151-158`) and `app/e/forms.tsx` (a new control beside `GuestEditionControl`, `:123`).

**Do not touch:** `Reader.tsx`; `ShareControl` (`app/e/forms.tsx:23`) and its rules; `GuestEditionControl`'s rules.

**Required behaviour.**
- The control is shown only under `canManage`. It is separate from "Share this edition" and from the signed-out permission.
- It is one checkbox. Its label is the S6 sentence, exactly, with no other label.
- A refused set shows the sentence from P5-02. Turning it off takes effect at once.

**Tests.** `tests/preview-pages.test.ts`: the owner sees the control; a non-owner and a signed-out viewer do not. Plus the share tests found by `rg -l "shareEdition" tests`.

**Done check.** Tests pass. Browser evidence at 390×844 and 1280×800: owner on, owner off, non-owner, signed-out.

**Stop:** the owner block cannot be reached without changing `Reader.tsx`.

### P5-04 · "Stories set here" on the world page

Builder: Luna. Reviewer: Haiku. Depends on P5-01 and P5-02. Wave 2. Skills: `impeccable`, `web-ui-verification`.

**Owned files:** `src/publishing/listing.ts` (new; the query); `app/w/[world]/StoriesSetHere.tsx` (new); `app/w/[world]/world.module.css` (existing; its section styles); `app/w/[world]/page.tsx` (one insertion after `ReadyToRead`, `:79`); `docs/journeys/publishing.md` (`:23`, `:49`, `:146`); `tests/world-page.test.ts` and `tests/preview-pages.test.ts`.

**Required behaviour.**
- Rows: editions that pass the P5-02 predicate and the generation check, newest first.
- The section follows the world page's access. The page already refuses viewers without it (`app/w/[world]/page.tsx:68`, using `worldAccess` at `src/publishing/visibility.ts:61`): public worlds for everyone; unlisted worlds for link holders only (`publishing.md:146`); nothing for private or taken-down worlds.
- Row content (S6): a viewer who cannot open the edition sees its title and cover. A viewer who can already open it under current rules (`storyAccess` or `readableStory`) also sees its progress or how it ended, and "Read it". The listing grants no access.
- No reader names, accounts, printed-for names or raw IDs.
- An empty list means no section.
- An opt-out or a failed predicate hides the row on the next load. Nothing is cached across viewers.
- `docs/journeys/publishing.md` at `:23`, `:49` and `:146` is rewritten to say that listing follows the owner's opt-in and these rules.

**Tests.** `tests/world-page.test.ts`: "lists only opted-in editions, newest first"; "no section when nothing is listed"; "hides listings of a taken-down world"; "a viewer who cannot open the edition sees no progress and no Read link". `tests/preview-pages.test.ts`: the signed-out page has no private ID or name.

Command: `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY npm test -- tests/world-page.test.ts tests/preview-pages.test.ts tests/auth-gate.test.ts`.

**Done check.** Tests pass. Browser evidence at 390×844 and 1280×800, keyboard-only, for: signed-out; the owner; another signed-in reader; an unlisted world with and without its link.

**Stop:** a row would show anything a viewer cannot read today.

### P5-05 · Removed

Owner counts are removed (S10). The ID is not reused.

### P5-06 · Cost per finished story

Builder: Luna. Reviewer: Haiku. Depends on P5-01. Wave 1. Cross-module cost logic, so Luna builds it.

**Owned files:** `src/story/cost-report.ts` (the short row's spend-per-finish cell and its formatting, at `:506`); `tests/cost-report.test.ts` (extend); `scripts/report-cost.ts` only if its output needs it.

**Do not touch:** `package.json` (`report:cost` is the lead's); production or shared databases; spend limits.

**Checked in review.** The formula already does what S11 asks. `:438` divides each length's known spend by its finishes, and `:416` adds every start's spend, finished or not. No formula change is needed.

**Required behaviour (S11):**
- With zero finished shorts, the short row's spend-per-finish cell prints "no finished short in this window", never a figure and never "$0.00". `usd` (`:471`) prints null as "—". Medium and novel keep "—".
- Short only. No extrapolation to novels. No new table or field.

**Tests.** Extend `tests/cost-report.test.ts`: "divides all cohort spend by finished shorts, keeping unfinished starts in the spend"; "prints 'no finished short in this window' when none finished".

Command: `env -u OPENAI_API_KEY -u ANTHROPIC_API_KEY npm test -- tests/cost-report.test.ts`. Then typecheck and eslint.

**Done check.** Tests pass. Sample output is attached from the test fixture, not production.

**Stop:** the report needs production data or a new field; more than two failed attempts.

### P5-07 · Pricing decision document

Builder: Haiku. Reviewer: Luna. Depends on P5-00. Wave 1. Docs only.

**Owned files:** `docs/pricing-decision.md` (new; S12).

**Do not touch:** code, tests, `package.json`, anything for payment.

**Required behaviour.** Use `plan/roadmap/B2-cost-model.md` as the evidence base, and keep its labels: Measured, Derived, Assumed, Claimed, not measured (`B2-cost-model.md:5`). The three offers come from `plan/roadmap/04-operations.md`, B2 step 2 (`:65`). The document contains:
- The question, and what is not known: the finish rate, reader keys, own-key data, and whether the $0.39 pilot figure reconciles (B2 §8, `:176`, `:181`).
- The three offers: a sponsor-funded limited beta, a clearly priced pack of completed short books, and the reader's own key. Describe each. No checkout, no price.
- The current figures, each traced to its section: $0.121 a start on nine starts (§3, `:84`); the per-finish estimates at 100%, 60% and 30% (§3, `:96-98`); the cap and admissions (§6, `:150`); the unknowns (§8).
- The decision for the owner, and the evidence that would settle it (§9, `:193`).
- Recommendation: "Hold. Decision pending." until the S2 gate has been met with real data. After that, a recommendation may be written, with its evidence.

**Done check.** Every figure has a source line the reviewer can find with `rg` against `B2-cost-model.md`.

### P5-08 · Phase 5 browser and state evidence

Builder: Haiku. Reviewer: Luna. Depends on P5-02 to P5-04. Wave 3. No code.

**Required behaviour.** Using local fixtures only, check each state: opt-in off; opt-in on; unlisted world with and without its link; edition taken down; world taken down; world made private; world unready; signed-out viewer; owner; non-owner. Record route, state and observed result. A state with no fixture is blocked.

**Done check.** A table. A simulated viewport is not device evidence.

---

## Card map

| Wave | Cards | Owned files (no overlap within a wave) |
|---|---|---|
| P4-0 | P4-00 gate, P4-01 | none |
| P4-1 | P4-02, P4-03, P4-04 | P4-02: `room.tsx`, the story and stories page headings and titles, `AccountMenu.tsx`, `admin/page.tsx`, `books/page.tsx`. P4-03: migration, `src/world/address.ts` (new), `db/types.ts`, `titles.ts`, `ready.ts`, `operations.ts`, `describe.ts`, `reducer.ts`, `edits.ts`, `src/story/pool.ts`, `src/world/reader-world.ts`, `worlds/actions.ts`, `[worldId]/page.tsx`, and `ready-actions.ts` only if needed. P4-04: `service.ts`. |
| P4-2 | P4-05 | `Another.tsx`, `stories/page.tsx`, `stories-forms.tsx`, `[worldId]/ready/page.tsx`, `[worldId]/titles/page.tsx`, `app/page.tsx`, `rules.ts`, `books/Books.tsx`, `t/[slug]/edition/terms.ts`, `samples/[slug]/title-page/TitlePage.tsx`. After P4-02, which edits `stories/page.tsx`. |
| P4-3 | P4-06 | none |
| P5-0 | P5-00 gate, P5-01 | none |
| P5-1 | P5-02, P5-06, P5-07 | P5-02: listing migration, `db/types.ts` (Story), `visibility.ts`, `guest-editions.ts`, `stories.ts`, `ready-actions.ts`, `moderation.ts`, `app/e/actions.ts`. P5-06: `cost-report.ts`, `report-cost.ts`. P5-07: `docs/pricing-decision.md`. |
| P5-2 | P5-03, P5-04 | P5-03: `app/e/[id]/page.tsx`, `app/e/forms.tsx`. P5-04: `listing.ts`, `StoriesSetHere.tsx`, `world.module.css`, `[world]/page.tsx`, `docs/journeys/publishing.md`. |
| P5-3 | P5-08 | none |

Phase 5 starts only after Phase 4 is merged. P5-02 edits `ready-actions.ts`, which P4-03 may change, and both edit `src/db/types.ts`, which `EXECUTION.md` says is serialised.

## Known consequences

These follow from the settled decisions and the defaults. No card changes them.

1. **Listing rule.** The settled text says "eligibility-matched". This card reads that as one predicate for opt-in and query, built from the rules in P5-02, which name rated worlds. Two existing rules differ from it. `storyListed` (`visibility.ts:102-104`) checks only visibility and removal. The signed-out rule `guestEditionEligible` (`:26-38`) also requires "everyone" (`:34`), a published edition (`:30`) and a finished one (`:38`). So a listing can show the title and cover of a world rated for adults to signed-out visitors. It grants no access: "Read it" follows the current rules. The owner should confirm this reading before P5-02 starts. If the owner meant the signed-out rule, P5-02's predicate becomes that rule. That would list only finished editions in only everyone-rated worlds, which conflicts with `docs/journeys/publishing.md:49` ("chapters so far or how it ended").
2. **Titles in an unoffered slot** wait for a refill of that slot (S8).
3. **Backfill on read.** `readySlugged` writes addresses on the first read after deployment, when a ready world has none. The write runs under the advisory lock and is idempotent. The first read may come from the share-link route `app/s/[key]/route.ts:16`, which a signed-out visitor with the link can reach. A deploy-time script would avoid a write on a read path. The card keeps the lazy form because it needs no ordering step.
4. **An unready world keeps its address (D3).** That changes today's behaviour, where it releases its slug.
5. **A rename preserves prepared titles (owner's D1 decision).** `world.rename` and `world.rename.undo` do not make prepared titles stale or trigger paid replanning. A title may keep its prior world name; the handoff reports this as intentional.
6. **Generation over-invalidates.** A change between public and unlisted also moves `guest_edition_generation` (`0042:10-16`). Listings then need a fresh opt-in, although eligibility has not changed.
7. **Rollback after a rename** changes links to the renamed world (P4-03).
8. **Archive** (`scripts/archive-world.ts:15`) is not a withdrawal under S5. The generation check hides the listings of an archived world; no clear is added there.
9. **Names.** "Listed" in this card means Stories set here (D6). World search listing keeps its names.
10. **Base revision.** `EXECUTION.md` names `511a367` as `main`'s baseline. `main` is at `2485307`, 334 commits later. These cards were checked against `2485307`. A builder who branches from `511a367` will not see the code these cards describe.
11. **Verification gates.** A failed check in a card's steps stops that card and is reported. It is not a choice the builder makes.

## Review log (revision 4)

- **Corrected in revision 4:** the listing rule's differences from the two existing rules (Known consequences 1); the `readySlugged` and `worldBySlug` caller lists (P4-01); the two `NOT_CONTENT` lists; the `editHistory` `undone` map, which rename undo must also read (P4-03); the two stand-ins for unready worlds at `titles.ts:291` and `:340`; the backfill, which now runs only when a ready world has no address; the copy inventory (P4-05), which had five sites and now covers every time phrase in reader and author copy, including `Books.tsx`, `terms.ts`, the sample title page, the title desk and the second "about 3 minutes" in `ready/page.tsx`; the rename tests, moved out of `world-page.test.ts` into `builder-material.test.ts` and `story-titles.test.ts`; the `intent` helper at `:318`; the full Next.js guide paths; the B1 step 5 conflict; D7 for chapter-level progress copy; and `app/e/actions.ts` and the `submit` line in D4.
- **Verified in revision 3, unchanged:** branch, HEAD, and the one modified file; migration 0044 is the latest; the 0042 triggers and their line ranges; `readySlugged`, the collision rule, `readyWorlds`, `readiness`, `markReady`, `unmarkReady`, `setRating`; `storyListed` has no callers; `guestEditionEligible`; the edition, world and moderation action sites; the cost and reading-report lines; the tab, masthead and menu sites; the test files; the `report:reading`, `report:cost`, `db:migrate`, `db:types`, `test`, `typecheck` and `lint` scripts; the handoff format; B1 step 3; the B2 sections and figures; the browser matrix.
- **Corrected in revision 3:** the Next.js start file (App Router: `app/guides/upgrading/version-16.md`); S1 now names the rows it replaces; the budget figures ($0.30, $3 and "$0.00 spend") were not in the repository and are removed; the P4-03 rollback claim was wrong after a rename; the rename kinds go in `OperationBody`, not `SingleBody`; the rename runs in the shared `edit` action; `undoBody` refuses unchanged ops; the advisory lock comes before the world row lock; the address rule moves to `src/world/address.ts` to avoid an import cycle; the `titles.ts:223` fallback is removed; the time copy has five sites, not two; the owned files for P4-02 (page titles), P4-05, P5-02 (`guest-editions.ts`), P5-03 and P5-06 are complete; the B2 offers are cited from `04-operations.md`; the B2 label set is exact; the handoff wording matches the README.
- **Added in revision 3:** D1 to D6; the `readySlugged` caller list; the withdrawal paths and the archive writer; the base-revision discrepancy; the generation over-invalidation; the lock and transaction details.
