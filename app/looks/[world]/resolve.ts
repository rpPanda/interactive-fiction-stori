// Which built world a kit editor route stands for, and whether this reader may open it. A catalogue world (holmes, austen)
// is the house's own and the superadmin's alone, as the look editor always was; any other id is a built world, which its
// own author may open as well. Server code only.
import { WORLDS, type WorldId } from "@/lib/catalogue";
import type { Kit } from "@/lib/kit";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { requireSuperadmin, requireWorld } from "@/src/auth/access";
import { builderWorldFor } from "@/src/looks/world";
import { viewerDb } from "@/src/viewer/queries";

/** The sample story the preview reads, for a world with no sample of its own. */
export const DEFAULT_SAMPLE = "lamplighters-ledger";
const SAMPLE_TITLE: Record<WorldId, string> = { holmes: "lamplighters-ledger", austen: "winter-engagement" };

export const isCatalogueWorld = (id: string): id is WorldId => Object.hasOwn(WORLDS, id);

export interface ResolvedWorld {
  worldId: string;
  name: string;
  /** What a world with no kit in its log starts from. */
  baseline?: Kit;
  /** The slug of the sample story the preview reads. */
  sample: string;
}

/** The world, 404 for a reader who may not edit it; "unbuilt" for a catalogue world nobody has built here. */
export async function authorizeKitEditor(id: string): Promise<ResolvedWorld | "unbuilt"> {
  if (isCatalogueWorld(id)) {
    await requireSuperadmin();
    const built = await builderWorldFor(viewerDb(), id);
    return built ? { worldId: built.id, name: WORLDS[id].name, baseline: PUBLISHED_KITS[id], sample: SAMPLE_TITLE[id] } : "unbuilt";
  }
  const row = await requireWorld(id, "edit");
  return { worldId: row.id, name: row.name, sample: DEFAULT_SAMPLE };
}
