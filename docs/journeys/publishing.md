# Publishing worlds and stories

Design written 9 December 2026 on branch `build/publishing`, before any code. It builds on the login work (`build/auth`: accounts, `currentReader()`, `owner_id` on world and work, the admin role) and lands after it.

The owner's request: "author can publish stories and worlds which can be accessed by anyone ... post auth! same keys will be linked to logged in user. very standard." This is the common model, and where the request leaves a gap the common choice is taken and listed under [Decisions taken](#decisions-taken).

## The model

**Everything has an owner and a visibility.** A world's owner is the account that brought its book in (`world.owner_id`, from the login work). A story's owner is the reader who began it (`story.reader_id`, added by the BYOK work: the signed-in user's id, or the anonymous reader id, which moves to the account at sign-in). Visibility is one of:

| Visibility | On screen | Who can open it | Listed |
|---|---|---|---|
| `private` (default) | Only you | Its owner and admins | Nowhere |
| `unlisted` | People you send a link to | Anyone with the link | Nowhere |
| `public` | Everyone | Anyone, signed in or not | Worlds: front page and world list. Stories: their world's page, under "Stories set here" |

The owner changes it at any time. Making something private hides it at once, everywhere, on the next request. Nothing is deleted.

**Revised 17 December 2026 (G2, G3).** For a story's edition, "unlisted" and "public" mean signed-in readers only: the owner's choices read "Signed-in readers with the link" and "Any signed-in reader". A signed-out reader can open an edition only when its owner has separately consented, per edition (off for every edition unless set), and only while it is public and its world is open to others. "Anyone" is said on screen only then. The tables and mockups below keep the original wording and show the design as first drawn.

**A world** can be opened (unlisted or public) only when it is ready for a story: a confirmed rating, a page (look), and a rights answer for every book it is built from (all three already shown on the Ready page; the first two already required by `world.ready`). Anyone who can open a world can read its world page and begin a story in it. A world taken off the shelf (`world.unready`) keeps its visibility but leaves every list and takes no new stories, as today.

**A story** (a reader's edition) can be opened only by a signed-in reader who owns it, and only while its world is open to other readers (unlisted or public). An opened edition is read-only for everyone but its owner: the chapters written so far along the path its owner chose, each followed by the turn they took. It never shows the reader's name, account or printed-for name, unchosen chapters, the plan, or the choices on offer at the current chapter. A public edition is listed on its world's page under "Stories set here", newest first; the world's author sees readers' stories there and nowhere else (see [L3](#what-the-later-mockups-become)).

**A world made private closes everything in it** for everyone but its owner and admins: its page, its titles, beginning a story, its cover pictures, readers' editions set in it (opened or not), and continuing a story already begun. Opening it again brings all of it back as it was.

**Keys and spend.** Unchanged by publishing and owned by the BYOK work: a reader reading in someone else's world pays with their own key if they have saved one, else the site's keys within the site's monthly budget. Building a book stays site-keys only for the owner and the allowlist.

**Safety.**

- The rating is shown on every world page, back cover and edition anyone else can open.
- An output-check finding on a chapter a reader had already read is the superadmin's to see and settle for any story; the world's author is shown it only while the story is shared (by link or with everyone), decided each time the page is read, so a private story stays its reader's alone.
- "Report" sits on every world page and edition its viewer does not own. A report needs sign-in, takes one reason and an optional note, and makes an item for admins.
- An admin can take down any world or story, from the report queue or from the page itself. Taken down means private for everyone, and its owner cannot open it again until an admin restores it; the owner sees that it was taken down.
- Pages others can open show only what a world page, back cover or story already shows: never manuscript text beyond the world page's one passage, never a link into author tools (`/worlds/*`, `/works/*`, `/looks/*`), never a story id.
- The site stays behind the deploy's passphrase gate (`SITE_PASSPHRASE`) until the owner lifts it. Publishing works inside it: "everyone" means everyone who is past the gate.

**Later, not in this build.** New drafts of a book ([L4](author/L4-revise.html)). World versions and stories pinned to a version are built (build-status.md, "Versions"): an author's correction reaches new stories when they publish a version, and no story already begun. A new link for an unlisted world (revoking the old one). Telling the author by email that a story was shared or a report came. "Something in a story goes against your book" as a question for the author (L3's form). Readers' stories on the front page. A "Readers" page for authors (L3).

## Screens

Mockups for the new screens are in [`publishing/`](publishing/), built from [`publishing/src/`](publishing/src/) with `node docs/journeys/publishing/src/build.mjs`; each works at 1440 and 390 wide and lists its states in "Mockup notes". Where an existing mockup fits, it is reused and the difference is written here.

| # | Screen | Where | Mockup | What it shows |
|---|---|---|---|---|
| 1 | **Who can read it**, on the author's Ready page | `/worlds/[id]/ready`, a new section after the rating | [L2-open](author/L2-open.html), as drawn, with "Everyone on Edition of One" enabled | Three choices (Only you; People you send a link to; Everyone). Opening is refused, with the line that is missing, until the sheet's required lines are done. After opening: "Pride and Prejudice is open to everyone" or the link to send, with Copy; "Make it private" beside it. Taken down: one line saying so, no choices |
| 2 | **Share this edition**, on the bound edition and beside an unfinished one | `/t/[slug]/read`: under the bound edition, and in the running head's menu while reading; `/books`: one line per opened book | [P1-share](publishing/P1-share.html) | The same three choices, worded for a story ("Everyone: listed under Stories set here in Sherlock Holmes's London"); the link with Copy once it is open; what others see and do not see ("your chapters and the turns you took; not your name"). Signed out: "Sign in to share it", nothing else. World private: "Its world is private, so this stays yours" |
| 3 | **An edition someone shared** | `/e/[id]` (new) | [P2-edition](publishing/P2-edition.html) | The bound edition read-only: title, world and its rating, "Edition of One · No. 0413", chapters so far with the turn taken after each, the ending when there is one, "Still being written: 2 of about 3 chapters" when not; then "Begin your own in this world" (when the world takes stories) and Report. The owner sees the same page with "This is how others see it" and the share control |
| 4 | **Stories set here**, on a world page | `/w/[world]`, a section after the titles | [P3-world](publishing/P3-world.html) | Public editions in this world, newest first: cover, title, chapters so far or how it ended, "Read it". Empty: the section is not shown. Report on the world, in the colophon |
| 5 | **Report** | A small form that opens in place from Report on screens 3 and 4 (drawn once, on the world page). An admin sees Take down there instead; Take down asks once before it acts | [P3-world](publishing/P3-world.html) `#report` | Reason (Not right for its rating; Hateful, harassing or harmful; Copied without permission; Something else), a note up to 1,000 characters, Send. Then "Thank you. Someone will look at it." Signed out: "Sign in to report it" |
| 6 | **Reports**, for admins | `/admin/reports` (new) | [P4-reports](publishing/P4-reports.html) | Open reports grouped by item (newest first): what it is, its owner's world, its rating, each reason and note, "Open it", **Take down** and **Dismiss**. Below, taken-down items with **Restore**. On a world page or edition, an admin also sees "Take down" in the colophon |

## Data

One migration, `NNNN_publishing.sql`, numbered after the highest on `main` when this lands (expected `0016` after login's `0012_auth`, `0013_ownership`, `0014_reader_store` and BYOK's key migration). Applied to the shared database only after landing.

```sql
-- Who can open a world or a story. Metadata, like world.archived_at and owner_id: not world or story state, so not in
-- the operation logs, and changing it deletes nothing.
alter table world
  add column visibility text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  add column share_key text unique,           -- 22 characters of base64url (128 random bits), made on first opening
  add column removed_at timestamptz,          -- taken down by an admin
  add column removed_by text references auth_user (id) on delete set null;

-- story.reader_id (who began it: auth_user.id or anon_<hex>; null before it) comes with the BYOK work.
alter table story
  add column visibility text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  add column public_id text unique,           -- the /e/ address, 22 characters of base64url, made on first opening
  add column published_at timestamptz,        -- last made public, for "newest first"
  add column removed_at timestamptz,
  add column removed_by text references auth_user (id) on delete set null;
create index story_public_idx on story (world_id, published_at) where visibility = 'public' and removed_at is null;

create table report (
  id uuid primary key,
  world_id uuid references world (id),
  story_id uuid references story (id),
  reason text not null check (reason in ('rating', 'harmful', 'rights', 'other')),
  note text check (char_length(note) <= 1000),
  reporter_id text references auth_user (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by text references auth_user (id) on delete set null,
  resolution text check (resolution in ('taken_down', 'dismissed')),
  check ((world_id is null) <> (story_id is null)),
  check ((resolved_at is null) = (resolution is null))
);
-- One open report per reader per item: reporting again updates nothing.
create unique index report_open_once_idx on report (reporter_id, coalesce(world_id, story_id)) where resolved_at is null;
create index report_open_idx on report (created_at) where resolved_at is null;

-- Today's shelf stays as it is: a ready world built only from public-domain books becomes public; every other world,
-- and every story, starts private.
update world set visibility = 'public', share_key = <random> where <ready: latest of world.ready / world.unready is world.ready, and a rating is set>
  and not exists (select 1 from world_source join work on work.id = world_source.work_id
                  where world_source.world_id = world.id and work.rights_basis <> 'public_domain_us');
```

The story's owner is `story.reader_id`, which the BYOK work adds (for its per-reader daily cap) and sets in `begin` for every reader, at the story insert under `startFromTitle` in `src/story/pool.ts`; `choose` never changes it. Publishing adds no column of its own for it. It differs from BYOK's `key_owner`, which is who pays (null on site keys, and it can move to whoever chooses). At sign-in the login work's `mergeAnonymousInto(trx, anonId, userId)` rewrites `story.reader_id` from the anonymous id to the account, through BYOK's `moveReaderKeys(trx, from, to)`; BYOK's migration also indexes `story (reader_id)`. Publishing adds no mover. A story from before this, with no owner, is claimed by the first signed-in reader who holds its id and opens it: its id is the capability today, so this gives nobody anything they could not already do.

## Who can see and do what

One place decides: `src/auth/access.ts`. The login work's `requireWorld(worldId)` stays the **author** gate (owner or admin, else not found; a world with no owner is admin-only) and publishing never widens it. Beside it this work adds, on the same lookups:

- `worldAccess(viewer, world)` → `'admin' | 'owner' | 'public' | 'link' | null`: admin; else the owner (even when taken down, to see why); else nothing if taken down; else `public`; else `link` if unlisted and the viewer's browser holds its share key; else null.
- `storyAccess(viewer, story)` → `'admin' | 'owner' | 'open' | null`: admin; else null if its world is private or taken down and the viewer is not the world's owner; else its owner; else null if taken down; else `open` if unlisted or public; else null.
- Lists: a world is listed when public, ready and not taken down; a story when public, not taken down, and its world is open (unlisted or public) and not taken down. Lists never depend on the viewer.

The viewer is `currentReader()` (reader id, `isSuperadmin` = the owner role) plus the share keys in the `eoo_links` cookie. A share link is `/s/<key>`: a route handler that checks the key belongs to an unlisted or public world, adds it to `eoo_links` (httpOnly, `SameSite=Lax`, `Secure` in production, a year, at most 20 keys, each checked against `^[A-Za-z0-9_-]{22}$` when read), and redirects to the world page, so the key never sits in a page's address or a `Referer`. An unknown key is a plain not-found.

Every reader route and action, after this work. "Open world" means `worldAccess` is not null; "takes stories" adds ready.

| Route or action | Resource | Check |
|---|---|---|
| `/` front page (`readyWorldsWithTitles`, `tonightsTitles`), `/books`' fallback titles | — | Listed worlds only, the same for everyone |
| `/w/[world]` world page (`worldBySlug`, `worldPage`, `bookFacts`); `askForAnother` | world slug or id | Open world that takes stories, else not-found. Unlisted and private pages send `robots: noindex` |
| `askedStatus` | ask key (the capability, as today) | Returns the title only while its world is open to the viewer; else "This world has been closed by its author" |
| `/t/[slug]` back cover, `/edition`, `/read` and the old `/cast`, `/note`, `/title-page` redirects | title slug → world | Open world that takes stories, else not-found |
| `beginLiveStory` | title slug → world | Open world that takes stories, re-checked inside `begin`'s transaction under the world's row lock (beside the readiness re-check); `story.reader_id` is recorded there (BYOK) |
| `readLiveStory`, `readLiveProgress`, `chooseLive`, `retryLiveChapter` | story id (the capability, as today) | Its world is open to others (unlisted or public, not taken down), or the viewer is the world's owner or an admin; else "This world has been closed by its author" and nothing is written |
| `/plates/[world]/[place]` | world id | Public world: as today. Otherwise `worldAccess` from the request's cookies, `cache-control: private, no-cache`. Covers of worlds that are not public render unoptimized, so the browser fetches them with its cookies (the image optimizer sends none) |
| `/e/[id]` edition, new | story public id | `storyAccess`, else not-found; unlisted and private send `noindex`. Never shows or links the story id |
| `/s/[key]` share link, new | world share key | Key belongs to an unlisted or public world not taken down, else not-found |
| `setWorldVisibility`, new (Ready page) | world id | `requireWorld` (owner or admin), signed in, not taken down; unlisted or public only when ready with a rating and a rights answer for every book |
| `setStoryVisibility`, new (reading page, `/books`, `/e/[id]`) | story id | Signed in and the story's owner (or unowned and claimed now); not taken down; unlisted or public only while its world is open to others and chapter one is written |
| `report`, new | world id or story public id | Signed in, can open it, does not own it; reason from the list; note ≤ 1,000 characters; at most 20 reports a day per account |
| `/admin/reports`, `takeDown`, `restore`, `dismissReport`, new | world id, story id, report id | `requireSuperadmin()` (login work; not-found for anyone else) |
| `/worlds/**`, `/works/**`, `/looks/**`, `/bench`, the build runner | — | The login work's author and admin gates, unchanged by publishing |

The engine's own uses of `readyWorlds` (keeping the pool full in `src/story/pool.ts`, `worldIsReady` in `src/story/ask.ts`, drawing covers in `src/plates/draw.ts`) stay as they are: they serve every ready world, private ones included, so an owner can read in their own world. Only what a reader is shown goes through the checks above.

Every check runs on the server, per request; none of these pages is cached across viewers. Inputs are parsed once at the action's edge (zod: uuids, the 22-character ids, the reason enum, the note's length).

