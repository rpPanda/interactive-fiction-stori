// Recorded-call replay for agent tests (plan/book-engine J5, built on Engine A3). An agent run is a list of model calls; each is
// keyed by the hash of its request, the one model_call keeps (requestSha256 over stepRequest, src/llm/steps.ts) with the ids
// that change from run to run made equal. A fixture is that list: request key -> the answer the model gave, in the shape
// model_call.parsed stores. In a test the fixture stands in for the model under the agent's own metering and checkpoints, so
// the run is the production one and costs nothing; a request the fixture does not hold is an error, never a guess.
//
// A fixture is recorded from a real run once, by `npm run record-agent` under a dollar cap, and never inside vitest. A fixture
// for a path no run has recorded is authored by scripting a mock model (`authoring`), which is free. A change to a prompt,
// a tool or the data a prompt reads changes the request, and the fixture is recorded or authored again: that is the point.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { wrapLanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { requestSha256 } from "@/src/llm/meter";
import type { ModelChoice } from "@/src/llm/providers";
import { stepRequest } from "@/src/llm/steps";

type Params = Parameters<typeof stepRequest>[0];
type Result = Awaited<ReturnType<MockLanguageModelV4["doGenerate"]>>;

/** What a call's row keeps of the answer, enough to give it again (model_call.parsed). */
const Response = z.object({
  content: z.array(z.looseObject({ type: z.string() })),
  structuredOutputText: z.string().optional(),
  finishReason: z.looseObject({ unified: z.string() }),
  usage: z.looseObject({ inputTokens: z.looseObject({}), outputTokens: z.looseObject({}) }),
  providerMetadata: z.record(z.string(), z.any()).optional(),
});

export const AgentFixture = z.object({
  format: z.literal(1),
  /** The agent and what the fixture covers, for a person reading a failure. */
  agent: z.string().min(1),
  note: z.string(),
  /** The model the calls were recorded from; the requests are keyed with it, whatever model name the replaying run's choice has. */
  model: z.string().min(1),
  calls: z.array(z.object({ key: z.string().length(64), step: z.number().int().positive(), request: z.string(), response: Response })).min(1),
});
export type AgentFixture = z.infer<typeof AgentFixture>;

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** The key a request is stored and looked up by: model_call's own hash, over the request with every uuid made one value. */
export function requestKey(model: string, params: Params): string {
  const request = JSON.parse(JSON.stringify(stepRequest(params)).replace(UUID, "<id>")) as Record<string, unknown>;
  return requestSha256(model, {}, request);
}

/** A line saying which request a key is: its length, what the last message holds and the tools offered. No book text. */
function describe(params: Params): string {
  const last = params.prompt.at(-1) as { role: string; content: unknown } | undefined;
  const parts = Array.isArray(last?.content) ? (last.content as { type: string; toolName?: string }[]).map((c) => (c.type === "tool-result" ? `result of ${c.toolName}` : c.type)).join(", ") : "text";
  return `${params.prompt.length} messages, the last from ${last?.role ?? "nobody"} (${parts}); tools: ${(params.tools ?? []).map((t) => t.name).join(", ") || "none"}`;
}

const responseOf = (r: Result): z.infer<typeof Response> => ({
  content: r.content as never,
  structuredOutputText: r.structuredOutputText,
  finishReason: r.finishReason as never,
  usage: r.usage as never,
  providerMetadata: r.providerMetadata as never,
});

/** A request the fixture does not hold. */
export class UnrecordedRequestError extends Error {
  constructor(
    readonly key: string,
    detail: string,
    agent: string,
  ) {
    super(`unrecorded request ${key.slice(0, 12)} for ${agent} (${detail}): the prompt, a tool or the data it reads has changed since the fixture was recorded; record it again (npm run record-agent) or author it again (AUTHOR_FIXTURES=1)`);
  }
}

export interface Replay {
  /** The model to give the run as its choice's languageModel; a mock, so its doGenerateCalls are there to read. */
  model: MockLanguageModelV4;
  /** Requests the run sent that the fixture does not hold. */
  misses: string[];
  /** Fixture calls no request has asked for yet. */
  unused(): string[];
  /** Fails on any unrecorded request, and on a recorded call the run never asked for (the fixture has gone stale), unless told they may be. */
  assertDone(opts?: { allowUnused?: boolean }): void;
}

