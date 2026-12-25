// What the building page shows: stage states, chapters read, minutes, money, and the people found so far. Read-only.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { loadColumns } from "@/src/viewer/map";
import type { RightsAnswer } from "@/src/corpus/upload";
import { estimateStage } from "./estimate";
import { CALL_STAGE, STAGES, type StageName } from "./names";
import type { BuildJobSummary, JobRecord, JobStatus, JobView, StageView } from "./types";

/** The stages that read a chapter at a time, and the units their calls are made under. */
const BY_CHAPTER: Partial<Record<StageName, string>> = { relationships: "extract:", facts: "facts:" };

const addressOf = (unit: string) => unit.replace(/^[a-z]+:/, "").replace(/#\d+.*$/, "");

/** Chapters a stage has read: those it has a stored call or a proposal for, in this world, from this or an earlier run. */
async function chaptersRead(db: Db, worldId: string, stage: StageName): Promise<number> {
  const prefix = BY_CHAPTER[stage]!;
  const calls = await db
    .selectFrom("model_call")
    .innerJoin("builder_run", "builder_run.id", "model_call.run_id")
    .select("model_call.unit")
    .distinct()
    .where("builder_run.world_id", "=", worldId)
    .where("model_call.stage", "=", CALL_STAGE[stage])
    .where("model_call.unit", "like", `${prefix}%`)
    .where("model_call.error", "is", null)
    .execute();
  const proposals = await db.selectFrom("proposal").select("unit").distinct().where("world_id", "=", worldId).where("stage", "=", stage).execute();
  return new Set([...calls.map((c) => addressOf(c.unit ?? "")), ...proposals.map((p) => addressOf(p.unit))]).size;
}

export function toSummary(row: {
  id: string;
  work_id: string;
  world_id: string | null;
  status: string;
  stage: string | null;
  cap_usd: string;
  rights_answer: string;
  error: string | null;
  created_at: Date;
  finished_at: Date | null;
}): BuildJobSummary {
  return {
    id: row.id,
    workId: row.work_id,
    worldId: row.world_id,
    status: row.status as JobStatus,
    stage: row.stage as StageName | null,
    capUsd: Number(row.cap_usd),
    rightsAnswer: row.rights_answer as RightsAnswer,
    error: row.error,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

export async function jobProgress(db: Db, jobId: string): Promise<JobView | null> {
  const row = await db
    .selectFrom("build_job")
    .selectAll()
    .select(sql<boolean>`lease_until is not null and lease_until > clock_timestamp()`.as("held"))
    .where("id", "=", jobId)
    .executeTakeFirst();
  if (!row) return null;
  const summary = toSummary(row);
  const record = (row.progress ?? {}) as JobRecord;
  const work = await db.selectFrom("work").select("report").where("id", "=", row.work_id).executeTakeFirstOrThrow();
  const words = (work.report as { paragraphWords?: number }).paragraphWords ?? 0;

  const spentRows = row.world_id
    ? await db
        .selectFrom("model_call")
        .innerJoin("builder_run", "builder_run.id", "model_call.run_id")
        .select(["model_call.stage", sql<string>`coalesce(sum(model_call.cost_usd), 0)`.as("usd")])
        .where("builder_run.world_id", "=", row.world_id)
        .groupBy("model_call.stage")
        .execute()
    : [];
  const spentBy = new Map(spentRows.map((r) => [r.stage, Number(r.usd)]));
  const spentUsd = Number([...spentBy.values()].reduce((n, v) => n + v, 0).toFixed(4));

  const chapterTotal = row.world_id && Object.keys(BY_CHAPTER).some((s) => record[s as StageName]) ? (await loadColumns(db, row.world_id)).columns.length : 0;
  // A job that finished before a stage was added has no record of it, and nothing left to do.
  const stateOf = (stage: StageName) => record[stage]?.state ?? (summary.status === "done" ? "done" : "to_come");
  const stages: StageView[] = [];
  for (const stage of STAGES) {
    const r = record[stage];
    const state = stateOf(stage);
    // A job that paused or was stopped sits in the stage it did not get to finish.
    const waiting = state === "to_come" && summary.stage === stage && (summary.status === "paused" || summary.status === "stopped");
    const view = state === "done" ? "done" : state === "running" || waiting ? "now" : state === "failed" || (state === "partial" && r?.unread.length) ? "trouble" : "to_come";
    const estimate = estimateStage(stage, words);
    const spent = spentBy.get(CALL_STAGE[stage]) ?? 0;
    const finished = state === "done" || state === "partial";
    stages.push({
      stage,
      view,
      state,
      progress:
        BY_CHAPTER[stage] && row.world_id && chapterTotal && state !== "to_come"
          ? { done: state === "done" ? chapterTotal : Math.min(await chaptersRead(db, row.world_id, stage), chapterTotal), total: chapterTotal, unit: "chapters" }
          : null,
      unread: r?.unread ?? [],
      spentUsd: Number(spent.toFixed(4)),
      moreUsd: finished ? 0 : Number(Math.max(estimate.usd - spent, 0).toFixed(4)),
    });
  }
  const left = STAGES.filter((s) => !["done", "partial"].includes(stateOf(s)));
  const moreSeconds = left.reduce((n, s) => n + Math.max(estimateStage(s, words).seconds - (record[s]?.seconds ?? 0), 0), 0);
  const runningSince = STAGES.map((s) => record[s]).find((r) => r?.state === "running")?.startedAt;
  const seconds = STAGES.reduce((n, s) => n + (record[s]?.seconds ?? 0), 0) + (row.held && runningSince ? (Date.now() - Date.parse(runningSince)) / 1000 : 0);

  const people = row.world_id
    ? await db
        .selectFrom("entity")
        .select(["id", "name", "mention_count", "description"])
        .where("world_id", "=", row.world_id)
        .where("kind", "=", "character")
        .where("status", "=", "active")
        .orderBy("mention_count", "desc")
        .limit(8)
        .execute()
    : [];
  const kinds = row.world_id
    ? await db
        .selectFrom("entity")
        .select(["kind", sql<string>`count(*)`.as("n")])
        .where("world_id", "=", row.world_id)
        .where("status", "=", "active")
        .groupBy("kind")
        .execute()
    : [];
  const count = (kind: string) => Number(kinds.find((k) => k.kind === kind)?.n ?? 0);

  return {
    ...summary,
    stages,
    now: summary.stage,
    minutesSoFar: Math.round(seconds / 60),
    moreUsd: Number(stages.reduce((n, s) => n + s.moreUsd, 0).toFixed(2)),
    moreMinutes: Math.round(moreSeconds / 60),
    spentUsd,
    words,
    found: {
      people: people.map((p) => ({ id: p.id, name: p.name, mentions: p.mention_count, description: p.description })),
      counts: { character: count("character"), place: count("place"), faction: count("faction"), item: count("item") },
    },
    message: row.error,
    held: row.held,
  };
}
