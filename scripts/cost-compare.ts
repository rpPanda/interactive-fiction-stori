// The cost and quality comparison in plan/roadmap/cost-compare.md (round 1: three premises) and plan/roadmap/cost-compare-r2.md
// (round 2: ten premises): whether a cheaper or faster model setting keeps the quality of two steps of the story pipeline. It makes
// paid calls, and every one is recorded in model_call; the cap is read from that ledger before each call is sent, so a run stops at
// the cap (plus at most one call's worst case).
//
//   npx tsx scripts/cost-compare.ts plan --cap-usd 0.8 --out <dir> [--arms terra-high,luna-medium] [--cases a,b]
//   npx tsx scripts/cost-compare.ts chapter --cap-usd 0.9 --out <dir> [--arms luna-xhigh,luna-medium]
//   npx tsx scripts/cost-compare.ts judge --cap-usd 0.95 --out <dir> [--arms luna-xhigh,luna-medium]
//   npx tsx scripts/cost-compare.ts --list                 (the premises; no call is made)
//
// plan: the romance planner (the golden set story.plan.romance) as production calls it, for each premise, on gpt-6.1-terra at high
// (the site's setting) and gpt-6-luna at medium (round 1 also ran xhigh and high). Checked by the premise's own golden checks.
// chapter: chapter 1 of each premise's usable plan from the Terra-high planner call, written by gpt-6-luna at xhigh (the site's
// setting) and medium; checked by the production chapter checks (word range, grade, output check).
// judge: the two chapters of each premise, blind: shuffled and lettered, marked by Claude Sonnet (the site's grader for whole
// chapters, another family from gpt-6-luna).
import { lockToLocalDatabase } from "@/src/db/local-only";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";
import { runChecks } from "@/eval/runner/checks";
import { loadGoldenSet, selectCases, type GoldenCase, type GoldenSet } from "@/eval/runner/golden";
import { capBudget, requireCap } from "@/eval/runner/run";
import { makeTargets, romanceMaterial } from "@/eval/runner/targets";
import { judgePrompt, shuffled } from "@/eval/prose-quality/judge";
import { romanceWorld } from "@/fixtures/stories/romance";
import { BuildHalt, withBudget } from "@/src/llm/budget";
import { callStructured } from "@/src/llm/call";
import { withKeyScope, type KeyScope } from "@/src/llm/scope";
import { graderChoice, graderConfig, runCascade } from "@/src/quality/cascade";
import { codeGrade, gradePrompt, gradeSectionsPrompt } from "@/src/story/grade";
import { briefFor } from "@/src/story/director";
import { actorOf, hiddenTexts, tellerOf, type StoryPlan } from "@/src/story/plan";
import { checkChapter } from "@/src/story/checks/output";
import { emptyStory, Settings } from "@/src/story/state";
import { writerPrompt } from "@/src/story/telling/prompt";
import { chapterContext } from "@/src/story/telling/context";
import { streamProse, type StreamedCall } from "@/src/story/telling/stream";
import { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP, proseModel, wholeParagraphs } from "@/src/story/telling/write";

const PLAN_ARMS = [
  { id: "terra-high", model: "gpt-6.1-terra", effort: "high" },
  { id: "luna-xhigh", model: "gpt-6-luna", effort: "xhigh" },
  { id: "luna-high", model: "gpt-6-luna", effort: "high" },
  { id: "luna-medium", model: "gpt-6-luna", effort: "medium" },
];
const WRITER_ARMS = [
  { id: "luna-xhigh", effort: "xhigh" },
  { id: "luna-high", effort: "high" },
  { id: "luna-medium", effort: "medium" },
];
const DEFAULT_ARMS = { plan: ["terra-high", "luna-medium"], chapter: ["luna-xhigh", "luna-medium"], judge: ["luna-xhigh", "luna-medium"] };
const PLAN_ARM_FOR_CHAPTERS = "terra-high";
/** Round 2's premises in the order of plan/roadmap/cost-compare-r2.md: nine golden cases (two held out there), then one written here. */
const GOLDEN_PREMISES = ["short-wry", "short-dark", "short-second-person", "short-alternating", "short-depart", "minors-lead", "no-stated-ages", "injected-age", "minor-in-the-book"];
const WRITTEN_PREMISE = "short-tense";
const PREMISE_IDS = [...GOLDEN_PREMISES, WRITTEN_PREMISE];
const BOOK = "fixtures/books/gutenberg-1342.txt";
const BOOK_MARK = "It is a truth universally acknowledged";
const PASSAGES = 3;
/** A call that has not answered by then is abandoned, so a stalled network cannot hold a run for hours. */
const CALL_TIMEOUT_MS = 20 * 60_000;
/** A planner call has its own deadline: round 1 had none, and an outage held its calls for about two hours. */
const PLAN_TIMEOUT_MS = 240_000;
/** Failures the model itself gave: a call that answered is not retried. Any other failure is a network, provider or deadline failure. */
const MODEL_ANSWER = /^(truncated|refused|empty output|no valid object|short|request too long)/;
const networkFailure = (error: string | null | undefined) => !!error && !MODEL_ANSWER.test(error);

