"use server";
// The rating and the ready mark. Every action is a public POST endpoint: each checks the editing switch and validates its input.

import { refresh } from "next/cache";
import { sql } from "kysely";
import { z } from "zod";
import { authorizeWorld, type Need } from "@/src/auth/access";
import { currentReader } from "@/src/identity/reader";
import { MARK_READY_FIRST, TAKEN_DOWN } from "@/src/publishing/messages";
import { newShareKey } from "@/src/publishing/visibility";
import { retireStaleTitles } from "@/src/story/pool";
import { viewerDb } from "@/src/viewer/queries";
import { inWords } from "@/src/world/describe";
import { applyEdits, assertEditing, EditingOff } from "@/src/world/edits";
import { NAME_MAX, RATINGS, type OperationBody } from "@/src/world/operations";
import { OperationRejected, publishRefusal } from "@/src/world/reducer";
import { markReady, readiness, setRating, unmarkReady } from "@/src/world/ready";
import { pinFor, publishedVersions, snapshotAt } from "@/src/world/snapshot";
import { later } from "@/src/work";
import { controlsFromForm } from "./controls-data";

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

/**
 * Marks the world ready, then makes its first story plans after the response, only the first time. The plans are paid for
 * from the site's keys, so only the superadmin, or an author the superadmin allowed the site's keys, sets them going; an
 * author on their own key marks the world ready and the site spends nothing on it.
 */
export async function markWorldReady(_: ReadyResult, form: FormData): Promise<ReadyResult> {
  return authorizedRun(form, "spend", async (worldId) => {
    const db = viewerDb();
    const already = (await readiness(db, worldId)).readyAt;
    await markReady(db, worldId, ACTOR);
    if (!already && (await currentReader())?.canBuildOnSiteKeys) later({ kind: "refill", worldId });
  });
}

/** Takes the world off the shelf: no new story begins in it until it is marked ready again. */
export async function takeOffShelf(_: ReadyResult, form: FormData): Promise<ReadyResult> {
  return authorizedRun(form, "edit", async (worldId) => {
    await unmarkReady(viewerDb(), worldId, ACTOR);
  });
}

async function publish(worldId: string, body: Extract<OperationBody, { kind: "version.publish" }>) {
  const db = viewerDb();
  // Admitted under the world's lock, against the world as it is: a publish that adds nothing is refused (publishRefusal).
  const { rejected } = await applyEdits(db, worldId, [body], ACTOR, null, (state) => publishRefusal(state, body));
  if (rejected.length) throw new OperationRejected(inWords(rejected[0].reason, {}));
  // The version's snapshot is made now, by the author's request, so the first reader to open the world does not wait for it.
  await snapshotAt(db, worldId, await pinFor(db, worldId));
  // Titles planned against another version leave the shelf, and the shelf is refilled against this one (paid like marking ready).
  await retireStaleTitles(db, worldId);
  if ((await readiness(db, worldId)).readyAt && (await currentReader())?.canBuildOnSiteKeys) later({ kind: "refill", worldId });
}

/**
 * Publishes the world as it stands, under a name the author will recognise. Stories begun from then on read this version
 * (src/world/snapshot.ts, pinFor); stories already begun keep the one they began with.
 */
export async function publishVersion(_: ReadyResult, form: FormData): Promise<ReadyResult> {
  return authorizedRun(form, "edit", async (worldId) => {
    const label = String(form.get("label") ?? "").trim();
    if (!label) throw new OperationRejected("Give this version a name you will recognise, such as “After the first read-through”.");
    if (label.length > NAME_MAX) throw new OperationRejected(`Keep the name under ${NAME_MAX} letters.`);
    await publish(worldId, { kind: "version.publish", label });
  });
}

/** Rolls back to a version the author published: it is published again, so stories begun from now read that one. Nothing is deleted. */
export async function rollBackToVersion(_: ReadyResult, form: FormData): Promise<ReadyResult> {
  return authorizedRun(form, "edit", async (worldId) => {
    const seq = z.coerce.number().int().positive().parse(form.get("version"));
    const version = (await publishedVersions(viewerDb(), worldId)).find((v) => v.seq === seq);
    if (!version) throw new OperationRejected("That is not a version you published.");
    await publish(worldId, { kind: "version.publish", label: `Back to ${version.label}`.slice(0, NAME_MAX), of: version.seq });
  });
}

const VISIBILITIES = ["private", "unlisted", "public"] as const;

/** A world may be opened to others when it is ready for a story, with a rating, and built from at least one book whose rights are answered. */
async function readyToOpen(worldId: string): Promise<boolean> {
  const db = viewerDb();
  const { rating, readyAt } = await readiness(db, worldId);
  if (!rating || !readyAt) return false;
  const sources = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["work.rights_basis"])
    .where("world_source.world_id", "=", worldId)
    .execute();
  return sources.length > 0 && sources.every((s) => s.rights_basis !== "");
}

/**
 * Who can read a world: only its owner (private), anyone with its link (unlisted), or everyone (public, listed on the front
 * page). The link is made the first time the world is opened and kept after, so closing and opening it again sends the same one.
 * A world an admin has taken down stays closed. Visibility is a column on the world, not a logged operation.
 */
export async function setWorldVisibility(worldId: string, visibility: string): Promise<ReadyResult> {
  try {
    assertEditing();
    const id = z.uuid().parse(worldId);
    const next = z.enum(VISIBILITIES).parse(visibility);
    const allowed = await authorizeWorld(id, "edit");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    if (allowed.row.removed_at) return { ok: false, error: TAKEN_DOWN };
    if (next !== "private" && !(await readyToOpen(id))) return { ok: false, error: MARK_READY_FIRST };
    await viewerDb()
      .updateTable("world")
      .set(next === "private" ? { visibility: next } : { visibility: next, share_key: sql<string>`coalesce(share_key, ${newShareKey()})` })
      .where("id", "=", id)
      .where("removed_at", "is", null)
      .execute();
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "That is not one of the choices." };
    throw e;
  }
  refresh();
  return { ok: true };
}

/** Saves the world's defaults and limits (Engine H4): replaced whole, as a curator edit. What was already so changes nothing. */
export async function saveControls(_: ReadyResult, form: FormData): Promise<ReadyResult> {
  return authorizedRun(form, "edit", async (worldId) => {
    const controls = controlsFromForm(form);
    const { rejected } = await applyEdits(viewerDb(), worldId, [{ kind: "world.controls.set", controls }], ACTOR);
    if (rejected.length && rejected[0].reason !== "nothing changed") throw new OperationRejected(inWords(rejected[0].reason, {}));
  });
}
