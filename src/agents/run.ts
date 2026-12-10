// One agent run: a multi-step tool loop on the ai SDK's ToolLoopAgent, its model chosen by role, every step metered and
// recorded, and a structured final answer. Code owns the truth: the agent proposes, the caller checks what comes back.
// There is no chat history across runs: a run starts from the prompt it is given and returns its result.
import {
  isStepCount,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
  RetryError,
  tool,
  ToolLoopAgent,
  type Instructions,
  type ModelMessage,
  type StopCondition,
  type ToolSet,
} from "ai";
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { BuildHalt, currentBudget, RunBudget, withBudget } from "@/src/llm/budget";
import { capped } from "@/src/llm/call";
import type { Role } from "@/src/llm/catalog";
import { requestCeilingUsd } from "@/src/llm/prices";
import { forTools, roleChoice, siteModelFor, type ModelChoice } from "@/src/llm/providers";
import { redactSecrets } from "@/src/llm/redact";
import { currentKeyScope } from "@/src/llm/scope";
import { strictSchema } from "@/src/llm/strict-schema";
import { UNKNOWN_CALL_USD } from "@/src/llm/spend";
import { agentModel, type StepLog } from "@/src/llm/steps";
import { asData } from "@/src/story/untrusted";
import { breakpointAfterSkills, LOAD_SKILL, loadSkillTool, skillInstructions, type LoadedSkills, type SkillSource } from "./skills";
import { DEFAULT_TRIM, trimUsedResults, type TrimOptions } from "./trim";

/** The tool that hands in the answer when the agent has a checker: made with submitTool, which is how the run knows it was accepted. */
export const SUBMIT = "submit";
/** Small and mid models choose worse among more tools than this (MAI): at most this many are offered at one step. */
export const MAX_VISIBLE_TOOLS = 8;
/** How long one step may take, model call and tools together. A step that writes a whole answer at high reasoning takes up to about two minutes (Terra: 61 to 110 seconds for 4,000 to 6,000 tokens, measured). */
export const STEP_TIMEOUT_MS = 180_000;
/**
 * The most one step of an agent may write, reasoning included, when its run names no cap: what a reservation holds for the step and the most a step that was cut off is
 * charged. A step that only chooses a tool writes a few hundred tokens; the longest a step has written is about 6,000 (a whole part with its reasoning, at high effort).
 * A run that has steps which write more names its own cap, since reasoning that fills the cap leaves no answer (the step ends truncated).
 */
export const AGENT_MAX_OUTPUT_TOKENS = 16_000;
/**
 * What a run may pass its cap by, for a reservation made before it starts: the worst case of the one step admitted last, on the model the site runs a role on, with 60,000 tokens
 * of input (a step of the showrunner has carried at most 19,000) and the step's output cap. A run on a reader's own key reserves nothing from the site, and its key's cap is held to every step's worst case.
 */
export const agentOvershootUsd = (role: Role): number => requestCeilingUsd(siteModelFor(role), 60_000, AGENT_MAX_OUTPUT_TOKENS) ?? UNKNOWN_CALL_USD;

/** How a run ended; the caller has a defined fallback for each but `submitted`. */
export type AgentOutcome = "submitted" | "capped" | "out_of_budget" | "timed_out" | "failed" | "aborted";

