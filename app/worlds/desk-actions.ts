"use server";
// The title desk (Engine H5). Every action is a public POST endpoint: each checks the editing switch, that the world is the reader's
// to use in this way (deciding is an edit; new back-cover words and shelving a story make a model call, so they are paid work), and its input.

import { refresh } from "next/cache";
import { z } from "zod";
import { authorizeWorld, type Need } from "@/src/auth/access";
import { payerFor } from "@/src/keys/run";
import { whoBuilds } from "@/src/keys/reader";
import { settleFlag, setTitleCopy, setTitleStatus, setTitleTags, shelveOwn, type DeskResult } from "@/src/story/desk";
import { viewerDb } from "@/src/viewer/queries";
import { assertEditing, EditingOff } from "@/src/world/edits";
import { TitleDesk } from "@/src/world/operations";

export type DeskForm = DeskResult | null;

const ACTOR = "builder:form";
const ids = z.object({ worldId: z.uuid(), planId: z.uuid() });

/** Checks the form's world is the reader's to use in this way, then does the work as whoever pays for it. */
async function authorizedRun(form: FormData, need: Exclude<Need, "view">, work: (worldId: string, readerId: string, isAdmin: boolean) => Promise<DeskResult>): Promise<DeskForm> {
  let result: DeskResult;
  try {
    assertEditing();
    const worldId = z.uuid().parse(form.get("worldId"));
    const allowed = await authorizeWorld(worldId, need);
    if (!allowed.ok) return { ok: false, error: allowed.message };
    const db = viewerDb();
    const who = await whoBuilds(db);
    const payer = await payerFor(db, who.keyOwner, { readerId: who.readerId });
    result = await payer.run(() => work(worldId, allowed.reader?.id ?? "", allowed.reader?.isSuperadmin ?? false));
  } catch (e) {
    if (e instanceof EditingOff) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: "That is not one of the choices." };
    throw e;
  }
  if (result.ok) refresh();
  return result;
}

/** Approves a title, takes it off the shelf, or puts it back as the world has it ("status" empty). */
export async function decideTitle(_: DeskForm, form: FormData): Promise<DeskForm> {
  return authorizedRun(form, "edit", async (worldId) => {
    const { planId } = ids.parse({ worldId, planId: form.get("planId") });
    const status = z.enum(["approved", "unlisted", ""]).parse(String(form.get("status") ?? ""));
    return setTitleStatus(viewerDb(), worldId, planId, status || null, ACTOR);
  });
}

/** The author's own words for a title's back cover, held to the spoiler checks; or "restore" for the words the plan was written with. */
export async function changeBackCover(_: DeskForm, form: FormData): Promise<DeskForm> {
  return authorizedRun(form, "spend", async (worldId) => {
    const { planId } = ids.parse({ worldId, planId: form.get("planId") });
    if (form.get("restore")) return setTitleCopy(viewerDb(), worldId, planId, null, ACTOR, `desk/${worldId}/${planId}`);
    const parsed = TitleDesk.shape.copy.unwrap().safeParse({ blurb: form.get("blurb"), stakes: form.get("stakes") });
    if (!parsed.success) return { ok: false, error: "Give the back cover a paragraph of up to 1,200 letters and a line of stakes of up to 400." };
    return setTitleCopy(viewerDb(), worldId, planId, parsed.data, ACTOR, `desk/${worldId}/${planId}`);
  });
}

/** The author's descriptive tags and content notices for a title, or "restore" for the plan's set. */
export async function changeTags(_: DeskForm, form: FormData): Promise<DeskForm> {
  return authorizedRun(form, "edit", async (worldId) => {
    const { planId } = ids.parse({ worldId, planId: form.get("planId") });
    if (form.get("restore")) return setTitleTags(viewerDb(), worldId, planId, null, ACTOR);
    let tags: unknown;
    const raw = form.get("tags");
    if (raw !== null) {
      const encoded = z.string().max(4096).safeParse(raw);
      if (!encoded.success) return { ok: false, error: "Choose tags from the available lists." };
      try {
        tags = JSON.parse(encoded.data);
      } catch {
        return { ok: false, error: "Choose tags from the available lists." };
      }
    } else {
      const fields = ["kind", "moods", "pace", "era", "setting", "themes", "bonds", "tropes", "plot", "stakes", "protagonist", "structure", "ending", "notices"] as const;
      const selected: Record<(typeof fields)[number], string[]> = {
        kind: [], moods: [], pace: [], era: [], setting: [], themes: [], bonds: [], tropes: [], plot: [], stakes: [], protagonist: [], structure: [], ending: [], notices: [],
      };
      for (const field of fields) {
        const values = z.array(z.string()).safeParse(form.getAll(field));
        if (!values.success) return { ok: false, error: "Choose tags from the available lists." };
        selected[field] = values.data;
      }
      tags = selected;
    }
    return setTitleTags(viewerDb(), worldId, planId, tags, ACTOR);
  });
}

/** Puts one of the author's own stories in this world on its shelf as a title. A cover is written for it, so it is paid work. */
export async function shelveMine(_: DeskForm, form: FormData): Promise<DeskForm> {
  return authorizedRun(form, "spend", async (worldId, readerId) => shelveOwn(viewerDb(), worldId, readerId, z.uuid().parse(form.get("storyId"))));
}

/**
 * What the output check found in a chapter a reader had already read: let the story stand ("dismiss") or take it down ("takedown").
 * The world's author may settle one only on a story that is shared; one on a private story is the superadmin's alone.
 */
export async function resolveFlag(_: DeskForm, form: FormData): Promise<DeskForm> {
  return authorizedRun(form, "edit", async (worldId, readerId, isAdmin) => {
    const reportId = z.uuid().parse(form.get("reportId"));
    const intent = z.enum(["dismiss", "takedown"]).parse(String(form.get("intent") ?? ""));
    return settleFlag(viewerDb(), worldId, reportId, intent, readerId, isAdmin);
  });
}