/** The fixture as a model: the recorded answer for each request it holds, the same every time, and an error for any other. */
export function replayModel(fixture: AgentFixture): Replay {
  const byKey = new Map(fixture.calls.map((c) => [c.key, c]));
  const used = new Set<string>();
  const misses: string[] = [];
  const model = new MockLanguageModelV4({
    provider: "replay",
    modelId: fixture.model,
    doGenerate: async (params) => {
      const key = requestKey(fixture.model, params as Params);
      const call = byKey.get(key);
      if (!call) {
        misses.push(key);
        throw new UnrecordedRequestError(key, describe(params as Params), fixture.agent);
      }
      used.add(key);
      return { ...structuredClone(call.response), warnings: [] } as unknown as Result;
    },
  });
  const unused = () => fixture.calls.filter((c) => !used.has(c.key)).map((c) => `step ${c.step}: ${c.request}`);
  return {
    model,
    misses,
    unused,
    assertDone: (opts) => {
      if (misses.length) throw new Error(`${misses.length} request(s) were not in the fixture for ${fixture.agent}: ${misses.map((m) => m.slice(0, 12)).join(", ")}`);
      if (!opts?.allowUnused && unused().length) throw new Error(`the fixture for ${fixture.agent} holds calls the run never made: ${unused().join("; ")}`);
    },
  };
}

export function readFixture(file: string): AgentFixture {
  return AgentFixture.parse(JSON.parse(readFileSync(file, "utf8")));
}

export function writeFixture(file: string, fixture: AgentFixture) {
  writeFileSync(file, `${JSON.stringify(AgentFixture.parse(fixture), null, 2)}\n`);
}

interface Meta {
  agent: string;
  note: string;
}

/** Collects the calls a model answers, for a fixture. */
function collector(meta: Meta, model: string) {
  const calls: AgentFixture["calls"] = [];
  return {
    capture: (params: Params, result: Result) => void calls.push({ key: requestKey(model, params), step: calls.length + 1, request: describe(params), response: responseOf(result) }),
    fixture: (): AgentFixture => ({ format: 1, agent: meta.agent, note: meta.note, model, calls }),
  };
}

/**
 * Records a real run for a fixture: the model with every call it answers kept. It is for the calls `npm run record-agent` pays
 * for, under a dollar cap, and it refuses to run inside a test.
 */
export function recordingModel(inner: ModelChoice["languageModel"], meta: Meta) {
  if (process.env.VITEST) throw new Error("recording makes paid calls and never runs in a test: use npm run record-agent, under a spend cap");
  if (typeof inner === "string") throw new Error("A fixture is recorded from a model object, not a model id.");
  const { capture, fixture } = collector(meta, inner.modelId);
  const model = wrapLanguageModel({
    model: inner as Parameters<typeof wrapLanguageModel>[0]["model"],
    middleware: {
      wrapGenerate: async ({ doGenerate, params }) => {
        const result = await doGenerate();
        capture(params, result as Result);
        return result;
      },
    },
  });
  return { model, fixture };
}

/**
 * Authors a fixture from a scripted mock model, for an agent path no real run has recorded. Free, and only for a mock. The
 * returned model answers as the script does and keeps every call; `assertDone` writes the file, as a replay's checks the run.
 */
export function authoring(script: MockLanguageModelV4, file: string, meta: Meta): Pick<Replay, "model" | "assertDone"> {
  if (script.provider !== "mock-provider") throw new Error("only a scripted mock is authored from; a real model is recorded with npm run record-agent");
  const { capture, fixture } = collector(meta, "authored");
  const model = new MockLanguageModelV4({
    provider: "replay",
    modelId: "authored",
    doGenerate: async (params) => {
      const result = await script.doGenerate(params);
      capture(params, result);
      return result;
    },
  });
  return { model, assertDone: () => writeFixture(file, fixture()) };
}

/** The fixture at `file` as a replay; with AUTHOR_FIXTURES set instead, a recording of `script` that writes the file when the test is done. */
export function replayOrAuthor(file: string, script: () => MockLanguageModelV4, meta: Meta): Pick<Replay, "model" | "assertDone"> {
  if (process.env.AUTHOR_FIXTURES) return authoring(script(), file, meta);
  if (!existsSync(file)) throw new Error(`no fixture at ${path.relative(process.cwd(), file)}: author it with AUTHOR_FIXTURES=1, or record it with npm run record-agent`);
  return replayModel(readFixture(file));
}
