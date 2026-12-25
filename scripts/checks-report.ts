// A free, read-only report of chapter check and repair calls from real story units.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { GoldenResult } from "@/eval/runner/report";
import { GoldenSet } from "@/eval/runner/golden";
import { makeTargets } from "@/eval/runner/targets";
import { createDb, type Db } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { outputCheckPrompt, outputRepairPrompt } from "@/src/story/checks/output";
import { checkClaimsPrompt, checkPrompt } from "@/src/story/memory/record";
import { narrowPrompt } from "@/src/story/memory/narrow";
import { consistencyPrompt } from "@/src/story/telling/gate";
import { repairPrompt } from "@/src/story/memory/repair";
import { developmentalNotesPrompt, developmentalRevisionPrompt } from "@/src/story/telling/developmental";
import { editorPrompt } from "@/src/story/telling/edit";
import { rewritePrompt, rewriteTellingPrompt } from "@/src/story/telling/prompt";

const ROOT = path.join(process.cwd(), "eval", "golden");

type PromptRef = { id: string; version: number };
export type StoredCall = {
  prompt_id: string;
  prompt_version: number;
  unit: string | null;
  error: string | null;
  finish_reason: string | null;
  parsed: unknown;
  raw_output: string | null;
  cost_usd: string | number | null;
  latency_ms: number;
};

type PromptSpec = {
  label: string;
  prompts: PromptRef[];
  kind: "check" | "repair" | "edit";
  found?: (parsed: unknown) => boolean;
  changed?: (call: StoredCall) => boolean;
  followedBy?: { prompt: PromptRef; checkSuffixes: string[]; repairSuffix: string };
};

const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const hasItems = (value: unknown, key: string) => {
  const items = object(value)?.[key];
  return Array.isArray(items) && items.length > 0;
};

const outputFound = (value: unknown) =>
  ["rating", "minorRomance", "secret"].some((key) => object(object(value)?.[key])?.found === true);

export const CHECK_PROMPTS: PromptSpec[] = [
  {
    label: "Ledger check",
    prompts: [checkPrompt, checkClaimsPrompt],
    kind: "check",
    found: (parsed) => hasItems(parsed, "contradictions"),
    followedBy: { prompt: repairPrompt, checkSuffixes: ["/check"], repairSuffix: "/repair" },
  },
  {
    label: "Narrow continuity check",
    prompts: [narrowPrompt],
    kind: "check",
    found: (parsed) => hasItems(parsed, "findings"),
    followedBy: { prompt: repairPrompt, checkSuffixes: ["/check"], repairSuffix: "/repair" },
  },
  {
    label: "Route consistency check",
    prompts: [consistencyPrompt],
    kind: "check",
    found: (parsed) => hasItems(parsed, "findings"),
    followedBy: { prompt: repairPrompt, checkSuffixes: ["/consistency"], repairSuffix: "/repair" },
  },
  {
    label: "Continuity repair",
    prompts: [repairPrompt],
    kind: "repair",
    changed: (call) => call.error === null && hasItems(call.parsed, "paragraphs"),
  },
  {
    label: "Output check",
    prompts: [outputCheckPrompt],
    kind: "check",
    found: outputFound,
    followedBy: { prompt: outputRepairPrompt, checkSuffixes: ["/check", "/recheck"], repairSuffix: "/repair" },
  },
  {
    label: "Output repair",
    prompts: [outputRepairPrompt],
    kind: "repair",
    changed: (call) => call.error === null && hasItems(call.parsed, "rewrites"),
  },
  {
    label: "Chapter editor",
    prompts: [editorPrompt],
    kind: "edit",
    found: (parsed) => hasItems(parsed, "faults"),
    changed: (call) => call.error === null && hasItems(call.parsed, "edits"),
  },
  {
    label: "Developmental notes",
    prompts: [developmentalNotesPrompt],
    kind: "check",
    found: (parsed) => hasItems(parsed, "notes"),
    followedBy: {
      prompt: developmentalRevisionPrompt,
      checkSuffixes: ["/developmental-notes"],
      repairSuffix: "/developmental-revision",
    },
  },
  {
    label: "Developmental revision",
    prompts: [developmentalRevisionPrompt],
    kind: "repair",
    changed: (call) => call.error === null && Boolean(call.raw_output?.trim()),
  },
  {
    label: "Stock-phrase repair",
    prompts: [rewritePrompt, rewriteTellingPrompt],
    kind: "repair",
    changed: (call) => call.error === null && hasItems(call.parsed, "rewrites"),
  },
];