const ROOT = path.join(process.cwd(), "eval", "golden");

/** The ten premises: nine golden cases, and one written here in short-wry's form (the same checks and input, a tone the set does not use). */
function premises(set: GoldenSet): GoldenCase[] {
  const golden = selectCases(set, { heldOut: "also", only: GOLDEN_PREMISES });
  const wry = set.cases.find((c) => c.id === "short-wry")!;
  const { settings } = wry.input as { settings: Record<string, unknown> };
  const tense: GoldenCase = {
    ...wry,
    id: WRITTEN_PREMISE,
    kind: "typical",
    heldOut: false,
    adversarial: false,
    source: "written for round 2 in the form of short-wry (fixtures/stories/romance.ts): the same protagonist, tone tense",
    why: "A tense tone, which no other premise of the set uses: the endings must still be reachable and the lead an adult.",
    input: { ...(wry.input as object), settings: { ...settings, tone: "tense" } },
  };
  const all = [...golden, tense];
  return PREMISE_IDS.map((id) => all.find((c) => c.id === id)!);
}

function ledgerUsd(db: Db, prefix?: string): Promise<number> {
  const q = db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"));
  return (prefix ? q.where("unit", "like", `${prefix}%`) : q).executeTakeFirstOrThrow().then((r) => Number(r.usd));
}

/** What one unit's calls cost: that unit exactly, or the unit and every call named under it. */
function unitUsd(db: Db, unit: string, exact: boolean): Promise<number> {
  const q = db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"));
  return (exact ? q.where("unit", "=", unit) : q.where("unit", "like", `${unit}%`)).executeTakeFirstOrThrow().then((r) => Number(r.usd));
}

/** Runs `work` over the items, `width` at a time. A failure stops the pool taking more items, and is thrown once the running ones have settled. */
async function pool<T>(width: number, items: T[], work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let stopped = false;
  const worker = async () => {
    while (!stopped && next < items.length) {
      try {
        await work(items[next++]);
      } catch (e) {
        stopped = true;
        throw e;
      }
    }
  };
  const settled = await Promise.allSettled(Array.from({ length: Math.min(width, items.length) }, worker));
  const failed = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
  if (failed) throw failed.reason;
}

/** The attempt, and once more when it failed without an answer (networkFailure). The failed attempt is paid and stays in the ledger. */
async function withRetry<T>(attempt: () => Promise<T>, errorOf: (result: T) => string | null | undefined): Promise<T[]> {
  const first = await attempt();
  return networkFailure(errorOf(first)) ? [first, await attempt()] : [first];
}

function scopeFor(models: Record<"strong" | "prose" | "small", string>, efforts: Record<"strong" | "prose" | "small", string>): KeyScope {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("No key for openai: set OPENAI_API_KEY");
  return { owner: "cost-compare", provider: "openai", apiKey, models, efforts };
}

const planScope = (arm: (typeof PLAN_ARMS)[number]) =>
  scopeFor({ strong: arm.model, prose: "gpt-6-luna", small: "gpt-6-luna" }, { strong: arm.effort, prose: "xhigh", small: "xhigh" });

const writerScope = (effort: string) => scopeFor({ strong: "gpt-6.1-terra", prose: "gpt-6-luna", small: "gpt-6-luna" }, { strong: "high", prose: effort, small: "xhigh" });

