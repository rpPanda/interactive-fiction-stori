// What every paid model call does around the call itself: ask the budget to admit it, record it, charge what may have
// been billed. callStructured, streamProse, embedTexts and each agent step use these, so the rules live once.
import { createHash, randomUUID } from "node:crypto";
import { APICallError, type LanguageModelUsage } from "ai";
import type { Db } from "@/src/db";
import { type BuildBudget, reserveFor, RunBudget } from "./budget";
import { costOf } from "./prices";
import type { ModelChoice } from "./providers";
import { redactSecrets } from "./redact";
import { currentKeyScope, currentReaderId } from "./scope";

/**
 * An upper bound on a request's input tokens: its UTF-8 bytes, since no token is shorter than a byte, plus a margin
 * for message framing. English runs about four bytes a token, so this overstates on purpose.
 */
export const tokenBound = (...parts: string[]) => parts.reduce((n, p) => n + Buffer.byteLength(p, "utf8"), 0) + 200;

/** A request the provider answered with an error was not billed; one that was cut off may have been. */
export const isRejected = (e: unknown) => APICallError.isInstance(e) && e.statusCode !== undefined;

/** What one attempt holds against the build's cap until it is recorded. */
export interface Admission {
  /** What was reserved; null when no budget is in force. */
  reserveUsd: number | null;
  /** The cost to record when the attempt reported none: what was reserved, unless the provider refused the request. */
  chargeUsd(model: string, usage: LanguageModelUsage | undefined, rejected: boolean): number | undefined;
  /** Counts what the attempt cost (the cost its row recorded) against a run's own cap, before the reservation is released. */
  settle(costUsd: number | null): void;
  release(): void;
}

function held(budget: BuildBudget | undefined, reserveUsd: number | null, release: (() => void) | null): Admission {
  return {
    reserveUsd,
    chargeUsd: (model, usage, rejected) =>
      !rejected && reserveUsd !== null && (usage === undefined || costOf(model, usage) === null) ? reserveUsd : undefined,
    settle: (costUsd) => {
      if (budget instanceof RunBudget) budget.note(costUsd ?? 0);
    },
    release: () => release?.(),
  };
}

/**
 * Admits one attempt of a priced model against the budget (when there is one), reserving its worst case: the input as
 * `tokenBound` gives it and the output ceiling. Throws BuildHalt when the cap would be passed. The caller releases it
 * once the attempt's own row is recorded.
 */
export async function admitCall(budget: BuildBudget | undefined, model: string, inputTokens: number, maxOutputTokens: number): Promise<Admission> {
  if (!budget) return held(undefined, null, null);
  const reserve = reserveFor(model, inputTokens, maxOutputTokens);
  if (reserve === null) throw new Error(`No price is known for ${model}, so what it costs cannot be kept to the cap.`);
  return held(budget, reserve, await budget.admit(reserve));
}

/**
 * Admits a call whose worst case is already known in dollars (an embedding request). A call the reader's key pays for
 * counts against every budget in force; one the site pays for counts only against a run's own cap, not a build's budget.
 */
export async function admitUsd(budget: BuildBudget | undefined, usd: number, payer: "reader" | "site" = "reader"): Promise<Admission> {
  if (!budget) return held(undefined, null, null);
  if (payer === "reader") return held(budget, usd, await budget.admit(usd));
  return budget instanceof RunBudget ? held(budget, usd, await budget.admitRuns(usd)) : held(undefined, null, null);
}

/** The hash a call is stored under: the model, its settings and the full request. A cache looks calls up by it. */
export const requestSha256 = (model: string, settings: object, request: object) =>
  createHash("sha256").update(JSON.stringify({ model, settings, ...request })).digest("hex");

export interface CallRecord {
  runId?: string;
  stage: string;
  unit?: string;
  promptId: string;
  promptVersion: number;
  choice: ModelChoice;
  request: Record<string, unknown>;
  rawOutput: string | null;
  parsed: unknown;
  finishReason: string | null;
  usage: LanguageModelUsage | undefined;
  latencyMs: number;
  attempt: number;
  fallbackUsed: boolean;
  error: string | null;
  /** The cost to record when the call reported none, for an attempt that may still have been billed. */
  chargeUsd?: number;
  /** More to keep in the row's settings (skill versions an agent had loaded); not part of the request hash. */
  settingsExtra?: Record<string, unknown>;
}

/** Writes one model_call row. Every call is recorded, including failures. */
export async function recordCall(db: Db, r: CallRecord): Promise<{ id: string; costUsd: number | null }> {
  const id = randomUUID();
  const costUsd = (r.usage ? costOf(r.choice.model, r.usage) : null) ?? r.chargeUsd ?? null;
  const settings = { reasoningEffort: r.choice.reasoningEffort };
  await db
    .insertInto("model_call")
    .values({
      id,
      run_id: r.runId ?? null,
      stage: r.stage,
      unit: r.unit ?? null,
      prompt_id: r.promptId,
      prompt_version: r.promptVersion,
      provider: r.choice.provider,
      model: r.choice.model,
      settings: JSON.stringify({ ...settings, ...r.settingsExtra }),
      request_sha256: requestSha256(r.choice.model, settings, r.request),
      request: JSON.stringify(r.request),
      raw_output: r.rawOutput,
      parsed: r.parsed === undefined ? null : JSON.stringify(r.parsed),
      finish_reason: r.finishReason,
      input_tokens: r.usage?.inputTokens ?? null,
      cached_input_tokens: r.usage?.inputTokenDetails.cacheReadTokens ?? null,
      cache_write_tokens: r.usage?.inputTokenDetails.cacheWriteTokens ?? null,
      output_tokens: r.usage?.outputTokens ?? null,
      reasoning_tokens: r.usage?.outputTokenDetails.reasoningTokens ?? null,
      cost_usd: costUsd === null ? null : costUsd.toFixed(6),
      latency_ms: r.latencyMs,
      attempt: r.attempt,
      fallback_used: r.fallbackUsed,
      error: r.error === null ? null : redactSecrets(r.error, currentKeyScope()?.apiKey),
      key_owner: r.choice.keyOwner ?? null,
      reader_id: currentReaderId(),
      site: process.env.SPEND_SITE || null,
    })
    .execute();
  return { id, costUsd };
}
