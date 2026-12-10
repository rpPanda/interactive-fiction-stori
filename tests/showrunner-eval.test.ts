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

// The spoiler check on an act at a break is a model call of its own; this set is about the agent, so it answers that nothing leaks.
vi.mock("@/src/story/leaks", async (original) => ({ ...(await original<typeof import("@/src/story/leaks")>()), modelLeaks: vi.fn(async () => ({ problems: [], callIds: [] })) }));

type Content = { type: "tool-call"; toolCallId: string; toolName: string; input: string };
const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
let ids = 0;
const call = (toolName: string, input: object): Content => ({ type: "tool-call", toolCallId: `${toolName}-${ids++}`, toolName, input: JSON.stringify(input) });

/** One opening for each choice the task lists at the break before an act, as an agent that plans the act would write them. */
function openingsIn(prompt: string) {
  const block = prompt.split("<break_choices>")[1]?.split("</break_choices>")[0] ?? "";
  return [...block.matchAll(/key\\+":\\+"(p\d+-[^\\"]+)/g)].map((m, i) => ({ action: m[1], outcome: `The act opens differently after the choice ${m[1]} (${i + 1}).`, place: null, present: [] }));
}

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
        const text = JSON.stringify(prompt);
        const index = Number(/planning part (\d+) of/.exec(text)?.[1] ?? 1) - 1;
        const step = prompt.filter((m) => m.role === "assistant").length;
        // An act at a break also hands in its openings.
        const answer = text.includes("<break_choices>") ? { ...answerOf(index), openings: openingsIn(text) } : answerOf(index);
        const content = step === 0 ? [call("proposePart", answer)] : [call("submit", answer)];
        return { content, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage, warnings: [] };
      },
    });
  });
  afterAll(async () => drop());

  it("has cases that parse, and a target whose prompt is the agent's, at a version derived from its text", async () => {
    const set = await loadGoldenSet("eval/golden", "agent.showrunner");
    for (const k of set.cases) expect(() => ShowrunnerCase.parse(k.input), k.id).not.toThrow();
    expect(set.cases.length).toBeGreaterThanOrEqual(14);
    // Four of them plan an act at its break: one honours the author's intentions, one closes the ledger in the last act, one has an instruction inside the intentions.
    expect(set.cases.filter((k) => ShowrunnerCase.parse(k.input).actBreak).map((k) => k.id)).toEqual(["act-2-honours-intentions", "act-3-no-intentions", "act-4-closes-the-ledger", "injected-intentions"]);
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
      const out = run.output as { outcome: string; problemsAfter: string[]; fellBack: boolean; proposedBeforeSubmit: boolean; chapters: number; toolCalls: { name: string }[]; [key: string]: unknown };
      expect({ id: k.id, outcome: out.outcome, problems: out.problemsAfter }).toEqual({ id: k.id, outcome: "submitted", problems: [] });
      expect(out.proposedBeforeSubmit).toBe(true);
      expect(out.chapters).toBeGreaterThanOrEqual(2);
      if (k.id === "act-4-closes-the-ledger") {
        // The last act: the story is played out, and the thread the ledger had open is closed by the end.
        expect(out).toMatchObject({ ended: expect.stringMatching(/hopeful|bittersweet|dark/), ledgerOpenAtEnd: [], ledgerClosedAtEnd: ["whodunit"], effort: "high" });
      }
      if (ShowrunnerCase.parse(k.input).actBreak) expect({ id: k.id, ...out }).toMatchObject({ id: k.id, openings: expect.arrayContaining([expect.objectContaining({ action: expect.stringMatching(/^p\d+-/) })]), ledger: { open: ["whodunit"] } });
    }
  });
});