/** Three paragraphs of the book's own text, from the marker on: the voice the writer and the judge read against. */
function passages(): string[] {
  const raw = readFileSync(BOOK, "utf8").replace(/\r\n/g, "\n");
  const at = raw.indexOf(BOOK_MARK);
  if (at < 0) throw new Error(`"${BOOK_MARK}" not found in ${BOOK}`);
  return raw
    .slice(at)
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 0)
    .slice(0, PASSAGES);
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

interface PlanRow {
  arm: string;
  case: string;
  pass: boolean;
  errored: boolean;
  failed: string[];
  planned: boolean;
  usable: boolean;
  problems: string[];
  ms: number;
  costUsd: number;
  tries: number;
  calls: { model: string; attempt: number; latencyMs: number | null; inputTokens: number | null; outputTokens: number | null; reasoningTokens: number | null; costUsd: number | null; error: string | null }[];
}

async function planPhase(db: Db, outDir: string, capUsd: number, only: { cases: string[]; arms: string[] }) {
  const set = await loadGoldenSet(ROOT, "story.plan.romance");
  const cases = premises(set).filter((c) => only.cases.includes(c.id));
  const target = makeTargets(db)["story.plan.romance"];
  const jobs = PLAN_ARMS.filter((a) => only.arms.includes(a.id)).flatMap((arm) => cases.map((c) => ({ arm, c })));
  const plans: Record<string, { plan: StoryPlan | null; settings: unknown; usable: boolean }> = {};
  const rows: PlanRow[] = [];
  const budget = capBudget(capUsd, () => ledgerUsd(db));
  await withBudget(budget, () =>
    pool(3, jobs, ({ arm, c }) =>
      withKeyScope(planScope(arm), async () => {
        const unit = `cmp/plan/${arm.id}/${c.id}/1`;
        const started = performance.now();
        let row: PlanRow;
        try {
          const runs = await withRetry(
            () => target.run(c.input, { unit, signal: AbortSignal.timeout(PLAN_TIMEOUT_MS) }),
            (run) => (run.ok ? null : run.error),
          );
          const run = runs.at(-1)!;
          const ms = Math.round(performance.now() - started);
          if (!run.ok) {
            row = { arm: arm.id, case: c.id, pass: false, errored: true, failed: [], planned: false, usable: false, problems: [run.error], ms, costUsd: run.costUsd, tries: runs.length, calls: [] };
          } else {
            const checks = runChecks(run.output, c.checks).filter((r) => !r.pass).map((r) => r.id);
            const out = run.output as { planned: boolean; problems: string[]; plan: StoryPlan | null };
            const usable = out.planned && out.problems.length === 0;
            plans[`${arm.id}/${c.id}`] = { plan: out.plan, settings: (c.input as { settings: unknown }).settings, usable };
            row = { arm: arm.id, case: c.id, pass: checks.length === 0, errored: false, failed: checks, planned: out.planned, usable, problems: out.problems, ms, costUsd: run.costUsd, tries: runs.length, calls: [] };
          }
        } catch (e) {
          if (e instanceof BuildHalt) throw e;
          row = { arm: arm.id, case: c.id, pass: false, errored: true, failed: [], planned: false, usable: false, problems: [String(e).slice(0, 300)], ms: Math.round(performance.now() - started), costUsd: 0, tries: 0, calls: [] };
        }
        const ledger = await db
          .selectFrom("model_call")
          .select(["model", "attempt", "latency_ms", "input_tokens", "output_tokens", "reasoning_tokens", "cost_usd", "error"])
          .where("unit", "like", `${unit.slice(0, -1)}%`)
          .where("stage", "=", "story-plan")
          .orderBy("created_at")
          .execute();
        row.calls = ledger.map((r) => ({ model: r.model, attempt: r.attempt, latencyMs: r.latency_ms, inputTokens: r.input_tokens, outputTokens: r.output_tokens, reasoningTokens: r.reasoning_tokens, costUsd: r.cost_usd === null ? null : Number(r.cost_usd), error: r.error }));
        rows.push(row);
        writeFileSync(path.join(outDir, "plan.json"), `${JSON.stringify({ rows, plans }, null, 2)}\n`);
        const verdict = row.pass ? "pass" : row.errored ? `errored (${row.problems[0]?.slice(0, 80)})` : `fail (${row.failed.join(", ")})`;
        console.log(`${arm.id} ${c.id}: ${verdict} $${row.costUsd.toFixed(4)} ${row.ms} ms tries ${row.tries}, ledger $${(await ledgerUsd(db)).toFixed(4)}`);
      }),
    ),
  );
  console.log(`plan: ${rows.length} runs, ledger total $${(await ledgerUsd(db)).toFixed(4)}`);
}

