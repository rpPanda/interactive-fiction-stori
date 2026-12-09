"use server";
// Drafting looks with a model. A public POST endpoint that spends money, so it runs only where
// world editing is switched on, and checks its input.

import { refresh } from "next/cache";
import { z } from "zod";
import { authorizeSuperadmin } from "@/src/auth/access";
import { draftLooks } from "@/src/looks/draft";
import { STEER_MAX } from "@/src/looks/prompt";
import { isWorldId, writeLookDrafts } from "@/src/looks/store";
import { viewerDb } from "@/src/viewer/queries";
import { editingEnabled } from "@/src/world/edits";

export type DraftState = { ok: true; message: string } | { ok: false; error: string } | null;

const Input = z.object({
  world: z.string(),
  steer: z.string().trim().max(STEER_MAX, `Keep the direction under ${STEER_MAX} characters.`).default(""),
});

export async function draftLooksAction(_prev: DraftState, form: FormData): Promise<DraftState> {
  const allowed = await authorizeSuperadmin();
  if (!allowed.ok) return { ok: false, error: allowed.message };
  if (!editingEnabled()) return { ok: false, error: "Drafting is switched off on this server." };
  const input = Input.safeParse({ world: form.get("world") ?? undefined, steer: form.get("steer") ?? undefined });
  if (!input.success) return { ok: false, error: input.error.issues[0].message };
  const { world, steer } = input.data;
  if (!isWorldId(world)) return { ok: false, error: "Unknown world." };
  try {
    const { drafts } = await draftLooks(viewerDb(), { world, steer });
    await writeLookDrafts(world, drafts);
    refresh();
    const dropped = drafts.dropped.length ? ` ${drafts.dropped.length} failed the reading checks and ${drafts.dropped.length === 1 ? "was" : "were"} dropped.` : "";
    return { ok: true, message: `${drafts.candidates.length} looks drafted.${dropped}` };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
