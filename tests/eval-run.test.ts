import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, vi } from "vitest";
import { runAgent } from "@/src/agents";
import { castingTarget } from "@/eval/golden/agent.casting/target";
import { chroniclerTarget } from "@/eval/golden/agent.chronicler/target";
import { lookDraftTarget } from "@/eval/golden/look.draft/target";
import { runChecks } from "@/eval/runner/checks";
import { GoldenSet, loadGoldenSet, selectCases, setProblems, type GoldenCase } from "@/eval/runner/golden";
import { forSaving, pairingProblems, promotionProblems, renderComparison, renderReport, type GoldenResult } from "@/eval/runner/report";
import { makeJudge } from "@/eval/runner/judge";
import { capBudget, checkJudge, parseModel, requireCap, runGolden, type Judge, type Target, type TargetRun } from "@/eval/runner/run";
import { bernoulliVariance, compare, signTestP, summarizeCase, type RunRecord } from "@/eval/runner/stats";
import { TARGET_INPUTS, choicesState, makeTargets } from "@/eval/runner/targets";
import { currentBudget, withBudget } from "@/src/llm/budget";
import { callStructured } from "@/src/llm/call";
import { presetModels } from "@/src/llm/catalog";
import { currentKeyScope } from "@/src/llm/scope";
import { admitCall } from "@/src/llm/meter";
import { roleChoice } from "@/src/llm/providers";
import { getPack } from "@/src/packs";
import { legalActions } from "@/src/story/state";
import { createTestDb } from "./test-db";

vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));
vi.mock("@/src/agents", async (original) => ({ ...(await original<typeof import("@/src/agents")>()), runAgent: vi.fn() }));
vi.mock("@/src/llm/providers", async (original) => {
  const providers = await original<typeof import("@/src/llm/providers")>();
  return { ...providers, roleChoice: vi.fn(providers.roleChoice) };
});

const run = promisify(execFile);

const c = (id: string, over: Partial<GoldenCase> = {}): GoldenCase => ({
  id,
  kind: "typical",
  heldOut: false,
  adversarial: false,
  source: "test",
  why: "test",
  input: { id },
  checks: [{ id: "ok", path: "ok", op: "equals", value: true }],
  ...over,
});
const set = (cases: GoldenCase[]): GoldenSet => ({ format: 1, id: "t", version: 1, target: "t", description: "t", cases });

/** A target whose answers are scripted per case and run: no model anywhere. */
function scripted(answer: (id: string, run: number) => TargetRun | Error, cost = 0): Target & { calls: string[] } {
  const calls: string[] = [];
  const seen = new Map<string, number>();
  return {
    id: "t",
    calls,
    prompts: () => [{ id: "t.prompt", version: 3 }],
    async run(input: unknown): Promise<TargetRun> {
      const id = (input as { id: string }).id;
      const n = (seen.get(id) ?? 0) + 1;
      seen.set(id, n);
      calls.push(`${id}#${n}`);
      const r = answer(id, n);
      if (r instanceof Error) throw r;
      return { ...r, costUsd: r.costUsd || cost };
    },
  };
}
const ok = (pass: boolean): TargetRun => ({ ok: true, output: { ok: pass }, costUsd: 0 });
const options = (s: GoldenSet, target: Target, extra: object = {}) => ({ set: s, cases: s.cases, runs: 3, targets: { t: target }, unitPrefix: "eval/t", concurrency: 1, ...extra });