export interface PromptSummary {
  spec: PromptSpec;
  calls: StoredCall[];
  observedVersions: number[];
  failed: number;
  timeouts: number;
  cutoffs: number;
  otherFailures: number;
  found: number | null;
  actions: number | null;
  actionLabel: "repairs followed" | "repair responses with changes" | "calls with accepted edits" | null;
  costUsd: number | null;
  medianMs: number | null;
}

const isTimeout = (error: string) => /\btimeout\b|\btimed out\b/i.test(error);
const isCutoff = (call: StoredCall) => call.finish_reason === "length" || call.error?.startsWith("truncated:") === true;
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function storyCalls(calls: StoredCall[], prompt: PromptRef): StoredCall[] {
  return calls.filter((call) => call.unit?.startsWith("story/") && call.prompt_id === prompt.id);
}

function repairedBases(calls: StoredCall[], relation: NonNullable<PromptSpec["followedBy"]>): Set<string> {
  return new Set(
    storyCalls(calls, relation.prompt)
      .flatMap((call) => (call.unit ? [call.unit] : []))
      .filter((unit) => unit.endsWith(relation.repairSuffix))
      .map((unit) => unit.slice(0, -relation.repairSuffix.length)),
  );
}

export function summarizeChecks(calls: StoredCall[], specs: PromptSpec[] = CHECK_PROMPTS): PromptSummary[] {
  return specs.map((spec) => {
    const matching = storyCalls(calls, spec.prompts[0]);
    const failedCalls = matching.filter((call) => call.error !== null);
    const timeouts = failedCalls.filter((call) => !isCutoff(call) && isTimeout(call.error!)).length;
    const cutoffs = failedCalls.filter(isCutoff).length;
    const foundCalls = spec.found ? matching.filter((call) => call.error === null && spec.found!(call.parsed)) : [];
    let actions: number | null = null;
    let actionLabel: PromptSummary["actionLabel"] = null;
    if (spec.followedBy) {
      const repairBases = repairedBases(calls, spec.followedBy);
      const repaired = new Set<string>();
      for (const call of foundCalls) {
        const unit = call.unit;
        const suffix = spec.followedBy.checkSuffixes.find((candidate) => unit?.endsWith(candidate));
        if (!unit || !suffix) continue;
        const base = unit.slice(0, -suffix.length);
        if (repairBases.has(base)) repaired.add(base);
      }
      actions = repaired.size;
      actionLabel = "repairs followed";
    } else if (spec.changed) {
      actions = matching.filter(spec.changed).length;
      actionLabel = spec.kind === "edit" ? "calls with accepted edits" : "repair responses with changes";
    }
    const priced = matching.every((call) => call.cost_usd !== null);
    return {
      spec,
      calls: matching,
      observedVersions: [...new Set(matching.map((call) => call.prompt_version))].sort((a, b) => a - b),
      failed: failedCalls.length,
      timeouts,
      cutoffs,
      otherFailures: failedCalls.length - timeouts - cutoffs,
      found: spec.found ? foundCalls.length : null,
      actions,
      actionLabel,
      costUsd: matching.length && priced ? matching.reduce((sum, call) => sum + Number(call.cost_usd), 0) : null,
      medianMs: median(matching.map((call) => call.latency_ms)),
    };
  });
}

type GoldenStatus = { set: string | null; version: number | null; note: string };

