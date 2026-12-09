// What the reading page asks of the story engine: begin a story for a live title, read it, choose. Server only.
// Writing is started here and left to run after the response; every step is resumable, so a lost process only
// delays a chapter, and the next read starts it again.
//
// Until accounts and per-reader caps exist (S4), paid work is held to global limits here: model spend per day,
// stories begun per hour, and stories being written at once. Over a limit, nothing new is begun or written; what is
// already written stays readable, and writing resumes on a later read once there is room.
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";
import { EMBED_MAX_USD } from "./memory/embed";
import { givenUp, MEMORY_CALLS, MEMORY_CAPS } from "./memory/record";
import { keepWriting, makeChoice, MEMORY_BACKLOG, prepare } from "./play";
import { planAhead, startFromTitle } from "./pool";
import { Terms, type Canon } from "./terms";
import { eligibleTitles, findTitle } from "./titles";
import { askForTitle, failRequest, planRequest, waitingRequest, worldIsReady } from "./ask";
import { titlesAwaitingFirstChapter, writeFirstChapter } from "./shelf";
import { PLAN_INPUT_CAP, PLAN_OUTPUT_CAP } from "./planner";
import { POLISH_INPUT_CAP, POLISH_OUTPUT_CAP } from "./telling/polish";
import { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP } from "./telling/write";
import { SMALL_INPUT_CAP } from "./telling/choices";
import { LEAK_INPUT_CAP } from "./leaks";
import { loadStory } from "./store";
import { StoryClosed, type StoryState } from "./state";
import { storyView, type ReaderStory } from "./view";

const globalForDb = globalThis as unknown as { storyDb?: Db; storyWork?: Set<string>; storyBudget?: { reserved: number; queue: Promise<unknown> } };
export const storyDb = () => (globalForDb.storyDb ??= createDb());
/** Work already running in this process, so a poll does not start the same writing twice. */
const running = () => (globalForDb.storyWork ??= new Set());
const budget = () => (globalForDb.storyBudget ??= { reserved: 0, queue: Promise.resolve() });

/** Free titles kept ready per world. */
export const POOL_TARGET = 3;
const STAGES = ["story-plan", "story-chapter", "story-polish", "story-choices", "story-memory"];
export const LIMITS = {
  /** Model spend on stories in the last 24 hours, in US dollars. */
  dailyUsd: Number(process.env.STORY_DAILY_USD ?? 5),
  /** Stories begun in the last hour, across all readers. */
  beginsPerHour: Number(process.env.STORY_BEGINS_PER_HOUR ?? 12),
  /** Stories being written at once in this process. */
  writing: Number(process.env.STORY_WRITING_AT_ONCE ?? 4),
};
/**
 * The most each kind of paid work can cost, from its enforced caps, reserved before it starts. Measured costs are a
 * fraction of these (a chapter about $0.02, a plan about $0.05).
 */
/**
 * Remembering up to MEMORY_BACKLOG chapters (each a check and a recording on Luna, two attempts each, at their caps,
 * and its embedding requests), and the five writers' recalls (two embedding requests each).
 */
const MEMORY_USD =
  MEMORY_BACKLOG * (MEMORY_CALLS.structured * 2 * ((MEMORY_CAPS.maxInputTokens * 0.1 + MEMORY_CAPS.maxOutputTokens * 0.5) / 1e6) + MEMORY_CALLS.embeds * EMBED_MAX_USD) +
  5 * 2 * EMBED_MAX_USD;
/** A chapter's one polish call at both caps, one attempt, on Terra. */
const POLISH_USD = (POLISH_INPUT_CAP * 1 + POLISH_OUTPUT_CAP * 5) / 1e6;
const PREPARE_USD = 2 * 2 * ((SMALL_INPUT_CAP * 0.1 + 4_000 * 0.5) / 1e6);
const COST = {
  /** Five chapters (the current one and four ahead), two attempts each, at both caps on Terra ($1 and $5 per million) and a polish call each, and any preparation keepWriting has to redo. */
  write: 5 * (2 * ((CHAPTER_INPUT_CAP * 1 + CHAPTER_OUTPUT_CAP * 5) / 1e6) + POLISH_USD) + PREPARE_USD + MEMORY_USD,
  /** Two planning requests at both caps, and their spoiler checks on Luna. */
  plan: 2 * ((PLAN_INPUT_CAP * 1 + PLAN_OUTPUT_CAP * 5) / 1e6) + 2 * 2 * ((LEAK_INPUT_CAP * 0.1 + 8_000 * 0.5) / 1e6),
  /** A title's first chapter and the offer after it: two attempts at both caps on Terra, its polish call, and the preparation. */
  first: 2 * ((CHAPTER_INPUT_CAP * 1 + CHAPTER_OUTPUT_CAP * 5) / 1e6) + POLISH_USD + PREPARE_USD,
  /** Choice wording and a title on Luna, two attempts each, at their caps. */
  prepare: PREPARE_USD,
};

/**
 * What any one capped story call can cost at most (a plan request at both caps, about $0.18). A call that was sent but
 * never reported its usage (a timeout, a dropped connection) is charged this, since it may still have been billed.
 */