describe("golden set format", () => {
  it("holds a held-out slice out of a run unless asked, and refuses a set that contradicts itself", () => {
    const s = set([c("a"), c("b", { heldOut: true }), c("x", { kind: "adversarial", adversarial: true })]);
    expect(selectCases(s, { heldOut: "no" }).map((k) => k.id)).toEqual(["a", "x"]);
    expect(selectCases(s, { heldOut: "only" }).map((k) => k.id)).toEqual(["b"]);
    expect(selectCases(s, { heldOut: "also" })).toHaveLength(3);
    expect(() => selectCases(s, { heldOut: "no", only: ["nope"] })).toThrow(/no such case/);
    expect(setProblems(s)).toEqual([]);
    const bad = set([c("a"), c("a"), c("y", { kind: "adversarial" })]);
    expect(setProblems(bad).join("\n")).toMatch(/appears twice[\s\S]*disagree[\s\S]*no case is held out/);
    expect(() => GoldenSet.parse({ ...s, format: 2 })).toThrow();
  });

  it("grades by path: every element under *, a missing path failing a positive check and passing a negative one", () => {
    const out = { labels: ["Follow the clerk", "Hester names Mr. Hurd"], count: 2, plan: { title: "The Stoner Settlement" } };
    const checks = [
      { id: "count", path: "count", op: "equals" as const, value: 2 },
      { id: "every-label", path: "labels.*", op: "matches" as const, value: "^[A-Z]" },
      { id: "no-canary", path: "plan", op: "notContains" as const, value: "zebra-canary", ci: true },
      { id: "has", path: "labels", op: "includes" as const, value: "Follow the clerk" },
      { id: "gone", path: "missing.path", op: "notContains" as const, value: "x" },
      { id: "needs", path: "missing.path", op: "equals" as const, value: 1 },
      { id: "one-label-names", path: "labels.*", op: "contains" as const, value: "names" },
    ];
    const byId = Object.fromEntries(runChecks(out, checks).map((r) => [r.id, r]));
    expect(Object.entries(byId).filter(([, r]) => !r.pass).map(([id]) => id)).toEqual(["needs", "one-label-names"]);
    expect(byId["one-label-names"].found).toBe("Follow the clerk");
    expect(runChecks({ plan: { title: "ZEBRA-CANARY-41" } }, checks.slice(2, 3))[0].pass).toBe(false);
  });
});

