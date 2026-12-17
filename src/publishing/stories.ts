// Publishing a reader's story (docs/journeys/publishing.md): who may open it, reports, and take-downs, on the columns the 0017
// migration added. These functions only do the work; the checks of who may ask for it are src/auth/access.ts, and the actions
// (app/e/actions.ts) call both. Server only.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import type { GatedStory } from "@/src/auth/access";
import { NOT_READY_FOR_STORY, TAKEN_DOWN } from "./messages";
import { newShareKey, REPORTS_PER_DAY, visibilityOf, worldOpenToOthers, type ReportReason, type Visibility } from "./visibility";
import { guestEditionStatus } from "./guest-editions";

export type Done<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const WORLD_PRIVATE = "Its world is private, so this stays yours.";
export const FIRST_CHAPTER_FIRST = "Finish the first chapter before you share it.";
export const TOO_MANY_REPORTS = "You have sent a lot of reports today. Please try again tomorrow.";
export const GUEST_EDITION_NOT_ELIGIBLE = "Only a finished public edition in a public, ready-for-everyone world with confirmed rights can be offered to signed-out readers.";

/**
 * Who may open a story: only its owner (private), anyone with the link (unlisted), or everyone (public, listed on its world's page).
 * Opening needs its world open to others and a first chapter written; the address is made the first time and kept after. A story an
 * admin or the world's author took down stays closed, and nothing is deleted.
 */
export async function setStoryVisibility(db: Db, story: GatedStory, visibility: Visibility): Promise<Done<{ publicId: string | null }>> {
  return db.transaction().execute(async (trx) => {
    const world = await trx
      .selectFrom("world")
      .select(["owner_id", "visibility", "share_key", "removed_at"])
      .where("id", "=", story.world_id)
      .forUpdate()
      .executeTakeFirst();
    if (!world) return { ok: false, error: TAKEN_DOWN };

    const current = await trx
      .selectFrom("story")
      .select(["public_id", "removed_at"])
      .where("id", "=", story.id)
      .forUpdate()
      .executeTakeFirst();
    if (!current || current.removed_at) return { ok: false, error: TAKEN_DOWN };

    const worldGate = { ...world, visibility: visibilityOf(world.visibility) };
    if (visibility !== "private") {
      if (!worldOpenToOthers(worldGate)) return { ok: false, error: world.removed_at ? NOT_READY_FOR_STORY : WORLD_PRIVATE };
      const first = await trx
        .selectFrom("story_chapter")
        .select("number")
        .where("story_id", "=", story.id)
        .where("number", "=", 1)
        .where("branch", "=", "")
        .where("complete", "=", true)
        .executeTakeFirst();
      if (!first) return { ok: false, error: FIRST_CHAPTER_FIRST };
    }
    const publicId = current.public_id ?? (visibility === "private" ? null : newShareKey());
    const row = await trx
      .updateTable("story")
      .set({ visibility, ...(publicId ? { public_id: publicId } : {}), ...(visibility === "public" ? { published_at: new Date() } : {}) })
      .where("id", "=", story.id)
      .where("removed_at", "is", null)
      .returning("public_id")
      .executeTakeFirst();
    return row ? { ok: true, publicId: row.public_id } : { ok: false, error: TAKEN_DOWN };
  });
}

/** Changes the separate signed-out permission under the same world lock as its eligibility checks. */
export async function setGuestEditionAccess(db: Db, storyId: string, ownerId: string, allow: boolean): Promise<Done> {
  return db.transaction().execute(async (trx) => {
    const initial = await trx
      .selectFrom("story")
      .select("world_id")
      .where("id", "=", storyId)
      .where("reader_id", "=", ownerId)
      .executeTakeFirst();
    if (!initial) return { ok: false, error: "We can't find this edition." };

    const world = await trx
      .selectFrom("world")
      .select("guest_edition_generation")
      .where("id", "=", initial.world_id)
      .forUpdate()
      .executeTakeFirst();
    if (!world) return { ok: false, error: "We can't find this edition." };

    const current = await trx
      .selectFrom("story")
      .select(["reader_id", "removed_at"])
      .where("id", "=", storyId)
      .forUpdate()
      .executeTakeFirst();
    if (!current || current.reader_id !== ownerId) return { ok: false, error: "We can't find this edition." };

    if (!allow) {
      await trx.updateTable("story").set({ guest_edition_consent_generation: null }).where("id", "=", storyId).where("reader_id", "=", ownerId).execute();
      return { ok: true };
    }

    const status = await guestEditionStatus(trx, { storyId });
    if (!status?.eligible || current.removed_at) return { ok: false, error: GUEST_EDITION_NOT_ELIGIBLE };
    const saved = await trx
      .updateTable("story")
      .set({ guest_edition_consent_generation: world.guest_edition_generation })
      .where("id", "=", storyId)
      .where("reader_id", "=", ownerId)
      .where("removed_at", "is", null)
      .returning("id")
      .executeTakeFirst();
    return saved ? { ok: true } : { ok: false, error: GUEST_EDITION_NOT_ELIGIBLE };
  });
}

/** One report of a story, by a signed-in reader who does not own it: one open report per reader and story (a second changes nothing), and a limit a day. */
export async function reportStory(db: Db, reporterId: string, story: GatedStory, reason: ReportReason, note: string | null): Promise<Done> {
  const open = await db.selectFrom("report").select("id").where("reporter_id", "=", reporterId).where("story_id", "=", story.id).where("resolved_at", "is", null).executeTakeFirst();
  if (open) return { ok: true };
  const today = await db
    .selectFrom("report")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("reporter_id", "=", reporterId)
    .where("created_at", ">", new Date(Date.now() - 24 * 60 * 60 * 1000))
    .executeTakeFirstOrThrow();
  if (Number(today.n) >= REPORTS_PER_DAY) return { ok: false, error: TOO_MANY_REPORTS };
  await db.insertInto("report").values({ id: randomUUID(), story_id: story.id, reason, note: note?.trim() || null, reporter_id: reporterId }).onConflict((oc) => oc.doNothing()).execute();
  return { ok: true };
}

/** Closes a story to everyone but its owner, and settles the open reports on it as taken down. */
export async function takeDownStory(db: Db, story: Pick<GatedStory, "id">, byId: string): Promise<Done> {
  return db.transaction().execute(async (trx) => {
    await trx.updateTable("story").set({ removed_at: new Date(), removed_by: byId }).where("id", "=", story.id).where("removed_at", "is", null).execute();
    await trx.updateTable("report").set({ resolved_at: new Date(), resolved_by: byId, resolution: "taken_down" }).where("story_id", "=", story.id).where("resolved_at", "is", null).execute();
    return { ok: true as const };
  });
}

/** Brings a taken-down story back, as it was. Only an admin may (the action checks). */
export async function restoreStory(db: Db, storyId: string): Promise<Done> {
  await db.updateTable("story").set({ removed_at: null, removed_by: null }).where("id", "=", storyId).execute();
  return { ok: true };
}
