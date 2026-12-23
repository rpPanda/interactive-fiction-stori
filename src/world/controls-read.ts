// Reads what an author set for a world and decided of its titles from the log, without replaying the world. Server code only.
import type { Db } from "@/src/db";
import { tidyControls } from "./controls";
import { TitleDesk, WorldControls } from "./operations";
import { pinFor } from "./snapshot";

/** The controls in force at a seq of the world's log: the latest `world.controls.set` at or before it, or none. */
export async function controlsAt(db: Db, worldId: string, seq: number | string | null): Promise<WorldControls> {
  let query = db.selectFrom("operation").select("payload").where("world_id", "=", worldId).where("kind", "=", "world.controls.set").orderBy("seq", "desc").limit(1);
  if (seq !== null) query = query.where("seq", "<=", String(seq));
  const row = await query.executeTakeFirst();
  const parsed = WorldControls.safeParse((row?.payload as { controls?: unknown } | undefined)?.controls ?? {});
  // The log keeps what the form said; what is empty in it says nothing.
  return parsed.success ? tidyControls(parsed.data) : {};
}

/** The controls new stories read: those in the version they pin (the latest published, else the world as it stands). */
export async function controlsFor(db: Db, worldId: string): Promise<WorldControls> {
  return controlsAt(db, worldId, await pinFor(db, worldId));
}

/** What the author decided of each title, by the title's plan id, as the log stands now: a decision on the desk takes effect at once, not at the next publish. */
export async function deskOf(db: Db, worldId: string): Promise<Record<string, TitleDesk>> {
  const rows = await db.selectFrom("operation").select("payload").where("world_id", "=", worldId).where("kind", "=", "title.desk.set").orderBy("seq").execute();
  const desk: Record<string, TitleDesk> = {};
  for (const row of rows) {
    const { planId, desk: entry } = row.payload as { planId: string; desk: unknown };
    const parsed = TitleDesk.nullable().safeParse(entry);
    if (parsed.success && parsed.data && (parsed.data.status || parsed.data.copy || parsed.data.tags)) desk[planId] = parsed.data;
    else delete desk[planId];
  }
  return desk;
}
