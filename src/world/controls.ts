// What an author set for a world (Engine H4) and decided of its titles (Engine H5): the rules the reducer and the engine
// share, with no database (controls-read.ts reads them from the log). Both are operations of the world's log
// (operations.ts: world.controls.set, title.desk.set), so they are versioned and logged like everything else.
import { CANONS, type Canon } from "@/src/story/terms";
import { FIRMNESS_CANONS, type TitleDesk, type WorldControls } from "./operations";

/** Controls with every empty or false setting left out: what the reducer keeps, so "nothing chosen" is one value. */
export function tidyControls(controls: WorldControls): WorldControls {
  const entries = Object.entries(controls).filter(([, v]) => {
    if (v === undefined || v === false) return false;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === "object" && v !== null) return Object.keys(v).length > 0;
    return true;
  });
  const tidy = Object.fromEntries(entries) as WorldControls;
  // A note of an act that says nothing (no words, no pace) is left out, and so are all of them when none is left.
  if (tidy.intentions?.acts) {
    const { acts, ...rest } = tidy.intentions;
    const said = acts.filter((n) => n.note || n.pace);
    tidy.intentions = said.length ? { ...rest, acts: said } : rest;
  }
  return tidy;
}

/** The closenesses to the book a story in the world may begin at: every one unless the author set a firmness. */
export const allowedCanons = (controls: Pick<WorldControls, "firmness">): readonly Canon[] => (controls.firmness ? FIRMNESS_CANONS[controls.firmness] : CANONS);

/** The closeness a story begins at when its reader chooses none: the author's, else the one the firmness leaves, else the engine's (undefined). */
export const defaultCanon = (controls: Pick<WorldControls, "canon" | "firmness">): Canon | undefined =>
  controls.canon ?? (controls.firmness === "after" ? "after" : undefined);

/** The pack ids the author allows from the ones that exist, in the order they exist; every one when they set none or none they set exists any more. */
export function allowedPacks(chosen: readonly string[] | undefined, available: readonly string[]): string[] {
  const kept = chosen?.length ? available.filter((id) => chosen.includes(id)) : [];
  return kept.length ? kept : [...available];
}

/** Whether a title may be on the shelf: not taken off the list, and where the world asks for approval, approved. */
export const onShelf = (controls: Pick<WorldControls, "approval">, entry: TitleDesk | undefined): boolean =>
  entry?.status !== "unlisted" && (!controls.approval || entry?.status === "approved");