export interface AgentRun<O> {
  db: Db;
  role: Role;
  effort: string | null;
  /** The task: the first message the agent reads. */
  prompt: string;
  instructions: string;
  /**
   * Read tools, and optionally `submit` (made with submitTool). A tool answers what the model can fix, such as an
   * unknown id, as a result it can read; a tool that throws has failed for real (the database is down) and ends the run
   * as failed. Writes go through code validators, never a tool.
   */
  tools?: ToolSet;
  /**
   * What each tool may read, by tool name, validated by the tool's contextSchema: the world, the version, the point in
   * the book. It comes from the run, never from the model's arguments, so a model cannot ask for more than it is given.
   */
  toolsContext?: Record<string, unknown>;
  skills?: SkillSource;
  /** The shape of the answer: native structured output, then this schema at the boundary; or what `submit` hands in. */
  output: z.ZodType<O>;
  maxSteps: number;
  /** The model_call stage of every step, agent-<name>. */
  stage: string;
  unit?: string;
  /** The builder run these calls belong to, when there is one (a story's agents have none). */
  runId?: string;
  signal?: AbortSignal;
  /**
   * Answer a step from a stored checkpoint with the same request instead of sending it, for a run that resumes: the same
   * stage, unit and resumeKey, paid by the same key, for the same reader, on the same model and prompt version. A step is a
   * checkpoint once its tool calls were valid and ran. Needs `unit` and `resumeKey`.
   */
  reuse?: boolean;
  /**
   * Names the attempt a resumed run continues, such as a story's act and the version of the world it was planned against;
   * a run that starts afresh uses another. Kept in every row's settings (settings.resume). Required with `reuse`.
   */
  resumeKey?: string;
  /** Which tools to offer at a step (the others are hidden); skills and `submit` are always offered. */
  activeTools?: (step: number) => string[];
  /**
   * The run's own cap, with its retries and its sub-agents' calls: every paid attempt is counted against it at what it cost, and the next is admitted only while the run
   * is under it, so the cap is spent by cost and not held back for a step's worst case. A run passes it by at most one step's worst case (its reservation); the budget
   * above the run (a build's, a reader's) is held to every step's worst case, so it is never passed.
   */
  maxCostUsd?: number;
  /** The most one step may write, reasoning included: AGENT_MAX_OUTPUT_TOKENS when a cap is in force and this is not given. */
  maxOutputTokens?: number;
  stepTimeoutMs?: number;
  /** From the run's start; a repair gets what is left of it. */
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

const SUBMIT_TOOLS = new WeakSet<object>();

/**
 * The `submit` tool: the agent hands in its answer and `check` answers with problems, which go back to the agent to fix
 * while the loop goes on. The run ends as submitted only when this tool accepted the answer, so a rejected or failed
 * submit never counts.
 */
export function submitTool<O>({ description, schema, check }: { description: string; schema: z.ZodType<O>; check?: (output: O) => string[] | Promise<string[]> }) {
  const submit = tool({
    description,
    inputSchema: schema,
    execute: async (output: O) => {
      const problems = (await check?.(output)) ?? [];
      return problems.length ? { accepted: false as const, problems: problems.map(asData) } : { accepted: true as const, output };
    },
  });
  SUBMIT_TOOLS.add(submit);
  return submit;
}

const accepted = z.object({ accepted: z.literal(true), output: z.unknown() });
type StepLike = { toolResults: readonly { toolName: string; output: unknown }[] };
const acceptedIn = (step: StepLike | undefined) => {
  for (const r of step?.toolResults ?? []) {
    const hit = r.toolName === SUBMIT ? accepted.safeParse(r.output) : null;
    if (hit?.success) return hit.data;
  }
  return undefined;
};

const asHalt = (e: unknown): BuildHalt | undefined => {
  for (let x: unknown = e, depth = 0; x && depth < 4; depth++) {
    if (x instanceof BuildHalt) return x;
    x = RetryError.isInstance(x) ? x.lastError : x instanceof Error ? x.cause : undefined;
  }
  return undefined;
};
/** Whether an error, or what it was caused by, is the SDK's timeout: a step or the whole run ran out of time, in the model call or in a tool. */
const timedOut = (e: unknown) => {
  for (let x: unknown = e, depth = 0; x instanceof Error && depth < 4; depth++, x = x.cause) if (x.name === "TimeoutError") return true;
  return false;
};
const message = (e: unknown) => redactSecrets(e instanceof Error ? e.message : String(e), currentKeyScope()?.apiKey);

/** A name the structured-output API accepts (OpenAI: letters, digits, underscore and dash, 64 at most), made from the run's id. */
export const schemaNameFor = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);

/** The instructions, with an Anthropic prompt-cache breakpoint after them: every step resends them and the tool list. */
function instructionsFor(choice: ModelChoice, text: string): Instructions {
  if (choice.transport !== "anthropic") return text;
  return { role: "system", content: text, providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } } };
}

