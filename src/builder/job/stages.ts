// The builder's stages, in the order a world is built, as the runner chains them. Each stage here only calls the stage's
// own code with the world's id: no stage knows which book it reads.
import { randomUUID } from "node:crypto";
import { sql, type Transaction } from "kysely";
import type { Db } from "@/src/db";
import type { DB } from "@/src/db/types";
import { extractFacts } from "@/src/builder/facts/run";
import { placeRecalled } from "@/src/builder/facts/order";
import { draftFrame } from "@/src/builder/frame/run";
import { derive } from "@/src/builder/derive/run";
import { draftProfile } from "@/src/builder/profile/run";
import { extractRelationships } from "@/src/builder/relationships/run";
import { runSurvey } from "@/src/builder/survey/run";
import { draftWorldLooks } from "@/src/looks/draft";
import { draftSpeechSamples } from "@/src/builder/speech/run";
import { currentState } from "@/src/world/edits";
import { loadUnits } from "@/src/builder/extract/common";
import { parseLookDrafts } from "@/src/looks/store";
import { loadColumns } from "@/src/viewer/map";
import { CALL_STAGE, type StageName } from "./names";

/** Re-checks, inside the transaction it is given, that the runner still holds the job; throws when it does not. */
export type Fence = (trx: Transaction<DB>) => Promise<void>;

export interface StageContext {
  db: Db;
  worldId: string;
  jobId: string;
  log: (message: string) => void;
  /** Keeps something a stage made that has no table of its own, in the job's report. */
  keep: (key: string, value: unknown) => Promise<void>;
  /** Passed to every committing transaction of a stage's domain writes; absent outside a job. */
  fence?: Fence;
}

export interface StageResult {
  /** True when the stage added records the stages after it read: they read again. */
  changed?: boolean;
  /** What could not be read, in plain words ("chapter XIV"), after the stage did what it could. */
  unread: string[];
}

export interface StageDef {
  name: StageName;
  /** Stages whose work this one reads: it waits until they are done or done as far as they could. */
  needs: StageName[];
  /** Whether a run that left things unread is worth running again at the end. */
  retryUnread: boolean;
  run: (ctx: StageContext) => Promise<StageResult>;
}

/**
 * The runs a stage has made on this world, whether or not they finished: their stored calls are reused. With
 * `interruptedOnly`, only runs that never wrote their report: a completed attempt that gave nothing usable is asked again.
 */
async function earlierRuns(ctx: StageContext, stage: string, interruptedOnly = false): Promise<string[]> {
  let query = ctx.db.selectFrom("builder_run").select("id").where("world_id", "=", ctx.worldId).where("stage", "=", stage);
  if (interruptedOnly) query = query.where("report", "is", null);
  return (await query.execute()).map((r) => r.id);
}

const SECTION_WORD = /^(chapter|book|part|volume|stave|letter|section|episode)\b/i;

/** A division's heading as a phrase: "CHAPTER XIV." reads "chapter XIV". */
export function chapterPhrase(label: string): string {
  const clean = label.replace(/[\s.:;,]+$/, "").trim();
  return SECTION_WORD.test(clean) ? clean.replace(SECTION_WORD, (w) => w.toLowerCase()) : `"${clean}"`;
}

/** The calls a part's units need before the part counts as read, by the unit names the stage records them under. */
const REQUIRED_CALLS: Partial<Record<StageName, (unitKey: string) => string[]>> = {
  relationships: (key) => [`extract:${key}`],
  facts: (key) => [`facts:${key}`, `knowledge:${key}`],
};

/**
 * The parts the stage has not read, as phrases in book order: a part is read when every call each of its units needs
 * has succeeded (in this world, from any run), whether or not those calls produced proposals, and not before. A part
 * with proposals but a failed call is unread; a part whose calls all succeeded but found nothing is read.
 */