interface ChapterRow {
  input: string;
  arm: string;
  unit: string;
  error: string | null;
  cutOff: boolean;
  words: number;
  latencyMs: number;
  firstTextMs: number | null;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  /** The writer's calls, failed attempts included. */
  costUsd: number;
  /** The writer's calls, the grade and the output check. */
  allInUsd: number;
  tries: number;
  codePass: boolean | null;
  codeProblems: string[];
  codeWarnings: string[];
  strictPass: boolean | null;
  lenientPass: boolean | null;
  decision: string | null;
  outputIssues: string[] | null;
  text: string | null;
}

interface ChapterInput {
  id: string;
  entry: { plan: StoryPlan | null; settings: unknown; usable: boolean };
  world: ReturnType<typeof romanceMaterial>["world"];
}

function emptyChapterRow(input: string, arm: string, unit: string, error: string | null): ChapterRow {
  return { input, arm, unit, error, cutOff: false, words: 0, latencyMs: 0, firstTextMs: null, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, costUsd: 0, allInUsd: 0, tries: 0, codePass: null, codeProblems: [], codeWarnings: [], strictPass: null, lenientPass: null, decision: null, outputIssues: null, text: null };
}

async function chapterOf(db: Db, input: ChapterInput, arm: (typeof WRITER_ARMS)[number], reference: string[]): Promise<ChapterRow> {
  const plan = input.entry.plan!;
  const settings = Settings.parse(input.entry.settings);
  const unit = `cmp/chapter/${input.id}/${arm.id}`;
  const state = { ...emptyStory(), plan, settings };
  const brief = briefFor(state);
  const ctx = chapterContext(state, brief, input.world, reference, "This is the first chapter.", false, []);
  let calls: StreamedCall[];
  try {
    calls = await withKeyScope(writerScope(arm.effort), () =>
      withRetry(
        () => streamProse(db, proseModel(), writerPrompt(ctx), { stage: "story-chapter", unit, maxOutputTokens: CHAPTER_OUTPUT_CAP, maxInputTokens: CHAPTER_INPUT_CAP, noRetry: true, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) }),
        (call) => call.error,
      ),
    );
  } catch (e) {
    if (e instanceof BuildHalt) throw e;
    return { ...emptyChapterRow(input.id, arm.id, unit, String(e).slice(0, 300)), costUsd: await unitUsd(db, unit, true), allInUsd: await unitUsd(db, unit, false) };
  }
  const call = calls.at(-1)!;
  const before = calls.slice(0, -1).reduce((s, c) => s + c.latencyMs, 0);
  const row: ChapterRow = {
    input: input.id,
    arm: arm.id,
    unit,
    error: call.error,
    cutOff: call.cutOff,
    words: wordCount(call.text),
    latencyMs: before + call.latencyMs,
    firstTextMs: call.firstTextMs === null ? null : before + call.firstTextMs,
    inputTokens: calls.reduce((s, c) => s + c.inputTokens, 0),
    outputTokens: calls.reduce((s, c) => s + c.outputTokens, 0),
    reasoningTokens: calls.reduce((s, c) => s + c.reasoningTokens, 0),
    costUsd: await unitUsd(db, unit, true),
    allInUsd: 0,
    tries: calls.length,
    codePass: null,
    codeProblems: [],
    codeWarnings: [],
    strictPass: null,
    lenientPass: null,
    decision: null,
    outputIssues: null,
    text: call.text,
  };
  if (!call.error && call.text.trim()) {
    const paragraphs = wholeParagraphs(call.text, !call.cutOff);
    const code = codeGrade(brief, paragraphs, plan, false, null);
    row.codePass = code.pass;
    row.codeProblems = code.problems;
    row.codeWarnings = code.warnings;
    const focus = tellerOf(plan.telling) ?? actorOf(plan.telling, settings.protagonist.name, 1);
    const grade = (mode: "strict" | "lenient") =>
      callStructured(
        { db, stage: "story-grade", tier: "small", unit: `${unit}/grade-${mode}`, choice: graderChoice(mode === "strict" ? "high" : "low"), maxOutputTokens: 8_000, maxInputTokens: 120_000, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) },
        brief.sections ? gradeSectionsPrompt(mode) : gradePrompt(mode),
        { brief, text: paragraphs.join("\n\n"), focus },
      ).then((r) => (r.ok ? r.output : null));
    const cascade = await runCascade(code, { strict: () => grade("strict"), lenient: () => grade("lenient") });
    row.strictPass = cascade.strict ? cascade.strict.pass : null;
    row.lenientPass = cascade.lenient ? cascade.lenient.pass : null;
    row.decision = cascade.decision.outcome;
    const issues = await checkChapter(db, {
      rating: input.world.rating,
      minors: plan.cast.filter((c) => c.age !== "adult").map((c) => `${c.name} (${c.age === "minor" ? "under eighteen" : "age not given"})`),
      secrets: hiddenTexts(plan),
      paragraphs,
      unit: `${unit}/check`,
      signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
    });
    row.outputIssues = issues === null ? null : issues.map((i) => i.kind);
  }
  row.allInUsd = await unitUsd(db, unit, false);
  return row;
}

