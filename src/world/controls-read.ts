// Reads what an author set for a world and decided of its titles from the log, without replaying the world. Server code only.
import type { Db } from "@/src/db";
import { tidyControls } from "./controls";
import { TitleDesk, WorldControls } from "./operations";
import { pinFor } from "./snapshot";

type Logged = { world_id: string; seq: string; payload: unknown };

/** The operations of one kind in these worlds' logs, oldest first, grouped by world: one query for all of them. */
async function logsOf(db: Db, worldIds: string[], kind: string): Promise<Map<string, Logged[]>> {
  const logs = new Map<string, Logged[]>();
  if (!worldIds.length) return logs;
  const rows = await db.selectFrom("operation").select(["world_id", "seq", "payload"]).where("world_id", "in", worldIds).where("kind", "=", kind).orderBy("seq").execute();
  for (const row of rows) {
    const log = logs.get(row.world_id) ?? [];
    log.push(row);
    logs.set(row.world_id, log);
  }
  return logs;
}

/** The controls in force at a seq of a world's log: the latest `world.controls.set` at or before it (the latest of all, for null), or none. */
function controlsIn(log: Logged[], seq: number | string | null): WorldControls {
  const latest = log.filter((op) => seq === null || Number(op.seq) <= Number(seq)).at(-1);
  const parsed = WorldControls.safeParse((latest?.payload as { controls?: unknown } | undefined)?.controls ?? {});
  // The log keeps what the form said; what is empty in it says nothing.
  return parsed.success ? tidyControls(parsed.data) : {};
}

/** The controls in force at a seq of the world's log: the latest `world.controls.set` at or before it, or none. */
export async function controlsAt(db: Db, worldId: string, seq: number | string | null): Promise<WorldControls> {
  return (await controlsAtMany(db, new Map([[worldId, seq]]))).get(worldId)!;
}

/** controlsAt for many worlds, each at its own seq (null: the whole log), from one query. */
export async function controlsAtMany(db: Db, seqs: Map<string, number | string | null>): Promise<Map<string, WorldControls>> {
  const logs = await logsOf(db, [...seqs.keys()], "world.controls.set");
  return new Map([...seqs].map(([id, seq]) => [id, controlsIn(logs.get(id) ?? [], seq)] as const));
}

/** The controls new stories read: those in the version they pin (the latest published, else the world as it stands). */
export async function controlsFor(db: Db, worldId: string): Promise<WorldControls> {
  return controlsAt(db, worldId, await pinFor(db, worldId));
}

/** What the author decided of each title, replayed in seq order over all of the log: a later empty entry deletes an earlier one. */
function deskIn(log: Logged[]): Record<string, TitleDesk> {
  const desk: Record<string, TitleDesk> = {};
  for (const row of log) {
    const { planId, desk: entry } = row.payload as { planId: string; desk: unknown };
    const parsed = TitleDesk.nullable().safeParse(entry);
    if (parsed.success && parsed.data && (parsed.data.status || parsed.data.copy || parsed.data.tags)) desk[planId] = parsed.data;
    else delete desk[planId];
  }
  return desk;
}

/** What the author decided of each title, by the title's plan id, as the log stands now: a decision on the desk takes effect at once, not at the next publish. */
export async function deskOf(db: Db, worldId: string): Promise<Record<string, TitleDesk>> {
  return (await desksOf(db, [worldId])).get(worldId)!;
}

/** deskOf for many worlds, from one query. */
export async function desksOf(db: Db, worldIds: string[]): Promise<Map<string, Record<string, TitleDesk>>> {
  const logs = await logsOf(db, worldIds, "title.desk.set");
  return new Map(worldIds.map((id) => [id, deskIn(logs.get(id) ?? [])] as const));
}