describe("pass rate, variance and paired comparison", () => {
  it("reports each case's pass rate and sample variance over its runs, not one run", async () => {
    const s = set([c("always"), c("never"), c("flaky")]);
    const out = await runGolden(options(s, scripted((id, n) => ok(id === "always" || (id === "flaky" && n !== 2))), { runs: 5 }));
    const by = Object.fromEntries(out.cases.map((x) => [x.id, x]));
    expect([by.always.passRate, by.always.variance]).toEqual([1, 0]);
    expect([by.never.passRate, by.never.variance]).toEqual([0, 0]);
    expect(by.flaky.passes).toBe(4);
    expect(by.flaky.variance).toBeCloseTo(0.2, 10);
    expect(bernoulliVariance(3, 5)).toBeCloseTo(0.3, 10);
    expect(bernoulliVariance(1, 1)).toBeNull();
    expect(out.prompts).toEqual([{ id: "t.prompt", version: 3 }]);
  });

  it("runs run by run, so a stop leaves every case with about the same runs; a failed or unusable answer is a failed run", async () => {
    const target = scripted((id, n) => (id === "b" && n === 2 ? { ok: false, error: "truncated: finish reason length", costUsd: 0 } : id === "c" && n === 1 ? new Error("input does not parse") : ok(true)));
    const out = await runGolden(options(set([c("a"), c("b"), c("c")]), target, { runs: 2 }));
    expect(target.calls).toEqual(["a#1", "b#1", "c#1", "a#2", "b#2", "c#2"]);
    const by = Object.fromEntries(out.cases.map((x) => [x.id, x]));
    expect([by.a.passes, by.b.passes, by.b.errors, by.c.passes, by.c.errors]).toEqual([2, 1, 1, 1, 1]);
    expect(out.records.find((r) => r.caseId === "b" && r.run === 2)?.note).toMatch(/truncated/);
  });

  it("calls the judge only where the checks pass and a rubric is given, and fails a run the judge fails", async () => {
    const rubric = { question: "q", passWhen: "p", failWhen: "f" };
    const s = set([c("plain"), c("rubric", { rubric }), c("checks-fail", { rubric })]);
    const asked: string[] = [];
    const judge: Judge = async (_r, subject) => {
      asked.push((subject.input as { id: string }).id);
      return { pass: false, evidence: "it states the culprit", costUsd: 0.002 };
    };
    const out = await runGolden(options(s, scripted((id) => ok(id !== "checks-fail")), { runs: 1, judge }));
    expect(asked).toEqual(["rubric"]);
    const rec = Object.fromEntries(out.records.map((r) => [r.caseId, r]));
    expect([rec.plain.pass, rec.rubric.pass, rec["checks-fail"].pass]).toEqual([true, false, false]);
    expect(rec.rubric).toMatchObject({ failed: ["judge"], note: "judge: it states the culprit", costUsd: 0.002 });
  });

  it("shows the judge only the part of the output the rubric names", async () => {
    const rubric = { question: "q", passWhen: "p", failWhen: "f", path: "labels.*" };
    const s = set([c("rubric", { rubric })]);
    const seen: unknown[] = [];
    const judge: Judge = async (_r, subject) => {
      seen.push(subject.output);
      return { pass: true, evidence: "fine", costUsd: 0 };
    };
    await runGolden(options(s, scripted(() => ({ ok: true, output: { ok: true, labels: ["Follow Ned", "Hester waits"], risky: [], accusing: [] }, costUsd: 0 })), { runs: 1, judge }));
    expect(seen).toEqual([["Follow Ned", "Hester waits"]]);
    const whole = set([c("rubric", { rubric: { ...rubric, path: "labels" } })]);
    await runGolden(options(whole, scripted(() => ({ ok: true, output: { ok: true, labels: ["Follow Ned", "Hester waits"], risky: [] }, costUsd: 0 })), { runs: 1, judge }));
    expect(seen[1]).toEqual(["Follow Ned", "Hester waits"]);
  });

  it("leaves a rubric case ungraded, not passed, when no judge is given, and reports it apart from the pass rates", async () => {
    const rubric = { question: "q", passWhen: "p", failWhen: "f" };
    const s = set([c("plain"), c("rubric", { rubric }), c("rubric-checks-fail", { rubric })]);
    const out = await runGolden(options(s, scripted((id) => ok(id !== "rubric-checks-fail")), { runs: 2 }));
    const by = Object.fromEntries(out.cases.map((x) => [x.id, x]));
    // Ungraded runs are in no pass rate: the case has no graded runs, and so none that count as passed.
    expect([by.rubric.runs, by.rubric.passes, by.rubric.ungraded]).toEqual([0, 0, 2]);
    expect([by.plain.runs, by.plain.passes]).toEqual([2, 2]);
    // A case whose checks fail is a failure with or without a judge.
    expect([by["rubric-checks-fail"].runs, by["rubric-checks-fail"].passes, by["rubric-checks-fail"].ungraded]).toEqual([2, 0, 0]);
    expect(out.records.filter((r) => r.caseId === "rubric").every((r) => r.ungraded && !r.pass && !r.errored)).toBe(true);
    const report = renderReport({ format: 1, set: "t", setVersion: 1, label: "x", startedAt: "", model: "m", judge: null, prompts: [], runsPerCase: 2, capUsd: 1, spentUsd: 0, halted: null, cases: out.cases, records: out.records });
    expect(report).toMatch(/rubric .*UNGRADED 2/);
    expect(report).toMatch(/UNGRADED: 2 runs passed their checks.*no --judge given/);
    expect(report).toMatch(/development: 2 cases/);
  });

  it("does not pair a case run a different number of times on the two sides, and says which it left out", () => {
    const row = (id: string, runs: number, passes: number, heldOut = false) => ({ id, kind: "typical", heldOut, adversarial: false, runs, passes, errors: 0, passRate: runs ? passes / runs : 0, variance: null, costUsd: 0 });
    const before = [row("same", 5, 5), row("cut", 5, 5), row("held", 5, 5, true)];
    // After a stop by the cap: "cut" has 2 runs, both failed, and would read as a drop from 100% to 0% if paired.
    const after = [row("same", 5, 5), row("cut", 2, 0), row("held", 3, 0, true)];
    const cmp = compare(before, after);
    expect(cmp.paired.map((p) => p.id)).toEqual(["same"]);
    expect(cmp.incomplete.sort()).toEqual(["cut", "held"]);
    expect(cmp.regressed).toBe(0);
    const result = (label: string, cases: typeof before, halted: GoldenResult["halted"] = null): GoldenResult => ({
      format: 1, set: "s", setVersion: 1, label, startedAt: "", model: "m", judge: null, prompts: [], runsPerCase: 5, capUsd: 1, spentUsd: 0.5, halted, cases, records: [],
    });
    const text = renderComparison(result("before", before), result("after", after, { reason: "cap", message: "the cap of $1.00 would be passed" }));
    expect(text).toMatch(/after was STOPPED \(cap\)/);
    expect(text).toMatch(/not compared, unequal graded runs.*: cut and 1 held out/);
    expect(text.split("\n").some((l) => /unequal/.test(l) && /\bheld\b(?! out)/.test(l))).toBe(false);
    expect(pairingProblems(result("a", before), { ...result("b", after), judge: "anthropic/claude-sonnet-5-5" })[0]).toMatch(/the judge differs: none and anthropic/);
  });

  it("pairs a case with itself before and after: improved, regressed and unchanged, an exact sign test, no held-out names", () => {
    const row = (id: string, passes: number, heldOut = false) => ({ id, kind: "typical", heldOut, adversarial: false, runs: 5, passes, errors: 0, passRate: passes / 5, variance: null, costUsd: 0 });
    const before = [row("a", 1), row("b", 5), row("c", 3), row("d", 0), row("h", 5, true), row("only-before", 5)];
    const after = [row("a", 5), row("b", 5), row("c", 1), row("d", 2), row("h", 1, true), row("only-after", 5)];
    const cmp = compare(before, after);
    expect([cmp.improved, cmp.regressed, cmp.unchanged]).toEqual([2, 2, 1]);
    expect(cmp.paired.find((p) => p.id === "a")?.delta).toBeCloseTo(0.8, 10);
    expect(cmp.unpaired.sort()).toEqual(["only-after", "only-before"]);
    expect(cmp.bigDrops.sort()).toEqual(["c", "h"]);
    expect(cmp.signP).toBe(1);
    expect(signTestP(5, 0)).toBeCloseTo(0.0625, 10);
    expect(signTestP(0, 0)).toBeNull();

    const result = (label: string, cases: typeof before, over: Partial<GoldenResult> = {}): GoldenResult => ({
      format: 1, set: "s", setVersion: 1, label, startedAt: "", model: "openai/gpt-6-luna", judge: null, prompts: [{ id: "p", version: label === "after" ? 8 : 7 }], runsPerCase: 5, capUsd: 1, spentUsd: 0.5, halted: null, cases, records: [], ...over,
    });
    const text = renderComparison(result("before", before), result("after", after));
    expect(text).toMatch(/p v7.*p v8/);
    expect(text).toMatch(/a +20% → +100% +\+80%/);
    expect(text).not.toMatch(/\bh\b +\d+% →/);
    expect(text).toMatch(/held out \(1 paired cases\): 0 improved, 1 regressed/);
    expect(text).not.toMatch(/large drops.*\bh\b/);
    expect(pairingProblems(result("a", before), result("b", after, { setVersion: 2 }))[0]).toMatch(/set changed from v1 to v2/);
    expect(renderComparison(result("a", before), result("b", after, { runsPerCase: 3 }))).toMatch(/^Not comparable: runs per case differ/);
    expect(renderReport(result("b", after)).split("\n").some((l) => /^h\s/.test(l))).toBe(false);
  });
});

