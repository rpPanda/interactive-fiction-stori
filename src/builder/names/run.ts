// Mines a world's name lists from its characters and stores them as one operation. No model calls: nothing here costs anything.
import type { Db } from "@/src/db";
import { currentState } from "@/src/world/edits";
import type { NameLists } from "@/src/world/operations";
import { appendAndProject } from "@/src/world/projection";
import { mineNames } from "./mine";

export const STAGE = "names";

export interface NamesReport {
  characters: number;
  lists: NameLists;
  /** False for a dry run, and when the world already holds exactly these lists. */
  stored: boolean;
}

/** The most-named characters come first, so a long list keeps their names. */
export async function mineWorldNames(db: Db, options: { worldId: string; dryRun?: boolean }): Promise<NamesReport> {
  const { worldId } = options;
  const state = await currentState(db, worldId);
  const named = new Map((await db.selectFrom("entity").select(["id", "mention_count"]).where("world_id", "=", worldId).execute()).map((e) => [e.id, e.mention_count]));
  const characters = Object.values(state.entities)
    .filter((e) => e.kind === "character" && e.status === "active")
    .sort((a, b) => (named.get(b.id) ?? 0) - (named.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  const lists = mineNames(characters);
  if (options.dryRun) return { characters: characters.length, lists, stored: false };
  const result = await appendAndProject(db, worldId, [{ body: { kind: "world.names.set", ...lists }, layer: "extracted", actor: STAGE }]);
  // Mining again over the same characters changes nothing; the reducer says so and the log stays as it was.
  return { characters: characters.length, lists, stored: result.applied.length > 0 };
}
