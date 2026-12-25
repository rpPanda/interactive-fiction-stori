import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Fence } from "@/src/builder/job/stages";
import { storedCall } from "@/src/builder/extract/common";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { RETENTION_TEXT_REMOVED } from "@/src/privacy/retention";
import { appendInTransaction, type NewOperation } from "@/src/world/log";
import { normalizeForMatch } from "@/src/world/mentions";
import { projectInTransaction } from "@/src/world/projection";
import { assembleSurvey, type SurveyAssembly } from "./assemble";
import { surveyPrompt, type SurveyInput, type SurveyOutput } from "./prompt";
import { buildWindows, type SurveyWindow } from "./windows";

export const DEFAULT_BUDGET_TOKENS = 16_000;
const STAGE = "survey";

export interface SurveyOptions {
  worldId: string;
  budgetTokens?: number;
  concurrency?: number;
  /** Use the stored model outputs of an earlier run instead of calling the model. */
  reuseRunId?: string;
  /** Earlier interrupted runs: a window one of them recorded with the same request is not called again. */
  reuseRunIds?: string[];
  log?: (message: string) => void;
  fence?: Fence;
}

async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i]);
      }
    }),
  );
  return results;
}

async function loadWindows(db: Db, worldId: string, budgetTokens: number): Promise<{ window: SurveyWindow; input: SurveyInput }[]> {
  const works = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["work.id", "work.title"])
    .where("world_source.world_id", "=", worldId)
    .orderBy("world_source.in_world_order")
    .execute();
  const out: { window: SurveyWindow; input: SurveyInput }[] = [];
  for (const work of works) {
    const divisions = await db
      .selectFrom("division")
      .select(["id", "parent_id", "level", "position", "address", "label"])
      .where("work_id", "=", work.id)
      .execute();
    const blocks = await db
      .selectFrom("block")
      .select(["division_id", "position", "kind", "text"])
      .where("work_id", "=", work.id)
      .execute();
    const windows = buildWindows(
      divisions.map((d) => ({ id: d.id, parentId: d.parent_id, level: d.level, position: d.position, address: d.address, label: d.label })),
      blocks.map((b) => ({ divisionId: b.division_id, position: b.position, kind: b.kind, text: b.text })),
      budgetTokens,
    );
    for (const w of windows) {
      const window = { ...w, index: out.length };
      out.push({ window, input: { workTitle: work.title, windowIndex: w.index, windowCount: windows.length, divisionLabels: w.labels, text: w.text } });
    }
  }
  return out;
}

const unitOf = (window: SurveyWindow) => `window:${window.index}`;

async function reusedOutputs(db: Db, runId: string, prepared: { window: SurveyWindow; input: SurveyInput }[]) {
  const calls = await db
    .selectFrom("model_call")
    .select(["unit", "parsed", "request", "raw_output", "prompt_version", sql<boolean>`request = '{}'::jsonb and raw_output is null and parsed is null`.as("retention_scrubbed")])
    .where("run_id", "=", runId)
    .where("stage", "=", STAGE)
    .where("error", "is", null)
    .execute();
  const byUnit = new Map(calls.map((c) => [c.unit, c]));
  const versions = [...new Set(calls.map((c) => c.prompt_version))];
  const outputs = prepared.map(({ window, input }) => {
    const call = byUnit.get(unitOf(window));
    if (!call) return null;
    if (call.retention_scrubbed) throw new Error(RETENTION_TEXT_REMOVED);
    if ((call.request as { prompt: string }).prompt !== surveyPrompt.render(input)) {
      throw new Error(`stored run ${runId} saw different text for ${unitOf(window)}; it cannot be reused`);
    }
    return call.parsed as SurveyOutput;
  });
  return { outputs, promptVersions: versions };
}