/** Why a final answer cannot be taken as it stands, from how the model finished, or null for a normal stop. */
function finishProblem(reason: string): string | null {
  if (reason === "stop") return null;
  if (reason === "length") return "truncated: finish reason length";
  if (reason === "content-filter") return "refused: the model declined to answer";
  return `unfinished: finish reason ${reason}`;
}

/** Why a final answer that did not parse cannot be repaired by asking again, or null when it can. */
function unrepairable(e: NoObjectGeneratedError): string | null {
  const finish = e.finishReason ? finishProblem(e.finishReason) : null;
  if (finish) return finish;
  if (!e.text?.trim()) return "empty output";
  return null;
}

export async function runAgent<O>(run: AgentRun<O>): Promise<AgentResult<O>> {
  const chosen = run.choice ?? roleChoice(run.role, run.effort);
  const budget = currentBudget();
  const maxOutputTokens = run.maxOutputTokens ?? (budget || run.maxCostUsd !== undefined ? AGENT_MAX_OUTPUT_TOKENS : undefined);
  const log: StepLog = { calls: [], replayed: 0, current: null };
  const loaded: LoadedSkills = new Set();
  const promptId = `agent.${run.stage}`;
  const trim: TrimOptions = { ...DEFAULT_TRIM, ...run.trim, keep: [LOAD_SKILL, ...(run.trim?.keep ?? [])] };
  const spent = () => log.calls.reduce((n, c) => n + (c.costUsd ?? 0), 0);
  const started = performance.now();
  const runBudget = run.maxCostUsd === undefined ? undefined : new RunBudget(run.maxCostUsd, budget, { perCall: true });
  const inRun = <T>(work: () => Promise<T>) => (runBudget ? withBudget(runBudget, work) : work());

  if (run.tools && Object.hasOwn(run.tools, LOAD_SKILL)) throw new Error(`${LOAD_SKILL} is a tool every agent with skills has`);
  const submit = run.tools && Object.hasOwn(run.tools, SUBMIT) ? run.tools[SUBMIT] : undefined;
  if (submit && !SUBMIT_TOOLS.has(submit)) throw new Error("a submit tool is made with submitTool, so the run knows when it accepted the answer");
  const skillTools: ToolSet = run.skills ? { [LOAD_SKILL]: loadSkillTool(run.skills, loaded) } : {};
  const tools: ToolSet = { ...run.tools, ...skillTools };
  // A tool loop goes to the transport that takes tools with a reasoning effort (providers.ts, forTools).
  const choice = Object.keys(tools).length ? forTools(chosen) : chosen;
  const always = [...Object.keys(skillTools), ...(submit ? [SUBMIT] : [])];
  const visible = (step: number) => (run.activeTools ? [...new Set([...run.activeTools(step), ...always])] : Object.keys(tools));
  if (!run.activeTools && Object.keys(tools).length > MAX_VISIBLE_TOOLS) {
    throw new Error(`${Object.keys(tools).length} tools is more than the ${MAX_VISIBLE_TOOLS} an agent sees at one step: phase them with activeTools`);
  }

  let repairing = false;
  /** Steps the loop has finished, over every invocation (a repair adds to the run's, it does not start again). */
  let stepsDone = 0;
  const state: { fatal?: { error: unknown } } = {};
  /** The messages the last step was sent: what a repair has to go on. */
  let seen: ModelMessage[] = [];
  const stopped: StopCondition<ToolSet> = ({ steps }) =>
    state.fatal !== undefined || acceptedIn(steps.at(-1)) !== undefined || (run.maxCostUsd !== undefined && spent() >= run.maxCostUsd);
  const validFinal = (text: string) => {
    try {
      return run.output.safeParse(JSON.parse(text)).success;
    } catch {
      return false;
    }
  };
  const agent = new ToolLoopAgent({
    model: agentModel(
      {
        db: run.db,
        choice,
        stage: run.stage,
        unit: run.unit,
        runId: run.runId ?? budget?.runId,
        resumeKey: run.resumeKey,
        promptId,
        promptVersion: run.version ?? 1,
        maxOutputTokens,
        settings: () => (loaded.size ? { skills: [...loaded] } : {}),
        validFinal: submit ? undefined : validFinal,
        log,
      },
      run.reuse ?? false,
    ),
    instructions: instructionsFor(choice, [run.instructions, run.skills ? skillInstructions(run.skills) : ""].filter(Boolean).join("\n\n")),
    tools,
    toolsContext: run.toolsContext as never,
    // With a submit tool the answer comes through it, checked; without one it is the model's own final answer.
    ...(submit ? {} : { output: Output.object({ schema: strictSchema(run.output).schema, name: schemaNameFor(promptId) }) }),
    stopWhen: [isStepCount(run.maxSteps), stopped],
    prepareStep: ({ stepNumber, messages }) => {
      // A repair is one more answer, with no tools: the agent has already done its work.
      const active = repairing ? [] : visible(stepNumber);
      if (active.length > MAX_VISIBLE_TOOLS) throw new Error(`step ${stepNumber} offers ${active.length} tools; at most ${MAX_VISIBLE_TOOLS}`);
      let next = trimUsedResults(messages, trim) ?? messages;
      if (choice.transport === "anthropic") next = breakpointAfterSkills(next);
      seen = next;
      return { activeTools: active, ...(next !== messages ? { messages: next } : {}) };
    },
    onStepEnd: async (step) => {
      stepsDone += 1;
      // The step's row becomes a checkpoint, a step a resumed run may skip, only now that every tool call in it is known to
      // have been valid and to have run to a result: a call with no result (a tool that cannot run, a call still pending) or
      // with an error leaves the step to be sent again.
      const id = log.current;
      log.current = null;
      const answered = new Set(step.toolResults.map((r) => r.toolCallId));
      const sound = !state.fatal && step.toolCalls.every((c) => !c.invalid && answered.has(c.toolCallId)) && !step.content.some((part) => part.type === "tool-error");
      if (id && sound) await run.db.updateTable("model_call").set({ settings: sql`settings || '{"checkpoint":true}'::jsonb` }).where("id", "=", id).execute();
    },
    // Any tool that throws has failed for real: the run ends, whatever the model would have made of the error.
    onToolExecutionEnd: ({ toolOutput }) => {
      if (toolOutput.type === "tool-error") state.fatal ??= { error: toolOutput.error };
    },
    ...capped(choice, maxOutputTokens),
    maxRetries: 1,
    // Each step is a span (the SDK's, when an exporter is set: OTEL_TRACES_EXPORTER or OTEL_EXPORTER_OTLP_ENDPOINT, src/telemetry.ts)
    // carrying the agent's stage, unit and prompt version. Spans carry timing and usage only: the book text in a prompt is
    // untrusted and may be private, and model_call keeps it.
    runtimeContext: { stage: run.stage, unit: run.unit ?? "", promptVersion: run.version ?? 1 },
    telemetry: { functionId: promptId, recordInputs: false, recordOutputs: false, includeRuntimeContext: { stage: true, unit: true, promptVersion: true } },
  });

  const finish = async (outcome: AgentOutcome, steps: number, answer: { ok: true; output: O } | { ok: false; error: string }): Promise<AgentResult<O>> => {
    // The outcome goes on the run's last row, where a report of the run's calls finds it.
    const last = log.calls.at(-1);
    if (last) await run.db.updateTable("model_call").set({ settings: sql`settings || ${JSON.stringify({ outcome })}::jsonb` }).where("id", "=", last.id).execute();
    return { ...answer, outcome, steps, costUsd: spent(), callIds: log.calls.map((c) => c.id), replayed: log.replayed };
  };
  // Whole milliseconds: the SDK hands this to setTimeout, which rejects a fraction.
  const remainingMs = () => (run.totalTimeoutMs === undefined ? undefined : Math.floor(run.totalTimeoutMs - (performance.now() - started)));
  const generate = (input: { prompt: string } | { messages: ModelMessage[] }) =>
    inRun(() => agent.generate({ ...input, abortSignal: run.signal, timeout: { stepMs: run.stepTimeoutMs ?? STEP_TIMEOUT_MS, totalMs: remainingMs() } }));
  const taken = () => stepsDone;

  try {
    let result: Awaited<ReturnType<typeof generate>>;
    try {
      result = await generate({ prompt: run.prompt });
    } catch (e) {
      if (!NoObjectGeneratedError.isInstance(e)) throw e;
      const why = unrepairable(e);
      if (why) return await finish("failed", taken(), { ok: false, error: why });
      // At most one repair, inside what the run has left: its steps, its spend, its time.
      if (taken() >= run.maxSteps) return await finish("failed", taken(), { ok: false, error: "the answer did not fit the required format, and no step is left to correct it" });
      if (run.maxCostUsd !== undefined && spent() >= run.maxCostUsd) return await finish("out_of_budget", taken(), { ok: false, error: `the run's budget of $${run.maxCostUsd} is spent` });
      if ((remainingMs() ?? 1) <= 0) return await finish("timed_out", taken(), { ok: false, error: "the run's time is spent" });
      repairing = true;
      // What the agent found stays, as summaries with their source ids; the answer and what was wrong with it go last.
      const draft: ModelMessage[] = [...seen, { role: "assistant", content: e.text! }];
      const problem = e.cause instanceof Error ? e.cause.message : e.message;
      result = await generate({
        messages: [
          ...(trimUsedResults(draft, { ...trim, afterChars: 0 }) ?? draft),
          { role: "user", content: `That answer did not fit the required format (${problem}). Answer again with the corrected answer only.` },
        ],
      });
    }
    const steps = stepsDone;
    if (state.fatal) {
      const halt = asHalt(state.fatal.error);
      if (halt && halt !== runBudget?.halt) throw halt;
      if (halt) return await finish("out_of_budget", steps, { ok: false, error: `the run's budget of $${run.maxCostUsd} is spent` });
      // How the tool ended comes before that it failed: the run's own abort, or the SDK's timeout, is not a broken tool.
      if (run.signal?.aborted) return await finish("aborted", steps, { ok: false, error: "aborted" });
      if (timedOut(state.fatal.error)) return await finish("timed_out", steps, { ok: false, error: `a step ran out of time: ${message(state.fatal.error)}` });
      return await finish("failed", steps, { ok: false, error: `a tool failed: ${message(state.fatal.error)}` });
    }
    const handed = acceptedIn(result.steps.at(-1));
    if (handed) {
      const parsed = run.output.safeParse(handed.output);
      return await finish(parsed.success ? "submitted" : "failed", steps, parsed.success ? { ok: true, output: parsed.data } : { ok: false, error: `the accepted answer did not match the answer format: ${parsed.error.message}` });
    }
    if (result.stoppedBy === "stop-condition") {
      const out = run.maxCostUsd !== undefined && spent() >= run.maxCostUsd;
      return await finish(out ? "out_of_budget" : "capped", steps, { ok: false, error: out ? `the run's budget of $${run.maxCostUsd} is spent` : `no answer within ${run.maxSteps} steps` });
    }
    // The model stopped on its own. How it finished comes before what it wrote: cut-off and refused answers can still parse.
    const finishing = finishProblem(result.finishReason);
    if (finishing) return await finish("failed", steps, { ok: false, error: finishing });
    if (submit) return await finish("failed", steps, { ok: false, error: "the agent finished without an accepted submit" });
    try {
      return await finish("submitted", steps, { ok: true, output: result.output as O });
    } catch (e) {
      if (!NoOutputGeneratedError.isInstance(e)) throw e;
      return await finish("failed", steps, { ok: false, error: "empty output" });
    }
  } catch (e) {
    const halt = asHalt(e);
    if (halt && halt === runBudget?.halt) return finish("out_of_budget", taken(), { ok: false, error: `the run's budget of $${run.maxCostUsd} is spent` });
    if (halt) {
      await finish("out_of_budget", taken(), { ok: false, error: "the build's cap" });
      throw halt;
    }
    if (run.signal?.aborted) return finish("aborted", taken(), { ok: false, error: "aborted" });
    return finish(timedOut(e) ? "timed_out" : "failed", taken(), { ok: false, error: message(e) });
  }
}
