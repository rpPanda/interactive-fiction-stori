// The rest of the survey: the world's own link types and its rules, from notes taken window by window and one combining
// call. Runs before facts are extracted, so extraction can use the links it declares.
import { randomUUID } from "node:crypto";
import type { Fence } from "@/src/builder/job/stages";
import type { Db } from "@/src/db";
import { callOrReuse, pool } from "@/src/builder/extract/common";
import { DEFAULT_BUDGET_TOKENS, paragraphWindows } from "@/src/builder/profile/run";
import { appendInTransaction, loadOperations, type NewOperation } from "@/src/world/log";
import { CORE_LINKS, LINK_NAME, PASSAGES_MAX, TEXT_MAX, type OperationBody } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { replay } from "@/src/world/reducer";
import { currentState } from "@/src/world/edits";
import { frameCombinePrompt, frameObservePrompt, type FrameWindowOutput } from "./prompt";

export const STAGE = "frame";

export interface FrameOptions {
  worldId: string;
  reuseRunIds?: string[];
  concurrency?: number;
  log?: (message: string) => void;
  fence?: Fence;
}

export async function draftFrame(db: Db, options: FrameOptions) {
  const log = options.log ?? (() => {});
  const started = performance.now();
  const state = await currentState(db, options.worldId);
  if (Object.keys(state.rules).length || Object.keys(state.links).length) throw new Error("this world already has rules or declared links; edit them instead");
  const rows = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .innerJoin("work", "work.id", "block.work_id")
    .select(["block.address", "block.text", "work.title"])
    .where("world_source.world_id", "=", options.worldId)
    .where("block.kind", "=", "paragraph")
    .orderBy("world_source.in_world_order")
    .orderBy("block.position")
    .execute();
  const paragraphs = rows.filter((r) => r.address).map((r) => ({ address: r.address!, text: r.text, workTitle: r.title }));
  const windows = paragraphWindows(paragraphs, DEFAULT_BUDGET_TOKENS);
  const links = Object.entries(CORE_LINKS).map(([name, l]) => `${name} | ${l.label} | ${l.from.join(", ")} -> ${l.to.join(", ")}`);
  const runId = randomUUID();
  await db
    .insertInto("builder_run")
    .values({ id: runId, world_id: options.worldId, stage: STAGE, params: JSON.stringify({ prompts: [frameObservePrompt.id, frameObservePrompt.version, frameCombinePrompt.id, frameCombinePrompt.version] }) })
    .execute();
  log(`run ${runId}: ${windows.length} windows`);

  let cost = 0;
  const failures: string[] = [];
  const reuse = options.reuseRunIds ?? [];
  const outputs = await pool(
    windows.map((w, i) => ({ w, i })),
    options.concurrency ?? 6,
    async ({ w, i }) => {
      const result = await callOrReuse({ db, stage: STAGE, tier: "strong", runId, unit: `window:${i}` }, frameObservePrompt, {
        workTitle: w[0].workTitle,
        windowIndex: i,
        windowCount: windows.length,
        links,
        paragraphs: w.map((p) => p.text),
      }, reuse);
      if (!result.ok) {
        failures.push(`window ${i}: ${result.error}`);
        return null;
      }
      cost += result.costUsd ?? 0;
      return result.output;
    },
  );

  // Evidence ids are "w<window>.<paragraph>"; only ids that resolve to a paragraph of that window survive.
  const evidence = new Map<string, string>();
  const notes: string[] = [];
  outputs.forEach((output: FrameWindowOutput | null, w) => {
    for (const o of output?.observations ?? []) {
      const ids = o.paragraphs.filter((n) => n >= 1 && n <= windows[w].length).map((n) => `w${w + 1}.${n}`);
      for (const id of ids) evidence.set(id, windows[w][Number(id.split(".")[1]) - 1].address);
      notes.push(`${ids.join(",") || "-"} | ${o.topic} | ${o.note}`);
    }
  });
  if (!notes.length) throw new Error(`no observations: ${failures.join("; ")}`);
  const combined = await callOrReuse(
    { db, stage: STAGE, tier: "strong", runId, unit: "combine" },
    frameCombinePrompt,
    { workTitles: [...new Set(paragraphs.map((p) => p.workTitle))].join(", "), links, observations: notes },
    reuse,
  );
  if (!combined.ok) throw new Error(`combine failed: ${combined.error}`);
  cost += combined.costUsd ?? 0;

  const dropped: string[] = [];
  const resolve = (ids: string[]) => {
    const out: string[] = [];
    for (const id of ids) {
      const address = evidence.get(id.trim());
      if (!address) dropped.push(id);
      else if (!out.includes(address) && out.length < PASSAGES_MAX) out.push(address);
    }
    return out;
  };
  const declared = combined.output.links
    .map((l) => ({ ...l, name: l.name.trim().toLowerCase(), label: l.label.trim().slice(0, 60) }))
    .filter((l, i, all) => LINK_NAME.test(l.name) && !Object.hasOwn(CORE_LINKS, l.name) && l.from.length && l.to.length && l.label && all.findIndex((x) => x.name === l.name) === i)
    .slice(0, 6);
  const bodies: OperationBody[] = [
    ...(declared.length ? [{ kind: "vocab.declare" as const, links: declared }] : []),
    ...combined.output.rules
      .filter((r) => r.text.trim())
      .map((r) => ({ kind: "world.rule.set" as const, ruleId: randomUUID(), text: r.text.trim().slice(0, TEXT_MAX), binding: r.binding, passages: resolve(r.evidence) })),
  ];
  const ops: NewOperation[] = bodies.map((body) => ({ body, layer: "extracted", actor: STAGE }));
  // Checked again under the world lock: a frame drafted meanwhile, or rules added by hand, are not doubled. The report is
  // written in the same transaction as the rules, so a rerun never finds rules without the report that marks them done.
  const report = await db.transaction().execute(async (trx) => {
    await options.fence?.(trx);
    await trx.selectFrom("world").select("id").where("id", "=", options.worldId).forUpdate().executeTakeFirstOrThrow();
    const now = replay(await loadOperations(trx, options.worldId));
    if (Object.keys(now.rules).length || Object.keys(now.links).length) throw new Error("this world gained rules or declared links while the frame was drafted; nothing was added");
    const appended = await appendInTransaction(trx, options.worldId, ops);
    const summary = {
      windows: windows.length,
      observations: notes.length,
      failures,
      links: declared.map((l) => l.name),
      rules: combined.output.rules.length,
      applied: appended.applied.length,
      rejected: appended.rejected.map((r) => ({ kind: ops[r.index].body.kind, reason: r.reason })),
      droppedEvidence: dropped,
      costUsd: Number(cost.toFixed(4)),
      wallSeconds: Math.round((performance.now() - started) / 1000),
      stateHash: (await projectInTransaction(trx, options.worldId)).hash,
    };
    await trx.updateTable("builder_run").set({ report: JSON.stringify(summary) }).where("id", "=", runId).execute();
    return summary;
  });
  return { runId, ...report };
}
