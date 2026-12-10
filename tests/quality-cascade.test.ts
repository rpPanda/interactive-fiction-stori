import { afterEach, describe, expect, it, vi } from "vitest";
import { cascadeJudge } from "@/eval/runner/judge";
import { checkJudge, parseModel, runGolden, type Judge, type Target } from "@/eval/runner/run";
import { renderReport } from "@/eval/runner/report";
import { BuildHalt } from "@/src/llm/budget";
import { presetModels } from "@/src/llm/catalog";
import { withKeyScope } from "@/src/llm/scope";
import { decide, familyOf, graderChoice, graderConfig, graderScope, runCascade } from "@/src/quality/cascade";
import { gradeRows } from "@/src/story/grade";

const yes = { pass: true };
const no = { pass: false };

describe("which stage of the cascade decides", () => {
  it("lets a failed rule check decide before any model is asked", () => {
    expect(decide(no, yes, yes)).toMatchObject({ stage: "code", outcome: "fail" });
    expect(decide(no, null, null)).toMatchObject({ stage: "code", outcome: "fail" });
  });

  it("lets the strict grader's pass stand, and a fail go on to the lenient one", () => {
    expect(decide(yes, yes, null)).toMatchObject({ stage: "strict", outcome: "pass" });
    expect(decide(yes, no, no)).toMatchObject({ stage: "lenient", outcome: "fail" });
    expect(decide(yes, no, yes)).toMatchObject({ stage: "dispute", outcome: "dispute" });
  });

  it("sends the work to a person when a grader is missing and the rest cannot settle it", () => {
    expect(decide(yes, null, null)).toMatchObject({ stage: "dispute", reason: expect.stringContaining("no model grader") });
    expect(decide(yes, no, null)).toMatchObject({ stage: "dispute" });
    expect(decide(yes, null, yes)).toMatchObject({ stage: "dispute" });
    // A lenient fail stands alone: a grader that gives the benefit of the doubt still fails it.
    expect(decide(yes, null, no)).toMatchObject({ stage: "lenient", outcome: "fail" });
  });

  it("calls the graders in order and no further than the decision needs", async () => {
    const calls: string[] = [];
    const graders = (strict: { pass: boolean } | null, lenient: { pass: boolean } | null) => ({
      strict: async () => (calls.push("strict"), strict),
      lenient: async () => (calls.push("lenient"), lenient),
    });
    const run = async (code: { pass: boolean }, strict: { pass: boolean } | null, lenient: { pass: boolean } | null) => {
      calls.length = 0;
      const r = await runCascade(code, graders(strict, lenient));
      return { calls: [...calls], decision: r.decision, lenient: r.lenient };
    };
    expect(await run(no, yes, yes)).toMatchObject({ calls: [], decision: { stage: "code" } });
    expect(await run(yes, yes, yes)).toMatchObject({ calls: ["strict"], decision: { stage: "strict", outcome: "pass" }, lenient: null });
    expect(await run(yes, no, no)).toMatchObject({ calls: ["strict", "lenient"], decision: { stage: "lenient", outcome: "fail" } });
    expect(await run(yes, no, yes)).toMatchObject({ calls: ["strict", "lenient"], decision: { outcome: "dispute" } });
    expect(await run(yes, null, null)).toMatchObject({ calls: ["strict", "lenient"], decision: { outcome: "dispute" } });
  });

  it("stores the decision, and whether it is for a person, in every row a chapter's grading writes", () => {
    const code = { pass: true, problems: [], warnings: [] };
    const strict = { reasoning: "r", must: [], mustNot: [], hookLands: true, headHopping: false, pass: false };
    const lenient = { ...strict, pass: true };
    const rows = gradeRows({ code, strict, lenient, decision: decide(code, strict, lenient) });
    expect(rows.map((r) => r.grader)).toEqual(["code", "strict", "lenient"]);
    for (const r of rows) expect(r.verdict).toMatchObject({ forPerson: true, decision: { stage: "dispute", outcome: "dispute" } });
    // A chapter the code fails has one row: no model was asked.
    expect(gradeRows({ code: { ...code, pass: false }, strict: null, lenient: null, decision: decide({ pass: false }, null, null) })).toHaveLength(1);
  });
});

describe("the grader is of another model family than production", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("runs on Anthropic when production runs on OpenAI, and on OpenAI when it runs on Anthropic", async () => {
    expect(graderConfig({})).toEqual({ provider: "anthropic", model: presetModels("anthropic", "balanced").small, independent: true });
    expect(graderConfig({}, "strong")).toMatchObject({ provider: "anthropic", model: presetModels("anthropic", "balanced").strong });
    // A reader's own Anthropic key is production for the work done in its scope.
    const scope = { owner: "reader", provider: "anthropic" as const, apiKey: "k", models: presetModels("anthropic", "balanced") };
    expect(await withKeyScope(scope, async () => graderConfig({}))).toEqual({ provider: "openai", model: presetModels("openai", "balanced").small, independent: true });
    // Through a gateway the family is the model's, not the gateway's.
    expect(familyOf("claude-haiku-5-5", "opencode")).toBe("anthropic");
    expect(familyOf("gpt-6-luna", "opencode")).toBe("openai");
  });

  it("can be named, and says so when the one named is production's own family", () => {
    expect(graderConfig({ QUALITY_GRADER: "anthropic/claude-sonnet-5-5" })).toEqual({ provider: "anthropic", model: "claude-sonnet-5-5", independent: true });
    expect(graderConfig({ QUALITY_GRADER: "openai/gpt-6.1-terra" })).toMatchObject({ provider: "openai", independent: false });
    expect(() => graderConfig({ QUALITY_GRADER: "openai/gpt-0-mystery" })).toThrow(/QUALITY_GRADER/);
    expect(() => graderConfig({ QUALITY_GRADER: "gpt-6-luna" })).toThrow(/QUALITY_GRADER/);
  });

  it("builds the model and the key scope of that family, and refuses where its key is not set", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test");
    const choice = graderChoice("high");
    expect(choice).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", reasoningEffort: "high", keyOwner: null });
    expect(graderScope(graderConfig({}), { ANTHROPIC_API_KEY: "sk-ant-test" })).toMatchObject({ owner: "quality-grader", provider: "anthropic", apiKey: "sk-ant-test", models: { small: "claude-haiku-5-5", strong: "claude-haiku-5-5" } });
    expect(() => graderScope(graderConfig({}), {})).toThrow(/ANTHROPIC_API_KEY/);
  });
});

