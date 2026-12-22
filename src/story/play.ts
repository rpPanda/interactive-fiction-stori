// Playing a story: start it, make choices, and keep the writing ahead of the reader. The choices after a chapter are
// worded from its text, so they are offered once it is written; every chapter that can follow an offered choice is then
// planned (brief and title) and written, so the next chapter is usually ready by the time the reader has chosen.
//
// Every step is resumable: prepare() works out from the log and the chapter rows what is missing (a first chapter,
// an offer, a branch's chapter) and makes it, so a crash between steps only delays the story.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { safeMessage } from "@/src/llm/redact";
import { Brief } from "./brief";
import { documentMakers, wholeTeller } from "./plan";
import { briefFor } from "./director";
import { intentionsOf, type ReadIntentions } from "./intentions";
import type { StoryPlan } from "./plan";
import { awaitsAct, breakOf } from "./plan-acts";
import { dueOnEntering, markChosen, queueAct } from "./showrunner/work";
import { StoryOperationRejected, takeAction, type Settings, type StoryOperationBody, type StoryState } from "./state";
import { appendStoryOperations, createStory, loadStory } from "./store";
import { toldIn } from "./telling/accounts";
import { plainChapter } from "./telling/typeset";
import { titleChapter, wordChoices } from "./telling/choices";
import { writeChapter } from "./telling/write";
import { givenUp, remember } from "./memory/record";

export type StoryPosition = { chapter: number; branch: string };

async function planChapter(db: Db, storyId: string, number: number, branch: string, state: StoryState, title: string, intentions: ReadIntentions | null) {
  await db
    .insertInto("story_chapter")
    .values({ story_id: storyId, number, branch, brief: JSON.stringify(briefFor(state, intentions)), title })
    .onConflict((oc) => oc.columns(["story_id", "number", "branch"]).doNothing())
    .execute();
}

/** The chapters the reader has read so far, in order, with the current one last; null until the current one is wholly written. */
async function chaptersRead(db: Db, storyId: string, state: StoryState): Promise<string[] | null> {
  const branches = ["", ...state.chosen.map((c) => c.action)];
  const rows = await db
    .selectFrom("story_chapter")
    .select(["number", "branch", "paragraphs", "complete"])
    .where("story_id", "=", storyId)
    .where("number", "<=", state.chapter)
    .execute();
  const read: string[] = [];
  for (let number = 1; number <= state.chapter; number++) {
    const row = rows.find((r) => r.number === number && r.branch === branches[number - 1]);
    if (!row?.complete) return null;
    read.push(plainChapter(row.paragraphs as string[]).text);
  }
  return read;
}

/** How long a preparation's lease holds before another request may take it over: a holder that died blocks its story for at most this long. */
const PREPARING_SECONDS = 5 * 60;

/** Claims the story's preparing lease with one conditional update, holding no connection: the token, or null while another holder's lease is live. */
async function claimPreparing(db: Db, storyId: string): Promise<Date | null> {
  const taken = await db
    .updateTable("story")
    .set({ preparing_until: sql<Date>`date_trunc('milliseconds', clock_timestamp() + make_interval(secs => ${PREPARING_SECONDS}))` })
    .where("id", "=", storyId)
    .where((eb) => eb.or([eb("preparing_until", "is", null), eb("preparing_until", "<", sql<Date>`clock_timestamp()`)]))
    .returning("preparing_until")
    .executeTakeFirst();
  return taken?.preparing_until ?? null;
}

/** Lets go of the lease the token claimed. A lease that ran out and was taken again by another request is left as it is. */
async function releasePreparing(db: Db, storyId: string, token: Date) {
  await db.updateTable("story").set({ preparing_until: null }).where("id", "=", storyId).where("preparing_until", "=", token).execute();
}

/**
 * Runs one paid step of a preparation under the story's lease, or nothing (null) while another request holds it. The lease is let
 * go when the step ends, failed or not, so a later request can make the step again.
 */
async function leased<T>(db: Db, storyId: string, work: () => Promise<T>): Promise<T | null> {
  const token = await claimPreparing(db, storyId);
  if (!token) return null;
  try {
    return await work();
  } finally {
    await releasePreparing(db, storyId, token);
  }
}

const chapterPlanned = async (db: Db, storyId: string, number: number, branch: string) =>
  Boolean(await db.selectFrom("story_chapter").select("number").where("story_id", "=", storyId).where("number", "=", number).where("branch", "=", branch).executeTakeFirst());

/** Words the choices after the story's current chapter, from its text, and logs them as the offer. A story already offered is left as it is. */
async function offerAfter(db: Db, storyId: string, current: StoryState, models: boolean): Promise<StoryState> {
  const read = current.offered[current.chapter] ? null : await chaptersRead(db, storyId, current);
  if (!read) return current;
  const { choices } = await wordChoices(db, current, `story/${storyId}/choices/${current.chapter}`, read, models);
  try {
    return await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: current.chapter, choices }], "director");
  } catch (e) {
    // Another call offered first: use what it offered.
    if (!(e instanceof StoryOperationRejected)) throw e;
    return loadStory(db, storyId);
  }
}