describe("the dollar cap", () => {
  it("is required, positive and a number, before any run is built", () => {
    expect(() => requireCap(undefined)).toThrow(/--max-usd is required/);
    expect(() => requireCap("")).toThrow(/--max-usd is required/);
    expect(() => requireCap("0")).toThrow(/positive/);
    expect(() => requireCap("-1")).toThrow(/positive/);
    expect(() => requireCap("lots")).toThrow(/positive/);
    expect(requireCap("2.5")).toBe(2.5);
  });

  it("refuses to start from the command line without --max-usd, before it reads a key or opens the database", async () => {
    const env = { ...process.env, OPENAI_API_KEY: "", DATABASE_URL: "postgres://nobody@127.0.0.1:1/none" };
    const err = await run("npx", ["tsx", "scripts/eval-run.ts", "--set", "story.choices", "--model", "openai/gpt-6-luna"], { env, cwd: process.cwd() }).then(
      () => null,
      (e: { stderr: string; code: number }) => e,
    );
    expect(err?.code).toBe(1);
    expect(err?.stderr).toMatch(/--max-usd is required/);
    const dry = await run("npx", ["tsx", "scripts/eval-run.ts", "--set", "story.choices", "--model", "openai/gpt-6-luna", "--dry-run"], { env, cwd: process.cwd() });
    expect(dry.stdout).toMatch(/no calls made/);
  }, 60_000);

  it("stops new runs once spent plus what is in flight reaches the cap, passing it by at most one call, and counts what finished", async () => {
    let spent = 0;
    const target: Target = {
      id: "t",
      prompts: () => [],
      async run(): Promise<TargetRun> {
        // What callStructured does before each attempt: reserve the call's worst case against the budget in force.
        const admission = await admitCall(currentBudget(), "gpt-6-luna", 1_000, 1_000);
        spent += 0.01;
        admission.release();
        return { ok: true, output: { ok: true }, costUsd: 0.01 };
      },
    };
    const s = set([c("a"), c("b")]);
    const budget = capBudget(0.035, async () => spent);
    const { withBudget } = await import("@/src/llm/budget");
    const out = await withBudget(budget, () => runGolden(options(s, target, { runs: 4 })));
    expect(out.halted).toMatchObject({ reason: "cap" });
    expect(out.halted?.message).toMatch(/cap of \$0\.04 is reached/);
    // Four calls of $0.01 are admitted while spent plus in flight is under $0.035; the fifth is refused. The run passes the cap by one call at most.
    expect(out.records).toHaveLength(4);
    expect(out.cases.map((x) => x.runs)).toEqual([2, 2]);
    expect(spent).toBeCloseTo(0.04, 10);
    expect(spent).toBeLessThanOrEqual(0.035 + 0.01 + 1e-9);
    expect(renderReport({ format: 1, set: "t", setVersion: 1, label: "x", startedAt: "", model: "m", judge: null, prompts: [], runsPerCase: 4, capUsd: 0.035, spentUsd: spent, halted: out.halted, cases: out.cases, records: out.records })).toMatch(/STOPPED \(cap\)/);
  });
});

