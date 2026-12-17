// The looks a builder can choose from for a world: the published look and the drafted candidates, both kept as files by
// the looks work (lib/published-looks.ts, lib/look-drafts/), and the one the world's log records. Server code only.
import { sql } from "kysely";
import SOURCES from "@/lib/look-drafts/sources.json";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { checkKitForSave, kitOf, type Kit } from "@/lib/kit";
import type { Look } from "@/lib/look";
import { PUBLISHED } from "@/lib/published-looks";
import { parseLookDrafts, readLookDrafts, type LookDrafts } from "@/src/looks/store";
import type { Db } from "@/src/db";
import type { WorldLook } from "@/src/world/operations";
import { snapshotToken } from "@/src/world/reducer";

/** A look on offer, and the source it is recorded with when chosen. */
export interface LookChoice {
  choice: string;
  source: string;
  /** A look from before kits, or a kit. */
  look: Look | Kit;
  rationale: string;
  /** For a kit, the drafter's one line per group. */
  reasons?: Record<string, string>;
}

const choiceOf = (c: LookDrafts["candidates"][number]): LookChoice => ({
  // A choice is named by the look's own fingerprint, so a redraft can never swap what a form chose.
  choice: snapshotToken(c.look),
  source: `draft: ${c.look.name}`,
  look: c.look,
  rationale: c.rationale,
  ...(c.reasons ? { reasons: c.reasons } : {}),
});

const saveableChoices = (choices: LookChoice[]) =>
  choices.filter((choice) => {
    const offered = kitOf(choice.look);
    return offered !== null && checkKitForSave(offered).problems.length === 0;
  });

/** The latest kits a drafting run kept for a world: the run's own report holds them, so an author's world needs no file. */
export async function latestRunDrafts(db: Db, worldId: string): Promise<LookDrafts | null> {
  const runs = await db
    .selectFrom("builder_run")
    .select("report")
    .where("world_id", "=", worldId)
    .where("stage", "=", "look.draft")
    .where(sql<boolean>`report -> 'drafts' is not null`)
    .orderBy("created_at", "desc")
    .limit(1)
    .execute();
  const stored = (runs[0]?.report as { drafts?: unknown } | null)?.drafts;
  return stored ? parseLookDrafts(stored) : null;
}

const newer = (a: LookDrafts | null, b: LookDrafts | null) => ([a, b].filter((d): d is LookDrafts => d !== null).sort((x, y) => (x.drafted < y.drafted ? 1 : -1))[0] ?? null);

/**
 * The looks on offer for a builder world: matched by the drafts' world, or else by the book the looks were drafted from.
 * A world built from an author's book has no published look; its candidates are the drafts its latest build job kept.
 */
export async function looksFor(db: Db, worldId: string): Promise<{ current: WorldLook | null; choices: LookChoice[] }> {
  const row = await db.selectFrom("world_derived").select("look").where("world_id", "=", worldId).executeTakeFirst();
  const current = (row?.look ?? null) as WorldLook | null;
  const run = await latestRunDrafts(db, worldId);
  const slugs = (await db.selectFrom("world_source").innerJoin("work", "work.id", "world_source.work_id").select("work.slug").where("world_source.world_id", "=", worldId).execute()).map((w) => w.slug);
  for (const world of Object.keys(WORLDS) as WorldId[]) {
    const filed = await readLookDrafts(world);
    const bySource = slugs.includes((SOURCES as Record<string, string>)[world] ?? "");
    if (filed?.builderWorldId !== worldId && !bySource) continue;
    const drafts = newer(run, filed);
    return {
      current,
      choices: saveableChoices([
        { choice: snapshotToken(PUBLISHED[world]), source: "published", look: PUBLISHED[world], rationale: "The look the owner chose for this world." },
        ...(drafts?.candidates ?? []).map(choiceOf),
      ]),
    };
  }
  const job = await db
    .selectFrom("build_job")
    .select(sql<unknown>`report -> 'looks'`.as("looks"))
    .where("world_id", "=", worldId)
    .where(sql<boolean>`report -> 'looks' is not null`)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  const drafts = newer(run, job?.looks ? parseLookDrafts(job.looks) : null);
  return { current, choices: saveableChoices((drafts?.candidates ?? []).map(choiceOf)) };
}
