import { createHash, randomUUID } from "node:crypto";
import { APICallError, generateText, NoObjectGeneratedError, Output, type LanguageModelUsage } from "ai";
import { z } from "zod";
import type { Db } from "@/src/db";
import { BUILD_MAX_OUTPUT_TOKENS, currentBudget, reserveFor } from "./budget";
import { costOf } from "./prices";
import { modelsFor, type ModelChoice, type Tier } from "./providers";
import { redactSecrets } from "./redact";
import { currentKeyScope, currentReaderId } from "./scope";

type ProviderOptions = Parameters<typeof generateText>[0]["providerOptions"];

export interface PromptModule<I, O> {
  id: string;
  version: number;
  /** Stable text: instructions and examples. Sent first so it caches. */
  system: string;
  schemaName: string;
  schema: z.ZodType<O>;
  /** The changing part: book text, labelled as data. */
  render(input: I): string;
}

export interface CallContext {
  db: Db;
  stage: string;
  tier: Tier;
  runId?: string;
  unit?: string;
  /** A named model instead of the tier's configured ones, with no fallback: for a model chosen on evidence, such as the story planner. */
  choice?: ModelChoice;
  /** One attempt only, for a caller that keeps its own retry budget across several calls. */
  noRetry?: boolean;
  /** An output cap, so the call's cost has a ceiling (sent as max_completion_tokens to OpenAI). */
  maxOutputTokens?: number;
  /** An input ceiling: a request whose text is estimated above it is refused without a call. */
  maxInputTokens?: number;
  /** Cancels the call, and any attempt not yet made. */
  signal?: AbortSignal;
}

/** callId is the last attempt; attemptIds lists every attempt, failed ones included, for cost reports. */
export type CallResult<O> =
  | { ok: true; output: O; callId: string; costUsd: number | null; attemptIds: string[] }
  | { ok: false; error: string; callId: string; attemptIds: string[] };

export interface CallRecord {
  runId?: string;
  stage: string;
  unit?: string;
  promptId: string;
  promptVersion: number;
  choice: ModelChoice;
  request: { system: string; prompt: string; schemaName?: string };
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
}

