// Which built world a kit editor route stands for, and whether this reader may open it. A catalogue world (holmes, austen)
// is the house's own and the superadmin's alone, as the look editor always was, whether the route names it by its slug or
// by the id of the row that backs it (authorizeKitWorld); any other world its own author may open as well. Server code only.
import { notFound } from "next/navigation";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import type { Kit } from "@/lib/kit";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { requireSuperadmin } from "@/src/auth/access";
import { authorizeKitWorld } from "@/src/looks/access";
import { builderWorldFor, catalogueWorldOf } from "@/src/looks/world";
import { viewerDb } from "@/src/viewer/queries";

export const isCatalogueWorld = (id: string): id is WorldId => Object.hasOwn(WORLDS, id);

export interface ResolvedWorld {
  worldId: string;
  name: string;
  /** The catalogue world this is the house's row for, if it is. */
  catalogue: WorldId | null;
  /** What a world with no kit in its log starts from. */
  baseline?: Kit;
}

/** The world, 404 for a reader who may not edit it; "unbuilt" for a catalogue world nobody has built here. */
export async function authorizeKitEditor(id: string): Promise<ResolvedWorld | "unbuilt"> {
  const db = viewerDb();
  if (isCatalogueWorld(id)) {
    await requireSuperadmin();
    const built = await builderWorldFor(db, id);
    return built ? { worldId: built.id, name: WORLDS[id].name, catalogue: id, baseline: PUBLISHED_KITS[id] } : "unbuilt";
  }
  const found = await authorizeKitWorld(id, "edit", db);
  if (!found.ok) notFound();
  const catalogue = await catalogueWorldOf(db, found.row.id);
  return { worldId: found.row.id, name: found.row.name, catalogue, baseline: catalogue ? PUBLISHED_KITS[catalogue] : undefined };
}
