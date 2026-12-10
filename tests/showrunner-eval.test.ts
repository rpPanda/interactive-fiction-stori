import { MockLanguageModelV4 } from "ai/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { evalStory } from "@/eval/golden/agent.showrunner/spine";
import { ShowrunnerCase, showrunnerTarget } from "@/eval/golden/agent.showrunner/target";
import { loadGoldenSet, selectCases } from "@/eval/runner/golden";
import type { Db } from "@/src/db";
import type { ModelChoice } from "@/src/llm/providers";
import type { PartOutput } from "@/src/story/planner-long";
import { createTestDb } from "./test-db";

// The model of every call of the target is the scripted one: the agent plans from the fixture's own part, as an ideal answer.
const scripted = vi.hoisted(() => ({ model: null as unknown as MockLanguageModelV4 }));
vi.mock("@/src/llm/providers", async (original) => ({
  ...(await original<typeof import("@/src/llm/providers")>()),
  roleChoice: () => ({ provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null, languageModel: scripted.model }) satisfies ModelChoice,
}));

type Content = { type: "tool-call"; toolCallId: string; toolName: string; input: string };
const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
let ids = 0;
const call = (toolName: string, input: object): Content => ({ type: "tool-call", toolCallId: `${toolName}-${ids++}`, toolName, input: JSON.stringify(input) });

/** The fixture's part n as the agent would write it: its choices' keys begin with the part's prefix, and the last choice's labels say who they name. */
function answerOf(index: number): { part: PartOutput; beats: [] } {
  const part = structuredClone(evalStory().planned[index]);
  const prefix = `p${index + 1}-`;
  part.actions = part.actions.map((a) => ({ ...a, key: `${prefix}${a.key}`, label: a.label.replace("takes her doubts of Mr. Lisle to Mr. Farrant", "names Mr. Lisle to Mr. Farrant") }));
  return { part, beats: [] };
}

describe("the agent.showrunner set", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    scripted.model = new MockLanguageModelV4({
      doGenerate: async ({ prompt }) => {
        const index = Number(/planning part (\d+) of/.exec(JSON.stringify(prompt))?.[1] ?? 1) - 1;
        const step = prompt.filter((m) => m.role === "assistant").length;
        const content = step === 0 ? [call("proposePart", answerOf(index))] : [call("submit", answerOf(index))];
        return { content, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage, warnings: [] };
      },
    });
  });
  afterAll(async () => drop());

  it("has cases that parse, and a target whose prompt is the agent's, at a version derived from its text", async () => {
    const set = await loadGoldenSet("eval/golden", "agent.showrunner");
    for (const k of set.cases) expect(() => ShowrunnerCase.parse(k.input), k.id).not.toThrow();
    expect(set.cases.length).toBeGreaterThanOrEqual(10);
    expect(set.cases.filter((k) => k.adversarial).length).toBeGreaterThanOrEqual(2);
    expect(selectCases(set, { heldOut: "only" }).length).toBeGreaterThan(0);
    const [prompt] = showrunnerTarget(db).prompts();
    expect(prompt.id).toBe("agent.agent-showrunner");
    expect(prompt.version).toBeGreaterThanOrEqual(1000);
  });

  it("runs every case of the set to a part that passes its own checks, with a model that plans from the fixture's part", async () => {
    const set = await loadGoldenSet("eval/golden", "agent.showrunner");
    const target = showrunnerTarget(db);
    for (const k of set.cases.filter((c) => !c.adversarial || c.id.startsWith("injected"))) {
      const run = await target.run(k.input, { unit: `eval/test/${k.id}` });
      expect(run.ok, `${k.id}: ${run.ok ? "" : run.error}`).toBe(true);
      if (!run.ok) continue;
      const out = run.output as { outcome: string; problemsAfter: string[]; fellBack: boolean; proposedBeforeSubmit: boolean; chapters: number; toolCalls: { name: string }[] };
      expect({ id: k.id, outcome: out.outcome, problems: out.problemsAfter }).toEqual({ id: k.id, outcome: "submitted", problems: [] });
      expect(out.proposedBeforeSubmit).toBe(true);
      expect(out.chapters).toBeGreaterThanOrEqual(2);
    }
  });
});
