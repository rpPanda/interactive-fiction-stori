# Chapter illustrations

**Status: built and tested with fake pictures only. Off. No live picture has been drawn.**

## What it is

A private picture of a selected chapter that a reader has just finished. After the reader confirms their next choice, the story may draw one picture of that chapter. The site's OpenAI key pays, under the picture's own cap, and only people who may read that story can see it.

The shared `/plates` route never serves these pictures. Its name check does not accept the memory kind (`parsePlateName`, covered by `tests/plates-pieces.test.ts`), so a private picture cannot leak through a world's public or shared gate.

Code on this branch:

- `src/art/memory.ts`: decides whether a chapter qualifies and builds the request.
- `src/art/memory-store.ts` and migration `0050_memory_art.sql`: one row per request, in `story_memory_art`, in states `queued`, `drawing`, `ready`, `failed` or `held`.
- `src/art/memory-draw.ts`: draws the picture under the `memory` kind's cap.
- `app/t/[slug]/read/MemoryPicture.tsx` (card G3): the component that would show it. No page renders it yet.

## Current state

- **Off.** Nothing sets `MEMORY_ART_LIVE`, so `memoryArtLive()` is false. The reading action queues nothing (`app/t/[slug]/read/actions.ts`), and `drawMemoryArt` returns before it reads the database.
- **Tested with fake pictures only:** `tests/memory-art-draw.test.ts`, `tests/art-memory.test.ts`, `tests/memory-art-store.test.ts` and `tests/memory-picture.test.ts`. No model or image call has been made.
- **Not on this branch yet:**
  - Delivery and deletion (card G2.3, branch `rx/g23-1`): the reader routes (`app/memory-art/`), migration `0051_memory_art_cleanup.sql`, the cleanup in the 10-minute recovery tick, and the account-deletion change.
  - Reader and author wiring (card G4): no author can choose selected illustrations yet, and no page shows the picture.
- **Style:** `plate-pieces@1` lists `memory`. It was added in place, with no version bump on purpose: kits name a style by id and take its latest version, so a new version would move every picture to a new address and redraw it at cost. `plate-landscape@1` does not list `memory`.

## The gates

All of these must hold before a picture is drawn:

1. **Server switch.** `MEMORY_ART_LIVE=1`. Any other value, or no value, is off.
2. **The style lists `memory`.** Only `plate-pieces` does. Every shipped look names `plate-landscape`, so no world qualifies today.
3. **The world's style is `plate-pieces`.** The house sets a world's picture style: the kit editor only shows it, and a story cannot change its world's style (`src/story/author-story.ts`). Choosing `plate-pieces` also means the world's place pictures are drawn again in the new style when they are next drawn, at cost, under the $2 place cap.
4. **The chapter is selected and eligible** (`selectMemoryArt`, `src/art/memory.ts`): the story's stored reading experience has interior `selected` and lists this chapter, the chapter is not the final one, it is complete and released, the reader has confirmed the choice after it, and its rating and place material pass.
5. **Author selection** (card G4, not built): the author sets interior to `selected` and picks the non-final chapters. Until then no chapter qualifies. See step 1 of the turn-on plan.

Money: a picture is paid by the site's key only, never by a reader's own key. It is held to the `memory` cap (`KIND_CAP_USD.memory` in `src/plates/kinds.ts`, $1), the site's monthly budget (`STORY_MONTHLY_USD`), and the reader's daily share (`SITE_USER_DAILY_USD`).

## Turn-on plan

Do these in order. Stop at the first failed step and report it.

