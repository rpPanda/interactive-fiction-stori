"use server";
// The rating and the ready mark. Every action is a public POST endpoint: each checks the editing switch and validates its input.

import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { authorizeWorld, type Need } from "@/src/auth/access";
import { refillPool } from "@/src/story/service";
import { viewerDb } from "@/src/viewer/queries";
import { assertEditing, EditingOff } from "@/src/world/edits";
import { RATINGS } from "@/src/world/operations";
import { OperationRejected } from "@/src/world/reducer";
import { markReady, readiness, setRating, unmarkReady } from "@/src/world/ready";

export type ReadyResult = { ok: true } | { ok: false; error: string } | null;

const ACTOR = "builder:form";

/** Checks the form's world is the reader's to use in this way (marking ready is paid work), then does the work on it. */
async function authorizedRun(form: FormData, need: Exclude<Need, "view">, work: (worldId: string) => Promise<void>): Promise<ReadyResult> {
  try {
    assertEditing();
    const worldId = z.uuid().parse(form.get("worldId"));
    const allowed = await authorizeWorld(worldId, need);
    if (!allowed.ok) return { ok: false, error: allowed.message };
    await work(worldId);
  } catch (e) {
    if (e instanceof OperationRejected || e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "That is not one of the choices." };
    throw e;
  }
  refresh();
  return { ok: true };
}

export async function chooseRating(_: ReadyResult, form: FormData): Promise<ReadyResult> {
  return authorizedRun(form, "edit", async (worldId) => {
    await setRating(viewerDb(), worldId, z.enum(RATINGS).parse(form.get("rating")), ACTOR);
  });
}

/** Marks the world ready, then makes its first story plans after the response (paid work), only the first time. */
export async function markWorldReady(_: ReadyResult, form: FormData): Promise<ReadyResult> {
  return authorizedRun(form, "spend", async (worldId) => {
    const db = viewerDb();
    const already = (await readiness(db, worldId)).readyAt;
    await markReady(db, worldId, ACTOR);
    if (!already) after(() => refillPool(worldId));
  });
}

/** Takes the world off the shelf: no new story begins in it until it is marked ready again. */
export async function takeOffShelf(_: ReadyResult, form: FormData): Promise<ReadyResult> {
  return authorizedRun(form, "edit", async (worldId) => {
    await unmarkReady(viewerDb(), worldId, ACTOR);
  });
}
