import { streamText, type LanguageModelUsage } from "ai";
import type { Db } from "@/src/db";
import { estimateTokens, providerOptionsFor, recordCall } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import type { PromptText } from "./prompt";

function withOutputCap(choice: ModelChoice, cap: number) {
  const base = providerOptionsFor(choice) ?? {};
  if (choice.provider !== "openai") return base;
  return { ...base, openai: { ...(base.openai ?? {}), max_completion_tokens: cap } };
}

/** A prose call over all its attempts: tokens, cost and time include any retry, since the retry was paid for and waited on. */
export interface StreamedCall {
  callIds: string[];
  text: string;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  costUsd: number;
  latencyMs: number;
  /** From the first attempt's start to the first text of the attempt that is kept. */
  firstTextMs: number | null;
  error: string | null;
}

/**
 * One streamed prose call, recorded in model_call with its latency. Checked for truncation and empty output:
 * one retry, then the failure is returned (PLAN.md, "Rules for model calls").
 */
export async function streamProse(
  db: Db,
  choice: ModelChoice,
  prompt: PromptText,
  meta: {
    stage: string;
    unit: string;
    maxOutputTokens: number;
    /** Called with the attempt's whole text so far, after each piece arrives. A retry starts again from "". */
    onText?: (text: string) => void | Promise<void>;
    /** One attempt only, for a caller that resumes from what was written instead of starting again. */
    noRetry?: boolean;
    /** Stops the stream, for a writer that has lost its claim on the chapter. */
    signal?: AbortSignal;
    /** The attempt number to log, for a caller that counts its own attempts. */
    attempt?: number;
    /** An input ceiling: a request estimated above it is refused without a call. */
    maxInputTokens?: number;
  },
): Promise<StreamedCall> {
  const total: StreamedCall = {
    callIds: [],
    text: "",
    attempts: 0,
    inputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    costUsd: 0,
    latencyMs: 0,
    firstTextMs: null,
    error: null,
  };
  if (meta.maxInputTokens !== undefined && estimateTokens(prompt.system + prompt.prompt) > meta.maxInputTokens) {
    return { callIds: [], text: "", attempts: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, costUsd: 0, latencyMs: 0, firstTextMs: null, error: `request too long: over ${meta.maxInputTokens} input tokens` };
  }
  const firstStarted = performance.now();
  for (const attempt of meta.noRetry ? [1] : [1, 2]) {
    const started = performance.now();
    let firstTextMs: number | null = null;
    let text = "";
    if (attempt > 1) await meta.onText?.(text);
    let usage: LanguageModelUsage | undefined;
    let finishReason: string | null = null;
    let error: string | null = null;
    try {
      const result = streamText({
        model: choice.languageModel,
        system: prompt.system,
        prompt: prompt.prompt,
        // OpenAI's reasoning models reject the max_tokens the compatible adapter sends; they take max_completion_tokens,
        // which the adapter passes through from provider options. Either way every call has a cap, so its cost has one.
        maxOutputTokens: choice.provider === "openai" ? undefined : meta.maxOutputTokens,
        providerOptions: withOutputCap(choice, meta.maxOutputTokens),
        maxRetries: 0,
        abortSignal: meta.signal,
        telemetry: { functionId: prompt.id, recordInputs: false, recordOutputs: false },
      });
      let streamError: unknown;
      for await (const part of result.fullStream) {
        if (part.type === "text-delta") {
          if (firstTextMs === null && part.text.trim()) firstTextMs = Math.round(performance.now() - started);
          text += part.text;
          await meta.onText?.(text);
        } else if (part.type === "error") {
          // Keep reading: the stream may still report usage for what was billed.
          streamError ??= part.error ?? "stream error without a reason";
        }
      }
      usage = await Promise.resolve(result.usage).catch(() => undefined);
      // A stream that cannot say how it finished is not trusted as complete.
      finishReason = await Promise.resolve(result.finishReason).catch((e: unknown) => {
        streamError ??= e ?? "finish status unavailable";
        return null;
      });
      if (streamError !== undefined) error = streamError instanceof Error ? streamError.message : String(streamError);
      else if (finishReason === "length") error = "truncated: finish reason length";
      // Only a normal stop is a finished text: a dropped connection can end the stream with "other" and no error.
      else if (finishReason !== "stop") error = `unfinished: finish reason ${finishReason}`;
      else if (!text.trim()) error = "empty output";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    const latencyMs = Math.round(performance.now() - started);
    const { id, costUsd } = await recordCall(db, {
      stage: meta.stage,
      unit: meta.unit,
      promptId: prompt.id,
      promptVersion: prompt.version,
      choice,
      request: { system: prompt.system, prompt: prompt.prompt },
      rawOutput: text || null,
      parsed: undefined,
      finishReason,
      usage,
      latencyMs,
      attempt: meta.attempt ?? attempt,
      fallbackUsed: false,
      error,
    });
    total.callIds.push(id);
    total.attempts = attempt;
    total.inputTokens += usage?.inputTokens ?? 0;
    total.outputTokens += usage?.outputTokens ?? 0;
    total.reasoningTokens += usage?.outputTokenDetails.reasoningTokens ?? 0;
    total.costUsd += costUsd ?? 0;
    // Measured from the first attempt's start, so a retry's whole wait counts, logging included.
    total.firstTextMs = firstTextMs === null ? null : Math.round(started - firstStarted) + firstTextMs;
    total.latencyMs = Math.round(started - firstStarted) + latencyMs;
    total.text = text.trim();
    total.error = error;
    if (!error) return total;
  }
  return total;
}
