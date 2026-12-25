# Chapter illustrations

**Status: built and tested with fake pictures only. Off. No live picture has been drawn.**

## What it is

A private picture of a selected chapter that a reader has just finished. After the reader confirms their next choice, the story may draw one picture of that chapter. The site's OpenAI key pays, under the picture's own cap, and only people who may read that story can see it.

The shared `/plates` route never serves these pictures. Its name check does not accept the memory kind (`parsePlateName`, covered by `tests/plates-pieces.test.ts`), so a private picture cannot leak through a world's public or shared gate.

Code on this branch:

- `src/art/memory.ts`: decides whether a chapter qualifies and builds the request.
- `src/art/memory-store.ts` and migration `0050_memory_art.sql`: one row per request, in `story_memory_art`, in states `queued`, `drawing`, `ready`, `failed` or `held`.
- `src/art/memory-draw.ts`: draws the picture under the `memory` kind's cap.
- `app/t/[slug]/read/MemoryPicture.tsx` (card G3): the component that would show it. Only its test imports it; no page renders it yet.

## Current state

- **Off.** Nothing sets `MEMORY_ART_LIVE`, so `memoryArtLive()` is false. With the switch off, the reading action queues nothing (`app/t/[slug]/read/actions.ts:218`), and `drawMemoryArt` returns before it reads the database.
- **Tested with fake pictures only:** `tests/memory-art-draw.test.ts`, `tests/art-memory.test.ts`, `tests/memory-art-store.test.ts` and `tests/memory-picture.test.ts`. The provider is faked. No real model or image call has been made.
- **Not on this branch yet** (card G2.3, branch `rx/g23-1`): the reader routes (`app/memory-art/`), migration `0051_memory_art_cleanup.sql`, the cleanup in the 10-minute recovery tick, and the account-deletion change.
- **Not built yet** (card G4): no author can choose selected illustrations, and no page shows the picture.
- **Style:** `plate-pieces@1` lists `memory`. It was added in place, with no version bump on purpose: kits name a style by id and take its latest version, so a new version would move every picture to a new address and redraw it at cost. `plate-landscape@1` does not list `memory`.

## The gates

All of these must hold before a picture is drawn:

1. **Server switch.** `MEMORY_ART_LIVE=1`. Any other value, or no value, is off. The switch gates only memory pictures.
2. **The style lists `memory`.** Only `plate-pieces` does. Every shipped look names `plate-landscape`, so no world qualifies today.
3. **The story's pinned look names `plate-pieces`.** A story keeps the look its world had when it began (`world_seq`, read by `styleAt` in `src/plates/style.ts`). No screen offers it (step 1b); the server's kit save does not itself restrict the style, so a hand-made request by a world's owner could set it. Setting it would also change the other pictures the world draws, each under its own cap: headpieces and the frontispiece, which a reader's visit requests (`app/t/[slug]/read/actions.ts:119-121`), and place pictures, drawn when a title's pictures are next drawn (the refill, the ask and the author's cover action). Reading does not draw place pictures (`readingPlaces` only reads). Cameos, maps and initials have no draw path on this branch (`drawVisualBrief` has no caller outside its tests).
4. **The chapter is selected and eligible** (`selectMemoryArt`, `src/art/memory.ts`): the story's stored reading experience has interior `selected` and lists this chapter, the chapter is not the final one, it is complete and released, the reader has confirmed the choice after it, and its rating and place material pass.
5. **Author selection** (card G4, not built): the author sets interior to `selected` and picks the non-final chapters. Until then no chapter qualifies. See step 1a.

Money: a picture is paid by the site's key only, never by a reader's own key (`drawOnSite`, `src/plates/draw.ts`). It is held to three limits: the memory kind's cap (`KIND_CAP_USD.memory` in `src/plates/kinds.ts`, $1 in total across all memory pictures, reservations included, counted by `spend` in `src/plates/draw.ts`), the site's monthly budget (`STORY_MONTHLY_USD`), and the reader's daily share (`SITE_USER_DAILY_USD`).

## Turn-on plan

