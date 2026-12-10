// What the builder's eval targets spend (Engine I): every model call of a builder stage run by an eval is named under the run's
// unit, so the run's cap holds against it and its report adds it up; and the rows are kept when the case's world is taken away.
// The first paid run reported "spent $0.000" and left no model_call rows: the calls were named for the stage, not the run, and
// the rows referred to a builder_run that went with the world. The provider is never reached: generateText answers.
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadGoldenSet } from "@/eval/runner/golden";
import { capBudget } from "@/eval/runner/run";
import { makeTargets, prefixCost } from "@/eval/runner/targets";
import type { Db } from "@/src/db";
import { BuildHalt, withBudget } from "@/src/llm/budget";
import { withKeyScope, type KeyScope } from "@/src/llm/scope";
import { createTestDb } from "./test-db";

vi.mock("ai", async (importOriginal) => ({ ...(await importOriginal<typeof import("ai")>()), generateText: vi.fn() }));
const { generateText } = await import("ai");

const usage = {
  inputTokens: 3_000,
  inputTokenDetails: { noCacheTokens: 3_000, cacheReadTokens: 0, cacheWriteTokens: 0 },
  outputTokens: 400,
  outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
  totalTokens: undefined,
};
/** The sift finds nothing and the scene does not recur: the calls are paid for and nothing is proposed. */
const answer = (options: { system?: string }) => {
  const output = /story seeds/.test(options.system ?? "") ? { seeds: [] } : { recurs: false, name: "", setting: "", present: [], roles: [], shape: "", quotes: [] };
  return { text: JSON.stringify(output), finishReason: "stop", output, usage };
};
const scope: KeyScope = { owner: "eval-run", provider: "openai", apiKey: "sk-test-1111", models: { strong: "gpt-6-luna", prose: "gpt-6-luna", small: "gpt-6-luna" } };

let db: Db;
let drop: () => Promise<void>;
const root = path.join(process.cwd(), "eval", "golden");

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  vi.mocked(generateText).mockImplementation((async (options: { system?: string }) => answer(options)) as unknown as typeof generateText);
});
afterAll(async () => drop());

const caseOf = async (set: string, id: string) => (await loadGoldenSet(root, set)).cases.find((c) => c.id === id)!;
const rows = (prefix: string) => db.selectFrom("model_call").select(["stage", "unit", "run_id", "cost_usd", "prompt_id"]).where("unit", "like", `${prefix}%`).execute();

describe("the builder targets in an eval run", () => {
  it.each([
    ["builder.seeds", "nothing-here", "seeds", "derive.seeds"],
    ["builder.situations", "monday-reckoning", "situations", "derive.situation"],
  ])("name their calls under the run, add them up in its spend, and keep the rows when the case's world is gone: %s %s", async (set, id, stage, promptId) => {
    const c = await caseOf(set, id);
    const prefix = `eval/spend-${stage}/${set}/${id}/1`;
    const cap = capBudget(1, () => prefixCost(db, "eval/spend-" + stage + "/"));
    const run = await withKeyScope(scope, () => withBudget(cap, () => makeTargets(db)[set].run(c.input, { unit: prefix })));
    expect(run.ok).toBe(true);

    // The world, its book and the stage's run are gone, and the calls stay: named under the run's unit, with no run left to refer to.
    expect(await db.selectFrom("world").select("id").where("eval_run", "is not", null).execute()).toEqual([]);
    expect(await db.selectFrom("builder_run").select("id").where("stage", "=", stage).execute()).toEqual([]);
    const kept = await rows(`${prefix}/`);
    expect(kept.length).toBeGreaterThanOrEqual(1);
    expect(kept.every((r) => r.stage === stage && r.prompt_id === promptId && r.run_id === null && Number(r.cost_usd) > 0)).toBe(true);

    // What the report says is spent is what the rows add up to, which is what the target said the case cost; the cap reads the same rows.
    const total = kept.reduce((n, r) => n + Number(r.cost_usd), 0);
    expect(total).toBeGreaterThan(0);
    expect(await prefixCost(db, `eval/spend-${stage}/`)).toBeCloseTo(total, 6);
    expect((run as { costUsd: number }).costUsd).toBeCloseTo(total, 6);
    await expect(capBudget(total / 2, () => prefixCost(db, `eval/spend-${stage}/`)).admit(0.000001)).rejects.toBeInstanceOf(BuildHalt);
  });

  it("are held to the run's cap before a call is sent, and the halt ends the run instead of failing the case", async () => {
    const c = await caseOf("builder.seeds", "nothing-here");
    const before = vi.mocked(generateText).mock.calls.length;
    const prefix = "eval/spend-capped/builder.seeds/nothing-here/1";
    const tiny = capBudget(0.00001, () => prefixCost(db, "eval/spend-capped/"));
    await expect(withKeyScope(scope, () => withBudget(tiny, () => makeTargets(db)["builder.seeds"].run(c.input, { unit: prefix })))).rejects.toBeInstanceOf(BuildHalt);
    expect(vi.mocked(generateText).mock.calls.length).toBe(before);
    expect(await rows(`${prefix}/`)).toEqual([]);
    // Nothing of the case is left behind.
    expect(await db.selectFrom("world").select("id").where("eval_run", "is not", null).execute()).toEqual([]);
  });
});
