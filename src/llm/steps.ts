// The model layer under an agent: every step is a model call, so each is admitted, recorded and charged like any other,
// and a finished step can be replayed from model_call instead of sent again.
import { wrapLanguageModel, type LanguageModelMiddleware, type LanguageModelUsage } from "ai";
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { RETENTION_TEXT_REMOVED } from "@/src/privacy/retention";
import { BUILD_MAX_OUTPUT_TOKENS, currentBudget } from "./budget";
import { admitCall, isUnbilled, recordCall, requestSha256, tokenBound } from "./meter";
import type { ModelChoice } from "./providers";
import { currentReaderId } from "./scope";

type Wrap = NonNullable<LanguageModelMiddleware["wrapGenerate"]>;
type Params = Parameters<Wrap>[0]["params"];
type StepResult = Awaited<ReturnType<Wrap>>;

/** What an agent's steps cost, for its run's report: the rows written, and how many steps were replayed instead of sent. */
export interface StepLog {
  calls: { id: string; costUsd: number | null }[];
  replayed: number;
  /** The row of the step now running, when it was sent and came out whole; null for a replayed or failed one. */
  current: string | null;
}

export interface StepMeta {
  db: Db;
  choice: ModelChoice;
  stage: string;
  unit?: string;
  runId?: string;
  /** Who a step's checkpoint belongs to besides its unit; kept in the row's settings and matched when steps are replayed. */
  resumeKey?: string;
  promptId: string;
  promptVersion: number;
  /** The most one step may write: its cost ceiling, and what it reserves under a budget. */
  maxOutputTokens?: number;
  /** Read at each step, for what to keep in its row's settings besides the model's. */
  settings?: () => Record<string, unknown>;
  /** Whether a final text answer is the structured answer the agent was asked for; one that is not is recorded as an error. */
  validFinal?: (text: string) => boolean;
  log: StepLog;
}

/** What a step is stored and looked up by: everything that shapes the answer, none of the plumbing. */
export const stepRequest = (p: Params): Record<string, unknown> => ({
  prompt: p.prompt,
  tools: p.tools,
  toolChoice: p.toolChoice,
  responseFormat: p.responseFormat,
  maxOutputTokens: p.maxOutputTokens,
  temperature: p.temperature,
  topP: p.topP,
  topK: p.topK,
  presencePenalty: p.presencePenalty,
  frequencyPenalty: p.frequencyPenalty,
  stopSequences: p.stopSequences,
  seed: p.seed,
  reasoning: p.reasoning,
  providerOptions: p.providerOptions,
});

const settingsOf = (choice: ModelChoice) => ({ reasoningEffort: choice.reasoningEffort });
const transportOf = (choice: ModelChoice) => choice.transport ?? "openai-compatible";

/** Why a step's answer is not one to build on or replay, or null when it is whole. */
function unusable(result: StepResult, validFinal?: (text: string) => boolean): string | null {
  const finish = result.finishReason.unified;
  if (finish === "length") return "truncated: finish reason length";
  if (finish === "content-filter") return "refused: finish reason content-filter";
  if (finish !== "stop" && finish !== "tool-calls") return `unfinished: finish reason ${finish}`;
  const calls = result.content.filter((c) => c.type === "tool-call");
  const text = result.structuredOutputText ?? result.content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join("");
  if (!calls.length && !text.trim()) return "empty output";
  for (const c of calls) {
    try {
      JSON.parse(c.input);
    } catch {
      return "invalid tool call input";
    }
  }
  if (!calls.length && validFinal && !validFinal(text)) return "invalid structured output";
  return null;
}

const toUsage = (u: StepResult["usage"]): LanguageModelUsage => ({
  inputTokens: u.inputTokens.total,
  inputTokenDetails: { noCacheTokens: u.inputTokens.noCache, cacheReadTokens: u.inputTokens.cacheRead, cacheWriteTokens: u.inputTokens.cacheWrite },
  outputTokens: u.outputTokens.total,
  outputTokenDetails: { textTokens: u.outputTokens.text, reasoningTokens: u.outputTokens.reasoning },
  totalTokens: u.inputTokens.total === undefined || u.outputTokens.total === undefined ? undefined : u.inputTokens.total + u.outputTokens.total,
});

/** What a step's row keeps of its answer, enough to give the same answer again. */
const storedStep = z.object({
  content: z.array(z.looseObject({ type: z.string() })),
  structuredOutputText: z.string().optional(),
  finishReason: z.looseObject({ unified: z.string() }),
  usage: z.looseObject({ inputTokens: z.looseObject({}), outputTokens: z.looseObject({}) }),
  providerMetadata: z.record(z.string(), z.any()).optional(),
});

