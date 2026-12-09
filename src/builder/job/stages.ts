// The builder's stages, in the order a world is built, as the runner chains them. Each stage here only calls the stage's
// own code with the world's id: no stage knows which book it reads.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { extractFacts } from "@/src/builder/facts/run";
import { placeRecalled } from "@/src/builder/facts/order";
import { draftFrame } from "@/src/builder/frame/run";
import { derive } from "@/src/builder/derive/run";
import { draftProfile } from "@/src/builder/profile/run";
import { extractRelationships } from "@/src/builder/relationships/run";
import { runSurvey } from "@/src/builder/survey/run";
import { draftWorldLooks } from "@/src/looks/draft";
import { currentState } from "@/src/world/edits";
import { loadColumns } from "@/src/viewer/map";
import type { StageName } from "./names";

export interface StageContext {
  db: Db;
  worldId: string;
  jobId: string;
  log: (message: string) => void;
  /** Keeps something a stage made that has no table of its own, in the job's report. */
  keep: (key: string, value: unknown) => Promise<void>;
}

export interface StageResult {
  /** What could not be read, in plain words ("chapter XIV"), after the stage did what it could. */
  unread: string[];
}

export interface StageDef {
  name: StageName;
  /** Stages whose work this one reads: it waits until they are done or done as far as they could. */
  needs: StageName[];
  /** Whether a run that left things unread is worth running again at the end. */
  retryUnread: boolean;
  /** True when the world already holds this stage's work, so a resumed job does not make it twice. */
  finished?: (ctx: StageContext) => Promise<boolean>;
  run: (ctx: StageContext) => Promise<StageResult>;
}

/** The runs a stage has made on this world, whether or not they finished: their stored calls are reused. */
async function earlierRuns(ctx: StageContext, stage: string): Promise<string[]> {
  const rows = await ctx.db.selectFrom("builder_run").select("id").where("world_id", "=", ctx.worldId).where("stage", "=", stage).execute();
  return rows.map((r) => r.id);
}

const SECTION_WORD = /^(chapter|book|part|volume|stave|letter|section|episode)\b/i;

/** A division's heading as a phrase: "CHAPTER XIV." reads "chapter XIV". */
export function chapterPhrase(label: string): string {
  const clean = label.replace(/[\s.:;,]+$/, "").trim();
  return SECTION_WORD.test(clean) ? clean.replace(SECTION_WORD, (w) => w.toLowerCase()) : `"${clean}"`;
}