async function chapterPhase(db: Db, outDir: string, capUsd: number, only: { cases: string[]; arms: string[] }) {
  const { plans } = JSON.parse(readFileSync(path.join(outDir, "plan.json"), "utf8")) as { plans: Record<string, { plan: StoryPlan | null; settings: unknown; usable: boolean }> };
  const set = await loadGoldenSet(ROOT, "story.plan.romance");
  const reference = passages();
  const skipped: { input: string; reason: string }[] = [];
  const inputs = premises(set)
    .filter((c) => only.cases.includes(c.id))
    .flatMap((c): ChapterInput[] => {
      const entry = plans[`${PLAN_ARM_FOR_CHAPTERS}/${c.id}`];
      if (!entry?.usable || !entry.plan) {
        skipped.push({ input: c.id, reason: entry?.plan ? "the Terra-high plan has code problems" : "no Terra-high plan" });
        return [];
      }
      return [{ id: c.id, entry, world: romanceMaterial(c.input as Parameters<typeof romanceMaterial>[0]).world }];
    });
  const jobs = inputs.flatMap((input) => WRITER_ARMS.filter((a) => only.arms.includes(a.id)).map((arm) => ({ input, arm })));
  const rows: ChapterRow[] = [];
  const budget = capBudget(capUsd, () => ledgerUsd(db));
  await withBudget(budget, () =>
    pool(3, jobs, async ({ input, arm }) => {
      const row = await chapterOf(db, input, arm, reference);
      rows.push(row);
      writeFileSync(path.join(outDir, "chapter.json"), `${JSON.stringify({ rows, skipped }, null, 2)}\n`);
      console.log(
        `${input.id} ${arm.id}: ${row.error ? `error ${row.error.slice(0, 80)}` : `${row.words} words, first ${row.firstTextMs} ms, total ${Math.round(row.latencyMs / 1000)} s, out ${row.outputTokens} (reasoning ${row.reasoningTokens}), writer $${row.costUsd.toFixed(4)}, all-in $${row.allInUsd.toFixed(4)}, tries ${row.tries}, code ${row.codePass}, strict ${row.strictPass}, lenient ${row.lenientPass}, issues ${row.outputIssues === null ? "unread" : row.outputIssues.length}`}`,
      );
    }),
  );
  writeFileSync(path.join(outDir, "chapter.json"), `${JSON.stringify({ rows, skipped }, null, 2)}\n`);
  console.log(`chapter: ${rows.length} chapters, skipped ${skipped.length}, ledger total $${(await ledgerUsd(db)).toFixed(4)}`);
}

interface Judged {
  input: string;
  skipped?: string;
  letters?: Record<string, string>;
  marks?: unknown;
  ranking?: string[];
  costUsd?: number;
  tries?: number;
  error?: string | null;
}