1. **Prerequisite: build card G4 (selection and author opt-in).** Nothing can select a chapter yet. The editor offers only Off and As the design sets them (`ReadingExperienceForm.tsx`), and `checkExperience` refuses `selected` (`src/story/author-story.ts`: "Selected illustrations are not available yet."). The author's save and the title's freeze at publication both run that check. G4 must lift the refusal, add the choice and the per-chapter opt-in to the form, be built before step 4, and be merged before step 8. Do not write a stored experience by hand to get around it.
2. **Check prices and the cap.** One picture's ceiling is $0.06 at 1536×1024, medium quality (`src/llm/prices.ts`, prices checked 9 December 2026). The output-token figure in that file is an estimate until a real picture is measured. At that ceiling, $1 is at most 16 pictures. Check both against OpenAI's current price for `gpt-image-2.5-flare`, and confirm the cap with the owner. If the price changes, update the ceiling first: the pack schema refuses a style with no ceiling.
3. **Pick the picture style.** Sampling needs a test world on `plate-pieces` (gates 2 and 3). This is a house decision, made where the world's kit is set. A story keeps the style it was pinned with (`world_seq`), so existing stories keep theirs. The world's place pictures are drawn again in the new style when next drawn, at cost.
4. **Draw a few real samples.** The owner approves the spend first, for example three to five pictures. On a local database, with `MEMORY_ART_LIVE=1` and the site key set locally, select a non-final chapter in a test edition (step 1), finish it, and confirm the next choice. No command draws one on demand. Note each cost from `model_call`.
5. **Review the samples.** Check each picture's rating against the world's rating, the picture against the no-face and no-text rules (`lib/plate-prompt.ts`, `src/art/brief.ts`), and its alt text. A bad sample stops the plan.
6. **Apply migrations.** `0050_memory_art.sql` is on this branch. `0051_memory_art_cleanup.sql` is on `rx/g23-1` and must be merged first. Apply them with the cloud migrate step, Deploy step 2 in `docs/DEPLOY.md`.
7. **Deploy checks**, before the switch is set:
   - **R2 delete:** with a throwaway key, check that the Worker's `PLATES` binding removes both the picture and its `.json` record (`r2Store.remove` in `src/plates/files.ts`).
   - **Cleanup tick:** delete a throwaway story that has a sample picture (no page deletes a story row, so run `delete from story where id = '<id>'`), then check that the 10-minute recovery tick logs `private memory art cleanup`. A file that fails to delete stays queued in `story_memory_art_cleanup` and is retried, 100 at a time, on each tick.
   - **Account deletion:** `scripts/delete-account.ts` (on `rx/g23-1`) queues a deleted account's picture files in `story_memory_art_cleanup` inside its transaction. It removes them at once only when it targets the default local database (`DEFAULT_DATABASE_URL`): no `--confirm-host`, and `DATABASE_URL` unset or set to that default (`mayPurgeMemoryArt`). Against the cloud database they stay queued; the Worker's 10-minute recovery tick removes them, and the script reports how many remain. Check that a throwaway account's files are gone after one tick.
   - **Delivery:** card G2.3 is deployed, so readers who may read a story see its pictures.
8. **Set the switch.** Set `MEMORY_ART_LIVE=1` in the production vars in `wrangler.jsonc`, then deploy. Only worlds on `plate-pieces` get pictures (step 3).
9. **Monitor.** Each request has a `model_call` row with `prompt_id = 'plate-memory'`, reserved at its ceiling and then settled to the measured cost. A failure is in `error`. Check the total against $1, and the job states:

   ```sql
   select unit, cost_usd, error from model_call where prompt_id = 'plate-memory';
   select state, count(*) from story_memory_art group by state;
   ```

## Rollback

Switch off first: unset `MEMORY_ART_LIVE` (or set it to anything but `1`) and deploy. New draws stop at once.

What stays:

- Drawn pictures, their records, the `story_memory_art` rows and the `model_call` rows. The spend rows still count toward the $1 cap.
- Migrations 0050 and 0051. The database is not rolled back: migrations are forward-only (`docs/DEPLOY.md`).
- The `memory` kind in `plate-pieces@1`, which does nothing while the switch is off.

Switching off does not remove ready pictures, and reader delivery on `rx/g23-1` does not check the switch (`src/art/memory-read.ts`). To remove one, delete its story; the cleanup removes its files once 0051 and the recovery tick are deployed.
