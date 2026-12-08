import { streamText, type LanguageModelUsage } from "ai";
import type { Db } from "@/src/db";
import { providerOptionsFor, recordCall } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import type { PromptText } from "./prompt";

export interface StreamedCall {
  callId: string;
  text: string;
  attempt: number;
  usage: LanguageModelUsage | undefined;
  costUsd: number | null;
  latencyMs: number;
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
  meta: { stage: string; unit: string; maxOutputTokens: number },
): Promise<StreamedCall> {
  let last: StreamedCall | null = null;
  for (const attempt of [1, 2]) {
    const started = performance.now();
    let firstTextMs: number | null = null;
    let text = "";
    let usage: LanguageModelUsage | undefined;
    let finishReason: string | null = null;
    let error: string | null = null;
    try {
      const result = streamText({
        model: choice.languageModel,
        system: prompt.system,
        prompt: prompt.prompt,
        // OpenAI's reasoning models reject the max_tokens the compatible adapter sends; they stop on their own.
        maxOutputTokens: choice.provider === "openai" ? undefined : meta.maxOutputTokens,
        providerOptions: providerOptionsFor(choice),
        maxRetries: 0,
        telemetry: { functionId: prompt.id, recordInputs: false, recordOutputs: false },
      });
      for await (const part of result.fullStream) {
        if (part.type === "text-delta") {
          if (firstTextMs === null && part.text.trim()) firstTextMs = Math.round(performance.now() - started);
          text += part.text;
        } else if (part.type === "error") {
          throw part.error;
        }
      }
      usage = await result.usage;
      finishReason = await result.finishReason;
      if (finishReason === "length") error = "truncated: finish reason length";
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
      attempt,
      fallbackUsed: false,
      error,
    });
    last = { callId: id, text: text.trim(), attempt, usage, costUsd, latencyMs, firstTextMs, error };
    if (!error) return last;
  }
  return last!;
}
