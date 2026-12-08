// What the reading page asks of the story engine: begin a story for a live title, read it, choose. Server only.
// Writing is started here and left to run after the response; every step is resumable, so a lost process only
// delays a chapter, and the next read starts it again.
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";
import { keepWriting, makeChoice, startStory } from "./play";
import { fillPool, linkPlan, takePlan } from "./pool";
import { loadStory } from "./store";
import type { Settings } from "./state";
import { storyView, type ReaderStory } from "./view";

const globalForDb = globalThis as unknown as { storyDb?: Db; storyWork?: Set<string> };
export const storyDb = () => (globalForDb.storyDb ??= createDb());
/** Work already running in this process, so a poll does not start the same writing twice. */
const running = () => (globalForDb.storyWork ??= new Set());

/** Free plans kept ready per world. */
const POOL_TARGET = 2;

async function once(key: string, work: () => Promise<unknown>) {
  if (running().has(key)) return;
  running().add(key);
  try {
    await work();
  } catch (e) {
    console.error(`story work ${key} failed`, e);
  } finally {
    running().delete(key);
  }
}

export const refillPool = (worldId: string) => once(`pool/${worldId}`, () => fillPool(storyDb(), worldId, POOL_TARGET));
export const writeOn = (storyId: string) => once(`write/${storyId}`, () => keepWriting(storyDb(), storyId));

export type Begun = { ok: true; storyId: string; worldId: string } | { ok: false; reason: "no-world" | "no-plan"; worldId?: string };

/** Starts a story on a plan made ahead. "no-plan" when none is ready: the caller should refill and try again later. */
export async function begin(worldName: string, settings: Settings): Promise<Begun> {
  const db = storyDb();
  const world = await db.selectFrom("world").select("id").where("name", "=", worldName).where("archived_at", "is", null).executeTakeFirst();
  if (!world) return { ok: false, reason: "no-world" };
  const taken = await takePlan(db, world.id, settings);
  if (!taken) return { ok: false, reason: "no-plan", worldId: world.id };
  const storyId = await startStory(db, world.id, taken.plan, settings);
  await linkPlan(db, taken.id, storyId);
  return { ok: true, storyId, worldId: world.id };
}

/** True when something the reader needs next is unwritten and nobody is writing it. */
export async function needsWriting(storyId: string): Promise<boolean> {
  const db = storyDb();
  const state = await loadStory(db, storyId);
  const branch = state.chosen.at(-1)?.action ?? "";
  const wanted = [`${state.chapter}/${branch}`, ...(state.offered[state.chapter] ?? []).map((c) => `${state.chapter + 1}/${c.action}`)];
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "complete", "error", sql<boolean>`lease_until is not null and lease_until > clock_timestamp()`.as("held")])
    .where("story_id", "=", storyId)
    .where("number", ">=", state.chapter)
    .execute();
  const have = new Map(rows.map((r) => [`${r.number}/${r.branch}`, r]));
  return wanted.some((k) => {
    const r = have.get(k);
    return !r || (!r.complete && !r.error && !r.held);
  });
}

export async function read(storyId: string): Promise<ReaderStory | null> {
  return storyView(storyDb(), storyId);
}

export async function choose(storyId: string, action: string): Promise<ReaderStory | null> {
  await makeChoice(storyDb(), storyId, action);
  return storyView(storyDb(), storyId);
}
