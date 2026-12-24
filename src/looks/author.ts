// What the kit editor opens with for one world: the kit its log records (or the plain paper a world with none starts from),
// the vibe brief, and the kits last drafted for it. Server code only.
import { checkKitForSave, kitFromLook, kitOf, type Kit } from "@/lib/kit";
import { houseKits } from "@/lib/published-looks";
import type { VibeBrief } from "@/lib/vibe";
import type { Db } from "@/src/db";
import { currentState } from "@/src/world/edits";
import { looksFor } from "@/src/viewer/look";
import { NEUTRAL_LOOK } from "./current";

/** A kit on offer to take whole or mix from. */
export interface DraftKit {
  name: string;
  /** "published" for the look a catalogue world already has, "house" for a house kit, else "draft". */
  from: "published" | "draft" | "house";
  kit: Kit;
  rationale: string;
  /** One line per group, from the drafter. */
  reasons: Record<string, string>;
}

export interface EditorData {
  /** The kit the editor starts from, and its source in the log; null when the log holds none and the editor starts from plain paper. */
  kit: Kit;
  source: string | null;
  seq: number;
  brief: VibeBrief | null;
  drafts: DraftKit[];
}

/** `baseline` is what a world with no look of its own in the log starts from (a catalogue world's published kit). */
export async function editorData(db: Db, worldId: string, baseline?: Kit): Promise<EditorData> {
  const [state, offered] = await Promise.all([currentState(db, worldId), looksFor(db, worldId)]);
  const logged = state.look.look;
  const kit = logged ? (kitOf(logged.look) ?? kitFromLook(NEUTRAL_LOOK)) : (baseline ?? kitFromLook(NEUTRAL_LOOK));
  const drafts: DraftKit[] = [
    ...offered.choices.flatMap((c): DraftKit[] => {
      const as = kitOf(c.look);
      return as && checkKitForSave(as).kit
        ? [{ name: c.look.name, from: c.source === "published" ? "published" : "draft", kit: as, rationale: c.rationale, reasons: c.reasons ?? {} }]
        : [];
    }),
    ...houseKits().map(({ kit: house, character }): DraftKit => ({ name: house.name, from: "house", kit: house, rationale: character, reasons: {} })),
  ];
  return { kit, source: logged?.source ?? null, seq: state.seq, brief: state.brief?.brief ?? null, drafts };
}

/** The kit the world's log records, or the baseline (else plain paper) when it holds none; for the preview, which needs nothing else. */
export async function savedKit(db: Db, worldId: string, baseline?: Kit): Promise<Kit> {
  const logged = (await currentState(db, worldId)).look.look;
  return logged ? (kitOf(logged.look) ?? kitFromLook(NEUTRAL_LOOK)) : (baseline ?? kitFromLook(NEUTRAL_LOOK));
}