Do these in order. Stop at the first failed step and report it. Every step uses the app's own actions, an existing script, or the documented deploy. No row is written by hand.

1. **Prerequisites. Both must be done before step 3.**
   a. **Card G4 (selection and author opt-in).** Nothing can select a chapter yet. The editor offers only Off and As the design sets them (`ReadingExperienceForm.tsx`), and `checkExperience` refuses `selected` (`src/story/author-story.ts:453`: "Selected illustrations are not available yet."). It runs on save (`saveAuthorExperience`) and when a title is frozen for the shelf (`snapshotToFreeze`). G4 must lift the refusal and add the choice and the per-chapter opt-in to the form. It must be on the branch deployed in step 6, because the canary selects through it. Do not write a stored experience by hand to get around it.
   b. **A house kit that names `plate-pieces`.** None exists. The kit editor shows the picture style as the house's, not the kit's (`app/looks/[world]/KitEditor.tsx:277`). The house kits are the `HOUSE` list in `lib/published-looks.ts`, and every shipped house kit and look pack names `plate-landscape`. So no screen offers `plate-pieces` today. The server's kit save (`saveKitAction`) does not restrict the style, so do not treat this as enforced. The owner decides how to add one: a new house kit (added to `HOUSE`, built with `npm run packs`, deployed), or a change to an existing one, which changes what every author is offered. The test world then takes that kit whole in the kit editor. Until this exists, the canary cannot start.
   c. **Account deletion for readers of published titles.** Today it is refused. Beginning a title writes a `story_plan_pool` copy row with no `reader_id` (`startFromTitle`, `src/story/pool.ts`), and `scripts/delete-account.ts` reads that row as another account's data (`shared-reader-data`). So such a reader's account, and their pictures, cannot be erased. This predates this work and also happens on `main`. Fix it, including rows already written, before step 7: the canary's deletion check cannot pass without it.
2. **Check prices and the cap.** One picture's ceiling is $0.06 at 1536×1024, medium quality (`src/llm/prices.ts`; image prices checked 9 December 2026). The output-token figure in that file is an estimate until a real picture is measured. At that ceiling, $1 buys at most 16 memory pictures in total. Check both against OpenAI's current price for `gpt-image-2.5-flare`, and confirm the cap with the owner. If the price changes, update the ceiling first: the pack schema refuses a style with no ceiling (`src/packs/image.ts`).
3. **Pick the sample world.** Sampling needs a local test world on `plate-pieces` (gates 2 and 3), set up as step 1b describes.
4. **Draw a few real samples, locally.** The owner approves the spend first, for example three to five pictures. On a local database, with `MEMORY_ART_LIVE=1` and the site key set locally, select a non-final chapter in a test edition (step 1a), read it, and confirm the next choice. Locally the job runs after the response in the same process (`later` in `src/work/index.ts`). No command draws one on demand. Note each cost from `model_call`.
5. **Review the samples.** Check each picture's rating against the world's rating, the picture against the no-face and no-text rules (`lib/plate-prompt.ts`, `src/art/brief.ts`), and its alt text. A bad sample stops the plan.
6. **Migrate, then deploy with the switch off.** Deploy a branch that has card G4 and `rx/g23-1` merged. `0050_memory_art.sql` is on this branch; `0051_memory_art_cleanup.sql` is on `rx/g23-1`. Run the normal Deploy steps in `docs/DEPLOY.md`: story art (step 1), the cloud migrate (step 2), then `npm run deploy` (step 3), with `MEMORY_ART_LIVE` unset. With the switch off nothing is queued or drawn (gate 1).

   Until the canary passes, **the cloud paths are untested.** No memory picture has been written to, read from or deleted from R2 by the deployed Worker. The recovery tick's cleanup has not run against real files, account deletion has not run against the cloud, and the deployed Worker has not served a picture. The tests use a folder on disk and a fake R2 bucket, and they mock the recovery tick's call to the cleanup (`tests/worker-retention.test.ts`).