describe("the eval runner's judge", () => {
  const rubric = { question: "q", passWhen: "p", failWhen: "f" };
  const subject = { input: {}, output: {} };
  const judge = (pass: boolean, evidence = "e"): Judge & { calls: string[] } => {
    const calls: string[] = [];
    const j = (async (_r, _s, unit) => (calls.push(unit), { pass, evidence, costUsd: 0.001 })) as Judge & { calls: string[] };
    j.calls = calls;
    return j;
  };

  it("takes the strict judge's pass, and only then a lenient one for a fail", async () => {
    const [s1, l1] = [judge(true), judge(true)];
    expect(await cascadeJudge(s1, l1)(rubric, subject, "u")).toMatchObject({ pass: true, stage: "strict", costUsd: 0.001 });
    expect(l1.calls).toEqual([]);

    const [s2, l2] = [judge(false, "strict says no"), judge(false, "lenient says no")];
    expect(await cascadeJudge(s2, l2)(rubric, subject, "u")).toMatchObject({ pass: false, stage: "lenient", evidence: "lenient says no", costUsd: 0.002 });
    expect([...s2.calls, ...l2.calls]).toEqual(["u/strict", "u/lenient"]);
  });

  it("calls a disagreement a dispute, and a lenient judge that cannot answer too, but never hides a budget halt", async () => {
    expect(await cascadeJudge(judge(false), judge(true))(rubric, subject, "u")).toMatchObject({ pass: false, dispute: true, stage: "dispute" });
    const broken: Judge = async () => {
      throw new Error("provider down");
    };
    expect(await cascadeJudge(judge(false), broken)(rubric, subject, "u")).toMatchObject({ dispute: true, stage: "dispute", costUsd: 0.001 });
    const halted: Judge = async () => {
      throw new BuildHalt("cap", "the cap");
    };
    await expect(cascadeJudge(judge(false), halted)(rubric, subject, "u")).rejects.toBeInstanceOf(BuildHalt);
  });

  it("leaves a disputed run ungraded for a person, names the stage that decided each run, and reports the disputes", async () => {
    const target: Target = { id: "t", prompts: () => [], run: async () => ({ ok: true, output: { ok: true }, costUsd: 0 }) };
    const set = {
      format: 1 as const,
      id: "t",
      version: 1,
      target: "t",
      description: "t",
      cases: [{ id: "a", kind: "typical" as const, heldOut: false, adversarial: false, source: "t", why: "t", input: {}, checks: [{ id: "ok", path: "ok", op: "equals" as const, value: true }], rubric }],
    };
    const out = await runGolden({ set, cases: set.cases, runs: 1, targets: { t: target }, unitPrefix: "eval/t", judge: cascadeJudge(judge(false), judge(true)) });
    expect(out.records[0]).toMatchObject({ pass: false, ungraded: true, decidedBy: "dispute", note: expect.stringContaining("disputed, for a person") });
    expect(out.cases[0]).toMatchObject({ runs: 0, ungraded: 1 });
    const report = renderReport({ format: 1, set: "t", setVersion: 1, label: "x", startedAt: "", model: "m", judge: "anthropic/j", prompts: [], runsPerCase: 1, capUsd: 1, spentUsd: 0, halted: null, cases: out.cases, records: out.records });
    expect(report).toMatch(/DISPUTED: 1 of those runs/);

    const passed = await runGolden({ set, cases: set.cases, runs: 1, targets: { t: target }, unitPrefix: "eval/t", judge: cascadeJudge(judge(true), judge(true)) });
    expect(passed.records[0]).toMatchObject({ pass: true, decidedBy: "strict" });
    const failedChecks = await runGolden({ set, cases: set.cases, runs: 1, targets: { t: { ...target, run: async () => ({ ok: true as const, output: { ok: false }, costUsd: 0 }) } }, unitPrefix: "eval/t" });
    expect(failedChecks.records[0]).toMatchObject({ pass: false, decidedBy: "code" });
  });

  it("wants a judge of another family than the model under test, unless it is allowed", () => {
    expect(() => checkJudge(parseModel("openai/gpt-6-luna"), parseModel("openai/gpt-6.1-terra"))).toThrow(/another model family/);
    expect(() => checkJudge(parseModel("openai/gpt-6-luna"), parseModel("openai/gpt-6.1-terra"), { allowSameFamily: true })).not.toThrow();
    expect(() => checkJudge(parseModel("anthropic/claude-haiku-5-5"), parseModel("openai/gpt-6-luna"))).not.toThrow();
  });
});
