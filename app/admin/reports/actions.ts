"use server";
// The superadmin's reports: take a reported world down, bring a world back, dismiss a report. Every action is a public POST
// endpoint, so each checks the superadmin itself before it reads the form (authorizeSuperadmin), and names what it changes by id.

import { refresh } from "next/cache";
import { z } from "zod";
import { authorizeSuperadmin } from "@/src/auth/access";
import { dismissReport, restoreWorld, takeDownWorldFromReport } from "@/src/publishing/moderation";
import { viewerDb } from "@/src/viewer/queries";

export type Moderated = { error: string } | { done: string } | null;

const id = z.uuid();
const GONE = "That is not here any more: reload the page.";

type Act = (db: ReturnType<typeof viewerDb>, target: string, byId: string) => Promise<{ ok: true } | { ok: false; error: string }>;

/** The target id from the form, the action done as the verified superadmin, and the refresh; the caller has already checked who is asking. */
async function run(form: FormData, byId: string, act: Act, done: string): Promise<Moderated> {
  const target = id.safeParse(form.get("id"));
  if (!target.success) return { error: GONE };
  const result = await act(viewerDb(), target.data, byId);
  if (!result.ok) return { error: result.error };
  refresh();
  return { done };
}

const WHOLE_WORLD_NOT_CONFIRMED = "Tick the box to take down the whole world: this closes every story in it to readers, not only the one reported.";

/**
 * Takes down the whole world a report is about. A report names one story, but the takedown closes the world, so the form must say
 * that scope and the superadmin must tick the box that says so. Its open reports are settled as taken down; nothing is deleted.
 */
export async function takeDownReportedWorld(_: Moderated, form: FormData): Promise<Moderated> {
  const allowed = await authorizeSuperadmin();
  if (!allowed.ok) return { error: allowed.message };
  if (form.get("scope") !== "whole-world" || form.get("confirm") !== "yes") return { error: WHOLE_WORLD_NOT_CONFIRMED };
  return run(form, allowed.row.id, takeDownWorldFromReport, "Taken down. Readers can no longer open any of its stories, and the stories themselves are kept.");
}

/** Brings a taken-down world back, as it was. */
export async function bringBackWorld(_: Moderated, form: FormData): Promise<Moderated> {
  const allowed = await authorizeSuperadmin();
  if (!allowed.ok) return { error: allowed.message };
  return run(form, allowed.row.id, restoreWorld, "Brought back, as it was.");
}

/** Closes a report without changing what it is about. */
export async function dismiss(_: Moderated, form: FormData): Promise<Moderated> {
  const allowed = await authorizeSuperadmin();
  if (!allowed.ok) return { error: allowed.message };
  return run(form, allowed.row.id, dismissReport, "Dismissed.");
}