7. **Canary, on the cloud.** Owner-approved spend, each picture at its ceiling (`src/llm/prices.ts`):
   - the memory picture: up to $0.06 (one picture);
   - headpieces, one per part the test story reaches: up to $0.04 each;
   - the frontispiece: up to $0.06, only if the test story is read to its ending;
   - the test title's cover, if the owner draws it with the author's cover action: up to $0.06.

   **Who else could draw while the switch is on.** The switch gates only memory pictures. Every confirmed choice in any story sends one memory job to the queue. A job draws only if every gate above passes, so for any other story it stops without spending. Before G4 ships, nobody can select a chapter: `checkExperience` refuses `selected` on save and when a title is frozen. After G4 ships, an author can opt in, but the story draws only if its pinned look names `plate-pieces`. Only the test world is meant to have that look (step 1b). Nothing enforces that, so step 7c checks it before the switch goes on. Headpieces, frontispieces and place pictures in other worlds keep their styles.

   a. Set the test world to the `plate-pieces` house kit (step 1b). It must be rated and ready for a story. Do this before the test reader begins its story: a story keeps the look it began with.

       If the finished G4 offers the choice only while the switch is on (its card requires all prerequisites to be present), do steps c and e before step b.

    b. As the owner, draft a title in the test world that selects one non-final chapter (step 1a), and publish it. Approve it if it waits for the owner's approval. The owner's account wrote the world, so it is not the account to erase. Set the test world to `unlisted`: only the owner and the superadmin can open a `private` world, so the test reader could not begin a story there.
   c. Before the switch goes on, run these read-only queries against the cloud database (for example in `psql`, with `CLOUD_DATABASE_URL` from `source scripts/cloud/env.sh`):

      ```sql
      select world_id from world_derived where look::text like '%plate-pieces%';
      select s.world_id, count(*) from story_reading_experience r join story s on s.id = r.story_id where r.experience->>'interior' = 'selected' group by s.world_id;
      select p.world_id, count(*) from story_plan_pool_experience e join story_plan_pool p on p.id = e.pool_id where e.experience->>'interior' = 'selected' group by p.world_id;
      select world_id, count(*) from author_story where experience->>'interior' = 'selected' group by world_id;
      ```

      Stop if the first query lists any world but the test world, or if the owner knows another world was ever set to `plate-pieces`: the first query reads only the live look, and a story's pinned look is kept in its world's log (`src/world/snapshot.ts`). The other three list drafts and stored selections, and the test world will appear there once its title is saved. Another world there is harmless while its look does not name `plate-pieces`.
   d. Sign up a throwaway reader account, which must have authored nothing. Give it the test world's link, and begin its story from the test title. Do not share the story: a shared story is readable by the people it is shared with, and the second account in step g would then be let in.
   e. Switch on: set `MEMORY_ART_LIVE=1` in the production vars in `wrangler.jsonc`, then deploy with `npm run deploy`.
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

      At the tick, `npx wrangler tail` logs `private memory art cleanup` with `{ removed: 1, failed: 0 }`. Then the bucket `ifstori-plates` no longer holds `<test world id>/<piece key>.memory.<style id>.<version>.webp` or its `.json` sidecar, and this returns 0:

      ```sql
      select count(*) from story_memory_art_cleanup where world_id = '<test world id>';
      ```

   i. If any check fails, unset `MEMORY_ART_LIVE` (or set it to anything but `1`), deploy, and report. Stop there.

8. **Offer it to authors.** Only after the canary passes. The switch stays on. The house gives each production world that should get pictures the `plate-pieces` kit (step 1b), and tells its authors. No other world's style changes before this.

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
- The `memory` kind in `plate-pieces@1`, which does nothing while the switch is off.

Switching off does not remove ready pictures, and reader delivery on `rx/g23-1` does not check the switch (`src/art/memory-read.ts`). To remove a story's pictures, erase the account that began the story, as in step 7h: its stories are deleted, and the recovery tick removes their files. A takedown (`takeDownStory`) only closes a story to everyone but its owner, and keeps its pictures. If erasure is refused, the files stay; report it. Today it is refused for any reader who began a published title (step 1c).
