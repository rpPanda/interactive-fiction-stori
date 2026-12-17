"use server";
// The kit editor's actions. Each is a public POST endpoint: each checks the editing switch and that the reader may edit (or
// spend on) this world, and validates its input. A save is checked by checkKit here and again by the world's reducer; a
// draft spends the author's key or the site's, and a redraw does too, so neither runs without a key that may pay.

import { refresh } from "next/cache";
import { z } from "zod";
import { checkKitForSave, kitOf } from "@/lib/kit";
import { briefFromForm } from "@/lib/vibe";
import { NEEDS_KEY } from "@/src/auth/access";
import type { Db } from "@/src/db";
import type { Reader } from "@/src/identity/reader";
import { whoBuilds } from "@/src/keys/reader";
import { payerFor } from "@/src/keys/run";
import { authorizeKitWorld } from "@/src/looks/access";
import { DRAFT_INTERACTIVE_MS, draftOffer, draftWorldLooks } from "@/src/looks/draft";
import { artChanged, savedAs } from "@/src/looks/kit-edit";
import { isDrawn } from "@/src/plates/files";
import { plateWorld } from "@/src/plates/context";
import { PLATE_CEILING_USD, redrawPlace } from "@/src/plates/draw";
import { imageStyleOf, storedLook, styleRef } from "@/src/plates/style";
import { viewerDb } from "@/src/viewer/queries";
import { applyEdits, currentState, editingEnabled } from "@/src/world/edits";
import { describeOperation, inWords } from "@/src/world/describe";
import { OperationRejected } from "@/src/world/reducer";
import { publishedPin } from "@/src/world/snapshot";
import { NAME_MAX } from "@/src/world/operations";

export type Problem = { field: string; message: string };

export type SaveState =
  | { ok: true; message: string; undoSeq: number; art: boolean }
  | { ok: false; error: string; problems?: Problem[] }
  | null;

export type DraftState = { ok: true; message: string } | { ok: false; error: string } | null;

export type RedrawState =
  | { ok: true; message: string; wouldDraw?: number; confirm?: boolean }
  | { ok: false; error: string }
  | null;

const WorldId = z.uuid();
const Source = z.string().trim().min(1).max(NAME_MAX).catch("by hand");

const OFF = "Editing is switched off on this server.";
/** A whole kit as JSON is a few kilobytes; anything near this is not one. */
const KIT_JSON_MAX = 30_000;

/** Who pays for a model call here: their own key when they have one that opens, else the site's, but only for the superadmin or an author the superadmin has allowed it. */
async function payerOf(db: Db, reader: Reader | null, purpose: "draft" | "redraw" = "redraw") {
  const who = await whoBuilds(db);
  const payer = await payerFor(db, who.keyOwner, { readerId: who.readerId });
  if (who.keyOwner) return payer.readerPaid ? payer : null;
  const mayUseSiteKeys = purpose === "draft" ? reader?.isSuperadmin : reader?.canBuildOnSiteKeys;
  return mayUseSiteKeys ? payer : null;
}

/** Saves the kit as the author left it: the whole kit, or only the locks when only they changed. Undoable like look.set. */
export async function saveKitAction(_prev: SaveState, form: FormData): Promise<SaveState> {
  try {
    const worldId = WorldId.parse(form.get("worldId"));
    const allowed = await authorizeKitWorld(worldId, "edit");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    if (!editingEnabled()) return { ok: false, error: OFF };
    let sent: unknown;
    try {
      const raw = String(form.get("kit") ?? "");
      if (raw.length > KIT_JSON_MAX) return { ok: false, error: "That is too large to be a kit." };
      sent = JSON.parse(raw);
    } catch {
      return { ok: false, error: "The kit could not be read; reload the page." };
    }
    // The same check the page ran as the author edited, and the reducer runs again: a failing kit is named by variable and rule.
    const checked = checkKitForSave(sent);
    if (!checked.kit || checked.problems.length) {
      const problems = checked.problems.map((p) => ({ field: p.field, message: p.message }));
      return { ok: false, error: `Not saved. ${problems[0].field}: ${problems[0].message}`, problems };
    }
    const db = viewerDb();
    const source = Source.parse(String(form.get("source") ?? ""));
    const logged = (await currentState(db, worldId)).look.look;
    const saved = logged ? kitOf(logged.look) : null;
    const body = saved ? savedAs(saved, checked.kit, source) : { kind: "kit.set" as const, kit: checked.kit, source };
    if (!body) return { ok: false, error: "Nothing has changed since the last save." };
    const result = await applyEdits(db, worldId, [body], "builder:form");
    if (result.rejected.length) return { ok: false, error: inWords(result.rejected[0].reason, {}) };
    refresh();
    return { ok: true, message: describeOperation(body, {}), undoSeq: result.applied[0].seq, art: saved ? artChanged(saved, checked.kit) : false };
  } catch (e) {
    if (e instanceof OperationRejected) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join("; ") };
    throw e;
  }
}