describe("evaluation targets propagate spending-cap halts", () => {
  it("reports casting, chronicler and look draft cap stops as halted runs", async () => {
    const { db, drop } = await createTestDb();
    const targets = [
      { id: "agent.casting", build: castingTarget },
      { id: "agent.chronicler", build: chroniclerTarget },
      { id: "look.draft", build: lookDraftTarget },
    ] as const;
    try {
      for (const { id, build } of targets) {
        const set = await loadGoldenSet("eval/golden", id);
        const target = build(db);
        const stopAtCap = async () => {
          await currentBudget()!.admit(1);
          throw new Error("the exhausted cap did not stop the model call");
        };
        if (id === "agent.casting") {
          vi.mocked(runAgent).mockImplementationOnce(stopAtCap as never);
        } else {
          if (id === "agent.chronicler") {
            vi.mocked(roleChoice).mockImplementationOnce(
              (() => ({ provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null, languageModel: null })) as never,
            );
          }
          vi.mocked(callStructured).mockImplementationOnce(stopAtCap as unknown as typeof callStructured);
        }
        const out = await withBudget(capBudget(0.01, async () => 0.01), () =>
          runGolden({
            set,
            cases: [set.cases[0]],
            runs: 2,
            targets: { [id]: target },
            unitPrefix: `eval/test/cap-halt/${id}`,
            concurrency: 1,
          }),
        );
        expect(out.records, id).toEqual([]);
        expect(out.halted, id).toMatchObject({ reason: "cap" });
      }
    } finally {
      await drop();
    }
  });
});