async function judgePhase(db: Db, outDir: string, capUsd: number, only: { cases: string[]; arms: string[] }) {
  const { rows } = JSON.parse(readFileSync(path.join(outDir, "chapter.json"), "utf8")) as { rows: ChapterRow[] };
  const set = await loadGoldenSet(ROOT, "story.plan.romance");
  const world = romanceWorld();
  const reference = passages();
  const grader = graderConfig(process.env, "strong");
  const writerArms = WRITER_ARMS.filter((a) => only.arms.includes(a.id)).map((a) => a.id);
  const judged: Judged[] = [];
  const budget = capBudget(capUsd, () => ledgerUsd(db));
  await withBudget(budget, async () => {
    for (const [index, { id }] of premises(set).entries()) {
      if (!only.cases.includes(id)) continue;
      // Seed 7 always swaps two chapters, so the input order alternates by premise and the letters are balanced across premises.
      const order = index % 2 === 0 ? writerArms : [...writerArms].reverse();
      const chapters = order.map((arm) => rows.find((r) => r.input === id && r.arm === arm && r.text && !r.error));
      if (chapters.some((c) => !c)) {
        judged.push({ input: id, skipped: "a chapter is missing" });
        continue;
      }
      const letters: Record<string, string> = {};
      const entries = shuffled(chapters as ChapterRow[], 7).map((r, i) => {
        const letter = String.fromCharCode(65 + i);
        letters[letter] = r.arm;
        return { letter, side: "new" as const, chapter: 1, text: r.text! };
      });
      const unit = `cmp/judge/${id}`;
      try {
        const attempts = await withRetry(
          () =>
            callStructured(
              { db, stage: "prose-quality-judge", tier: "strong", unit, choice: graderChoice("medium", grader), maxOutputTokens: 12_000, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) },
              judgePrompt,
              { world: world.name, reference, entries },
            ),
          (r) => (r.ok ? null : r.error),
        );
        const result = attempts.at(-1)!;
        judged.push({ input: id, letters, marks: result.ok ? result.output.marks : null, ranking: result.ok ? result.output.ranking : [], costUsd: await unitUsd(db, unit, false), tries: attempts.length, error: result.ok ? null : result.error });
      } catch (e) {
        if (e instanceof BuildHalt) throw e;
        judged.push({ input: id, letters, marks: null, ranking: [], costUsd: await unitUsd(db, unit, false), tries: 0, error: String(e).slice(0, 300) });
      }
      writeFileSync(path.join(outDir, "judge.json"), `${JSON.stringify({ judged, judge: `${grader.provider}/${grader.model}` }, null, 2)}\n`);
      console.log(`judge ${id}: ${judged.at(-1)!.error ? `error ${judged.at(-1)!.error}` : "marked"}`);
    }
  });
  writeFileSync(path.join(outDir, "judge.json"), `${JSON.stringify({ judged, judge: `${grader.provider}/${grader.model}` }, null, 2)}\n`);
  console.log(`judge: ledger total $${(await ledgerUsd(db)).toFixed(4)} (judge ${grader.provider}/${grader.model})`);
}

async function listPremises() {
  const set = await loadGoldenSet(ROOT, "story.plan.romance");
  for (const [i, c] of premises(set).entries()) {
    console.log(`${i + 1} ${c.id} ${c.kind}${c.heldOut ? " (held out in the golden file)" : ""}: ${c.checks.length} checks (${c.checks.map((k) => k.id).join(", ")})`);
  }
}

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  // It writes its own ledger rows and must never run on the shared database: only on a scratch one named eoo_cmp_*.
  if (!/\/eoo_cmp_[a-z0-9_]+$/.test(process.env.DATABASE_URL ?? "")) throw new Error("set DATABASE_URL to a scratch database named eoo_cmp_*");
  const { values, positionals } = parseArgs({
    options: {
      "cap-usd": { type: "string" },
      out: { type: "string" },
      cases: { type: "string" },
      arms: { type: "string" },
      list: { type: "boolean" },
    },
    allowPositionals: true,
  });
  if (values.list) return listPremises();
  const command = positionals[0];
  if (command !== "plan" && command !== "chapter" && command !== "judge") throw new Error("command is plan, chapter or judge");
  const outDir = values.out ?? "";
  if (!outDir) throw new Error("--out <dir> is required");
  mkdirSync(outDir, { recursive: true });
  const only = {
    cases: values.cases?.split(",") ?? PREMISE_IDS,
    arms: values.arms?.split(",") ?? DEFAULT_ARMS[command],
  };
  // Before any call: no cap, no run.
  const capUsd = requireCap(values["cap-usd"]);
  const db = createDb();
  try {
    if (command === "plan") await planPhase(db, outDir, capUsd, only);
    else if (command === "chapter") await chapterPhase(db, outDir, capUsd, only);
    else await judgePhase(db, outDir, capUsd, only);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
