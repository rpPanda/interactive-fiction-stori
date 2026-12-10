// Who may open or change the kit of a built world. The access module decides who may edit a world; this adds the one rule
// the kit editor has: the house's own worlds (holmes and austen, as the catalogue names them) are the superadmin's alone,
// by whatever path they are reached. The rule is applied to the world a request resolves to, so naming the same row by
// its id gets the answer naming it by its slug does. Server code only.
import type { Selectable } from "kysely";
import { authorizeWorld, type Verdict } from "@/src/auth/access";
import type { Db } from "@/src/db";
import { currentReader } from "@/src/identity/reader";
import type { World } from "@/src/db/types";
import { viewerDb } from "@/src/viewer/queries";
import type { OperationBody } from "@/src/world/operations";
import { catalogueWorldOf } from "./world";

/** What a stranger's row, or no row, gets from the access module: the same words, so the house's rows are no more findable. */
const NOT_FOUND = "We can't find this world.";

/**
 * `authorizeWorld` for the kit editor: whoever may edit the world (and, to spend, pay), except that the house's own worlds
 * answer only the superadmin. The house's rule comes before the key's, so its refusal is the same whether or not the
 * reader has one.
 */
export async function authorizeKitWorld(worldId: string, need: "edit" | "spend", db: Db = viewerDb()): Promise<Verdict<Selectable<World>>> {
  const found = await authorizeWorld(worldId, "edit", db);
  if (!found.ok) return found;
  if (!found.reader?.isSuperadmin && (await catalogueWorldOf(db, found.row.id))) return { ok: false, reason: "not_found", message: NOT_FOUND };
  return need === "spend" ? authorizeWorld(worldId, "spend", db) : found;
}

/**
 * Whether the signed-in reader may see the builder's proposed and hidden material (recurring scenes, story seeds, judged
 * standings) of a world: the superadmin, or the author who owns it, except that the house's own worlds answer only the
 * superadmin, as the kit editor does. Seeing is not editing, so the editing switch does not matter. Anyone else (a signed-out
 * visitor on a read-only server, a reader, another author) is shown what the author approved and nothing else.
 */
export async function mayReviewMaterial(worldId: string, db: Db = viewerDb()): Promise<boolean> {
  const reader = await currentReader();
  if (reader?.kind !== "user") return false;
  if (reader.isSuperadmin) return true;
  if (!reader.isAuthor) return false;
  const row = await db.selectFrom("world").select("owner_id").where("id", "=", worldId).executeTakeFirst();
  return row?.owner_id === reader.id && !(await catalogueWorldOf(db, worldId));
}

/**
 * Whether an operation changes a world's look, kit or brief, by itself, in a batch, or by undoing one that did. Whatever
 * does is the superadmin's alone on the house's own worlds, wherever the edit comes in (authorizeKitWorld decides who).
 */
export function changesLookOrBrief(body: OperationBody): boolean {
  switch (body.kind) {
    case "look.set":
    case "kit.set":
    case "kit.lock":
    case "kit.brief.set":
      return true;
    case "undo":
      return body.changes.some((c) => c.part === "look" || c.part === "brief");
    case "batch":
      return body.bodies.some(changesLookOrBrief);
    default:
      return false;
  }
}