/** The parts a stage's failure messages name ("<part address>#<n>: ...") as phrases, once each, in book order. */
async function unreadPhrases(ctx: StageContext, failures: string[]): Promise<string[]> {
  const { columns } = await loadColumns(ctx.db, ctx.worldId);
  const named = new Set(failures.map((f) => /^(.+?)#\d+/.exec(f)?.[1]).filter((a): a is string => !!a));
  return columns.filter((c) => named.has(c.address)).map((c) => chapterPhrase(c.label));
}

/** Parts that have no proposals from this stage: the ones a resumed or retried run still has to read. */
async function partsWithoutProposals(ctx: StageContext, stage: string): Promise<number[]> {
  const { columns } = await loadColumns(ctx.db, ctx.worldId);
  const done = await ctx.db.selectFrom("proposal").select("unit").distinct().where("world_id", "=", ctx.worldId).where("stage", "=", stage).execute();
  const read = new Set(done.map((d) => /^(?:[a-z]+:)?(.+?)#\d+/.exec(d.unit)?.[1]).filter((a): a is string => !!a));
  return columns.filter((c) => !read.has(c.address)).map((c) => c.index);
}

const windowPhrases = (failures: string[]) =>
  failures.map((f) => /^window[: ](\d+)/.exec(f)?.[1]).filter((n): n is string => n !== undefined).map((n) => `part ${Number(n) + 1} of the book`);

export const STAGE_DEFS: StageDef[] = [
  {
    name: "survey",
    needs: [],
    retryUnread: false,
    finished: async ({ db, worldId }) => Boolean(await db.selectFrom("entity").select("id").where("world_id", "=", worldId).executeTakeFirst()),
    run: async (ctx) => {
      const report = await runSurvey(ctx.db, { worldId: ctx.worldId, log: ctx.log });
      return { unread: report.calls.windowsWithoutOutput.map((w) => `part ${w.window + 1} of the book`) };
    },
  },
  {
    name: "profile",
    needs: ["survey"],
    retryUnread: false,
    finished: async ({ db, worldId }) => {
      const row = await db.selectFrom("world_profile").select("profile").where("world_id", "=", worldId).executeTakeFirst();
      return Boolean(row && Object.keys(row.profile as object).length);
    },
    run: async (ctx) => ({ unread: windowPhrases((await draftProfile(ctx.db, { worldId: ctx.worldId, log: ctx.log })).failures) }),
  },
  {
    name: "relationships",
    needs: ["survey"],
    retryUnread: true,
    run: async (ctx) => {
      const parts = await partsWithoutProposals(ctx, "relationships");
      if (!parts.length) return { unread: [] };
      const report = await extractRelationships(ctx.db, { worldId: ctx.worldId, parts, reuseRunIds: await earlierRuns(ctx, "relationships"), log: ctx.log });
      return { unread: await unreadPhrases(ctx, report.failures) };
    },
  },
  {
    name: "frame",
    needs: ["survey"],
    retryUnread: false,
    finished: async ({ db, worldId }) => {
      const state = await currentState(db, worldId);
      return Object.keys(state.rules).length > 0 || Object.keys(state.links).length > 0;
    },
    run: async (ctx) => {
      const report = await draftFrame(ctx.db, { worldId: ctx.worldId, reuseRunIds: await earlierRuns(ctx, "frame"), log: ctx.log });
      return { unread: windowPhrases(report.failures) };
    },
  },
  {
    name: "facts",
    needs: ["survey", "frame"],
    retryUnread: true,
    run: async (ctx) => {
      const parts = await partsWithoutProposals(ctx, "facts");
      if (!parts.length) return { unread: [] };
      const report = await extractFacts(ctx.db, { worldId: ctx.worldId, parts, reuseRunIds: await earlierRuns(ctx, "facts"), log: ctx.log });
      return { unread: await unreadPhrases(ctx, report.failures) };
    },
  },
  {
    name: "chronology",
    needs: ["facts"],
    retryUnread: false,
    finished: async ({ db, worldId }) => !Object.values((await currentState(db, worldId)).events).some((e) => e.told === "recalled" && !e.placed),
    run: async (ctx) => {
      await placeRecalled(ctx.db, { worldId: ctx.worldId, reuseRunIds: await earlierRuns(ctx, "order"), log: ctx.log });
      return { unread: [] };
    },
  },
  {
    name: "derive",
    needs: ["facts"],
    retryUnread: true,
    run: async (ctx) => {
      const report = await derive(ctx.db, { worldId: ctx.worldId, reuseRunIds: await earlierRuns(ctx, "derive"), log: ctx.log });
      return { unread: report.failures.map((f) => (f.startsWith("material:") ? "the ways in and unsettled matters" : `the write-up of ${f.split(":")[0]}`)) };
    },
  },
  {
    name: "looks",
    needs: ["profile"],
    retryUnread: false,
    finished: async ({ db, jobId }) => {
      const row = await db.selectFrom("build_job").select(sql<boolean>`report -> 'looks' is not null`.as("kept")).where("id", "=", jobId).executeTakeFirst();
      return Boolean(row?.kept);
    },
    run: async (ctx) => {
      const { drafts } = await draftWorldLooks(ctx.db, ctx.worldId, { log: ctx.log });
      await ctx.keep("looks", drafts);
      return { unread: [] };
    },
  },
];

/** A world and its source, as scripts/survey.ts makes them. */
export async function createWorldFor(db: Db, workId: string): Promise<string> {
  const work = await db.selectFrom("work").select(["id", "title"]).where("id", "=", workId).executeTakeFirstOrThrow();
  const worldId = randomUUID();
  await db.transaction().execute(async (trx) => {
    await trx.insertInto("world").values({ id: worldId, name: work.title }).execute();
    await trx.insertInto("world_source").values({ world_id: worldId, work_id: work.id, publication_order: 1, in_world_order: 1 }).execute();
  });
  return worldId;
}
