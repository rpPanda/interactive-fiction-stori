// One agent run: a tool loop on the ai SDK's ToolLoopAgent, with its model chosen by role, every step metered and
// recorded, and a structured answer handed in through a `submit` tool. Code owns the truth: the agent proposes, the
// caller checks what comes back.
import { hasToolCall, isStepCount, RetryError, tool, ToolLoopAgent, type Instructions, type ToolSet } from "ai";
import { z } from "zod";
import type { Db } from "@/src/db";
import { BUILD_MAX_OUTPUT_TOKENS, BuildHalt, currentBudget } from "@/src/llm/budget";
import { capped } from "@/src/llm/call";
import type { Role } from "@/src/llm/catalog";
import { roleChoice, type ModelChoice } from "@/src/llm/providers";
import { redactSecrets } from "@/src/llm/redact";
import { currentKeyScope } from "@/src/llm/scope";
import { agentModel, type StepLog } from "@/src/llm/steps";
import { LOAD_SKILL, loadSkillTool, skillInstructions, type SkillSource } from "./skills";

export const SUBMIT = "submit";
/** Small and mid models choose worse among more tools than this (MAI): at most this many are offered at one step. */
export const MAX_VISIBLE_TOOLS = 8;
/** How long one step may take, model call and tools together. */
export const STEP_TIMEOUT_MS = 180_000;

export interface AgentRun<O> {
  db: Db;
  role: Role;
  effort: string | null;
  /** The task: the first message the agent reads. */
  prompt: string;
  instructions: string;
  tools?: ToolSet;
  skills?: SkillSource;
  /** What the agent hands in by calling `submit`; the run ends with it. */
  output: z.ZodType<O>;
  maxSteps: number;
  /** The model_call stage of every step, agent-<name>. */
  stage: string;
  unit?: string;
  runId?: string;
  signal?: AbortSignal;
  /** Answer a step from a stored successful call with the same request instead of sending it: for a run that resumes. */
  reuse?: boolean;
  /** Which tools to offer at a step (the others are hidden); `submit` is always offered. */
  activeTools?: (step: number) => string[];
  /** The most one step may write. */
  maxOutputTokens?: number;
  stepTimeoutMs?: number;
  /** Recorded as the prompt version of every step. */
  version?: number;
  /** A named model instead of the role's, as callStructured takes one. */
  choice?: ModelChoice;
}

export interface AgentReport {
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

/** The instructions, with an Anthropic prompt-cache breakpoint after them: every step resends them and the tool list. */
function instructionsFor(choice: ModelChoice, text: string): Instructions {
  if (choice.transport !== "anthropic") return text;
  return { role: "system", content: text, providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } } };
}

export async function runAgent<O>(run: AgentRun<O>): Promise<AgentResult<O>> {
  const choice = run.choice ?? roleChoice(run.role, run.effort);
  const budget = currentBudget();
  const maxOutputTokens = run.maxOutputTokens ?? (budget ? BUILD_MAX_OUTPUT_TOKENS : undefined);
  const log: StepLog = { calls: [], replayed: 0 };
  const promptId = `agent.${run.stage}`;

  const extra: ToolSet = {
    ...(run.skills ? { [LOAD_SKILL]: loadSkillTool(run.skills) } : {}),
    [SUBMIT]: tool({ description: "Hand in your finished answer. Call it once, when you are done.", inputSchema: run.output }),
  };
  for (const name of Object.keys(extra)) if (run.tools && Object.hasOwn(run.tools, name)) throw new Error(`${name} is a tool every agent has`);
  const tools: ToolSet = { ...run.tools, ...extra };
  const visible = (step: number) => (run.activeTools ? [...new Set([...run.activeTools(step), ...Object.keys(extra)])] : Object.keys(tools));
  if (!run.activeTools && Object.keys(tools).length > MAX_VISIBLE_TOOLS) {
    throw new Error(`${Object.keys(tools).length} tools is more than the ${MAX_VISIBLE_TOOLS} an agent sees at one step: phase them with activeTools`);
  }

  const agent = new ToolLoopAgent({
    model: agentModel({ db: run.db, choice, stage: run.stage, unit: run.unit, runId: run.runId ?? budget?.runId, promptId, promptVersion: run.version ?? 1, maxOutputTokens, log }, run.reuse ?? false),
    instructions: instructionsFor(choice, [run.instructions, run.skills ? skillInstructions(run.skills) : ""].filter(Boolean).join("\n\n")),
    tools,
    stopWhen: [isStepCount(run.maxSteps), hasToolCall(SUBMIT)],
    prepareStep: ({ stepNumber }) => {
      const active = visible(stepNumber);
      if (active.length > MAX_VISIBLE_TOOLS) throw new Error(`step ${stepNumber} offers ${active.length} tools; at most ${MAX_VISIBLE_TOOLS}`);
      return { activeTools: active };
    },
    ...capped(choice, maxOutputTokens),
    maxRetries: 1,
    // Spans carry timing and usage only: the book text in a prompt is untrusted and may be private, and model_call keeps it.
    telemetry: { functionId: promptId, recordInputs: false, recordOutputs: false },
  });

  const report = (steps: number): AgentReport => ({
    steps,
    costUsd: log.calls.reduce((n, c) => n + (c.costUsd ?? 0), 0),
    callIds: log.calls.map((c) => c.id),
    replayed: log.replayed,
  });

  try {
    const result = await agent.generate({ prompt: run.prompt, abortSignal: run.signal, timeout: { stepMs: run.stepTimeoutMs ?? STEP_TIMEOUT_MS } });
    const submitted = result.steps.at(-1)?.toolCalls.find((c) => c.toolName === SUBMIT && !c.invalid);
    if (submitted) return { ok: true, output: submitted.input as O, ...report(result.steps.length) };
    const error = result.stoppedBy === "stop-condition" ? `no answer within ${run.maxSteps} steps` : "the agent finished without submitting an answer";
    return { ok: false, error, ...report(result.steps.length) };
  } catch (e) {
    if (halted(e)) throw e;
    const error = run.signal?.aborted ? "aborted" : redactSecrets(e instanceof Error ? e.message : String(e), currentKeyScope()?.apiKey);
    return { ok: false, error, ...report(log.calls.length + log.replayed) };
  }
}