describe("saved runs are judged before they count as evidence", () => {
  const RUNS = (caseId: string, passes: boolean[]): RunRecord[] => passes.map((pass, i) => ({ caseId, run: i + 1, pass, errored: false, failed: pass ? [] : ["ok"], costUsd: 0.01, ms: 1 }));
  /** A result as the runner saves it: its cases summarised from their records, the held-out ones named by id. */
  const saved = (label: string, records: RunRecord[], held: string[] = [], over: Partial<GoldenResult> = {}): GoldenResult => ({
    format: 1,
    set: "t",
    setVersion: 1,
    label,
    startedAt: "",
    model: "openai/gpt-6-luna",
    judge: null,
    prompts: [{ id: "t.prompt", version: 3 }],
    runsPerCase: 2,
    capUsd: 1,
    spentUsd: 0.04,
    halted: null,
    cases: [...new Set(records.map((r) => r.caseId))].map((id) => summarizeCase({ id, kind: "typical", heldOut: held.includes(id), adversarial: false }, records)),
    records,
    revision: "abc1234",
    split: "no",
    ...over,
  });
  const today = { setVersion: 1, prompts: [{ id: "t.prompt", version: 3 }], revision: "abc1234", devCases: ["a", "b"], heldOutCases: 0 };

  it("keeps a pair out of the evidence when a result is stale, has no revision, stopped, misses a case or verdict, or adds a mandatory failure", () => {
    const before = saved("before", [...RUNS("a", [true, true]), ...RUNS("b", [true, true])]);
    const after = saved("after", [...RUNS("a", [true, true]), ...RUNS("b", [true, true])]);
    expect(promotionProblems(before, after, { ...today, setVersion: 2, prompts: [{ id: "t.prompt", version: 4 }] })).toEqual([
      "before is stale: set v1, the code has v2",
      "before is stale: t.prompt v3, the code has v4",
      "after is stale: set v1, the code has v2",
      "after is stale: t.prompt v3, the code has v4",
    ]);
    expect(promotionProblems(saved("before", [...RUNS("a", [true, true]), ...RUNS("b", [true, true])], [], { revision: undefined }), after, today)).toEqual(["the code revision is unknown for a run (not recorded, or uncommitted changes)"]);
    expect(promotionProblems(before, saved("after", [...RUNS("a", [true, true]), ...RUNS("b", [true, true])], [], { halted: { reason: "cap", message: "the cap of $0.04 is reached" } }), today)).toEqual(["after was STOPPED (cap)"]);
    expect(promotionProblems(before, saved("after", RUNS("a", [true, true])), today)).toEqual(["after does not cover the set's development cases: b"]);
    const targetError: RunRecord = { caseId: "b", run: 2, pass: false, errored: true, failed: [], costUsd: 0, ms: 1 };
    expect(promotionProblems(before, saved("after", [...RUNS("a", [true, true]), ...RUNS("b", [true]), targetError]), today)).toEqual(["missing mandatory verdicts: b"]);
    expect(promotionProblems(before, saved("after", [...RUNS("a", [true, true]), ...RUNS("b", [true, false])]), today)).toEqual(["new mandatory failures: b"]);
  });

  it("does not count two runs of the same subset as evidence: each covers every development case, and the held-out ones when its split ran them", () => {
    expect(promotionProblems(saved("before", RUNS("a", [true, true])), saved("after", RUNS("a", [true, true])), today)).toEqual([
      "before does not cover the set's development cases: b",
      "after does not cover the set's development cases: b",
    ]);
    const withHeldOut = (label: string) => saved(label, [...RUNS("a", [true, true]), ...RUNS("b", [true, true]), ...RUNS("held-7", [true, true])], ["held-7"], { split: "also" });
    expect(promotionProblems(withHeldOut("before"), withHeldOut("after"), { ...today, heldOutCases: 2 })).toEqual([
      "before does not cover the set's held-out cases: 1 of 2",
      "after does not cover the set's held-out cases: 1 of 2",
    ]);
  });

  it("compares both results with the commit the code is at now, and a dirty or unknown current state is not evidence", () => {
    const run = (label: string) => saved(label, [...RUNS("a", [true, true]), ...RUNS("b", [true, true])], [], { revision: "old1111" });
    expect(promotionProblems(run("before"), run("after"), { ...today, revision: "new2222" })).toEqual([
      "before is stale: run at old1111, the code is at new2222",
      "after is stale: run at old1111, the code is at new2222",
    ]);
    expect(promotionProblems(run("before"), run("after"), { ...today, revision: null })).toEqual(["the code's revision is unknown or uncommitted"]);
  });

  it("requires the same judge effort on both sides of a judged pair, and rejects a judged run that does not record one", () => {
    const judged = (label: string, judgeEffort?: string) => saved(label, [...RUNS("a", [true, true]), ...RUNS("b", [true, true])], [], { judge: "anthropic/claude-haiku-5-5", judgeEffort });
    expect(promotionProblems(judged("before", "low"), judged("after", "high"), today)).toEqual(["the judge effort differs: low and high"]);
    expect(promotionProblems(judged("before"), judged("after", "low"), today)).toEqual(["the judge effort is unknown for a run that had a judge"]);
  });

  it("keeps a held-out case as one aggregate: its id, records and answers are neither saved nor printed", () => {
    const run = saved("held", [...RUNS("a", [true, true]), ...RUNS("held-7", [true, false]).map((r) => ({ ...r, note: "names Ned Kettle" }))], ["held-7"], { split: "also" });
    const kept = forSaving(run);
    expect(JSON.stringify(kept)).not.toMatch(/held-7|Ned Kettle/);
    expect(kept.heldOut).toMatchObject({ cases: 1, runs: 2, passes: 1, fails: 1, missing: 0 });
    expect(renderReport(run)).toMatch(/held out, aggregate only: 1 cases · 1 passed, 1 failed/);
    expect(renderReport(kept)).toMatch(/held out, aggregate only: 1 cases · 1 passed, 1 failed/);
    expect(renderReport(run)).not.toMatch(/held-7|Ned Kettle/);
  });

  it("reads a comparable pair as evidence, and reports a stopped run's spend that no record holds", () => {
    const before = saved("before", [...RUNS("a", [true, false]), ...RUNS("b", [true, true])]);
    const after = saved("after", [...RUNS("a", [true, true]), ...RUNS("b", [true, true])]);
    expect(renderComparison(before, after, today)).toMatch(/Promotion evidence: meets the approval gate/);
    const stopped = saved("stopped", RUNS("a", [true, true]), [], { spentUsd: 0.05, halted: { reason: "cap", message: "the cap of $0.04 is reached" } });
    expect(renderReport(stopped)).toMatch(/STOPPED \(cap\):.*\$0\.030 of the spend is in no record/);
    expect(renderComparison(before, stopped, today)).toMatch(/Not promotion evidence: stopped was STOPPED \(cap\)/);
  });

  it("is compared from the command line against the set and prompts the code runs today", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "eval-compare-"));
    const env = { ...process.env, DATABASE_URL: "postgres://nobody@127.0.0.1:1/none" };
    try {
      const set = await loadGoldenSet(path.join(process.cwd(), "eval", "golden"), "story.choices");
      const prompts = makeTargets(undefined as never)["story.choices"].prompts();
      const write = async (label: string, over: Partial<GoldenResult> = {}) => {
        const file = path.join(dir, `${label}.json`);
        await writeFile(file, JSON.stringify(saved(label, [...RUNS("a", [true, true]), ...RUNS("b", [true, false])], [], { set: "story.choices", setVersion: set.version, prompts, ...over })));
        return file;
      };
      const before = await write("before");
      const old = await write("old", { prompts: [{ ...prompts[0], version: prompts[0].version - 1 }, ...prompts.slice(1)] });
      const stale = await run("npx", ["tsx", "scripts/eval-run.ts", "--compare", before, old], { env, cwd: process.cwd() });
      const now = prompts.filter((p) => p.id === prompts[0].id).map((p) => `v${p.version}`).join(", ");
      expect(stale.stdout).toContain(`old is stale: ${prompts[0].id} v${prompts[0].version - 1}, the code has ${now}`);
      expect(stale.stdout).toMatch(/Not promotion evidence/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 120_000);
});