const UNKNOWN_CALL_USD = 0.2;

async function spentToday(db: Db): Promise<number> {
  const row = await db
    .selectFrom("model_call")
    .select(sql<string>`coalesce(sum(coalesce(cost_usd, ${UNKNOWN_CALL_USD})), 0)`.as("usd"))
    .where("stage", "in", STAGES)
    .where("created_at", ">", sql<Date>`now() - interval '24 hours'`)
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

/**
 * Reserves the most a piece of paid work may cost, against the day's limit, before it starts. Reservations are made
 * one at a time, so concurrent work cannot all pass the check. Returns a release to call when the work has ended (its
 * real cost is then in model_call), or null when the limit would be passed. In-process: one server in S1; several
 * servers need the reservation in the database (S4).
 */
async function reserve(usd: number): Promise<(() => void) | null> {
  const b = budget();
  const turn = b.queue.then(async () => {
    const spent = await spentToday(storyDb());
    if (spent + b.reserved + usd > LIMITS.dailyUsd) return null;
    b.reserved += usd;
    let released = false;
    // A release waits its turn like an admission, so no admission reads the spend between a release and the cost it covered.
    return () => {
      if (released) return;
      released = true;
      b.queue = b.queue.then(() => {
        b.reserved -= usd;
      });
    };
  });
  b.queue = turn.catch(() => undefined);
  return turn;
}

const writingNow = () => [...running()].filter((k) => k.startsWith("write/")).length;

/** Runs paid work under a slot (taken before any await, so the count holds) and a budget reservation. */
async function paid(key: string, usd: number, work: () => Promise<unknown>, slotFree = () => true) {
  if (running().has(key) || !slotFree()) return;
  running().add(key);
  try {
    const release = await reserve(usd);
    if (!release) return;
    try {
      await work();
    } finally {
      release();
    }
  } catch (e) {
    console.error(`story work ${key} failed`, e);
  } finally {
    running().delete(key);
  }
}

export const writeOn = (storyId: string) =>
  paid(`write/${storyId}`, COST.write, () => keepWriting(storyDb(), storyId), () => writingNow() < LIMITS.writing);

/**
 * Writes the first chapter of every title on a world's shelf that has none, one reserved chapter at a time, so a title
 * opens at once on its own terms.
 */
export const writeAhead = (worldId: string) =>
  paid(`ahead/${worldId}`, 0, async () => {
    const db = storyDb();
    for (const planId of await titlesAwaitingFirstChapter(db, worldId)) {
      const release = await reserve(COST.first);
      if (!release) return;
      try {
        await writeFirstChapter(db, planId);
      } finally {
        release();
      }
    }
  });

/**
 * Tops a world's shelf up to its target (titles listed or about to be, not failed ones), one reserved plan at a time and
 * at most twice the target in attempts, then writes ahead the first chapters of what it made.
 */
export const refillPool = async (worldId: string, target = POOL_TARGET) => {
  await fillShelf(worldId, target);
  await writeAhead(worldId);
};

const fillShelf = (worldId: string, target: number) =>
  paid(`pool/${worldId}`, 0, async () => {
    const db = storyDb();
    for (let tries = 0; tries < target * 2 && (await eligibleTitles(db, worldId)) < target; tries++) {
      const release = await reserve(COST.plan);
      if (!release) return;
      try {
        await planAhead(db, worldId);
      } finally {
        release();
      }
    }
  });

/** Runs choice wording and titles with models when the budget allows, and with code's own wording when not. */
async function preparing<T>(work: (models: boolean) => Promise<T>): Promise<T> {
  const release = await reserve(COST.prepare);
  try {
    return await work(Boolean(release));
  } finally {
    release?.();
  }
}

/** Starts a request for a title for this reader alone. Planning is separate (planAsked): it is paid work the caller schedules. */
export const askForAnother = (worldId: string, askKey: string, terms: { canon?: Canon } = {}) => askForTitle(storyDb(), worldId, askKey, LIMITS.beginsPerHour, terms);

/**
 * Plans a waiting request, then writes its first chapter and offer, each under a budget reservation; it is shown as
 * ready only once both are written. Safe to call again (after a restart, from a poll): a request that is not waiting, or
 * is already being worked on here, is left alone. A request the day's budget cannot cover for planning fails, so the
 * reader is told instead of waiting; its writing waits for the budget. A world taken back since the ask spends nothing.
 */
export const planAsked = (askKey: string) =>
  paid(`ask/${askKey}`, 0, async () => {
    const db = storyDb();
    const waiting = await waitingRequest(db, askKey);
    if (!waiting) return;
    if (!(await worldIsReady(db, waiting.worldId))) return failRequest(db, waiting.id, ["the world is no longer ready for a story"]);
    let planned: string | null = waiting.stage === "write" ? waiting.id : null;
    if (waiting.stage === "plan") {
      const release = await reserve(COST.plan);
      if (!release) return failRequest(db, waiting.id, ["the day's budget for new stories is spent"]);
      try {
        // Checked again with the reservation held, just before the paid call.
        if (!(await worldIsReady(db, waiting.worldId))) return await failRequest(db, waiting.id, ["the world is no longer ready for a story"]);
        planned = await planRequest(db, waiting.id, waiting.worldId, waiting.canon);
      } finally {
        release();
      }
    }
    if (!planned) return;
    const again = await reserve(COST.first);
    if (!again) return;
    try {
      // A world taken back while the plan was being made spends nothing more: the request is left unlisted.
      if (!(await worldIsReady(db, waiting.worldId))) return;
      await writeFirstChapter(db, planned);
    } finally {
      again();
    }
  });

export type Begun =
  | { ok: true; storyId: string; worldId: string }
  | { ok: false; reason: "no-title" | "not-ready" | "busy" | "bad-terms"; worldId?: string };

/**
 * Starts a story on a copy of a live title, which stays on the shelf for other readers; the same begin key always
 * gives the same story. Refuses, with the reason, a title that is gone or in a world that is not ready for a story.
 */
export async function begin(slug: string, terms: Terms, beginKey: string): Promise<Begun> {
  const db = storyDb();
  const key = () => db.selectFrom("story_plan_pool").select(["story_id", "world_id"]).where("begin_key", "=", beginKey).executeTakeFirst();
  // A begin key already used gives its story, whatever has happened to the title or its world since.
  const earlier = await key();
  if (earlier?.story_id) return { ok: true, storyId: earlier.story_id, worldId: earlier.world_id };

  const parsedTerms = Terms.safeParse(terms);
  if (!parsedTerms.success) return { ok: false, reason: "bad-terms" };
  const found = await findTitle(db, slug);
  if (!found.ok) return { ok: false, reason: found.reason };
  const { title } = found;
  const worldId = title.world.id;

  let started;
  try {
    started = await startFromTitle(db, title.planId, parsedTerms.data, beginKey, LIMITS.beginsPerHour);
  } catch (e) {
    // Two requests with the same key at once: the other one's story stands.
    const raced = await key();
    if (raced?.story_id) return { ok: true, storyId: raced.story_id, worldId };
    throw e;
  }
  if ("none" in started) {
    const reason = started.none === "busy" ? "busy" : started.none === "not-ready" ? "not-ready" : started.none === "terms" ? "bad-terms" : "no-title";
    return { ok: false, reason, worldId };
  }
  // A begin key from before the novel rules may give back a story begun under the old ones: closed, but still the reader's to read.
  await preparing((models) => prepare(db, started.storyId, { models })).catch((e: unknown) => {
    if (!(e instanceof StoryClosed)) throw e;
  });
  return { ok: true, storyId: started.storyId, worldId };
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
  // A chapter that is not the last needs its offer once it is written (choices are worded from its text): a failed
  // preparation after a choice leaves it to be made again. An unwritten chapter is judged by the checks below, so a
  // failed one waits for its bounded retry instead of being written again by every poll.
  if (!state.ending && !state.offered[state.chapter] && have.get(`${state.chapter}/${branch}`)?.complete) return true;
  const unwritten = wanted.some((k) => {
    const r = have.get(k);
    return !r || (!r.complete && !r.error && !r.held);
  });
  return unwritten || (await needsRemembering(db, state, have.get(`${state.chapter}/${branch}`)?.complete ?? false, storyId));
}

/**
 * True when a chapter the reader has read, or the current one once written, is not yet checked and recorded and has
 * calls left under its cap. Polling then retries it, at the polling interval.
 */
async function needsRemembering(db: Db, state: StoryState, currentWritten: boolean, storyId: string): Promise<boolean> {
  const last = currentWritten ? state.chapter : state.chapter - 1;
  for (let n = 1; n <= last; n++) {
    if (state.recorded.includes(n) && state.findings[n]) continue;
    if (!(await givenUp(db, storyId, n))) return true;
  }
  return false;
}

const MAX_RETRIES_PER_DAY = 3;

/**
 * Clears a failed chapter the reader is waiting on so it is written again, continuing after what was written.
 * Bounded: a story may retry a few times a day. False when it may not.
 */
export async function retryFailed(storyId: string): Promise<boolean> {
  const db = storyDb();
  const state = await loadStory(db, storyId).catch((e: unknown) => {
    if (e instanceof StoryClosed) return null;
    throw e;
  });
  if (!state) return false;
  const branch = state.chosen.at(-1)?.action ?? "";
  const retries = await db
    .selectFrom("model_call")
    .select((eb) => eb.fn.countAll<string>().as("n"))
    .where("stage", "=", "story-chapter")
    .where("unit", "like", `story/${storyId}/%`)
    .where("error", "is not", null)
    .where("created_at", ">", sql<Date>`now() - interval '24 hours'`)
    .executeTakeFirstOrThrow();
  if (Number(retries.n) >= MAX_RETRIES_PER_DAY * 2 || (await spentToday(db)) >= LIMITS.dailyUsd) return false;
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
  await preparing((models) => makeChoice(storyDb(), storyId, action, { models }));
  return storyView(storyDb(), storyId);
}