## Decisions taken

Each is the common choice where the request left a gap. The owner can change any of them.

1. Three levels, the common ones: only you, anyone with the link, everyone. Private by default.
2. Visibility is a column, not a logged operation, like `archived_at` and `owner_id`: it decides who may look, not what the world is.
3. An unlisted world's link is `/s/<128-bit key>`, kept in a cookie so the world's own pages need no key in their address. The link stays the same when a world is closed and opened again; making a new link is Later.
4. Opening a world (link or everyone) needs it ready: rating, page and rights answer, as the Ready sheet already shows. Only the owner opens a world; an admin can only take down and restore (for a world with no owner yet, the admin acts as its owner, as `requireWorld` does).
5. Making a world private closes, for others, everything in it at once, including stories already begun and editions already shared; opening it again restores them. (Today "Take it off the shelf" lets stories continue; that stays for an unready world that is still open.)
6. Sharing a story needs sign-in, so the owner keeps control of it on any device and a report reaches an accountable person. An anonymous reader's stories move to the account at sign-in.
7. A shared edition shows the chapters and turns taken, never the reader's name, printed-for name, account, unchosen chapters, the plan or the choices on offer. It updates as its owner reads on.
8. A story in an unlisted world can be listed under "Stories set here", which only people with the world's link see.
9. The world's author sees readers' stories only when they are public, on the world page. L3's view of private stories (title, who appears, how it ended) is dropped: a reader's unshared story is theirs alone.
10. Reports need sign-in; one open report per reader per item; 20 a day per account.
11. An admin's take-down holds: the owner cannot open it again until an admin restores it. Take-downs are recorded on the item and on the reports they resolve.
12. Existing ready worlds built only from public-domain books (Holmes, Pride and Prejudice, Styles) become public, so the shelf looks the same; every other world and every existing story starts private. (Today a ready world built from an uploaded manuscript is listed on reader pages even with editing off, because the reader lists go through `readyWorlds` and not the public-domain rule; this closes that.)
13. Unowned stories from before this are claimed by the first signed-in reader holding their id.
14. No new author "Readers" page now; the world page serves both readers and its author.

