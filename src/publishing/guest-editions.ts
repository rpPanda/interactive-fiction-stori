// The server-only state behind an owner's signed-out edition permission.
import type { Db } from "@/src/db";
import { PUBLIC_ID, guestEditionAllowed, guestEditionEligible, visibilityOf, type GuestEditionGate } from "./visibility";
import { readiness } from "@/src/world/ready";
import { loadStory } from "@/src/story/store";
import { StoryClosed } from "@/src/story/state";

export type GuestEditionLookup = { publicId: string } | { storyId: string };

export async function guestEditionStatus(db: Db, by: GuestEditionLookup) {
  if ("publicId" in by && !PUBLIC_ID.test(by.publicId)) return null;

  const row = await db
    .selectFrom("story")
    .innerJoin("world", "world.id", "story.world_id")
    .select([
      "story.id",
      "story.world_id",
      "story.reader_id",
      "story.visibility",
      "story.public_id",
      "story.published_at",
      "story.removed_at",
      "story.removed_by",
      "story.guest_edition_consent_generation",
      "world.name",
      "world.owner_id",
      "world.visibility as world_visibility",
      "world.share_key",
      "world.removed_at as world_removed_at",
      "world.archived_at as world_archived_at",
      "world.guest_edition_generation as world_generation",
    ])
    .$if("publicId" in by, (q) => q.where("story.public_id", "=", (by as { publicId: string }).publicId))
    .$if("storyId" in by, (q) => q.where("story.id", "=", (by as { storyId: string }).storyId))
    .executeTakeFirst();

  if (!row) return null;
  const [state, sources, readinessState] = await Promise.all([
    finished(db, row.id),
    db
      .selectFrom("world_source")
      .innerJoin("work", "work.id", "world_source.work_id")
      .select(["work.rights_confirmed_by", "work.rights_confirmed_at"])
      .where("world_source.world_id", "=", row.world_id)
      .execute(),
    readiness(db, row.world_id),
  ]);

  const gate: GuestEditionGate = {
    storyVisibility: visibilityOf(row.visibility),
    storyRemoved: row.removed_at !== null,
    publicAddress: row.public_id !== null && PUBLIC_ID.test(row.public_id),
    published: row.published_at !== null,
    consentGeneration: row.guest_edition_consent_generation,
    worldVisibility: visibilityOf(row.world_visibility),
    worldRemoved: row.world_removed_at !== null,
    worldArchived: row.world_archived_at !== null,
    worldGeneration: row.world_generation,
    rating: readinessState.rating,
    ready: readinessState.readyAt !== null,
    sourceCount: sources.length,
    unconfirmedSourceCount: sources.filter((source) => source.rights_confirmed_by === null || source.rights_confirmed_at === null).length,
    finished: state,
  };

  // Status spans several reads. Reject a mixed view if an eligibility update committed while they ran.
  const current = await db
    .selectFrom("story")
    .innerJoin("world", "world.id", "story.world_id")
    .select([
      "story.visibility",
      "story.public_id",
      "story.published_at",
      "story.removed_at",
      "story.guest_edition_consent_generation",
      "world.visibility as world_visibility",
      "world.removed_at as world_removed_at",
      "world.archived_at as world_archived_at",
      "world.guest_edition_generation as world_generation",
    ])
    .where("story.id", "=", row.id)
    .executeTakeFirst();
  if (
    !current ||
    current.visibility !== row.visibility ||
    current.public_id !== row.public_id ||
    current.published_at?.getTime() !== row.published_at?.getTime() ||
    current.removed_at?.getTime() !== row.removed_at?.getTime() ||
    current.guest_edition_consent_generation !== row.guest_edition_consent_generation ||
    current.world_visibility !== row.world_visibility ||
    current.world_removed_at?.getTime() !== row.world_removed_at?.getTime() ||
    current.world_archived_at?.getTime() !== row.world_archived_at?.getTime() ||
    current.world_generation !== row.world_generation
  ) return null;

  return {
    story: {
      id: row.id,
      world_id: row.world_id,
      reader_id: row.reader_id,
      visibility: visibilityOf(row.visibility),
      public_id: row.public_id,
      published_at: row.published_at,
      removed_at: row.removed_at,
      removed_by: row.removed_by,
      world: {
        id: row.world_id,
        name: row.name,
        owner_id: row.owner_id,
        visibility: visibilityOf(row.world_visibility),
        share_key: row.share_key,
        removed_at: row.world_removed_at,
      },
    },
    gate,
    eligible: guestEditionEligible(gate),
    allowed: guestEditionAllowed(gate),
    hasConsent: gate.consentGeneration !== null,
    rating: readinessState.rating,
  };
}

/** Pure completion check: unlike the reader's live view, it never reconciles or starts background writing. */
async function finished(db: Db, storyId: string): Promise<boolean> {
  const state = await loadStory(db, storyId).catch((error: unknown) => {
    if (error instanceof StoryClosed) return null;
    throw error;
  });
  if (!state?.ending) return false;

  const branches = ["", ...state.chosen.map((choice) => choice.action)];
  const chapters = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "complete", "error"])
    .where("story_id", "=", storyId)
    .where("number", "<=", state.chapter)
    .execute();
  return Array.from({ length: state.chapter }, (_, index) => {
    const chapter = chapters.find((row) => row.number === index + 1 && row.branch === branches[index]);
    return Boolean(chapter?.complete && !chapter.error);
  }).every(Boolean);
}
