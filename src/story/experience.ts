import { sql, type Kysely, type Transaction } from "kysely";
import {
  validateReadingExperience,
  type ReadingExperienceIssue,
  type ReadingExperienceV1,
} from "@/lib/reading-experience";
import type { DB } from "@/src/db/types";

export type CandidateExperienceDraft = {
  experience: unknown | null;
  revision: number;
};

export type SaveCandidateExperienceResult =
  | { ok: true; revision: number }
  | { ok: false; reason: "stale" | "missing" | "published" }
  | { ok: false; reason: "invalid"; errors: ReadingExperienceIssue[] };

export type SnapshotExperienceResult =
  | { ok: true; inserted: boolean }
  | { ok: false; reason: "invalid"; errors: ReadingExperienceIssue[] };

function validated(input: unknown, plannedChapters: number) {
  const result = validateReadingExperience(input, { plannedChapters });
  return result.success ? { ok: true as const, value: result.value } : { ok: false as const, errors: result.errors };
}

/** Reads a candidate's local draft and optimistic revision; null means the candidate is gone. */
export async function readCandidateExperience(trx: Transaction<DB>, candidateId: string): Promise<CandidateExperienceDraft | null> {
  const row = await trx
    .selectFrom("author_story")
    .select(["experience", "experience_revision"])
    .where("id", "=", candidateId)
    .executeTakeFirst();
  return row ? { experience: row.experience, revision: row.experience_revision } : null;
}

/** Saves only an unpublished candidate draft, serializing against publication and other saves on its row. */
export async function saveCandidateExperience(
  trx: Transaction<DB>,
  candidateId: string,
  expectedRevision: number,
  input: unknown,
  plannedChapters: number,
): Promise<SaveCandidateExperienceResult> {
  const row = await trx
    .selectFrom("author_story")
    .select(["experience_revision", "published_at"])
    .where("id", "=", candidateId)
    .forUpdate()
    .executeTakeFirst();
  if (!row) return { ok: false, reason: "missing" };
  if (row.published_at !== null) return { ok: false, reason: "published" };
  if (row.experience_revision !== expectedRevision) return { ok: false, reason: "stale" };

  const result = validated(input, plannedChapters);
  if (!result.ok) return { ok: false, reason: "invalid", errors: result.errors };

  const revision = row.experience_revision + 1;
  await trx
    .updateTable("author_story")
    .set({ experience: JSON.stringify(result.value), experience_revision: revision })
    .where("id", "=", candidateId)
    .execute();
  return { ok: true, revision };
}

/** Freezes the validated effective experience against one exact published pool row; retries never replace it. */
export async function freezeTitleExperience(
  trx: Transaction<DB>,
  poolId: string,
  input: unknown,
  plannedChapters: number,
): Promise<SnapshotExperienceResult> {
  const result = validated(input, plannedChapters);
  if (!result.ok) return { ok: false, reason: "invalid", errors: result.errors };
  const inserted = await trx
    .insertInto("story_plan_pool_experience")
    .values({ pool_id: poolId, experience: JSON.stringify(result.value) })
    .onConflict((conflict) => conflict.column("pool_id").doNothing())
    .returning("pool_id")
    .executeTakeFirst();
  return { ok: true, inserted: inserted !== undefined };
}

/** Reads only the presentation frozen for this exact pool row. */
export async function readTitleExperience(db: Kysely<DB>, poolId: string): Promise<unknown | null> {
  const row = await db
    .selectFrom("story_plan_pool_experience")
    .select("experience")
    .where("pool_id", "=", poolId)
    .executeTakeFirst();
  return row?.experience ?? null;
}

/** Pins a validated experience to one story exactly once; a replay keeps the first snapshot. */
export async function pinEditionExperience(
  trx: Transaction<DB>,
  storyId: string,
  input: unknown,
  plannedChapters: number,
): Promise<SnapshotExperienceResult> {
  const result = validated(input, plannedChapters);
  if (!result.ok) return { ok: false, reason: "invalid", errors: result.errors };
  const inserted = await trx
    .insertInto("story_reading_experience")
    .values({ story_id: storyId, experience: JSON.stringify(result.value) })
    .onConflict((conflict) => conflict.column("story_id").doNothing())
    .returning("story_id")
    .executeTakeFirst();
  return { ok: true, inserted: inserted !== undefined };
}

/** Reads only the presentation pinned to this exact begun edition. */
export async function readEditionExperience(trx: Transaction<DB>, storyId: string): Promise<unknown | null> {
  const row = await trx
    .selectFrom("story_reading_experience")
    .select("experience")
    .where("story_id", "=", storyId)
    .executeTakeFirst();
  return row?.experience ?? null;
}

/**
 * The presentation pinned to a begun edition, checked against the chapters its plan has: null where none is pinned, "damaged" where
 * what is stored no longer validates.
 */
export async function pinnedExperience(db: Kysely<DB>, storyId: string): Promise<ReadingExperienceV1 | "damaged" | null> {
  const row = await db
    .selectFrom("story_reading_experience")
    .select("experience")
    .where("story_id", "=", storyId)
    .executeTakeFirst();
  if (!row) return null;
  // The chapters come from the start operation, so an art check does not replay the whole story.
  const start = await db
    .selectFrom("story_operation")
    .select(sql<number | null>`jsonb_array_length(payload->'plan'->'acts')`.as("chapters"))
    .where("story_id", "=", storyId)
    .orderBy("seq")
    .limit(1)
    .executeTakeFirst();
  const checked = validateReadingExperience(row.experience, { plannedChapters: start?.chapters ?? undefined });
  return checked.success ? checked.value : "damaged";
}

/**
 * Whether a begun edition's pinned experience turns interior art off: no decorative plates, headpieces, interlude pictures or
 * frontispiece, and nothing drawn for them. An edition with no pinned experience keeps what its world gives it; one whose pinned
 * experience no longer validates is off.
 */
export async function interiorOff(db: Kysely<DB>, storyId: string): Promise<boolean> {
  const pinned = await pinnedExperience(db, storyId);
  return pinned === "damaged" || pinned?.interior === "off";
}
