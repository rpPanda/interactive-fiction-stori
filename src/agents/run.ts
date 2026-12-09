// One agent run: a multi-step tool loop on the ai SDK's ToolLoopAgent, its model chosen by role, every step metered and
// recorded, and a structured final answer. Code owns the truth: the agent proposes, the caller checks what comes back.
// There is no chat history across runs: a run starts from the prompt it is given and returns its result.
import { hasToolCall, isStepCount, NoObjectGeneratedError, Output, RetryError, ToolLoopAgent, type Instructions, type StopCondition, type ToolSet } from "ai";
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { BUILD_MAX_OUTPUT_TOKENS, BuildHalt, currentBudget } from "@/src/llm/budget";
import { capped } from "@/src/llm/call";
import type { Role } from "@/src/llm/catalog";
import { roleChoice, type ModelChoice } from "@/src/llm/providers";
import { redactSecrets } from "@/src/llm/redact";
import { currentKeyScope } from "@/src/llm/scope";
import { agentModel, type StepLog } from "@/src/llm/steps";
import { LOAD_SKILL, loadedLabels, loadSkillTool, skillInstructions, type LoadedSkills, type SkillSource } from "./skills";
import { DEFAULT_TRIM, trimUsedResults, type TrimOptions } from "./trim";

/** A tool of this name ends the run when it is called (a caller's tool that validates and hands in a result). */
export const SUBMIT = "submit";
/** Small and mid models choose worse among more tools than this (MAI): at most this many are offered at one step. */
export const MAX_VISIBLE_TOOLS = 8;
/** How long one step may take, model call and tools together. */
export const STEP_TIMEOUT_MS = 180_000;

/** How a run ended; the caller has a defined fallback for each but `submitted`. */
export type AgentOutcome = "submitted" | "capped" | "out_of_budget" | "timed_out" | "failed" | "aborted";

export interface AgentRun<O> {
  db: Db;
  role: Role;
  effort: string | null;
  /** The task: the first message the agent reads. */
  prompt: string;
  instructions: string;
  /** Read tools, and optionally a `submit` tool. Writes go through code validators, never a tool. */
  tools?: ToolSet;
  /**
   * What each tool may read, by tool name, validated by the tool's contextSchema: the world, the version, the point in
   * the book. It comes from the run, never from the model's arguments, so a model cannot ask for more than it is given.
   */
  toolsContext?: Record<string, unknown>;
  skills?: SkillSource;
  /** The shape of the final answer: native structured output, then this schema at the boundary. */
  output: z.ZodType<O>;
  maxSteps: number;
  /** The model_call stage of every step, agent-<name>. */
  stage: string;
  unit?: string;
  runId?: string;
  signal?: AbortSignal;
  /** Answer a step from a stored successful call of this stage with the same request instead of sending it. */
  reuse?: boolean;
  /** Which tools to offer at a step (the others are hidden); skills and `submit` are always offered. */
  activeTools?: (step: number) => string[];
  /** Stop with out_of_budget once the run's own steps have cost this much. */
  maxCostUsd?: number;
  /** The most one step may write. */
  maxOutputTokens?: number;
  stepTimeoutMs?: number;
  totalTimeoutMs?: number;
  /** How used tool results are cut down; see trim.ts. */
  trim?: Partial<TrimOptions>;
  /** Recorded as the prompt version of every step. */
  version?: number;
  /** A named model instead of the role's, as callStructured takes one. */
  choice?: ModelChoice;
}

export interface AgentReport {
  outcome: AgentOutcome;
  /** Steps the loop took, replayed ones included. */
  steps: number;
  costUsd: number;
  /** The model_call rows this run wrote, one per step sent. */
  callIds: string[];
  /** Steps answered from stored calls. */
  replayed: number;
}

export type AgentResult<O> = ({ ok: true; output: O } | { ok: false; error: string }) & AgentReport;

/** A sub-agent as a function: what `asTool` calls with the parent's input and abort signal. */
export type SubAgent<I, O> = (input: I, signal?: AbortSignal) => Promise<AgentResult<O>>;

const halted = (e: unknown) => e instanceof BuildHalt || (RetryError.isInstance(e) && e.lastError instanceof BuildHalt);
const timedOut = (e: unknown) => e instanceof Error && e.name === "TimeoutError";

/** The instructions, with an Anthropic prompt-cache breakpoint after them: every step resends them and the tool list. */
function instructionsFor(choice: ModelChoice, text: string): Instructions {
  if (choice.transport !== "anthropic") return text;
  return { role: "system", content: text, providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } } };
}

/** Why a final answer that did not parse cannot be repaired by asking again, or null when it can. */
function unrepairable(e: NoObjectGeneratedError): string | null {
  if (e.finishReason === "length") return "truncated: finish reason length";
  if (e.finishReason === "content-filter") return "refused: the model declined to answer";
  if (!e.text?.trim()) return "empty output";
  return null;
}

