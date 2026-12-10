import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { registerTelemetry, tool } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { runAgent, type AgentRun } from "@/src/agents";
import { authoring, readFixture, recordingModel, replayModel, requestKey } from "@/src/agents/replay";
import type { Db } from "@/src/db";
import type { ModelChoice } from "@/src/llm/providers";
import { createTestDb } from "./test-db";

let db: Db;
let drop: () => Promise<void>;
const dir = mkdtempSync(path.join(tmpdir(), "replay-"));
beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});
afterAll(async () => drop());

type Content = { type: "tool-call"; toolCallId: string; toolName: string; input: string } | { type: "text"; text: string };
const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const reply = (content: Content[], unified: "tool-calls" | "stop" = "tool-calls") => ({ content, finishReason: { unified, raw: undefined }, usage, warnings: [] });
const call = (toolName: string, input: object, id = `${toolName}-1`): Content => ({ type: "tool-call", toolCallId: id, toolName, input: JSON.stringify(input) });
const scripted = (replies: ReturnType<typeof reply>[]) => {
  let i = 0;
  return new MockLanguageModelV4({ doGenerate: async () => replies[Math.min(i++, replies.length - 1)] });
};
const choiceOf = (languageModel: MockLanguageModelV4): ModelChoice => ({ provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null, languageModel });

const answer = z.object({ verdict: z.string() });
const lookup = tool({ description: "Look a thing up.", inputSchema: z.object({ q: z.string() }), execute: async ({ q }) => `found ${q}` });
/** The agent under test reads one thing and answers; its prompt carries a run-specific id, as a world's does. */
const agent = (model: MockLanguageModelV4, stage: string, over: Partial<AgentRun<{ verdict: string }>> = {}): AgentRun<{ verdict: string }> => ({
  db,
  role: "small",
  effort: "low",
  prompt: `Decide about ${randomUUID()}.`,
  instructions: "You decide.",
  tools: { lookup },
  output: answer,
  maxSteps: 4,
  stage,
  unit: `replay/${stage}`,
  choice: choiceOf(model),
  ...over,
});
const script = () => scripted([reply([call("lookup", { q: "key" })]), reply([{ type: "text", text: JSON.stringify({ verdict: "guilty" }) }], "stop")]);

/** A fixture authored from the script, as the casting and showrunner tests keep theirs. */
async function authored(name: string) {
  const file = path.join(dir, `${name}.json`);
  const rec = authoring(script(), file, { agent: name, note: "test" });
  expect(await runAgent(agent(rec.model, `agent-${name}`, { unit: `replay/${name}/author` }))).toMatchObject({ ok: true, outcome: "submitted", steps: 2 });
  rec.assertDone();
  return readFixture(file);
}

describe("recorded-call replay", () => {
  it("answers each request with its recorded answer, the same every time, through the agent's own metering", async () => {
    const fixture = await authored("same");
    expect(fixture.calls.map((c) => c.step)).toEqual([1, 2]);
    // The fixture holds what the request was and no text of the book: tool names and message kinds.
    expect(fixture.calls[1].request).toContain("result of lookup");

    const results = [];
    for (const n of [1, 2]) {
      const replay = replayModel(fixture);
      const result = await runAgent(agent(replay.model, "agent-same", { unit: `replay/same/${n}` }));
      replay.assertDone();
      results.push(result);
      // A run on a fixture is a run: its steps are rows, priced from the recorded usage.
      const rows = await db.selectFrom("model_call").select(["cost_usd", "finish_reason"]).where("unit", "=", `replay/same/${n}`).orderBy("created_at").execute();
      expect(rows.map((r) => r.finish_reason)).toEqual(["tool-calls", "stop"]);
      expect(Number(rows[0].cost_usd)).toBeGreaterThan(0);
    }
    // The prompts differed by a run-specific id, and the answers did not.
    expect(results.map((r) => ({ ok: r.ok, steps: r.steps, output: r.ok ? r.output : null }))).toEqual([
      { ok: true, steps: 2, output: { verdict: "guilty" } },
      { ok: true, steps: 2, output: { verdict: "guilty" } },
    ]);
  });

  it("fails on a request it has no record of, and on a recorded call the run never makes", async () => {
    const fixture = await authored("miss");
    const replay = replayModel(fixture);
    const result = await runAgent(agent(replay.model, "agent-miss", { instructions: "You decide, differently." }));
    expect(result).toMatchObject({ ok: false, outcome: "failed", error: expect.stringContaining("unrecorded request") });
    expect(replay.misses).toHaveLength(1);
    expect(() => replay.assertDone()).toThrow(/were not in the fixture/);

    // A run that stops short leaves recorded calls unused: the fixture has gone stale.
    const short = replayModel(fixture);
    expect(await runAgent(agent(short.model, "agent-miss", { maxSteps: 1 }))).toMatchObject({ ok: false, outcome: "capped" });
    expect(short.misses).toEqual([]);
    expect(() => short.assertDone()).toThrow(/holds calls the run never made/);
    expect(() => short.assertDone({ allowUnused: true })).not.toThrow();
  });

  it("keys a request by the hash model_call keeps, with ids that change from run to run made equal", () => {
    const params = (id: string) => ({ prompt: [{ role: "user" as const, content: [{ type: "text" as const, text: `world ${id}` }] }], tools: [] }) as never;
    expect(requestKey("m", params(randomUUID()))).toBe(requestKey("m", params(randomUUID())));
    expect(requestKey("m", params("a"))).not.toBe(requestKey("m", params("b")));
    expect(requestKey("m", params("a"))).not.toBe(requestKey("n", params("a")));
  });

  it("records only through the script: never in a test, and authors only from a mock", () => {
    expect(() => recordingModel(scripted([]), { agent: "x", note: "x" })).toThrow(/never runs in a test/);
    const real = new MockLanguageModelV4({ provider: "openai" });
    expect(() => authoring(real, path.join(dir, "real.json"), { agent: "x", note: "x" })).toThrow(/only a scripted mock/);
  });

  it("ships a span for every agent step, naming the agent's stage, unit and prompt version and no text", async () => {
    const seen: { functionId?: string; runtimeContext?: unknown; step: number; inputs?: unknown }[] = [];
    registerTelemetry({ onStepStart: (e: Record<string, unknown>) => void seen.push({ functionId: e.functionId as string, runtimeContext: e.runtimeContext, step: e.stepNumber as number, inputs: e.messages }) } as never);
    const fixture = await authored("spans");
    const replay = replayModel(fixture);
    await runAgent(agent(replay.model, "agent-spans", { unit: "replay/spans/1", version: 7 }));
    const mine = seen.filter((s) => s.functionId === "agent.agent-spans");
    // The authored run emitted two as well; the replay's are the last two.
    expect(mine.slice(-2).map((s) => s.step)).toEqual([0, 1]);
    expect(mine.at(-2)?.runtimeContext).toEqual({ stage: "agent-spans", unit: "replay/spans/1", promptVersion: 7 });
  });
});