export async function unreadParts(ctx: StageContext, stage: StageName): Promise<string[]> {
  const required = REQUIRED_CALLS[stage];
  if (!required) return [];
  const [units, { columns }, calls] = await Promise.all([
    loadUnits(ctx.db, ctx.worldId),
    loadColumns(ctx.db, ctx.worldId),
    ctx.db
      .selectFrom("model_call")
      .innerJoin("builder_run", "builder_run.id", "model_call.run_id")
      .select("model_call.unit")
      .distinct()
      .where("builder_run.world_id", "=", ctx.worldId)
      .where("model_call.stage", "=", CALL_STAGE[stage])
      .where("model_call.error", "is", null)
      .execute(),
  ]);
  const succeeded = new Set(calls.map((c) => c.unit));
  const unread = new Set(units.filter((u) => !required(u.key).every((name) => succeeded.has(name))).map((u) => u.at));
  return columns.filter((c) => unread.has(c.address)).map((c) => chapterPhrase(c.label));
}

/** Parts that have no proposals from this stage: the ones a resumed or retried run still has to make. */
async function partsWithoutProposals(ctx: StageContext, stage: string): Promise<number[]> {
  const { columns } = await loadColumns(ctx.db, ctx.worldId);
  const done = await ctx.db.selectFrom("proposal").select("unit").distinct().where("world_id", "=", ctx.worldId).where("stage", "=", stage).execute();
  const read = new Set(done.map((d) => /^(?:[a-z]+:)?(.+?)#\d+/.exec(d.unit)?.[1]).filter((a): a is string => !!a));
  return columns.filter((c) => !read.has(c.address)).map((c) => c.index);
}

const proposalCount = async (ctx: StageContext, stage: string) =>
  Number((await ctx.db.selectFrom("proposal").select((eb) => eb.fn.countAll<string>().as("n")).where("world_id", "=", ctx.worldId).where("stage", "=", stage).executeTakeFirstOrThrow()).n);

/** An extraction stage's run: the parts it has not made proposals for, reusing what earlier runs paid for. */
async function extractionRun(
  ctx: StageContext,
  stage: "relationships" | "facts",
  extract: (parts: number[], reuseRunIds: string[]) => Promise<unknown>,
): Promise<StageResult> {
  const parts = await partsWithoutProposals(ctx, stage);
  const before = await proposalCount(ctx, stage);
  if (parts.length) await extract(parts, await earlierRuns(ctx, stage));
  return { unread: await unreadParts(ctx, stage), changed: (await proposalCount(ctx, stage)) > before };
}

/** What a stage's own run recorded when it finished: the report written to its builder_run once its work was in. */
async function finishedReport<T>(ctx: StageContext, stage: string): Promise<T | null> {
  const run = await ctx.db
    .selectFrom("builder_run")
    .select("report")
    .where("world_id", "=", ctx.worldId)
    .where("stage", "=", stage)
    .where("report", "is not", null)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  return (run?.report ?? null) as T | null;
}

const windowPhrases = (failures: string[]) =>
  failures.map((f) => /^window[: ](\d+)/.exec(f)?.[1]).filter((n): n is string => n !== undefined).map((n) => `part ${Number(n) + 1} of the book`);

export const STAGE_DEFS: StageDef[] = [
  {
    name: "survey",
    needs: [],
    retryUnread: false,
    run: async (ctx) => {
      // A survey that finished (its report was written with its work) is not made twice.
      const report = (await finishedReport<{ calls: { windowsWithoutOutput: { window: number }[] } }>(ctx, "survey")) ?? (await runSurvey(ctx.db, { worldId: ctx.worldId, reuseRunIds: await earlierRuns(ctx, "survey", true), log: ctx.log, fence: ctx.fence }));
      return { unread: report.calls.windowsWithoutOutput.map((w) => `part ${w.window + 1} of the book`) };
    },
  },
  {
    name: "profile",
    needs: ["survey"],
    retryUnread: false,
    run: async (ctx) => {
      const report = (await finishedReport<{ failures: string[] }>(ctx, "profile")) ?? (await draftProfile(ctx.db, { worldId: ctx.worldId, reuseRunIds: await earlierRuns(ctx, "profile", true), log: ctx.log, fence: ctx.fence }));
      return { unread: windowPhrases(report.failures) };
    },
  },
  {
    name: "relationships",
    needs: ["survey"],
    retryUnread: true,
    run: (ctx) => extractionRun(ctx, "relationships", (parts, reuseRunIds) => extractRelationships(ctx.db, { worldId: ctx.worldId, parts, reuseRunIds, log: ctx.log, fence: ctx.fence })),
  },
  {
    name: "frame",
    needs: ["survey"],
    retryUnread: false,
    run: async (ctx) => {
      const report = (await finishedReport<{ failures: string[] }>(ctx, "frame")) ?? (await draftFrame(ctx.db, { worldId: ctx.worldId, reuseRunIds: await earlierRuns(ctx, "frame"), log: ctx.log, fence: ctx.fence }));
      return { unread: windowPhrases(report.failures) };
    },
  },
  {
    name: "facts",
    needs: ["survey", "frame"],
    retryUnread: true,
    run: (ctx) => extractionRun(ctx, "facts", (parts, reuseRunIds) => extractFacts(ctx.db, { worldId: ctx.worldId, parts, reuseRunIds, log: ctx.log, fence: ctx.fence })),
  },
  {
    name: "chronology",
    needs: ["facts"],
    retryUnread: false,
    run: async (ctx) => {
      // Placing is for events the book tells after the fact that are not yet placed; with none there is nothing to do.
      const state = await currentState(ctx.db, ctx.worldId);
      if (!Object.values(state.events).some((e) => e.told === "recalled" && !e.placed)) return { unread: [] };
      await placeRecalled(ctx.db, { worldId: ctx.worldId, reuseRunIds: await earlierRuns(ctx, "order"), log: ctx.log, fence: ctx.fence });
      return { unread: [] };
    },
  },
  {
    name: "derive",
    needs: ["facts", "relationships"],
    retryUnread: true,
    run: async (ctx) => {
      const report = await derive(ctx.db, { worldId: ctx.worldId, reuseRunIds: await earlierRuns(ctx, "derive"), log: ctx.log, fence: ctx.fence });
      return { unread: report.failures.map((f) => (f.startsWith("material:") ? "the ways in and unsettled matters" : `the write-up of ${f.split(":")[0]}`)) };
    },
  },
  {
    name: "speech",
    needs: ["derive"],
    retryUnread: false,
    run: async (ctx) => {
      const runs = await earlierRuns(ctx, "speech");
      const { report } = await draftSpeechSamples(ctx.db, { worldId: ctx.worldId, reuseRunIds: runs, log: ctx.log });
      // Samples are an extra: what could not be read is logged, not shown as a gap in the book.
      if (report.failedWindows.length) ctx.log(`speech: ${report.failedWindows.length} of ${report.windows} windows not read: ${report.failedWindows.slice(0, 3).join("; ")}`);
      return { unread: [], changed: report.written > 0 };
    },
  },
  {
    name: "looks",
    needs: ["profile"],
    retryUnread: false,
    run: async (ctx) => {
      const kept = await ctx.db.selectFrom("build_job").select(sql<unknown>`report -> 'looks'`.as("looks")).where("id", "=", ctx.jobId).executeTakeFirst();
      if (kept?.looks && parseLookDrafts(kept.looks).candidates.length) return { unread: [] };
      const { drafts } = await draftWorldLooks(ctx.db, ctx.worldId, { reuseRunIds: await earlierRuns(ctx, "look.draft", true), log: ctx.log, fence: ctx.fence });
      if (!drafts.candidates.length) {
        throw new Error(`none of the drafted looks passed the checks: ${drafts.dropped.map((d) => `${d.name}: ${d.problems.join(" ")}`).join("; ") || "none were drafted"}`);
      }
      await ctx.keep("looks", drafts);
      return { unread: [] };
    },
  },
];

/**
 * A world and its source, as scripts/survey.ts makes them, owned by whoever owns the book (nobody, for a book with no owner).
 * `commit` runs last in the same transaction: when it throws, no world is kept.
 */
export async function createWorldFor(db: Db, workId: string, commit?: (trx: Transaction<DB>, worldId: string) => Promise<void>): Promise<string> {
  const worldId = randomUUID();
  await db.transaction().execute(async (trx) => {
    // Read inside the transaction that makes the world, so the owner copied is the book's owner at that moment.
    const work = await trx.selectFrom("work").select(["id", "title", "owner_id"]).where("id", "=", workId).executeTakeFirstOrThrow();
    await trx.insertInto("world").values({ id: worldId, name: work.title, owner_id: work.owner_id }).execute();
    await trx.insertInto("world_source").values({ world_id: worldId, work_id: work.id, publication_order: 1, in_world_order: 1 }).execute();
    await commit?.(trx, worldId);
  });
  return worldId;
}
