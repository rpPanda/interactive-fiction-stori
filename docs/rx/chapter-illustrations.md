# Chapter illustrations

**Status: built and tested with fake pictures only. Off. No live picture has been drawn.**

## What it is

A private picture of a selected chapter that a reader has just finished. After the reader confirms their next choice, the story may draw one picture of that chapter. The site's OpenAI key pays, under the picture's own cap, and only people who may read that story can see it.

The shared `/plates` route never serves these pictures. Its name check does not accept the memory kind (`parsePlateName`, covered by `tests/plates-pieces.test.ts`), so a private picture cannot leak through a world's public or shared gate.

Code on this branch:

- `src/art/memory.ts`: decides whether a chapter qualifies and builds the request.
- `src/art/memory-store.ts` and migration `0050_memory_art.sql`: one row per request, in `story_memory_art`, in states `queued`, `drawing`, `ready`, `failed` or `held`.
- `src/art/memory-draw.ts`: draws the picture under the `memory` kind's cap.
- Card G2.3: the reader's routes (`app/memory-art/`), `src/art/memory-read.ts`, migration `0051_memory_art_cleanup.sql`, the cleanup in the recovery tick (`cloudflare/worker.ts`), and the erase change (`scripts/delete-account.ts`).
- `app/t/[slug]/read/MemoryPicture.tsx` (card G3): the component that shows it. Card G4 renders it, uncaptioned, in the interlude's art area from the scene stage (decided once, at the first render of that stage after the page has read the reader's pictures; a picture that arrives later waits for the collection and the bound Contents), as the thumbnail in the interlude's collection, and as a thumbnail in the bound Contents (`InterludeLeaf.tsx`, `Reader.tsx`). `readLiveStory` and `chooseLive` return the reader's ready pictures as `memoryArt` (`actions.ts`, from `readMemoryArtForReader`), on the read the page already makes. The journal shows no picture; the bound Contents shows a thumbnail for each chapter with a ready, authorized picture.
- Card G4, author side: `ReadingExperienceForm.tsx`, `src/story/author-story.ts` and `lib/experience-art.ts`. The editor offers selected illustrations for the nonfinal chapters.

## Current state

