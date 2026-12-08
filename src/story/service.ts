// What the reading page asks of the story engine: begin a story for a live title, read it, choose. Server only.
// Writing is started here and left to run after the response; every step is resumable, so a lost process only
// delays a chapter, and the next read starts it again.
//
// Until accounts and per-reader caps exist (S4), paid work is held to global limits here: model spend per day,
// stories begun per hour, and stories being written at once. Over a limit, nothing new is begun or written; what is
// already written stays readable, and writing resumes on a later read once there is room.
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";
import { keepWriting, makeChoice, prepare } from "./play";
import { fillPool, startFromPool } from "./pool";
import { loadStory } from "./store";
import type { Settings } from "./state";
import { storyView, type ReaderStory } from "./view";

const globalForDb = globalThis as unknown as { storyDb?: Db; storyWork?: Set<string> };
export const storyDb = () => (globalForDb.storyDb ??= createDb());
/** Work already running in this process, so a poll does not start the same writing twice. */
const running = () => (globalForDb.storyWork ??= new Set());

/** Free plans kept ready per world. */
const POOL_TARGET = 2;
const STAGES = ["story-plan", "story-chapter", "story-choices"];
export const LIMITS = {
  /** Model spend on stories in the last 24 hours, in US dollars. */
  dailyUsd: Number(process.env.STORY_DAILY_USD ?? 5),
  /** Stories begun in the last hour, across all readers. */
  beginsPerHour: Number(process.env.STORY_BEGINS_PER_HOUR ?? 12),
  /** Stories being written at once in this process. */
  writing: Number(process.env.STORY_WRITING_AT_ONCE ?? 4),
};

async function spentToday(db: Db): Promise<number> {
  const row = await db
    .selectFrom("model_call")
    .select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"))
    .where("stage", "in", STAGES)
    .where("created_at", ">", sql<Date>`now() - interval '24 hours'`)
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

/** Whether paid work may start now. */
export async function withinBudget(): Promise<boolean> {
  return (await spentToday(storyDb())) < LIMITS.dailyUsd;
}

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

const writingNow = () => [...running()].filter((k) => k.startsWith("write/")).length;

export const refillPool = (worldId: string) => once(`pool/${worldId}`, () => fillPool(storyDb(), worldId, POOL_TARGET, withinBudget));
export async function writeOn(storyId: string) {
  if (running().has(`write/${storyId}`) || writingNow() >= LIMITS.writing || !(await withinBudget())) return;
  await once(`write/${storyId}`, () => keepWriting(storyDb(), storyId));
}

export type Begun = { ok: true; storyId: string; worldId: string } | { ok: false; reason: "no-world" | "no-plan" | "busy"; worldId?: string };

/** Starts a story on a plan made ahead; the same begin key always gives the same story. */
export async function begin(worldName: string, settings: Settings, beginKey: string): Promise<Begun> {
  const db = storyDb();
  const world = await db.selectFrom("world").select("id").where("name", "=", worldName).where("archived_at", "is", null).executeTakeFirst();
  if (!world) return { ok: false, reason: "no-world" };
  const known = await db.selectFrom("story_plan_pool").select("story_id").where("begin_key", "=", beginKey).executeTakeFirst();
  if (known?.story_id) return { ok: true, storyId: known.story_id, worldId: world.id };

  const begunLastHour = await db
    .selectFrom("story_plan_pool")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("taken_at", ">", sql<Date>`now() - interval '1 hour'`)
    .executeTakeFirstOrThrow();
  if (Number(begunLastHour.n) >= LIMITS.beginsPerHour || !(await withinBudget())) return { ok: false, reason: "busy", worldId: world.id };

  let started;
  try {
    started = await startFromPool(db, world.id, settings, beginKey);
  } catch (e) {
    // Two requests with the same key at once: the other one's story stands.
    const raced = await db.selectFrom("story_plan_pool").select("story_id").where("begin_key", "=", beginKey).executeTakeFirst();
    if (raced?.story_id) return { ok: true, storyId: raced.story_id, worldId: world.id };
    throw e;
  }
  if (!started) return { ok: false, reason: "no-plan", worldId: world.id };
  await prepare(db, started.storyId);
  return { ok: true, storyId: started.storyId, worldId: world.id };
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

const MAX_RETRIES_PER_DAY = 3;

/**
 * Clears a failed chapter the reader is waiting on so it is written again, continuing after what was written.
 * Bounded: a story may retry a few times a day. False when it may not.
 */
export async function retryFailed(storyId: string): Promise<boolean> {
  const db = storyDb();
  const state = await loadStory(db, storyId);
  const branch = state.chosen.at(-1)?.action ?? "";
  const retries = await db
    .selectFrom("model_call")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("stage", "=", "story-chapter")
    .where("unit", "like", `story/${storyId}/%`)
    .where("error", "is not", null)
    .where("created_at", ">", sql<Date>`now() - interval '24 hours'`)
    .executeTakeFirstOrThrow();
  if (Number(retries.n) >= MAX_RETRIES_PER_DAY * 2 || !(await withinBudget())) return false;
  const cleared = await db
    .updateTable("story_chapter")
    .set({ error: null })
    .where("story_id", "=", storyId)
    .where("number", "=", state.chapter)
    .where("branch", "=", branch)
    .where("error", "is not", null)
    .returning("number")
    .executeTakeFirst();
  return Boolean(cleared);
}

export async function read(storyId: string): Promise<ReaderStory | null> {
  return storyView(storyDb(), storyId);
}

export async function choose(storyId: string, action: string): Promise<ReaderStory | null> {
  await makeChoice(storyDb(), storyId, action);
  return storyView(storyDb(), storyId);
}
