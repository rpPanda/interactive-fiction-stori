// The superadmin's moderation of reports (docs/journeys/publishing.md): the open ones, taking a reported world down, bringing it
// back, and dismissing a report. Nothing is deleted; each change is written with its moderation_action row, in one transaction
// with the report it settles. A report is filed against a story (reportStory) or a world; a story report names its world through
// the story. These functions only do the work: the callers (app/admin/reports/actions.ts) check the superadmin first. Server only.
import type { Db } from "@/src/db";
import type { Done } from "./stories";

export const WORLD_ALREADY_DOWN = "This world is already taken down.";
export const WORLD_NOT_DOWN = "This world is not taken down.";
export const REPORT_SETTLED = "That report is already settled.";
export const REPORT_NO_WORLD = "We can't find the world this report is about.";

/**
 * Closes a world to everyone but its owner and the superadmin, in the caller's transaction. Settles the world's open reports, and
 * the triggering report, as taken down; other open reports on its stories stay open for the superadmin to read. Stories are left as they are.
 */
async function takeDownWorldIn(trx: Db, worldId: string, byId: string, report: { id: string; story_id: string | null }): Promise<Done> {
  const world = await trx.selectFrom("world").select("removed_at").where("id", "=", worldId).forUpdate().executeTakeFirst();
  if (!world) return { ok: false, error: REPORT_NO_WORLD };
  if (world.removed_at) return { ok: false, error: WORLD_ALREADY_DOWN };
  await trx.updateTable("world").set({ removed_at: new Date(), removed_by: byId }).where("id", "=", worldId).execute();
  await trx
    .updateTable("report")
    .set({ resolved_at: new Date(), resolved_by: byId, resolution: "taken_down" })
    .where("resolved_at", "is", null)
    .where((eb) => eb.or([eb("world_id", "=", worldId), eb("id", "=", report.id)]))
    .execute();
  await trx
    .insertInto("moderation_action")
    .values({ action: "takedown", scope: "world", actor_id: byId, world_id: worldId, story_id: report.story_id, report_id: report.id })
    .execute();
  return { ok: true };
}

/**
 * Takes down the whole world a report is about: its own world, or the world of the story it names. Every story in the world is closed
 * to readers (its own visibility is not changed), so the caller must have asked for that scope. Report and world change together or not at all.
 */
export async function takeDownWorldFromReport(db: Db, reportId: string, byId: string): Promise<Done> {
  return db.transaction().execute(async (trx) => {
    const report = await trx.selectFrom("report").select(["id", "world_id", "story_id", "resolved_at"]).where("id", "=", reportId).forUpdate().executeTakeFirst();
    if (!report || report.resolved_at) return { ok: false as const, error: REPORT_SETTLED };
    const worldId = report.world_id ?? (report.story_id ? (await trx.selectFrom("story").select("world_id").where("id", "=", report.story_id).executeTakeFirst())?.world_id : undefined);
    if (!worldId) return { ok: false as const, error: REPORT_NO_WORLD };
    return takeDownWorldIn(trx, worldId, byId, report);
  });
}

/** Brings a taken-down world back, as it was: its visibility, link and stories are unchanged. */
export async function restoreWorld(db: Db, worldId: string, byId: string): Promise<Done> {
  return db.transaction().execute(async (trx) => {
    const [up] = await trx.updateTable("world").set({ removed_at: null, removed_by: null }).where("id", "=", worldId).where("removed_at", "is not", null).execute();
    if (Number(up.numUpdatedRows) === 0) return { ok: false as const, error: WORLD_NOT_DOWN };
    await trx.insertInto("moderation_action").values({ action: "restore", scope: "world", actor_id: byId, world_id: worldId }).execute();
    return { ok: true as const };
  });
}

/** Closes a report as dismissed, with no change to what it is about. */
export async function dismissReport(db: Db, reportId: string, byId: string): Promise<Done> {
  return db.transaction().execute(async (trx) => {
    const dismissed = await trx
      .updateTable("report")
      .set({ resolved_at: new Date(), resolved_by: byId, resolution: "dismissed" })
      .where("id", "=", reportId)
      .where("resolved_at", "is", null)
      .returning(["world_id", "story_id"])
      .executeTakeFirst();
    if (!dismissed) return { ok: false as const, error: REPORT_SETTLED };
    const worldId = dismissed.world_id ?? (dismissed.story_id ? (await trx.selectFrom("story").select("world_id").where("id", "=", dismissed.story_id).executeTakeFirst())?.world_id : null);
    await trx.insertInto("moderation_action").values({ action: "dismiss", scope: "report", actor_id: byId, world_id: worldId ?? null, report_id: reportId }).execute();
    return { ok: true as const };
  });
}

/** Open reports, oldest first, with the world each is about (its own, or its story's) and the story's edition address when it has one. */
export async function openReports(db: Db) {
  return db
    .selectFrom("report")
    .leftJoin("story", "story.id", "report.story_id")
    .leftJoin("world", "world.id", "report.world_id")
    .leftJoin("world as story_world", "story_world.id", "story.world_id")
    .select([
      "report.id",
      "report.reason",
      "report.note",
      "report.created_at",
      "report.world_id",
      "world.name as world_name",
      "world.removed_at as world_removed_at",
      "story.public_id",
      "story.removed_at as story_removed_at",
      "story_world.id as story_world_id",
      "story_world.name as story_world_name",
      "story_world.removed_at as story_world_removed_at",
    ])
    .where("report.resolved_at", "is", null)
    .orderBy("report.created_at")
    .execute();
}

/** Worlds taken down, most recent first, for the superadmin to bring back. */
export async function takenDownWorlds(db: Db) {
  return db.selectFrom("world").select(["id", "name", "removed_at"]).where("removed_at", "is not", null).orderBy("removed_at", "desc").execute();
}