## What the later mockups become

- [L2 Open to readers](author/L2-open.html): screen 1, with "Everyone" enabled and no version number ("This will be version 1" is dropped until versions come).
- [L3 Stories set in your world](author/L3-readers.html): its public stories become "Stories set here" on the world page (screen 4). Private stories' details, "Who readers meet", "Ways in readers take" and the "goes against your book" form stay Later.
- [L4 A new draft](author/L4-revise.html): stays Later with world versions.

## Build plan

After login is on `main`. Each slice ends with its tests and the repository's checks green in this worktree.

| Slice | Delivers | Size |
|---|---|---|
| P1. Access and data | The migration; `worldAccess`, `storyAccess`, list filters in `src/auth/access.ts`; reader lists through them (`readyWorlds` callers in `src/story/titles.ts`); every reader route and action in the table checked; `/s/[key]`; plates; tests for every rule (owner, another reader, signed out, admin × private, unlisted, public × world, story) | M |
| P2. Publishing a world | Screen 1 and `setWorldVisibility` | S |
| P3. Sharing a story | Screens 2, 3 and 4, `setStoryVisibility`, the public edition view (from `storyView`, minus what decision 7 removes) | M |
| P4. Reports and take-downs | Screens 5 and 6, `report`, `takeDown`, `restore`, `dismissReport` | S–M |
| P5. Proof | One browser walk at 1440 and 390: an author opens a world to everyone, a second reader begins and shares a story in it, a signed-out visitor sees both, the author makes it private and both vanish | S |
