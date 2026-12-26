import { generateText, NoObjectGeneratedError, Output, type LanguageModelUsage } from "ai";
import { z } from "zod";
import type { Db } from "@/src/db";
import { BUILD_MAX_OUTPUT_TOKENS, currentBudget } from "./budget";
import { admitCall, isUnbilled, recordCall, tokenBound } from "./meter";
import { modelsFor, siteFallbackFor, type ModelChoice, type Tier } from "./providers";
import { redactSecrets } from "./redact";
import { currentKeyScope } from "./scope";
import { STORY_STAGES } from "./spend";
import { strictSchema } from "./strict-schema";

export { recordCall, tokenBound, type CallRecord } from "./meter";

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

/** What one small picture is counted as when a call's ceiling is worked out, on any provider. */
const IMAGE_TOKENS = 3_000;

export interface CallContext {
  db: Db;
  stage: string;
  tier: Tier;
  runId?: string;
  unit?: string;
  /**
   * A named model instead of the tier's configured ones, for a model chosen on evidence, such as the story planner. It has
   * no fallback, except on a story stage paid by the site's keys, which gets the tier's fallback provider when one is set.
   */
  choice?: ModelChoice;
  /** One attempt only, for a caller that keeps its own retry budget across several calls. */
  noRetry?: boolean;
  /** An output cap, so the call's cost has a ceiling (sent as max_completion_tokens to OpenAI). */
  maxOutputTokens?: number;
  /** An input ceiling: a request whose text is estimated above it is refused without a call. */
  maxInputTokens?: number;
  /** PNGs sent after the text. They are not kept with the call, so they must follow from what the text says. */
  images?: Uint8Array[];
  /** Cancels the call, and any attempt not yet made. */
  signal?: AbortSignal;
}

/** callId is the last attempt; attemptIds lists every attempt, failed ones included, for cost reports. */
export type CallResult<O> =
  | { ok: true; output: O; callId: string; costUsd: number | null; attemptIds: string[] }
  | { ok: false; error: string; callId: string; attemptIds: string[] };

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
  const { primary, fallback } = ctx.choice
    ? { primary: ctx.choice, fallback: ctx.choice.keyOwner == null && STORY_STAGES.includes(ctx.stage) ? siteFallbackFor(ctx.choice, ctx.tier) : null }
    : modelsFor(ctx.tier);
  const attempts: { choice: ModelChoice; fallbackUsed: boolean }[] = ctx.noRetry
    ? [{ choice: primary, fallbackUsed: false }]
    : [
        { choice: primary, fallbackUsed: false },
        { choice: primary, fallbackUsed: false },
        ...(fallback ? [{ choice: fallback, fallbackUsed: true }] : []),
      ];
  const request = { system: prompt.system, prompt: prompt.render(input), schemaName: prompt.schemaName };
  const images = ctx.images ?? [];
  // What is sent is the strict form of the prompt's schema, read back through the prompt's own (strict-schema.ts).
  let strict: ReturnType<typeof strictSchema<O>>;
  try {
    strict = strictSchema(prompt.schema);
  } catch (e) {
    return { ok: false, error: `${prompt.id}: ${e instanceof Error ? e.message : String(e)}`, callId: "", attemptIds: [] };
  }
  const { wire, schema } = strict;
  const schemaText = JSON.stringify(wire);
  if (ctx.maxInputTokens !== undefined && tokenBound(request.system, request.prompt, schemaText) > ctx.maxInputTokens) {
    return { ok: false, error: `request too long: over ${ctx.maxInputTokens} input tokens`, callId: "", attemptIds: [] };
  }
  const budget = currentBudget();
  const runId = ctx.runId ?? budget?.runId;
  // Every attempt's cost has a ceiling: its request sized with its schema, and its output cap. With no cap and no budget the build's ceiling is used but not sent, so it is an estimate.
  const maxOutputTokens = ctx.maxOutputTokens ?? (budget ? BUILD_MAX_OUTPUT_TOKENS : undefined);
  const inputTokens = tokenBound(request.system, request.prompt, schemaText) + images.length * IMAGE_TOKENS;
  let lastError = "no attempt made";
  let lastCallId = "";
  const attemptIds: string[] = [];

  for (const [index, { choice, fallbackUsed }] of attempts.entries()) {
    if (ctx.signal?.aborted) break;
    // Every attempt is paid for, so each is admitted against the build's cap when there is one.
    const admission = await admitCall(budget, choice.model, inputTokens, maxOutputTokens ?? BUILD_MAX_OUTPUT_TOKENS);
    try {
      let unbilled = false;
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
          prompt: images.length ? [{ role: "user", content: [{ type: "text", text: request.prompt }, ...images.map((data) => ({ type: "file" as const, data, mediaType: "image/png" }))] }] : request.prompt,
          output: Output.object({ name: prompt.schemaName, schema }),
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
          unbilled = isUnbilled(e);
        }
      }
      if (error) error = redactSecrets(error, currentKeyScope()?.apiKey);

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
        ceilingUsd: admission.ceilingUsd,
        unbilled,
      });
      admission.settle(costUsd);
      attemptIds.push(id);
      if (!error) return { ok: true, output: parsed as O, callId: id, costUsd, attemptIds };
      lastError = error;
      lastCallId = id;
    } finally {
      admission.release();
    }
  }
  return { ok: false, error: lastError, callId: lastCallId, attemptIds };
}
