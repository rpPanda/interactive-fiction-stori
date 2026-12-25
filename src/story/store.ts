import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { pinFor } from "@/src/world/snapshot";
import { StoryPlan } from "./plan";
import {
  applyStory,
  DIRECTOR_VERSION,
  replayStory,
  OLDEST_OPEN_SCHEMA_VERSION,
  schemaVersionOf,
  StoryClosed,
  StoryOperationRejected,
  type StoryOperation,
  type StoryOperationBody,
  type StoryState,
} from "./state";

export type StoredOperation = StoryOperation & { schemaVersion: number };

export async function loadStoryOperations(db: Db, storyId: string): Promise<StoredOperation[]> {
  const rows = await db
    .selectFrom("story_operation")
    .select(["id", "seq", "payload", "actor", "schema_version"])
    .where("story_id", "=", storyId)
    .orderBy("seq")
    .execute();
  return rows.map((r) => ({ id: r.id, seq: Number(r.seq), body: r.payload as StoryOperationBody, actor: r.actor, schemaVersion: Number(r.schema_version) }));
}

/**
 * A short mark that changes when anything a waiting reader could be shown does: the log, a chapter (its words, its end, its error, who is
 * writing it) or an act's plan. Worked out by the database, so an open page can ask for it often without fetching the story.
 */
export async function storyStamp(db: Db, storyId: string): Promise<string | null> {
  const row = await db
    .selectFrom("story")
    .select(
      sql<string>`md5(concat_ws('|',
        (select max(seq) from story_operation where story_id = story.id),
        (select string_agg(concat_ws(':', number, branch, title, complete, error, coalesce(lease_until > clock_timestamp(), false), md5(paragraphs::text)), ',' order by number, branch) from story_chapter where story_id = story.id),
        (select string_agg(concat_ws(':', act, status, attempts, coalesce(lease_until > clock_timestamp(), false), planned_at, opened_at), ',' order by act) from story_act_plan where story_id = story.id)))`.as("stamp"),
    )
    .where("id", "=", storyId)
    .executeTakeFirst();
  return row?.stamp ?? null;
}

/** Whether a stored log was begun under the old rules, and so is closed. */
export const isClosed = (ops: StoredOperation[]) => ops.some((op) => op.schemaVersion < OLDEST_OPEN_SCHEMA_VERSION);

function replayStored(ops: StoredOperation[]): StoryState {
  if (isClosed(ops)) throw new StoryClosed("this story was begun under the old rules and is closed");
  return replayStory(ops);
}

/** The story as its log gives it. Throws StoryClosed for a story begun under the old rules. */
export async function loadStory(db: Db, storyId: string): Promise<StoryState> {
  return replayStored(await loadStoryOperations(db, storyId));
}

/** Creates a story with its first operation. The plan must already have passed validatePlan. */
export async function createStory(db: Db, worldId: string, start: Extract<StoryOperationBody, { kind: "story.start" }>, actor: string) {
  return db.transaction().execute((trx) => createStoryIn(trx, worldId, start, actor));
}

/**
 * The same, inside a transaction the caller owns, so other writes can commit or fail with it. The story pins the seq its
 * plan was made against when it has one (`worldSeq`), else the world's pin now.
 */
export async function createStoryIn(trx: Db, worldId: string, start: Extract<StoryOperationBody, { kind: "story.start" }>, actor: string, worldSeq?: number | string | null) {
  const id = randomUUID();
  await trx.insertInto("story").values({ id, world_id: worldId, world_seq: worldSeq ?? (await pinFor(trx, worldId)) }).execute();
  // A new story records the director it is briefed by; only a log begun before this has none.
  await appendInTransaction(trx, id, [{ ...start, settings: { ...start.settings, director: start.settings.director ?? DIRECTOR_VERSION } }], actor);
  return id;
}

/**
 * Validates each operation against the current state and appends them all, or none: one rejected operation
 * rejects the batch. The story row is locked, so appends to one story are serial.
 */
export async function appendStoryOperations(
  db: Db,
  storyId: string,
  ops: StoryOperationBody[],
  actor: string,
  /** Run under the story's lock, in the append's own transaction, before anything is appended: throw to refuse. What it writes commits with the operations or is rolled back with them. */
  precondition?: (trx: Db, state: StoryState) => Promise<void>,
): Promise<StoryState> {
  return db.transaction().execute((trx) => appendInTransaction(trx, storyId, ops, actor, precondition));
}

/** The same, inside a transaction the caller owns. */
export const appendIn = (trx: Db, storyId: string, ops: StoryOperationBody[], actor: string) => appendInTransaction(trx, storyId, ops, actor);

async function appendInTransaction(
  trx: Db,
  storyId: string,
  ops: StoryOperationBody[],
  actor: string,
  precondition?: (trx: Db, state: StoryState) => Promise<void>,
): Promise<StoryState> {
  await trx.selectFrom("story").select("id").where("id", "=", storyId).forUpdate().executeTakeFirstOrThrow();
  let state = replayStored(await loadStoryOperations(trx, storyId));
  await precondition?.(trx, state);
  const applied: StoryOperation[] = [];
  for (const body of ops) {
    const op: StoryOperation = { id: randomUUID(), seq: state.seq + 1, body, actor };
    state = applyStory(state, op);
    applied.push(op);
  }
  for (const op of applied) {
    await trx
      .insertInto("story_operation")
      .values({
        story_id: storyId,
        seq: op.seq,
        id: op.id,
        kind: op.body.kind,
        schema_version: schemaVersionOf(op.body),
        // A plan stored under version 2 (a pool row, a caller's own) is stored as version 3 for a new story; logs already stored are never touched.
        payload: JSON.stringify(op.body.kind === "story.start" ? { ...op.body, plan: StoryPlan.parse(op.body.plan) } : op.body),
        actor: op.actor,
      })
      .execute();
  }
  return state;
}

export { StoryOperationRejected };