/** Writes one model_call row. Every call is recorded, including failures. */
export async function recordCall(db: Db, r: CallRecord): Promise<{ id: string; costUsd: number | null }> {
  const id = randomUUID();
  const costUsd = (r.usage ? costOf(r.choice.model, r.usage) : null) ?? r.chargeUsd ?? null;
  const settings = { reasoningEffort: r.choice.reasoningEffort };
  const requestSha256 = createHash("sha256")
    .update(JSON.stringify({ model: r.choice.model, settings, ...r.request }))
    .digest("hex");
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
      settings: JSON.stringify(settings),
      request_sha256: requestSha256,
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

/**
 * An upper bound on a request's input tokens: its UTF-8 bytes, since no token is shorter than a byte, plus a margin
 * for message framing. English runs about four bytes a token, so this overstates on purpose.
 */
export const tokenBound = (...parts: string[]) => parts.reduce((n, p) => n + Buffer.byteLength(p, "utf8"), 0) + 200;

/**
 * Every call has its output cap sent the way its transport takes it. OpenAI's reasoning models take max_completion_tokens
 * (passed through provider options) on chat completions, not max_tokens; the other transports take the native cap.
 */
export function capped(choice: ModelChoice, cap: number | undefined) {
  const providerOptions = providerOptionsFor(choice);
  if (cap === undefined) return { providerOptions };
  if ((choice.transport ?? "openai-compatible") !== "openai-compatible" || choice.provider !== "openai") return { providerOptions, maxOutputTokens: cap };
  return { providerOptions: { ...providerOptions, openai: { ...(providerOptions?.openai ?? {}), max_completion_tokens: cap } } };
}

const ANTHROPIC_EFFORT: Record<string, "low" | "medium" | "high" | "xhigh" | "max"> = { none: "low", minimal: "low", low: "low", medium: "medium", high: "high", xhigh: "xhigh", max: "max" };

/** The reasoning setting in the shape the choice's transport takes it. */
export function providerOptionsFor(choice: ModelChoice): ProviderOptions | undefined {
  if (!choice.reasoningEffort) return undefined;
  switch (choice.transport ?? "openai-compatible") {
    case "openai-responses":
      return { openai: { reasoningEffort: choice.reasoningEffort } };
    case "anthropic":
      return { anthropic: { effort: ANTHROPIC_EFFORT[choice.reasoningEffort] ?? "high", thinking: { type: "adaptive" as const } } };
    default:
      return { [choice.provider]: { reasoningEffort: choice.reasoningEffort } };
  }
}

/**
 * One structured call: strict schema, checked for truncation and empty output.
 * One retry on the primary model, then one attempt on the fallback if configured.
 */
export async function callStructured<I, O>(
  ctx: CallContext,
  prompt: PromptModule<I, O>,
  input: I,
): Promise<CallResult<O>> {
  const { primary, fallback } = ctx.choice ? { primary: ctx.choice, fallback: null } : modelsFor(ctx.tier);
  const attempts: { choice: ModelChoice; fallbackUsed: boolean }[] = ctx.noRetry
    ? [{ choice: primary, fallbackUsed: false }]
    : [
        { choice: primary, fallbackUsed: false },
        { choice: primary, fallbackUsed: false },
        ...(fallback ? [{ choice: fallback, fallbackUsed: true }] : []),
      ];
  const request = { system: prompt.system, prompt: prompt.render(input), schemaName: prompt.schemaName };
  if (ctx.maxInputTokens !== undefined && tokenBound(request.system, request.prompt, JSON.stringify(z.toJSONSchema(prompt.schema))) > ctx.maxInputTokens) {
    return { ok: false, error: `request too long: over ${ctx.maxInputTokens} input tokens`, callId: "", attemptIds: [] };
  }
  const budget = currentBudget();
  const runId = ctx.runId ?? budget?.runId;
  // Under a budget every call has an output ceiling, so its cost has a ceiling too; the request is sized with its schema.
  const maxOutputTokens = ctx.maxOutputTokens ?? (budget ? BUILD_MAX_OUTPUT_TOKENS : undefined);
  const inputTokens = budget ? tokenBound(request.system, request.prompt, JSON.stringify(z.toJSONSchema(prompt.schema))) : 0;
  let lastError = "no attempt made";
  let lastCallId = "";
  const attemptIds: string[] = [];

  for (const [index, { choice, fallbackUsed }] of attempts.entries()) {
    if (ctx.signal?.aborted) break;
    // Every attempt is paid for, so each is admitted against the build's cap when there is one.
    const reserve = budget ? reserveFor(choice.model, inputTokens, maxOutputTokens ?? BUILD_MAX_OUTPUT_TOKENS) : null;
    if (budget && reserve === null) throw new Error(`No price is known for ${choice.model}, so what it costs cannot be kept to the cap.`);
    const release = budget ? await budget.admit(reserve!) : null;
    try {
      let rejected = false;
      const started = performance.now();
      let rawOutput: string | null = null;
      let parsed: unknown;
      let finishReason: string | null = null;
      let usage: LanguageModelUsage | undefined;
      let error: string | null = null;

      try {
        const result = await generateText({
          model: choice.languageModel,
          system: request.system,
          prompt: request.prompt,
          output: Output.object({ name: prompt.schemaName, schema: prompt.schema }),
          ...capped(choice, maxOutputTokens),
          maxRetries: 0,
          abortSignal: ctx.signal,
          // Spans carry timing and usage only: book text is untrusted and may be private, and model_call keeps it.
          telemetry: { functionId: prompt.id, recordInputs: false, recordOutputs: false },
        });
        rawOutput = result.text;
        finishReason = result.finishReason;
        usage = result.usage;
        if (finishReason === "length") error = "truncated: finish reason length";
        else if (!rawOutput.trim()) error = "empty output";
        else parsed = result.output;
      } catch (e) {
        if (NoObjectGeneratedError.isInstance(e)) {
          rawOutput = e.text ?? null;
          finishReason = e.finishReason ?? null;
          usage = e.usage;
          error = `no valid object: ${e.cause instanceof Error ? e.cause.message : e.message}`;
        } else {
          error = e instanceof Error ? e.message : String(e);
          // A request the provider answered with an error was not billed; one that was cut off may have been.
          rejected = APICallError.isInstance(e) && e.statusCode !== undefined;
        }
      }
      if (error) error = redactSecrets(error, currentKeyScope()?.apiKey);
      // An attempt that may have been billed but reported no usage is charged what was reserved for it, not nothing.
      const chargeUsd = !rejected && reserve !== null && (usage === undefined || costOf(choice.model, usage) === null) ? reserve : undefined;

      const { id, costUsd } = await recordCall(ctx.db, {
        runId,
        stage: ctx.stage,
        unit: ctx.unit,
        promptId: prompt.id,
        promptVersion: prompt.version,
        choice,
        request,
        rawOutput,
        parsed,
        finishReason,
        usage,
        latencyMs: Math.round(performance.now() - started),
        attempt: index + 1,
        fallbackUsed,
        error,
        chargeUsd,
      });
      attemptIds.push(id);
      if (!error) return { ok: true, output: parsed as O, callId: id, costUsd, attemptIds };
      lastError = error;
      lastCallId = id;
    } finally {
      release?.();
    }
  }
  return { ok: false, error: lastError, callId: lastCallId, attemptIds };
}
