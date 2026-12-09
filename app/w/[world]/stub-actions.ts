"use server";

// STAND-IN for askForAnother and askedStatus in app/w/actions.ts (the engine's). Deleted at merge. Nothing is planned
// and no model is called: a key that contains "ready" or "failed" reports that, any other stays planning, and one that
// contains "old" began ten minutes ago.
import { titlesInWorld } from "@/src/story/titles";
import { viewerDb } from "@/src/viewer/queries";
import type { Title } from "./stub";

export type AskedStatus = { status: "planning" | "ready" | "failed"; title?: Title; startedAt: Date };

const began = new Map<string, number>();

export async function askForAnother(world: string, askKey: string): Promise<void> {
  void world;
  if (!began.has(askKey)) began.set(askKey, Date.now() - (askKey.includes("old") ? 10 * 60_000 : 0));
}

export async function askedStatus(askKey: string): Promise<AskedStatus> {
  const startedAt = new Date(began.get(askKey) ?? Date.now() - (askKey.includes("old") ? 10 * 60_000 : 0));
  if (askKey.includes("failed")) return { status: "failed", startedAt };
  if (!askKey.includes("ready")) return { status: "planning", startedAt };
  const world = askKey.split(":")[0];
  const [title] = await titlesInWorld(viewerDb(), world);
  return title ? { status: "ready", title, startedAt } : { status: "failed", startedAt };
}