/** Makes whatever the story needs next and does not have yet: the current chapter's row, the offer after it once it is written, and the chapter behind each offered choice. */
/** models: false makes everything without a model call (code's own choices and titles), for when the budget is spent. */
export async function prepare(db: Db, storyId: string, { models = true }: { models?: boolean } = {}): Promise<StoryState> {
  let state = await loadStory(db, storyId);
  // What the author wants of the course of a longer story reaches a brief only as the pace of an act (director.ts); a story with no spine reads none.
  const intentions = state.plan?.spine ? await intentionsOf(db, storyId) : null;
  const branch = state.chosen.at(-1)?.action ?? "";
  const rows = await db.selectFrom("story_chapter").select(["number", "branch"]).where("story_id", "=", storyId).execute();
  const has = (number: number, b: string) => rows.some((r) => r.number === number && r.branch === b);
  if (!has(state.chapter, branch)) {
    // The first chapter is titled from its brief, which holds no secrets. A later chapter is planned when its choice is
    // offered; if a crash lost that, it takes the title logged with the offer, and its brief never goes to a model here.
    const offeredTitle = state.offered[state.chapter - 1]?.find((c) => c.action === branch)?.title;
    if (state.chapter === 1 && models) {
      // A paid title, made under the lease and planned before the lease is let go: a request that comes after finds the row, and makes no call.
      await leased(db, storyId, async () => {
        if (await chapterPlanned(db, storyId, state.chapter, branch)) return;
        const { title } = await titleChapter(db, briefFor(state, intentions), `story/${storyId}/title/1`, state.plan!);
        await planChapter(db, storyId, state.chapter, branch, state, title, intentions);
      });
    } else {
      const title = state.chapter === 1 ? "Chapter one" : (offeredTitle ?? `Chapter ${state.chapter}`);
      await planChapter(db, storyId, state.chapter, branch, state, title, intentions);
    }
  }
  if (state.ending) return state;
  // At the last chapter of an act whose next act is not planned, there is nothing to offer yet: the act's plan (acts.ts) is what the choices lead into.
  if (state.plan && awaitsAct(state.plan, state.chapter) !== null) return state;
  const read = state.offered[state.chapter] ? null : await chaptersRead(db, storyId, state);
  if (read) {
    // The wording is a paid call when models are on: made under the lease, against the story as it stands under it. A request that
    // finds the lease held keeps the state it has, and the offer is made by the holder or by a later request.
    state = models
      ? ((await leased(db, storyId, async () => offerAfter(db, storyId, await loadStory(db, storyId), models))) ?? state)
      : await offerAfter(db, storyId, state, models);
  }
  for (const c of state.offered[state.chapter] ?? []) {
    if (!has(state.chapter + 1, c.action)) {
      await planChapter(db, storyId, state.chapter + 1, c.action, takeAction(state, c.action), c.title ?? `Chapter ${state.chapter + 1}`, intentions);
    }
  }
  return state;
}

/** Starts a story: the plan must already have passed validatePlan (story.start checks it again). */
export async function startStory(db: Db, worldId: string, plan: StoryPlan, settings: Settings): Promise<string> {
  const storyId = await createStory(db, worldId, { kind: "story.start", plan, settings }, "reader");
  await prepare(db, storyId);
  return storyId;
}

/**
 * The reader's choice after the current chapter, accepted only once that chapter is wholly written. With `keyOwner` given
 * (null: the choosing reader has no key), an accepted choice makes it the story's key owner in the same transaction, so
 * a rejected choice changes nothing.
 */
export async function makeChoice(
  db: Db,
  storyId: string,
  action: string,
  opts: { models?: boolean; keyOwner?: string | null; expectedPosition?: StoryPosition } = {},
): Promise<StoryState> {
  const before = await loadStory(db, storyId);
  const chapter = opts.expectedPosition?.chapter ?? before.chapter;
  // A choice at the end of an act crosses its gate: the gate opens in the same batch, so a story with a spine never stands in an act whose gate is shut.
  const crossing = before.plan?.spine ? breakOf(before.plan, chapter) : null;
  const ops: StoryOperationBody[] = [{ kind: "choice.make", after: chapter, action }, ...(crossing !== null ? [{ kind: "gate.open" as const, act: crossing + 1 }] : [])];
  const after = await appendStoryOperations(db, storyId, ops, "reader", async (trx, state) => {
    const branch = state.chosen.at(-1)?.action ?? "";
    if (
      opts.expectedPosition &&
      (state.chapter !== opts.expectedPosition.chapter || branch !== opts.expectedPosition.branch)
    ) {
      throw new StoryOperationRejected("the story moved since this choice was shown");
    }
    const current = await trx
      .selectFrom("story_chapter")
      .select("complete")
      .where("story_id", "=", storyId)
      .where("number", "=", state.chapter)
      .where("branch", "=", branch)
      .executeTakeFirst();
    if (!current?.complete) throw new StoryOperationRejected(`chapter ${state.chapter} is not written yet`);
    // Still in the choice's transaction: a choice the story then refuses rolls this back too.
    if (opts.keyOwner !== undefined) await trx.updateTable("story").set({ key_owner: opts.keyOwner }).where("id", "=", storyId).execute();
    if (crossing !== null) await markChosen(trx, storyId, crossing + 2);
  });
  // The reader has chosen their way into the last chapter of an act: the next act's plan is due now, while they read it (E5). The row is made once.
  const due = dueOnEntering(after);
  if (due !== null) await queueAct(db, storyId, due);
  return prepare(db, storyId, opts);
}