- **Off.** Nothing sets `MEMORY_ART_LIVE`, so `memoryArtLive()` is false. With the switch off, the reading action queues nothing (`app/t/[slug]/read/actions.ts:272`), and `drawMemoryArt` returns before it reads the database.
- **Tested with fake pictures only:** `tests/memory-art-draw.test.ts`, `tests/art-memory.test.ts`, `tests/memory-art-store.test.ts`, `tests/memory-art-delivery.test.ts`, `tests/memory-picture.test.ts`, `tests/interlude-leaf.test.ts` (the reader's picture in the interlude), `tests/worker-retention.test.ts` and `tests/account-erasure.test.ts`. The provider is faked. No real model or image call has been made, and no cloud path has run (step 6).
- **Styles:** `plate-landscape@1`, the default style that every shipped look names, and `plate-pieces@1` both list `memory`. Both were changed in place, with no version bump, on purpose: kits name a style by id and take its latest version, so a new version would move every picture to a new address and redraw it at cost. The default style lists only `place` and `memory`, so it draws no headpiece, cameo, map, initial or frontispiece.
- **Built** (card G4): an author can choose selected illustrations for nonfinal chapters, and the reading page shows a ready picture in the interlude and in the collection. The bound Contents show a noninteractive thumbnail for each chapter with a ready picture, none when interior is off. The journal shows none: DESIGN.md describes it as text. Quiet mode shows no picture.
- **Account deletion** for readers of published titles is fixed on this branch (step 1b).

## The gates

All of these must hold before a picture is drawn:

1. **Server switch.** `MEMORY_ART_LIVE=1`. Any other value, or no value, is off. The switch gates only memory pictures.
2. **The style lists `memory`.** `plate-landscape@1` and `plate-pieces@1` do. Every shipped look names `plate-landscape`, so every shipped world passes this gate.
3. **The story's pinned style lists `memory`.** A story keeps the look its world had when it began (`world_seq`, read by `styleAt` in `src/plates/style.ts`). A style is read by id at its latest version (`imageStyleOf`, `getPack`), so the kinds change reaches stories already begun, at once.
4. **The chapter is selected and eligible** (`selectMemoryArt`, `src/art/memory.ts`): the story's stored reading experience has interior `selected` and lists this chapter, the chapter is not the final one, it is complete and released, the reader has confirmed the choice after it, and its rating and place material pass. The place is found by name in the chapter's prose and must be one the world describes; a chapter that names no such place, or more than one of them, gets no picture. A shorter name written inside a longer one in the same paragraph counts once, so "the Hall" beside "the Great Hall" still picks the Great Hall.
5. **Author selection** (card G4): the author sets interior to `selected` and picks the non-final chapters. Until then no chapter qualifies. See step 1a.

Money: a memory picture is paid by the site's key only, never by a reader's own key (`drawOnSite`, `src/plates/draw.ts`). It is drawn at the default style's size and quality, 1536×1024 at medium, so its ceiling is $0.06 (`src/llm/prices.ts`). Three limits apply, all checked before a picture is queued (`atLimit`, `src/art/memory-draw.ts`):

- the memory kind's cap, `KIND_CAP_USD.memory` in `src/plates/kinds.ts`: $1 in total across all memory pictures, reservations included, with no time window (`spend` in `src/plates/draw.ts`);
- the site's monthly budget, `STORY_MONTHLY_USD`, across all site-key spend;
- each reader's 24-hour share, `SITE_USER_DAILY_USD` (superadmins are exempt).

When one is reached, nothing is queued and nothing is drawn.

### Nothing else changes while the switch is off

The default style now lists `memory`. Each consumer of a style's kinds was checked (every `kinds` in the TypeScript source):

- `src/art/memory-draw.ts:75` is the only new reader of `memory`, and it runs only after the switch check (`memory-draw.ts:41`). With the switch off nothing reaches it, because the reading action queues nothing (`actions.ts:272`).
- `src/plates/pieces.ts:43` (`wantPiece`) and `src/art/brief.ts` (`BriefPiece`, `BRIEF_KINDS`) accept no `memory` request, so no memory picture is drawn through them.
- `src/plates/draw.ts:174` and `:513` check `place`, which the default style still lists.
- `src/art/headpiece.ts:46`, `src/art/frontispiece.ts:122` and `:150`, and `src/story/interlude.ts:39` check their own kinds, which the default style does not list. They return nothing, as before.
- `src/packs/image.ts` exempts `memory` from the per-kind ceiling check and prices it at the style's own shape, which has a ceiling. The pack still validates.
- Addresses and keys: place addresses come from the place, style and version (`src/plates/files.ts`). Piece keys hash the look's name and direction and the piece's own parts (`src/plates/kinds.ts`). None hashes a style's kinds, so no picture is re-keyed or redrawn. `plateVersion` hashes a stored file's stamp and size. `src/story/prompt-version.ts` hashes genre-pack prompt text only.
- Kits and looks: a kit names its style by id and version (`styleRef`, `imageStyleOf`). The kit editor shows the house's style and no kinds.
- `SKILL.md` and the generated `src/packs/generated.ts` (rebuilt by `npm run packs`) are text. `skillSource` has no caller in drawing code; its only callers are in tests.

## Turn-on plan

Do these in order. Stop at the first failed step and report it. Every step uses the app's own actions, an existing script, or the documented deploy. No row is written by hand.

1. **Prerequisites.**
   a. **Card G4 (selection and author opt-in): built on this branch.** The editor offers selected illustrations and the nonfinal chapter numbers (`ReadingExperienceForm.tsx`). `checkExperience` accepts `selected` only for chapters `selectedIllustrationChapterNumbers` (`lib/experience-art.ts`) allows: none unless the switch is on and the style lists `memory`. It runs on save (`saveAuthorExperience`) and when a title is frozen for the shelf (`snapshotToFreeze`). The deployed branch in step 6 must carry it, because the canary selects through it. Do not write a stored experience by hand to get around it.
   b. **Account deletion for readers of published titles.** Fixed on this branch (also alone on `fix/erasure-title-copy`): a reader's own title-copy row no longer reads as another account's data, so the account and its pictures can be erased. It must be on the deployed branch before step 7, or the canary's deletion check cannot pass. Still refused: a story that links to the title's own row rather than a copy (stories begun before commit `87f33533`; read from the code, not run).

2. **Check prices and the cap.** One memory picture's ceiling is $0.06 at 1536×1024, medium quality (`src/llm/prices.ts`; image prices checked 9 December 2026), the default style's own size and quality. The output-token figure in that file is an estimate until a real picture is measured. At that ceiling, $1 buys at most 16 memory pictures in total. Check both against OpenAI's current price for `gpt-image-2.5-flare`, and confirm the cap with the owner. If the price changes, update the ceiling first: the pack schema refuses a style with no ceiling (`src/packs/image.ts`).

3. **Pick a sample world.** Any world on a shipped look qualifies (gates 2 and 3). Use a local test edition.

4. **Draw a few real samples, locally.** The owner approves the spend first, for example three to five pictures. On a local database, with `MEMORY_ART_LIVE=1` and the site key set locally, select a non-final chapter in a test edition (step 1a), read it, and confirm the next choice. Locally the job runs after the response in the same process (`later` in `src/work/index.ts`). No command draws one on demand. Note each cost from `model_call`.

5. **Review the samples.** Check each picture's rating against the world's rating, the picture against the no-face and no-text rules (`lib/plate-prompt.ts`, `src/art/brief.ts`), and its alt text. A bad sample stops the plan.

6. **Migrate, then deploy with the switch off.** Deploy a branch that has card G4 on it. `0050_memory_art.sql` and `0051_memory_art_cleanup.sql`, and the card G2.3 code, are on this branch. The erasure fix (step 1b) must be in the deployed branch before step 7; it can ship with this deploy or a later one. Run Deploy steps 1–3 in `docs/DEPLOY.md`: story art (step 1), the cloud migrate (step 2), then `npm run deploy` (step 3), with `MEMORY_ART_LIVE` unset. With the switch off nothing is queued or drawn (gate 1).

   Until the canary passes, **the cloud paths are untested.** No memory picture has been written to, read from or deleted from R2 by the deployed Worker. The recovery tick's cleanup has not run against real files, account deletion has not run against the cloud, and the deployed Worker has not served a picture. The tests use a folder on disk and a fake R2 bucket, and they mock the recovery tick's call to the cleanup (`tests/worker-retention.test.ts`).

7. **Canary, on the cloud.** Read this first: **once G4 ships and the switch is on, any author of any world on a shipped look can opt chapters in, and their readers' confirmed choices in those chapters can draw pictures. That includes the canary's window.** The canary does not isolate the test story. Each confirmed choice in such a story queues one memory job, and each draws if the gates pass. Spend is bounded by the caps in "Money": $1 in total for memory pictures, the site's monthly budget and each reader's 24-hour share. When a cap is reached, further chapters draw nothing. Until the deployed branch carries card G4, nobody can select a chapter (`checkExperience` refused `selected` before it), so nothing can draw.

   Owner-approved spend, each at its ceiling (`src/llm/prices.ts`): the memory picture, up to $0.06, one picture. Nothing else is new spend: the default style draws no headpieces, cameos, maps, initials or frontispieces, and place plates are drawn as they are today. If the owner draws the test title's cover with the author's cover action, that is an existing place picture, up to $0.06.

   a. Create the test world on a shipped look: the default kit, nothing else to set. It must be rated and ready for a story.
   b. **Audit before the switch goes on.** Run these read-only queries against the cloud database (for example in `psql`, with `CLOUD_DATABASE_URL` from `source scripts/cloud/env.sh`):

      ```sql
      select s.world_id, count(*) from story_reading_experience r join story s on s.id = r.story_id where r.experience->>'interior' = 'selected' group by s.world_id;
      select p.world_id, count(*) from story_plan_pool_experience e join story_plan_pool p on p.id = e.pool_id where e.experience->>'interior' = 'selected' group by p.world_id;
      select world_id, count(*) from author_story where experience->>'interior' = 'selected' group by world_id;
      select count(*), coalesce(sum(cost_usd), 0) from model_call where prompt_id = 'plate-memory';
      ```

      Stop if the last query shows any spend: the switch has been on in the cloud before, and the memory cap is a running total. Otherwise the first three list every world whose authors have opted chapters in. Each of those worlds may draw from the moment the switch goes on, within the caps. The owner accepts that, or the switch stays off.
   c. Switch on: set `MEMORY_ART_LIVE=1` in the production vars in `wrangler.jsonc`, then deploy with `npm run deploy`.
   d. Only now, because the choice is offered and accepted only while the switch is on: as the owner, draft a title in the test world that selects one non-final chapter (step 1a), and publish it. Approve it if it waits for the owner's approval. The owner's account wrote the world, so it is not the account to erase. Set the test world to `unlisted`: only the owner and the superadmin can open a `private` world, so the test reader could not begin a story there.
   e. Sign up a throwaway reader account, which must have authored nothing. Give it the test world's link, and begin its story from the test title. Do not share the story: a shared story is readable by the people it is shared with, and the second account in step g would then be let in.
   f. As the test reader, read to the selected chapter and confirm the next choice. The queue draws the picture after the response, so it can take a little while; check the query in step 9 rather than the page. `story_memory_art` should then hold a `ready` row for that chapter. A `failed` or `held` row stops the canary: report it.
   g. **Delivery.** Signed in as the test reader, `/memory-art/<story id>` lists the picture, and `/memory-art/<story id>/<chapter>` returns it. Signed in as a second throwaway account, both return 404. Use a throwaway account, not the owner's: the superadmin can read every story.
   h. **Deletion and cleanup.** Erase the test reader against the cloud database, dry run first:

      ```
      bash -c 'source scripts/cloud/env.sh && DATABASE_URL="$CLOUD_DATABASE_URL" npx tsx scripts/delete-account.ts --email <test address> --confirm-host <host in CLOUD_DATABASE_URL> --dry-run'
      ```

      The dry run writes nothing. Run the same command without `--dry-run`. A refusal (`authored-content`, `shared-reader-data` or `active-build`) stops the canary; do not work around it. The real run must print `1 private memory art file pair(s) remain queued for Worker recovery.` Before the next 10-minute tick, note the queued key, because the purge deletes its row:

      ```sql
      select piece_key, style_id, style_version from story_memory_art_cleanup where world_id = '<test world id>';
      ```

      At the tick, `npx wrangler tail` logs `private memory art cleanup` with `{ removed: 1, failed: 0 }`. Then the bucket `ifstori-plates` no longer holds `<test world id>/<piece key>.memory.plate-landscape.1.webp` or its `.json` sidecar, and this returns 0:

      ```sql
      select count(*) from story_memory_art_cleanup where world_id = '<test world id>';
      ```

   i. If any check fails, unset `MEMORY_ART_LIVE` (or set it to anything but `1`), deploy, and report. Stop there.

8. **Offer it to authors.** Only after the canary passes. The switch stays on. Nothing needs changing per world: every shipped world already qualifies. The house tells authors that they can choose a chapter for a private picture (card G4), that it is drawn on the site's key within the caps, and that only people who may read the story can see it.

9. **Monitor.** Each request has a `model_call` row with `prompt_id = 'plate-memory'`, reserved at its ceiling and then settled to the measured cost. A failure is in `error`. Check the total against $1 and the job states:

   ```sql
   select count(*), sum(cost_usd) from model_call where prompt_id = 'plate-memory';
   select unit, cost_usd, error from model_call where prompt_id = 'plate-memory';
   select state, count(*) from story_memory_art group by state;
   ```

## Rollback

Switch off first: unset `MEMORY_ART_LIVE` (or set it to anything but `1`) and deploy. Draws stop after the deploy.

What stays:

- Drawn pictures, their records, the `story_memory_art` rows and the `model_call` rows. The spend rows still count toward the $1 cap.
- Migrations 0050 and 0051. The database is not rolled back: migrations are forward-only (`docs/DEPLOY.md`).
- The `memory` kind in `plate-landscape@1` and `plate-pieces@1`, which does nothing while the switch is off.

Switching off does not remove ready pictures, and reader delivery does not check the switch (`src/art/memory-read.ts`). To remove a story's pictures, erase the account that began the story, as in step 7h: its stories are deleted, and the recovery tick removes their files. A takedown (`takeDownStory`) only closes a story to everyone but its owner, and keeps its pictures. If erasure is refused, the files stay; report it.