export async function runSurvey(db: Db, options: SurveyOptions) {
  const log = options.log ?? (() => {});
  const budgetTokens = options.budgetTokens ?? DEFAULT_BUDGET_TOKENS;
  const started = performance.now();
  const prepared = await loadWindows(db, options.worldId, budgetTokens);
  const reused = options.reuseRunId ? await reusedOutputs(db, options.reuseRunId, prepared) : null;
  const runId = randomUUID();
  await db
    .insertInto("builder_run")
    .values({
      id: runId,
      world_id: options.worldId,
      stage: STAGE,
      params: JSON.stringify({
        budgetTokens,
        promptId: surveyPrompt.id,
        promptVersions: reused ? reused.promptVersions : [surveyPrompt.version],
        reuseRunId: options.reuseRunId ?? null,
      }),
    })
    .execute();
  log(`run ${runId}: ${prepared.length} windows`);

  let outputs: (SurveyOutput | null)[];
  const failures: { window: number; error: string }[] = [];
  if (reused) {
    outputs = reused.outputs;
  } else {
    let done = 0;
    outputs = await pool(prepared, options.concurrency ?? 6, async ({ window, input }) => {
      const unit = unitOf(window);
      const result = (await storedCall(db, surveyPrompt, input, options.reuseRunIds ?? [], unit)) ?? (await callStructured({ db, stage: STAGE, tier: "strong", runId, unit }, surveyPrompt, input));
      done += 1;
      log(`  window ${window.index + 1}/${prepared.length} ${result.ok ? `${result.output.entities.length} entities` : `failed: ${result.error}`} (${done} done)`);
      if (!result.ok) {
        failures.push({ window: window.index, error: result.error });
        return null;
      }
      return result.output;
    });
  }

  const assembly = assembleSurvey(prepared.map((p) => p.window), outputs);
  const proposalIds = new Map<string, string>();
  const proposalRows = [
    ...assembly.candidates.map((c) => {
      const id = randomUUID();
      proposalIds.set(c.key, id);
      return { id, unit: unitOf(prepared[c.windowIndex].window), payload: c, status: "accepted" as const, reason: null };
    }),
    ...assembly.rejections.map((r) => ({
      id: randomUUID(),
      unit: unitOf(prepared[r.windowIndex].window),
      payload: r,
      status: "rejected" as const,
      reason: r.reason,
    })),
  ];
  const ops: NewOperation[] = assembly.entities.map((e) => ({
    body: {
      kind: "entity.add",
      entityId: e.entityId,
      entityKind: e.kind,
      name: e.name,
      description: e.description,
      aliases: e.aliases,
      sourceDivisions: e.sourceDivisions,
    },
    layer: "extracted",
    actor: STAGE,
    proposalId: proposalIds.get(e.candidateKeys[0]) ?? null,
  }));
  // The proposals, the entities they lead to and the report commit together, and only while this runner still holds the job.
  const report = await db.transaction().execute(async (trx) => {
    await options.fence?.(trx);
    for (let i = 0; i < proposalRows.length; i += 500) {
      await trx
        .insertInto("proposal")
        .values(
          proposalRows.slice(i, i + 500).map((p) => ({
            id: p.id,
            run_id: runId,
            world_id: options.worldId,
            stage: STAGE,
            unit: p.unit,
            payload: JSON.stringify(p.payload),
            status: p.status,
            reason: p.reason,
          })),
        )
        .execute();
    }
    const result = await appendInTransaction(trx, options.worldId, ops);
    for (const r of result.rejected) {
      const keys = assembly.entities[r.index].candidateKeys.map((k) => proposalIds.get(k)!).filter(Boolean);
      if (keys.length) await trx.updateTable("proposal").set({ status: "flagged", reason: r.reason }).where("id", "in", keys).execute();
    }
    const { hash } = await projectInTransaction(trx, options.worldId);
    const built = await buildReport(trx, {
      runId,
      usageRunId: options.reuseRunId ?? runId,
      worldId: options.worldId,
      windows: prepared.map((p) => p.window),
      assembly,
      failures,
      rejectedOps: result.rejected.map((r) => ({ name: assembly.entities[r.index].name, reason: r.reason })),
      appliedOps: result.applied.length,
      stateHash: hash,
      wallSeconds: Math.round((performance.now() - started) / 1000),
    });
    await trx.updateTable("builder_run").set({ report: JSON.stringify(built) }).where("id", "=", runId).execute();
    return built;
  });
  log(`appended ${report.operations.applied} operations, ${report.operations.rejected.length} rejected`);
  return report;
}