async function goldenStatuses(specs: PromptSpec[], root: string): Promise<Map<string, GoldenStatus>> {
  const targets = makeTargets(undefined as unknown as Db);
  const setByTarget = new Map<string, string[]>();
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(root, entry.name, "set.json");
    let set: ReturnType<typeof GoldenSet.parse>;
    try {
      set = GoldenSet.parse(JSON.parse(await readFile(file, "utf8")));
    } catch {
      continue;
    }
    setByTarget.set(set.target, [...(setByTarget.get(set.target) ?? []), set.id]);
  }

  const targetSets = new Map<string, string[]>();
  for (const targetId of Object.keys(targets)) {
    const setIds = setByTarget.get(targetId) ?? [];
    if (setIds.length) targetSets.set(targetId, setIds);
  }
  const promptSets = new Map<string, Set<string>>();
  for (const [targetId, target] of Object.entries(targets)) {
    for (const prompt of target.prompts()) {
      const key = `${prompt.id}\u0000${prompt.version}`;
      const sets = promptSets.get(key) ?? new Set<string>();
      for (const setId of targetSets.get(targetId) ?? []) sets.add(setId);
      promptSets.set(key, sets);
    }
  }

  const results = new Map<string, GoldenStatus>();
  for (const spec of specs) {
    const keys = spec.prompts.map((prompt) => `${prompt.id}\u0000${prompt.version}`);
    const setIds = [...new Set(keys.flatMap((key) => [...(promptSets.get(key) ?? [])]))];
    if (!setIds.length) {
      for (const key of keys) results.set(key, { set: null, version: null, note: "no test set" });
      continue;
    }
    const runs: { set: string; version: number; startedAt: string }[] = [];
    for (const setId of setIds) {
      let files: string[];
      try {
        files = await readdir(path.join(root, setId, "runs"));
      } catch {
        continue;
      }
      for (const file of files.filter((name) => name.endsWith(".json"))) {
        const result = GoldenResult.parse(JSON.parse(await readFile(path.join(root, setId, "runs", file), "utf8")));
        const prompt = result.prompts.find((item) => item.id === spec.prompts[0].id);
        if (prompt) runs.push({ set: setId, version: prompt.version, startedAt: result.startedAt });
      }
    }
    runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const latest = runs[0];
    if (!latest) {
      for (const key of keys) results.set(key, { set: setIds.join(", "), version: null, note: "set exists; no golden run yet" });
    } else {
      const note = spec.prompts.some((prompt) => latest.version === prompt.version)
        ? "tested at current version"
        : "not tested since it changed";
      for (const key of keys) results.set(key, { set: latest.set, version: latest.version, note });
    }
  }
  return results;
}

const percentage = (count: number, total: number) => (total ? `${((count / total) * 100).toFixed(0)}%` : "—");
const money = (amount: number | null) => (amount === null ? "unknown" : `$${amount.toFixed(4)}`);
const elapsed = (ms: number | null) => (ms === null ? "—" : `${Math.round(ms)} ms`);

export function renderChecksReport(days: number, summaries: PromptSummary[], goldens: Map<string, GoldenStatus>): string {
  const lines = [
    `Chapter checks and repairs · last ${days} days`,
    "Story calls only (unit starts story/). Failures include timeouts and cut-offs, shown separately.",
    "Found is successful calls with a non-empty finding; repairs are matched by chapter unit and may follow a different concurrent check.",
  ];
  for (const summary of summaries) {
    const { spec, calls, observedVersions, failed, timeouts, cutoffs, otherFailures, found, actions, actionLabel, costUsd, medianMs } = summary;
    const currentVersions = [...new Set(spec.prompts.map((prompt) => prompt.version))].sort((a, b) => a - b);
    const promptId = spec.prompts[0].id;
    const status =
      spec.prompts.map((prompt) => goldens.get(`${prompt.id}\u0000${prompt.version}`)).find(Boolean) ?? {
      set: null,
      version: null,
      note: "no test set",
    };
    const golden = status.version === null ? status.note : `v${status.version} (${status.set}); ${status.note}`;
    const finding = found === null ? "findings —" : `found ${found}/${calls.length - failed} successful calls (${percentage(found, calls.length - failed)})`;
    const action = actions === null ? "" : `; ${actionLabel} ${actions}`;
    const failure = `${failed} failed (${percentage(failed, calls.length)}; ${timeouts} timeouts, ${cutoffs} cut-offs, ${otherFailures} other)`;
    const warning = calls.length && failed / calls.length > 0.2 ? " — More than one in five calls failed." : "";
    const seen = observedVersions.length ? `; calls v${observedVersions.join("/")}` : "";
    lines.push(
      `${spec.label} · ${promptId} current v${currentVersions.join("/")} | golden ${golden}${seen} | ${calls.length} calls; ${failure} | ${finding}${action} | ${money(costUsd)} | median ${elapsed(medianMs)}${warning}`,
    );
  }
  return lines.join("\n");
}

export async function reportChecks(db: Db, days: number, root = ROOT): Promise<string> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const calls = await db
    .selectFrom("model_call")
    .select(["prompt_id", "prompt_version", "unit", "error", "finish_reason", "parsed", "raw_output", "cost_usd", "latency_ms"])
    .where("unit", "like", "story/%")
    .where("created_at", ">=", since)
    .execute();
  const summaries = summarizeChecks(calls);
  return renderChecksReport(days, summaries, await goldenStatuses(CHECK_PROMPTS, root));
}

async function main() {
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { days: { type: "string", default: "7" } } });
  const days = Number(values.days);
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error("--days must be a whole number from 1 to 3650");

  const db = createDb();
  try {
    const report = await db.transaction().setIsolationLevel("repeatable read").execute(async (trx) => {
      await sql`set transaction read only`.execute(trx);
      return reportChecks(trx as Db, days);
    });
    console.log(report);
  } finally {
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("checks-report.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
