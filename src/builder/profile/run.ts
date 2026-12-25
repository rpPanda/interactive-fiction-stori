// Drafts a world's profile, voice and devices from its books: one call per window, then one call that combines the notes.
import { randomUUID } from "node:crypto";
import { LeaseLost } from "@/src/builder/job/types";
import type { Fence } from "@/src/builder/job/stages";
import { storedCall } from "@/src/builder/extract/common";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { estimateTokens } from "@/src/builder/survey/windows";
import { appendInTransaction, type NewOperation } from "@/src/world/log";
import { PASSAGES_MAX, TEXT_MAX } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { setAnchor } from "@/src/builder/anchor/run";
import { combinePrompt, observePrompt, type WindowOutput } from "./prompt";

const STAGE = "profile";
export const DEFAULT_BUDGET_TOKENS = 16_000;

interface Paragraph {
  address: string;
  text: string;
  workTitle: string;
}

/** Consecutive paragraphs, cut at paragraph boundaries to fit the budget. Pure. */
export function paragraphWindows(paragraphs: Paragraph[], budgetTokens: number): Paragraph[][] {
  const windows: Paragraph[][] = [];
  let current: Paragraph[] = [];
  let tokens = 0;
  for (const p of paragraphs) {
    const t = estimateTokens(p.text) + 4;
    if (current.length && (tokens + t > budgetTokens || current[0].workTitle !== p.workTitle)) {
      windows.push(current);
      current = [];
      tokens = 0;
    }
    current.push(p);
    tokens += t;
  }
  if (current.length) windows.push(current);
  return windows;
}

async function pool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await fn(items[i], i);
      }
    }),
  );
  return results;
}

export interface ProfileOptions {
  worldId: string;
  budgetTokens?: number;
  concurrency?: number;
  /** Earlier interrupted runs: a call one of them recorded with the same request is not made again. */
  reuseRunIds?: string[];
  log?: (message: string) => void;
  fence?: Fence;
}

export async function draftProfile(db: Db, options: ProfileOptions) {
  const log = options.log ?? (() => {});
  const started = performance.now();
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
  const windows = paragraphWindows(paragraphs, options.budgetTokens ?? DEFAULT_BUDGET_TOKENS);
  const runId = randomUUID();
  await db
    .insertInto("builder_run")
    .values({
      id: runId,
      world_id: options.worldId,
      stage: STAGE,
      params: JSON.stringify({ budgetTokens: options.budgetTokens ?? DEFAULT_BUDGET_TOKENS, prompts: [observePrompt.id, observePrompt.version, combinePrompt.id, combinePrompt.version] }),
    })
    .execute();
  log(`run ${runId}: ${windows.length} windows`);

  let cost = 0;
  const failures: string[] = [];
  const outputs = await pool(windows, options.concurrency ?? 6, async (window, i) => {
    const input = { workTitle: window[0].workTitle, windowIndex: i, windowCount: windows.length, paragraphs: window.map((p) => p.text) };
    const unit = `window:${i}`;
    const result = (await storedCall(db, observePrompt, input, options.reuseRunIds ?? [], unit)) ?? (await callStructured({ db, stage: STAGE, tier: "strong", runId, unit }, observePrompt, input));
    log(`  window ${i + 1}/${windows.length}: ${result.ok ? `${result.output.observations.length} notes` : `failed: ${result.error}`}`);
    if (!result.ok) {
      failures.push(`window ${i}: ${result.error}`);
      return null;
    }
    cost += result.costUsd ?? 0;
    return result.output;
  });

  // Evidence ids are "w<window>.<paragraph>"; only ids that resolve to a paragraph of that window survive.
  const evidence = new Map<string, string>();
  const notes: string[] = [];
  outputs.forEach((output: WindowOutput | null, w) => {
    for (const o of output?.observations ?? []) {
      const ids = o.paragraphs.filter((n) => n >= 1 && n <= windows[w].length).map((n) => `w${w + 1}.${n}`);
      for (const id of ids) evidence.set(id, windows[w][Number(id.split(".")[1]) - 1].address);
      notes.push(`${ids.join(",") || "-"} | ${o.topic}${o.device ? ` (${o.device})` : ""} | ${o.note}`);
    }
  });
  if (!notes.length) throw new Error(`no observations: ${failures.join("; ")}`);

  const combineInput = { workTitles: [...new Set(paragraphs.map((p) => p.workTitle))].join(", "), observations: notes };
  const combined = (await storedCall(db, combinePrompt, combineInput, options.reuseRunIds ?? [], "combine")) ?? (await callStructured({ db, stage: STAGE, tier: "strong", runId, unit: "combine" }, combinePrompt, combineInput));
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
  const text = (t: string) => t.trim().slice(0, TEXT_MAX);
  const seen = new Set<string>();
  const once = (key: string) => (seen.has(key) ? false : (seen.add(key), true));
  const ops: NewOperation[] = [
    ...combined.output.profile
      .filter((l) => once(`p:${l.key}`))
      .map((l): NewOperation => ({ body: { kind: "world.profile.set", field: l.key, text: text(l.text), passages: resolve(l.evidence) }, layer: "extracted", actor: STAGE })),
    ...combined.output.voice
      .filter((l) => once(`v:${l.key}`))
      .map((l): NewOperation => ({ body: { kind: "world.voice.set", aspect: l.key, text: text(l.text), passages: resolve(l.evidence) }, layer: "extracted", actor: STAGE })),
    ...combined.output.devices.map(
      (d): NewOperation => ({
        body: { kind: "world.device.set", deviceId: randomUUID(), name: d.name.trim().slice(0, 120), text: text(d.text), passages: resolve(d.evidence) },
        layer: "extracted",
        actor: STAGE,
      }),
    ),
  ];
  // The anchor is the book's own cadence and a passage that shows it: code only, so it cannot fail the profile. It is set
  // first and on its own; the operations and their report then commit together.
  const anchor = await setAnchor(db, options.worldId, options.fence).catch((e: unknown) => {
    if (e instanceof LeaseLost) throw e;
    return { set: false as const, reason: e instanceof Error ? e.message : String(e) };
  });
  const report = await db.transaction().execute(async (trx) => {
    await options.fence?.(trx);
    const result = await appendInTransaction(trx, options.worldId, ops);
    const { hash } = await projectInTransaction(trx, options.worldId);
    const summary = {
      windows: windows.length,
      observations: notes.length,
      failures,
      applied: result.applied.length,
      rejected: result.rejected.map((r) => ({ kind: ops[r.index].body.kind, reason: r.reason })),
      droppedEvidence: dropped,
      costUsd: Number(cost.toFixed(4)),
      wallSeconds: Math.round((performance.now() - started) / 1000),
      stateHash: hash,
    };
    await trx.updateTable("builder_run").set({ report: JSON.stringify(summary) }).where("id", "=", runId).execute();
    return summary;
  });
  log(anchor.set ? `anchor: ${anchor.paragraphs} paragraphs, ${anchor.words} words` : `no anchor: ${anchor.reason}`);
  return { runId, ...report };
}
