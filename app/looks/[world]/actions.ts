"use server";
// Drafting looks with a model. A public POST endpoint that spends money, so it runs only where
// world editing is switched on, and checks its input.

import { refresh } from "next/cache";
import { z } from "zod";
import { draftLooks } from "@/src/looks/draft";
import { STEER_MAX } from "@/src/looks/prompt";
import { isWorldId, writeLookDrafts } from "@/src/looks/store";
import { viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";

export type DraftState = { ok: true; message: string } | { ok: false; error: string } | null;

const Steer = z.string().trim().max(STEER_MAX, `Keep the direction under ${STEER_MAX} characters.`);

export async function draftLooksAction(_prev: DraftState, form: FormData): Promise<DraftState> {
  if (!editingEnabled()) return { ok: false, error: "Drafting is switched off on this server." };
  const world = String(form.get("world") ?? "");
  if (!isWorldId(world)) return { ok: false, error: "Unknown world." };
  const steer = Steer.safeParse(String(form.get("steer") ?? ""));
  if (!steer.success) return { ok: false, error: steer.error.issues[0].message };
  try {
    const { drafts } = await draftLooks(viewerDb(), { world, steer: steer.data });
    await writeLookDrafts(world, drafts);
    refresh();
    const dropped = drafts.dropped.length ? ` ${drafts.dropped.length} failed the reading checks and ${drafts.dropped.length === 1 ? "was" : "were"} dropped.` : "";
    return { ok: true, message: `${drafts.candidates.length} looks drafted.${dropped}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
