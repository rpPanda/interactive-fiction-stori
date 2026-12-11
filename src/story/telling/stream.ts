import { streamText, type LanguageModelUsage } from "ai";
import type { Db } from "@/src/db";
import { currentBudget } from "@/src/llm/budget";
import { capped } from "@/src/llm/call";
import { admitCall, isRejected, recordCall, tokenBound } from "@/src/llm/meter";
import { siteFallback, type ModelChoice } from "@/src/llm/providers";
import { redactSecrets } from "@/src/llm/redact";
import { currentKeyScope } from "@/src/llm/scope";
import { STORY_STAGES } from "@/src/llm/spend";
import { wordsIn } from "@/src/story/chapter-size";
import type { PromptText } from "./prompt";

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
  /**
   * The last attempt was cut off: it ended without a stop of its own (the output cap, a dropped stream, a provider error), so its text
   * may be gone on from. A normal stop, short or empty, and a refusal are the model's own ending, and are never gone on from.
   */
  cutOff: boolean;
}

/**
 * One streamed prose call, recorded in model_call with its latency. Checked for truncation and empty output:
 * one retry, then the failure is returned (PLAN.md, "Rules for model calls"). On the site's key a story stage gets one
 * more attempt on the fallback provider when one is set, as callStructured does; a reader's own key has none.
 */
export async function streamProse(
  db: Db,
  primary: ModelChoice,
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
    /** That `primary` is already the fallback provider, for a caller that runs its own attempts: logged as a fallback call. */
    fallbackUsed?: boolean;
    /** An input ceiling: a request estimated above it is refused without a call. */
    maxInputTokens?: number;
    /** The fewest words this attempt's text must have: a stop before them is a short text, not a finished one (write.ts, its floor). */
    minWords?: number;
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
    cutOff: false,
  };
  if (meta.maxInputTokens !== undefined && tokenBound(prompt.system, prompt.prompt) > meta.maxInputTokens) {
    return { callIds: [], text: "", attempts: 0, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, costUsd: 0, latencyMs: 0, firstTextMs: null, error: `request too long: over ${meta.maxInputTokens} input tokens`, cutOff: false };
  }
  const firstStarted = performance.now();
  const budget = currentBudget();
  const inputTokens = budget ? tokenBound(prompt.system, prompt.prompt) : 0;
  const fallback = !meta.noRetry && primary.keyOwner == null && STORY_STAGES.includes(meta.stage) ? siteFallback("strong") : null;
  const attempts = meta.noRetry ? [primary] : [primary, primary, ...(fallback ? [fallback] : [])];
  for (const [index, choice] of attempts.entries()) {
    const attempt = index + 1;
    // Under a budget every attempt is paid for, so each is admitted against the cap first, as callStructured does.
    const admission = await admitCall(budget, choice.model, inputTokens, meta.maxOutputTokens);
    try {
      const started = performance.now();
      let firstTextMs: number | null = null;
      let text = "";
      if (attempt > 1) await meta.onText?.(text);
      let usage: LanguageModelUsage | undefined;
      let finishReason: string | null = null;
      let error: string | null = null;
      let rejected = false;
      try {
        const result = streamText({
          model: choice.languageModel,
          system: prompt.system,
          prompt: prompt.prompt,
          // Every call has a cap, so its cost has one; `capped` sends it the way the choice's transport takes it.
          ...capped(choice, meta.maxOutputTokens),
          maxRetries: 0,
          abortSignal: meta.signal,
          // The default handler logs the raw error, which may carry the key; the error is read from the stream below and recorded redacted.
          onError: () => {},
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
        if (streamError !== undefined) {
          error = streamError instanceof Error ? streamError.message : String(streamError);
          rejected = isRejected(streamError);
        }
        else if (finishReason === "length") error = "truncated: finish reason length";
        // The provider's refusal: Anthropic's refusal stop reason arrives as content-filter.
        else if (finishReason === "content-filter") error = "refused: finish reason content-filter";
        // Only a normal stop is a finished text: a dropped connection can end the stream with "other" and no error.
        else if (finishReason !== "stop") error = `unfinished: finish reason ${finishReason}`;
        else if (!text.trim()) error = "empty output";
        else if (meta.minWords !== undefined && wordsIn(text) < meta.minWords) error = `short: ${wordsIn(text)} words, at least ${meta.minWords}`;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        rejected = isRejected(e);
      }
      if (error) error = redactSecrets(error, currentKeyScope()?.apiKey);
      // An attempt that may have been billed but reported no usage is charged what was reserved for it, not nothing.
      const chargeUsd = admission.chargeUsd(choice.model, usage, rejected);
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
        fallbackUsed: meta.fallbackUsed === true || choice !== primary,
        error,
        chargeUsd,
        settingsExtra: firstTextMs === null ? undefined : { firstTextMs },
      });
      admission.settle(costUsd);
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
      total.cutOff = finishReason !== "stop" && finishReason !== "content-filter";
      if (!error) return total;
    } finally {
      admission.release();
    }
  }
  return total;
}