export async function runAgent<O>(run: AgentRun<O>): Promise<AgentResult<O>> {
  const choice = run.choice ?? roleChoice(run.role, run.effort);
  const budget = currentBudget();
  const maxOutputTokens = run.maxOutputTokens ?? (budget ? BUILD_MAX_OUTPUT_TOKENS : undefined);
  const log: StepLog = { calls: [], replayed: 0 };
  const loaded: LoadedSkills = new Map();
  const promptId = `agent.${run.stage}`;
  const trim: TrimOptions = { ...DEFAULT_TRIM, ...run.trim, keep: [LOAD_SKILL, ...(run.trim?.keep ?? [])] };
  const spent = () => log.calls.reduce((n, c) => n + (c.costUsd ?? 0), 0);

  if (run.tools && Object.hasOwn(run.tools, LOAD_SKILL)) throw new Error(`${LOAD_SKILL} is a tool every agent with skills has`);
  const skillTools: ToolSet = run.skills ? { [LOAD_SKILL]: loadSkillTool(run.skills, loaded) } : {};
  const tools: ToolSet = { ...run.tools, ...skillTools };
  const always = [...Object.keys(skillTools), ...(run.tools && Object.hasOwn(run.tools, SUBMIT) ? [SUBMIT] : [])];
  const visible = (step: number) => (run.activeTools ? [...new Set([...run.activeTools(step), ...always])] : Object.keys(tools));
  if (!run.activeTools && Object.keys(tools).length > MAX_VISIBLE_TOOLS) {
    throw new Error(`${Object.keys(tools).length} tools is more than the ${MAX_VISIBLE_TOOLS} an agent sees at one step: phase them with activeTools`);
  }

  let repairing = false;
  const overBudget: StopCondition<ToolSet> = () => run.maxCostUsd !== undefined && spent() >= run.maxCostUsd;
  const agent = new ToolLoopAgent({
    model: agentModel(
      {
        db: run.db,
        choice,
        stage: run.stage,
        unit: run.unit,
        runId: run.runId ?? budget?.runId,
        promptId,
        promptVersion: run.version ?? 1,
        maxOutputTokens,
        settings: () => (loaded.size ? { skills: loadedLabels(loaded) } : {}),
        log,
      },
      run.reuse ?? false,
    ),
    instructions: instructionsFor(choice, [run.instructions, run.skills ? skillInstructions(run.skills) : ""].filter(Boolean).join("\n\n")),
    tools,
    toolsContext: run.toolsContext as never,
    output: Output.object({ schema: run.output, name: promptId }),
    stopWhen: [isStepCount(run.maxSteps), hasToolCall(SUBMIT), overBudget],
    prepareStep: ({ stepNumber, messages }) => {
      // A repair is one more answer, with no tools: the agent has already done its work.
      const active = repairing ? [] : visible(stepNumber);
      if (active.length > MAX_VISIBLE_TOOLS) throw new Error(`step ${stepNumber} offers ${active.length} tools; at most ${MAX_VISIBLE_TOOLS}`);
      const trimmed = trimUsedResults(messages, trim);
      return { activeTools: active, ...(trimmed ? { messages: trimmed } : {}) };
    },
    ...capped(choice, maxOutputTokens),
    maxRetries: 1,
    // Spans carry timing and usage only: the book text in a prompt is untrusted and may be private, and model_call keeps it.
    telemetry: { functionId: promptId, recordInputs: false, recordOutputs: false },
  });

  const finish = async (outcome: AgentOutcome, steps: number, answer: { ok: true; output: O } | { ok: false; error: string }): Promise<AgentResult<O>> => {
    // The outcome goes on the run's last row, where a report of the run's calls finds it.
    const last = log.calls.at(-1);
    if (last) await run.db.updateTable("model_call").set({ settings: sql`settings || ${JSON.stringify({ outcome })}::jsonb` }).where("id", "=", last.id).execute();
    return { ...answer, outcome, steps, costUsd: spent(), callIds: log.calls.map((c) => c.id), replayed: log.replayed };
  };
  const generate = (input: { prompt: string } | { messages: { role: "user" | "assistant"; content: string }[] }) =>
    agent.generate({ ...input, abortSignal: run.signal, timeout: { stepMs: run.stepTimeoutMs ?? STEP_TIMEOUT_MS, totalMs: run.totalTimeoutMs } });
  const taken = () => log.calls.length + log.replayed;

  try {
    let result: Awaited<ReturnType<typeof generate>>;
    try {
      result = await generate({ prompt: run.prompt });
    } catch (e) {
      if (!NoObjectGeneratedError.isInstance(e)) throw e;
      const why = unrepairable(e);
      if (why) return await finish("failed", taken(), { ok: false, error: why });
      // At most one repair: the answer back to the agent with what was wrong, and no tools.
      repairing = true;
      const problem = e.cause instanceof Error ? e.cause.message : e.message;
      result = await generate({
        messages: [
          { role: "user", content: run.prompt },
          { role: "assistant", content: e.text! },
          { role: "user", content: `That answer did not fit the required format (${problem}). Answer again with the corrected answer only.` },
        ],
      });
    }
    const steps = result.steps.length;
    const submit = result.steps.at(-1)?.toolCalls.find((c) => c.toolName === SUBMIT && !c.invalid);
    if (submit) {
      const parsed = run.output.safeParse(submit.input);
      return await finish(parsed.success ? "submitted" : "failed", steps, parsed.success ? { ok: true, output: parsed.data } : { ok: false, error: `submit did not match the answer format: ${parsed.error.message}` });
    }
    if (result.stoppedBy === "stop-condition") {
      const out = run.maxCostUsd !== undefined && spent() >= run.maxCostUsd;
      return await finish(out ? "out_of_budget" : "capped", steps, { ok: false, error: out ? `the run's budget of $${run.maxCostUsd} is spent` : `no answer within ${run.maxSteps} steps` });
    }
    return await finish("submitted", steps, { ok: true, output: result.output as O });
  } catch (e) {
    if (halted(e)) {
      await finish("out_of_budget", taken(), { ok: false, error: "the build's cap" });
      throw e;
    }
    if (run.signal?.aborted) return finish("aborted", taken(), { ok: false, error: "aborted" });
    const error = redactSecrets(e instanceof Error ? e.message : String(e), currentKeyScope()?.apiKey);
    return finish(timedOut(e) ? "timed_out" : "failed", taken(), { ok: false, error });
  }
}