async function buildReport(
  db: Db,
  r: {
    runId: string;
    usageRunId: string;
    worldId: string;
    windows: SurveyWindow[];
    assembly: SurveyAssembly;
    failures: { window: number; error: string }[];
    rejectedOps: { name: string; reason: string }[];
    appliedOps: number;
    stateHash: string;
    wallSeconds: number;
  },
) {
  const calls = await db
    .selectFrom("model_call")
    .select(["input_tokens", "cached_input_tokens", "output_tokens", "reasoning_tokens", "cost_usd", "latency_ms", "error"])
    .where("run_id", "=", r.usageRunId)
    .execute();
  const sum = (f: (c: (typeof calls)[number]) => number | null) => calls.reduce((n, c) => n + (f(c) ?? 0), 0);

  const entities = await db
    .selectFrom("entity")
    .leftJoin("block", "block.id", "entity.first_block_id")
    .select(["entity.id", "entity.kind", "entity.name", "entity.mention_count", "block.text as first_text"])
    .where("entity.world_id", "=", r.worldId)
    .where("entity.status", "=", "active")
    .execute();
  const aliases = await db
    .selectFrom("entity_alias")
    .select(["entity_id", "alias", "ambiguous"])
    .where("world_id", "=", r.worldId)
    .execute();
  // The viewer shows each entity's first passage as its evidence: it must contain one of the entity's names.
  const firstPassageMisses = entities
    .filter((e) => {
      if (!e.first_text) return false;
      const text = normalizeForMatch(e.first_text).toLowerCase();
      const forms = [e.name, ...aliases.filter((a) => a.entity_id === e.id).map((a) => a.alias)];
      return !forms.some((f) => text.includes(normalizeForMatch(f).toLowerCase()));
    })
    .map((e) => `${e.kind}: ${e.name}`);
  const importance = new Map(r.assembly.entities.map((e) => [e.entityId, e.importance]));
  const characterRank = entities
    .filter((e) => e.kind === "character")
    .sort((a, b) => b.mention_count - a.mention_count)
    .map((e, i) => ({ ...e, rank: i + 1, importance: importance.get(e.id) }));
  const kinds = entities.reduce<Record<string, number>>((acc, e) => ({ ...acc, [e.kind]: (acc[e.kind] ?? 0) + 1 }), {});
  const proposedAliases = r.assembly.candidates.reduce((n, c) => n + c.aliases.length, 0) + r.assembly.droppedAliases.length;
  const nameOf = new Map(entities.map((e) => [e.id, e.name]));

  return {
    runId: r.runId,
    reusedRun: r.usageRunId !== r.runId ? r.usageRunId : null,
    stateHash: r.stateHash,
    windows: r.windows.length,
    windowTokens: r.windows.map((w) => w.estimatedTokens),
    calls: {
      count: calls.length,
      failed: calls.filter((c) => c.error).length,
      windowsWithoutOutput: r.failures,
      inputTokens: sum((c) => c.input_tokens),
      cachedInputTokens: sum((c) => c.cached_input_tokens),
      outputTokens: sum((c) => c.output_tokens),
      reasoningTokens: sum((c) => c.reasoning_tokens),
      costUsd: Number(sum((c) => (c.cost_usd === null ? null : Number(c.cost_usd))).toFixed(4)),
      slowestCallSeconds: Math.round(Math.max(0, ...calls.map((c) => c.latency_ms)) / 1000),
    },
    wallSeconds: r.wallSeconds,
    candidates: r.assembly.candidates.length,
    rejectedCandidates: r.assembly.rejections,
    aliases: {
      proposed: proposedAliases,
      dropped: r.assembly.droppedAliases.length,
      droppedByReason: r.assembly.droppedAliases.reduce<Record<string, number>>(
        (acc, d) => ({ ...acc, [d.reason]: (acc[d.reason] ?? 0) + 1 }),
        {},
      ),
      droppedList: r.assembly.droppedAliases,
      ambiguous: aliases.filter((a) => a.ambiguous).map((a) => ({ entity: nameOf.get(a.entity_id), alias: a.alias })),
    },
    entities: entities.length,
    entitiesByKind: kinds,
    operations: { applied: r.appliedOps, rejected: r.rejectedOps },
    zeroMentionEntities: entities.filter((e) => e.mention_count === 0).map((e) => `${e.kind}: ${e.name}`),
    firstPassageMisses,
    possibleMerges: r.assembly.possibleMerges,
    kindConflicts: r.assembly.kindConflicts,
    // Judged per window, so a major character of one story in an anthology is not held to the whole book.
    importanceDisagreements: r.assembly.candidates
      .filter(
        (c) =>
          c.kind === "character" &&
          ((c.importance === "major" && c.mentionsInWindow < 3) || (c.importance === "mentioned" && c.mentionsInWindow >= 10)),
      )
      .map((c) => ({ window: c.windowIndex, name: c.name, importance: c.importance, mentionsInWindow: c.mentionsInWindow })),
    topCharacters: characterRank.slice(0, 15).map((e) => ({ name: e.name, mentions: e.mention_count })),
  };
}

export type SurveyReport = Awaited<ReturnType<typeof runSurvey>>;
