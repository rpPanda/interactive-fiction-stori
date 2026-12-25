// The private picture of a chapter the reader has just finished (plan/reader-experience/experience.md §5; G2.2). It is drawn once,
// after the reader's confirmed choice on a released, completed chapter, on the site's key alone and under the memory kind's own
// cap and reservation. Live drawing is off unless MEMORY_ART_LIVE is 1: then nothing is queued, admitted or paid. An outcome the
// provider may have billed and not reported is held, never drawn again. Server code only.
import type { Paragraph } from "@/lib/story";
import { selectedIllustrationChapterNumbers } from "@/lib/experience-art";
import { validateReadingExperience } from "@/lib/reading-experience";
import type { Db } from "@/src/db";
import { mayGoOn, storyWorldGate } from "@/src/publishing/gates";
import { plateWorld } from "@/src/plates/context";
import { atLimit, drawOnSite, type Wanted } from "@/src/plates/draw";
import { removePlate } from "@/src/plates/files";
import { KIND_CAP_USD } from "@/src/plates/kinds";
import { styleAt, styleRef } from "@/src/plates/style";
import { readEditionExperience } from "@/src/story/experience";
import { StoryClosed, type StoryState } from "@/src/story/state";
import { loadStory } from "@/src/story/store";
import { readiness } from "@/src/world/ready";
import type { Rating } from "@/src/world/operations";
import { selectMemoryArt } from "./memory";
import { admitMemoryArt, claimMemoryArt, failMemoryArt, finishMemoryArt, holdMemoryArt, MEMORY_ART_STALE_AFTER_MS } from "./memory-store";

/** Live drawing is off unless the server sets MEMORY_ART_LIVE to 1. */
export const memoryArtLive = () => process.env.MEMORY_ART_LIVE === "1";

/** The branch a chapter is written in: the choice made after the chapter before it (play.ts makeChoice). */
const branchOf = (state: StoryState, chapter: number) => state.chosen.find((c) => c.after === chapter - 1)?.action ?? "";

async function closedWorld(db: Db, storyId: string): Promise<boolean> {
  const world = await storyWorldGate(db, storyId);
  return world !== null && !(await mayGoOn(world));
}

/**
 * Draws the picture of the chapter the reader has just finished, if it is eligible, once. Called only after the reader's
 * accepted choice after that chapter (actions.ts). Every gate is checked here: the switch, the story and its world, the
 * committed route, the released and complete chapter, the pinned experience, the style and the site's limits. The one row
 * admitted for the picture is claimed by one run only, so concurrent and repeated runs draw it once.
 */
export async function drawMemoryArt(db: Db, storyId: string, chapter: number, options: { apiKey?: string; dir?: string; fetch?: typeof fetch } = {}): Promise<void> {
  const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
  if (!memoryArtLive() || !apiKey) return;
  const story = await db.selectFrom("story").select(["world_id", "world_seq", "reader_id"]).where("id", "=", storyId).executeTakeFirst();
  if (!story || (await closedWorld(db, storyId))) return;
  const state = await loadStory(db, storyId).catch((e: unknown) => {
    if (e instanceof StoryClosed) return null;
    throw e;
  });
  if (!state?.plan || !state.chosen.some((c) => c.after === chapter)) return;
  const { rating } = await readiness(db, story.world_id);
  if (!rating) return;
  const seq = story.world_seq === null ? null : Number(story.world_seq);
  const style = await styleAt(db, story.world_id, seq);
  const experience = await db.transaction().execute((trx) => readEditionExperience(trx, storyId));
  const row = await db
    .selectFrom("story_chapter")
    .select(["complete", "error", "gate", "paragraphs"])
    .where("story_id", "=", storyId)
    .where("number", "=", chapter)
    .where("branch", "=", branchOf(state, chapter))
    .executeTakeFirst();
  const plannedChapters = state.plan.acts.length;
  const eligibleChapters = selectedIllustrationChapterNumbers(plannedChapters, style.kinds, memoryArtLive());
  if (!eligibleChapters.includes(chapter)) return;
  const valid = validateReadingExperience(experience, { plannedChapters });
  const selection = selectMemoryArt({
    experience,
    plannedChapters,
    chapter: {
      number: chapter,
      complete: row?.complete ?? false,
      error: row?.error ?? null,
      gate: (row?.gate ?? null) as "held" | "released" | null,
      paragraphs: (row?.paragraphs ?? []) as Pick<Paragraph, "place" | "plate">[],
    },
    preChapterPrefix: { committed: true, actions: state.chosen.filter((c) => c.after < chapter).map((c) => c.action) },
    edition: { id: storyId, snapshot: seq ?? 0 },
    style: { id: style.id, version: style.version, allowed: eligibleChapters.includes(chapter) },
    currentRating: rating,
    briefRating: rating,
    interiorArtEnabled: valid.success && valid.value.interior !== "off",
    world: await plateWorld(db, story.world_id, seq),
  });
  if (!selection.eligible) return;
  if (await atLimit(db, { keyOwner: null, readerId: story.reader_id }, "memory", style)) return;

  const admitted = await admitMemoryArt(db, selection.identity, selection.brief.rating);
  if (admitted.state !== "queued") return;
  const claim = await claimMemoryArt(db, MEMORY_ART_STALE_AFTER_MS, admitted.request_key);
  if (!claim) return;

  const want: Wanted = {
    worldId: story.world_id,
    placeKey: claim.row.piece_key,
    kind: "memory",
    placeName: "The chapter",
    rating: claim.row.rating as Rating,
    style: styleRef(style),
    prompt: selection.brief.instruction,
    record: { alt: selection.alt },
  };
  const outcome = await drawOnSite(db, want, { apiKey, readerId: story.reader_id, capUsd: KIND_CAP_USD.memory, dir: options.dir, fetch: options.fetch });
  if (outcome.kind === "drawn") {
    if (!(await finishMemoryArt(db, admitted.request_key, claim.token, MEMORY_ART_STALE_AFTER_MS))) await removePlate(story.world_id, want.placeKey, options.dir, want.style, "memory");
    return;
  }
  if (outcome.kind === "failed" && !outcome.refused) await holdMemoryArt(db, admitted.request_key, claim.token, MEMORY_ART_STALE_AFTER_MS);
  else await failMemoryArt(db, admitted.request_key, claim.token, MEMORY_ART_STALE_AFTER_MS);
}