/** Admits, records and charges each step of an agent's loop. */
export function meterSteps(meta: StepMeta): LanguageModelMiddleware {
  let failures = 0;
  return {
    wrapGenerate: async ({ doGenerate, params }) => {
      const budget = currentBudget();
      const request = stepRequest(params);
      const admission = await admitCall(budget, meta.choice.model, tokenBound(JSON.stringify(request)), meta.maxOutputTokens ?? BUILD_MAX_OUTPUT_TOKENS);
      try {
        const started = performance.now();
        let result: StepResult | undefined;
        let thrown: unknown;
        let error: string | null = null;
        try {
          result = await doGenerate();
          error = unusable(result, meta.validFinal);
        } catch (e) {
          thrown = e;
          error = e instanceof Error ? e.message : String(e);
        }
        const usage = result && toUsage(result.usage);
        const { id, costUsd } = await recordCall(meta.db, {
          runId: meta.runId,
          stage: meta.stage,
          unit: meta.unit,
          promptId: meta.promptId,
          promptVersion: meta.promptVersion,
          choice: meta.choice,
          request,
          rawOutput: result ? result.content.flatMap((c) => (c.type === "text" ? [c.text] : [])).join("") || null : null,
          parsed: result && { content: result.content, structuredOutputText: result.structuredOutputText, finishReason: result.finishReason, usage: result.usage, providerMetadata: result.providerMetadata },
          finishReason: result?.finishReason.unified ?? null,
          usage,
          latencyMs: Math.round(performance.now() - started),
          attempt: failures + 1,
          fallbackUsed: false,
          error,
          ceilingUsd: admission.ceilingUsd,
          unbilled: thrown !== undefined && isUnbilled(thrown),
          settingsExtra: { transport: transportOf(meta.choice), ...(meta.resumeKey ? { resume: meta.resumeKey } : {}), ...meta.settings?.() },
        });
        meta.log.calls.push({ id, costUsd });
        // A step is a checkpoint only once its tool calls have been checked and run (marked by the run), so none yet.
        meta.log.current = error ? null : id;
        admission.settle(costUsd);
        failures = error ? failures + 1 : 0;
        if (thrown !== undefined) throw thrown;
        return result!;
      } finally {
        admission.release();
      }
    },
  };
}

/**
 * Answers a step from a stored checkpoint of the same stage, unit and resume key with the same model, settings and request,
 * and sends nothing. A run that crashed and starts again finds every finished step here and continues from the first
 * unfinished one. A step is a checkpoint once its tool calls were valid and ran without failing (`checkpoint` in its
 * settings, set by the run when the step ends), never before: the answer alone does not make it one.
 */
export function replaySteps(meta: Pick<StepMeta, "db" | "choice" | "stage" | "unit" | "runId" | "resumeKey" | "promptId" | "promptVersion" | "log">): LanguageModelMiddleware {
  return {
    wrapGenerate: async ({ doGenerate, params }) => {
      const sha = requestSha256(meta.choice.model, settingsOf(meta.choice), stepRequest(params));
      // Only a step of the same checkpoint (stage, unit, resume key, builder run when there is one), paid by the same key, caused by the same reader, sent to the
      // same provider and transport under the same prompt version, and only one that came out whole: a refusal, a cut-off
      // or empty answer, an answer that did not fit its format, or an error is sent again.
      const same = (column: string, value: string | null) => sql<boolean>`${sql.ref(column)} is not distinct from ${value}`;
      const matching = () => meta.db
        .selectFrom("model_call")
        .where("request_sha256", "=", sha)
        .where("model", "=", meta.choice.model)
        .where("provider", "=", meta.choice.provider)
        .where("stage", "=", meta.stage)
        .where("prompt_id", "=", meta.promptId)
        .where("prompt_version", "=", meta.promptVersion)
        .where("unit", "=", meta.unit!)
        .where(sql<boolean>`settings->>'resume' = ${meta.resumeKey}`)
        .where(same("run_id", meta.runId ?? null))
        .where(same("key_owner", meta.choice.keyOwner ?? null))
        .where(same("reader_id", currentReaderId()))
        .where(same("site", process.env.SPEND_SITE || null))
        .where(sql<boolean>`settings->>'transport' = ${transportOf(meta.choice)}`)
        .where(sql<boolean>`settings->>'checkpoint' = 'true'`);
      const row = await matching()
        .select("parsed")
        .where("error", "is", null)
        .where("parsed", "is not", null)
        .orderBy("created_at", "desc")
        .limit(1)
        .executeTakeFirst();
      const stored = row ? storedStep.safeParse(row.parsed) : null;
      if (!stored?.success) {
        const scrubbed = await matching()
          .select("id")
          .where("error", "is", null)
          .where(sql<boolean>`request = '{}'::jsonb and raw_output is null and parsed is null`)
          .executeTakeFirst();
        if (scrubbed) throw new Error(RETENTION_TEXT_REMOVED);
        return doGenerate();
      }
      meta.log.replayed += 1;
      meta.log.current = null;
      return { ...stored.data, warnings: [] } as unknown as StepResult;
    },
  };
}

/** The choice's model with metering, and replay in front of it when asked. A replayed step never reaches the meter. */
export function agentModel(meta: StepMeta, reuse: boolean) {
  if (typeof meta.choice.languageModel === "string") throw new Error("An agent needs a model object, not a model id.");
  if (reuse && (!meta.unit || !meta.resumeKey)) throw new Error("Replaying steps needs the run's unit and resume key, which say whose checkpoints they are.");
  return wrapLanguageModel({
    model: meta.choice.languageModel,
    middleware: reuse ? [replaySteps(meta), meterSteps(meta)] : [meterSteps(meta)],
  });
}