/** Keeps the brief the form holds and drafts three kits from it. Spends: the author's key, or the site's where the author may use it. */
export async function draftKitsAction(_prev: DraftState, form: FormData): Promise<DraftState> {
  try {
    const worldId = WorldId.parse(form.get("worldId"));
    const allowed = await authorizeKitWorld(worldId, "spend");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    if (!editingEnabled()) return { ok: false, error: OFF };
    const db = viewerDb();
    const payer = await payerOf(db, allowed.reader, "draft");
    if (!payer) return { ok: false, error: NEEDS_KEY };
    const held = (await currentState(db, worldId)).brief?.brief ?? null;
    const brief = briefFromForm((k) => form.get(k), held?.references ?? []);
    const empty = !brief.text && !brief.era && !Object.keys(brief.dials).length;
    const givenBrief = empty ? null : brief;
    const offer = await draftOffer(db, worldId, payer, { brief: givenBrief });
    if (!offer.available) return { ok: false, error: offer.message ?? "Drafting is not available here." };
    const { drafts } = await payer.run(() =>
      draftWorldLooks(db, worldId, {
        brief: givenBrief,
        deadlineMs: DRAFT_INTERACTIVE_MS,
        admission: { isSuperadmin: allowed.reader?.isSuperadmin ?? false, sitePaid: !payer.readerPaid, readerId: payer.readerId },
        // Keep the successful operation order: persist the source brief once the run is admitted, before its first model call.
        onAdmitted: async () => {
          const kept = await applyEdits(db, worldId, [{ kind: "kit.brief.set", brief: givenBrief }], "builder:form");
          if (kept.rejected.length && kept.rejected[0].reason !== "nothing changed") {
            throw new Error(inWords(kept.rejected[0].reason, {}));
          }
        },
      }),
    );
    refresh();
    const dropped = drafts.dropped.length ? ` ${drafts.dropped.length} failed the reading checks and ${drafts.dropped.length === 1 ? "was" : "were"} dropped.` : "";
    const stopped = drafts.stoppedBy ? ` Drafting was stopped at its ${drafts.stoppedBy === "deadline" ? "time" : "spending"} limit, so ${drafts.dropped.length === 1 ? "one was" : "some were"} dropped unrepaired.` : "";
    return { ok: true, message: `${drafts.candidates.length} kits drafted${empty ? " from the world alone" : " from your description"}.${dropped}${stopped}` };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join("; ") };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** The most pictures one redraw asks for; the picture cap (PLATE_CAP_USD) holds on top of it. */
const REDRAW_MAX = 3;

/**
 * Draws the world's pictures again in the art direction it now has, never on its own: first as a count (nothing is
 * spent), then, on the author's confirmation, up to REDRAW_MAX of them through the same redraw path as the command line.
 * Pictures follow the published version of a world, so an unpublished change is not drawn from until it is published.
 */
export async function redrawPicturesAction(_prev: RedrawState, form: FormData): Promise<RedrawState> {
  try {
    const worldId = WorldId.parse(form.get("worldId"));
    const allowed = await authorizeKitWorld(worldId, "spend");
    if (!allowed.ok) return { ok: false, error: allowed.message };
    if (!editingEnabled()) return { ok: false, error: OFF };
    const db = viewerDb();
    const confirmed = form.get("confirm") === "yes";
    const payer = confirmed ? await payerOf(db, allowed.reader) : null;
    if (confirmed && !payer) return { ok: false, error: NEEDS_KEY };

    const pin = await publishedPin(db, worldId);
    const latest = await db.selectFrom("operation").select((eb) => eb.fn.max("seq").as("seq")).where("world_id", "=", worldId).executeTakeFirst();
    if (pin !== null && Number(latest?.seq ?? 0) !== pin) {
      return { ok: false, error: "Pictures are drawn from the published version of a world. Publish a version on the Ready page first, then redraw them." };
    }
    const style = styleRef(imageStyleOf(await storedLook(db, worldId, pin)));
    const { places } = await plateWorld(db, worldId, pin);
    const drawn: typeof places = [];
    for (const place of [...places].sort((a, b) => b.mentions - a.mentions)) if (await isDrawn(worldId, place.id, undefined, style)) drawn.push(place);
    if (!drawn.length) return { ok: true, message: "No pictures have been drawn for this world yet, so there is nothing to redraw." };
    const chosen = drawn.slice(0, REDRAW_MAX);
    const atMost = `at most $${(PLATE_CEILING_USD * chosen.length).toFixed(2)}`;
    if (!confirmed) {
      const more = drawn.length > chosen.length ? ` (${drawn.length} in all; the most one redraw asks for is ${REDRAW_MAX})` : "";
      return { ok: true, confirm: true, wouldDraw: chosen.length, message: `${chosen.length} ${chosen.length === 1 ? "picture" : "pictures"} would be drawn again${more}, ${atMost}, within the picture cap.` };
    }
    const reports = await payer!.run(async () => {
      const out = [];
      for (const place of chosen) out.push(await redrawPlace(db, worldId, place.id));
      return out;
    });
    refresh();
    const made = reports.reduce((n, r) => n + r.drawn.length, 0);
    const failed = reports.flatMap((r) => r.failed.map((f) => f.error));
    const capped = reports.some((r) => r.stoppedBy === "cap");
    return {
      ok: true,
      message: `${made} of ${chosen.length} ${chosen.length === 1 ? "picture" : "pictures"} drawn again.${capped ? " The picture cap stopped the rest." : ""}${failed.length ? ` ${failed[0]}` : ""}`,
    };
  } catch (e) {
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join("; ") };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