/**
 * Writes what the reader needs next: the current chapter, then every chapter that could follow it. Safe to call
 * again at any time (after a restart, from a second tab): chapters already written or being written are left alone.
 * `stopAt` is for scripted runs: at that chapter the current one is written and remembered and nothing is written ahead.
 * `admit` is for a run that pays: each chapter written ahead is speculative (the reader may choose another), so it asks to be admitted on
 * its own, a reservation of its own, and is left unwritten when that is refused: it is written when the reader reaches it. Without it every branch is written.
 */
export async function keepWriting(db: Db, storyId: string, { stopAt, admit }: { stopAt?: number; admit?: (work: () => Promise<void>) => Promise<boolean> } = {}): Promise<void> {
  const state = await prepare(db, storyId);
  const branch = state.chosen.at(-1)?.action ?? "";
  const current = { storyId, number: state.chapter, branch };
  await writeChapter(db, current);
  // Another writer may hold the current chapter; the chapters after it need its text, so wait for it.
  if (!(await waitForChapter(db, current))) return;
  // The chapter is written: offer the choices after it, which plans the chapters behind them. Offered first, so the
  // reader's choices never wait on the memory step.
  const offered = (await prepare(db, storyId)).offered[state.chapter] ?? [];
  // Check what the chapters read so far established and record it, in order, before the next chapters are written
  // from the ledger. A chapter left unremembered (a failed call, a stopped worker) is picked up here next time; if
  // one still fails, later ones wait for it, and writing ahead goes on with the chapters it has verbatim.
  await rememberRead(db, storyId, state);
  // A scripted run that stops at a chapter (a long story read in part) writes nothing ahead of it.
  if (stopAt !== undefined && state.chapter >= stopAt) return;
  // Every branch settles before this returns, so the caller's budget reservations cover all of them.
  const results = await Promise.allSettled(
    offered.map((c) => {
      const write = () => writeChapter(db, { storyId, number: state.chapter + 1, branch: c.action });
      return admit ? admit(write) : write();
    }),
  );
  const failed = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
  if (failed.length) throw new AggregateError(failed.map((f) => f.reason), `${failed.length} chapter(s) written ahead failed`);
}

const POLL_MS = 2_000;
const WAIT_MS = 4 * 60_000;

/** Waits until a chapter is complete. False if it failed or did not finish in time. */
async function waitForChapter(db: Db, k: { storyId: string; number: number; branch: string }): Promise<boolean> {
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    const row = await db
      .selectFrom("story_chapter")
      .select(["complete", "error"])
      .where("story_id", "=", k.storyId)
      .where("number", "=", k.number)
      .where("branch", "=", k.branch)
      .executeTakeFirst();
    if (!row || row.error) return false;
    if (row.complete) return true;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return false;
}

/** Chapters one keepWriting remembers at most: normally the current one, or the one before it as well. */
export const MEMORY_BACKLOG = 2;

/** Checks and records each chapter the reader has read or is reading, in order, up to MEMORY_BACKLOG of them. */
async function rememberRead(db: Db, storyId: string, state: StoryState) {
  const branches = ["", ...state.chosen.map((c) => c.action)];
  let done = 0;
  for (let number = 1; number <= state.chapter && done < MEMORY_BACKLOG; number++) {
    if (state.recorded.includes(number) && state.findings[number]) continue;
    if (await givenUp(db, storyId, number)) continue;
    const row = await db
      .selectFrom("story_chapter")
      .select(["paragraphs", "brief"])
      .where("story_id", "=", storyId)
      .where("number", "=", number)
      .where("branch", "=", branches[number - 1])
      .where("complete", "=", true)
      .executeTakeFirst();
    if (!row) return;
    done++;
    // Memory reads the chapter as plain text, and, where it is told in sections, whose account each part is.
    const { text, told } = toldIn(row.paragraphs as string[], Brief.safeParse(row.brief).data, state.settings!.protagonist.name, wholeTeller(state.settings?.narration, state.settings!.protagonist.name), documentMakers(state.plan!, state.settings!.protagonist.name));
    // A failure here never stops writing ahead; the chapter is tried again on a later call, until its cap.
    const result = await remember(db, storyId, number, text, { told }).catch((e: unknown) => {
      console.error(`memory for chapter ${number} of ${storyId} failed`, safeMessage(e));
      return null;
    });
    if (result?.givenUp) continue;
    if (!result?.done) return;
  }
}