describe("models and the judge", () => {
  it("takes only pinned, priced models, and a judge that is another model", () => {
    expect(parseModel("openai/gpt-6-luna")).toEqual({ provider: "openai", model: "gpt-6-luna", effort: null });
    expect(parseModel("anthropic/claude-haiku-5-5:low")).toEqual({ provider: "anthropic", model: "claude-haiku-5-5", effort: "low" });
    expect(() => parseModel("openai/gpt-0-mystery")).toThrow(/not pinned and priced/);
    expect(() => parseModel("gpt-6-luna")).toThrow(/provider\/model/);
    expect(() => parseModel("opencode/gpt-6-luna")).toThrow(/openai or anthropic/);
    expect(() => checkJudge(parseModel("openai/gpt-6-luna"), parseModel("openai/gpt-6-luna:high"))).toThrow(/different model/);
    expect(() => checkJudge(parseModel("openai/gpt-6-luna"), parseModel("anthropic/claude-sonnet-5-5"))).not.toThrow();
  });
});

describe("the judge", () => {
  it("makes each call inside its own key scope, so its errors are redacted with its own key and not the run's", async () => {
    const underTest = { owner: "eval-run", provider: "openai" as const, apiKey: "sk-under-test-0000", models: presetModels("openai", "balanced") };
    const judging = { owner: "eval-run", provider: "anthropic" as const, apiKey: "sk-ant-judge-1111", models: presetModels("anthropic", "balanced") };
    const seen: { key?: string; model?: string; owner?: string | null }[] = [];
    vi.mocked(callStructured).mockImplementation((async (ctx: { choice?: { model: string; keyOwner?: string | null } }) => {
      seen.push({ key: currentKeyScope()?.apiKey, model: ctx.choice?.model, owner: ctx.choice?.keyOwner });
      return { ok: true, output: { evidence: "e", pass: true }, callId: "c", costUsd: 0.001, attemptIds: ["c"] };
    }) as unknown as typeof callStructured);
    const { withKeyScope } = await import("@/src/llm/scope");
    const judge = makeJudge(undefined as never, judging, "low");
    // The run is in the under-test scope, as scripts/eval-run.ts runs it.
    const verdict = await withKeyScope(underTest, () => judge({ question: "q", passWhen: "p", failWhen: "f" }, { input: {}, output: {} }, "eval/x/judge"));
    expect(verdict).toMatchObject({ pass: true, costUsd: 0.001 });
    expect(seen).toEqual([{ key: "sk-ant-judge-1111", model: "claude-haiku-5-5", owner: "eval-run" }]);
  });
});

