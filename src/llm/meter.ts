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

/** Codes of a connection that never opened, so the request never went out: a connect timeout, a refused or unknown address. */
const NOT_SENT_CODES = new Set(["UND_ERR_CONNECT_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);

/**
 * Whether the attempt cannot have been billed: the provider answered with an error status, or the request never went out.
 * Anything else that came back without usage (a cut-off stream, an abort, a timeout after the request was sent) may have been billed.
 */
export function isUnbilled(e: unknown): boolean {
  if (APICallError.isInstance(e) && e.statusCode !== undefined) return true;
  let cause: unknown = e;
  for (let depth = 0; cause instanceof Error && depth < 10; depth++) {
    const code = (cause as { code?: unknown }).code;
    if (typeof code === "string" && NOT_SENT_CODES.has(code)) return true;
    cause = cause.cause;
  }
  return false;
}

/** What one attempt holds against the build's cap until it is recorded, and the most it can cost. */
export interface Admission {
  /** The worst case of the admitted cap, to the cent: what its row records when the provider reported no usage and the attempt may have been billed. An estimate, not a guarantee, for a call sent without an output cap. */
  ceilingUsd: number;
  /** Counts what the attempt cost (the cost its row recorded) against a run's own cap, before the reservation is released. */
  settle(costUsd: number): void;
  release(): void;
}

function held(budget: BuildBudget | undefined, ceilingUsd: number, release: (() => void) | null): Admission {
  return {
    ceilingUsd,
    settle: (costUsd) => {
      if (budget instanceof RunBudget) budget.note(costUsd);
    },
    release: () => release?.(),
  };
}

/**
 * Admits one attempt of a priced model: its worst case is the input as `tokenBound` gives it and the output ceiling. A model
 * with no price is refused here, before anything is sent, since what it costs could not be recorded. Under a budget that worst
 * case is reserved, and this throws BuildHalt when the cap would be passed. The caller releases it once the attempt's own row
 * is recorded.
 */
export async function admitCall(budget: BuildBudget | undefined, model: string, inputTokens: number, maxOutputTokens: number): Promise<Admission> {
  const ceiling = reserveFor(model, inputTokens, maxOutputTokens);
  if (ceiling === null) throw new Error(`No price is known for ${model}, so what it costs cannot be recorded or kept to the cap.`);
  if (!budget) return held(undefined, ceiling, null);
  return held(budget, ceiling, await budget.admit(ceiling));
}

/**
 * Admits a call whose worst case is already known in dollars (an embedding request). A call the reader's key pays for
 * counts against every budget in force; one the site pays for counts only against a run's own cap, not a build's budget.
 */
export async function admitUsd(budget: BuildBudget | undefined, usd: number, payer: "reader" | "site" = "reader"): Promise<Admission> {
  if (!budget) return held(undefined, usd, null);
  if (payer === "reader") return held(budget, usd, await budget.admit(usd));
  return budget instanceof RunBudget ? held(budget, usd, await budget.admitRuns(usd)) : held(undefined, usd, null);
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
  /** The worst case of the admitted cap, to the cent: recorded when there is no usage to price and the attempt may have been billed. An estimate, not a guarantee, for a call sent without an output cap. */
  ceilingUsd: number;
  /** The attempt cannot have been billed (see isUnbilled), so it records no cost. Set only when no output came back. */
  unbilled?: boolean;
  latencyMs: number;
  attempt: number;
  fallbackUsed: boolean;
  error: string | null;
  /** More to keep in the row's settings (skill versions an agent had loaded); not part of the request hash. */
  settingsExtra?: Record<string, unknown>;
}

/**
 * Writes one model_call row. Every call is recorded, including failures, and every row ends with a cost: the provider's usage at
 * the price table when it reported some; else nothing for an attempt that cannot have been billed, or for a provider failure (a
 * finish of "error") that produced no output; else the attempt's ceiling, for output or a finish that came back without usage, and
 * for an attempt that may have been billed for part of what it produced.
 */
export async function recordCall(db: Db, r: CallRecord): Promise<{ id: string; costUsd: number }> {
  const id = randomUUID();
  const priced = r.usage ? costOf(r.choice.model, r.usage) : null;
  const costUsd = priced ?? (r.unbilled || (r.finishReason === "error" && !r.rawOutput) ? 0 : r.ceilingUsd);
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
      cost_usd: costUsd.toFixed(6),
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