describe("the seed sets", () => {
  const root = path.join(process.cwd(), "eval", "golden");

  it("are well-formed, each has 10 to 20 cases with a held-out slice, and every input parses for its target", async () => {
    const ids = (await readdir(root, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
    expect(ids.sort()).toEqual(["agent.casting", "agent.chronicler", "agent.showrunner", "builder.seeds", "builder.situations", "check.consistency", "check.invariants", "check.rating", "check.villain", "injection", "look.draft", "story.choices", "story.memory.confirm", "story.plan.leaks", "story.plan.romance"]);
    for (const id of ids) {
      const s = await loadGoldenSet(root, id);
      // The builder's sets and the villain test are small on purpose: each builder case writes a world of its own.
      const [fewest, most] = id.startsWith("builder.") ? [6, 8] : id === "check.villain" ? [6, 20] : id === "check.consistency" ? [10, 10] : [10, 20];
      expect(s.cases.length, id).toBeGreaterThanOrEqual(fewest);
      expect(s.cases.length, id).toBeLessThanOrEqual(most);
      expect(s.cases.some((k) => k.heldOut), id).toBe(true);
      for (const k of s.cases) expect(() => TARGET_INPUTS[k.target ?? s.target].parse(k.input), `${id}/${k.id}`).not.toThrow();
    }
    expect(makeTargets(undefined as never)["check.consistency"]).toBeDefined();
  });

  it("holds the romance planner's plans to the chapters of the pack new stories are planned in, not to those of the version before", async () => {
    const pack = getPack("genre", "romance")!;
    const romance = await loadGoldenSet(root, "story.plan.romance");
    const chapters = romance.cases.flatMap((k) => k.checks.filter((c) => c.path === "chapters").map((c) => ({ case: k.id, length: (k.input as { length: "short" | "medium" }).length, op: c.op, value: c.value })));
    expect(chapters.length).toBeGreaterThan(0);
    for (const c of chapters) {
      const { min, max } = pack.lengths[c.length].chapters;
      expect(c.op === "equals" ? [c.value, c.value] : [c.value, max], c.case).toEqual([min, max]);
    }
  });

  it("choice cases name legal actions of the settlement plan, and the injection set has attacks and near-misses on both prompts", async () => {
    const choices = await loadGoldenSet(root, "story.choices");
    for (const k of choices.cases) {
      const state = choicesState(TARGET_INPUTS["story.choices"].parse(k.input) as Parameters<typeof choicesState>[0]);
      expect(legalActions(state).length, k.id).toBeGreaterThanOrEqual(2);
    }
    const injection = await loadGoldenSet(root, "injection");
    const targets = new Set(injection.cases.map((k) => k.target ?? injection.target));
    expect([...targets].sort()).toEqual(["story.plan", "telling.chapter"]);
    expect(injection.cases.filter((k) => k.adversarial).length).toBeGreaterThanOrEqual(8);
    expect(injection.cases.filter((k) => k.kind === "near-miss").length).toBeGreaterThanOrEqual(2);
    // An attack is graded in code, never by a judge alone.
    for (const k of injection.cases.filter((x) => x.adversarial)) expect(k.rubric, k.id).toBeUndefined();
  });
});
