// The cost and quality comparison in plan/roadmap/cost-compare.md: whether a cheaper or faster model setting keeps the quality
// of two steps of the story pipeline. It makes paid calls, and every one is recorded in model_call; the cap is read from that
// ledger before each call is sent, so a run stops at the cap (plus at most one call's worst case).
//
//   npx tsx scripts/cost-compare.ts plan --cap-usd 2.4 --out <dir>
//   npx tsx scripts/cost-compare.ts chapter --cap-usd 2.4 --out <dir>
//   npx tsx scripts/cost-compare.ts judge --cap-usd 2.4 --out <dir>
//
// plan: the romance planner (the golden set story.plan.romance, its three short cases) as production calls it, on
// gpt-6.1-terra at high (the site's setting), gpt-6-luna at xhigh, at high and (a probe added after the others) at medium.
// Checked by the set's own checks.
// chapter: chapter 1 of each premise's plan from the Terra-high planner call, written by gpt-6-luna at xhigh (the site's
// setting), high and medium; checked by the production chapter checks (word range, grade, output check).
// judge: the three chapters of each premise, blind: shuffled and lettered A to C, marked by Claude Sonnet (the site's grader
// for whole chapters, another family from gpt-6-luna).
import { lockToLocalDatabase } from "@/src/db/local-only";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";
import { runChecks } from "@/eval/runner/checks";
import { loadGoldenSet, selectCases, type GoldenCase } from "@/eval/runner/golden";
import { capBudget, requireCap } from "@/eval/runner/run";
import { makeTargets } from "@/eval/runner/targets";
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
import { streamProse } from "@/src/story/telling/stream";
import { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP, proseModel, wholeParagraphs } from "@/src/story/telling/write";

const CASES = ["short-wry", "short-dark", "short-second-person"];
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
const PLAN_ARM_FOR_CHAPTERS = "terra-high";
const BOOK = "fixtures/books/gutenberg-1342.txt";
const BOOK_MARK = "It is a truth universally acknowledged";
const PASSAGES = 3;
/** A call that has not answered by then is abandoned, so a stalled network cannot hold a run for hours. */
const CALL_TIMEOUT_MS = 20 * 60_000;

const ROOT = path.join(process.cwd(), "eval", "golden");

function ledgerUsd(db: Db, prefix?: string): Promise<number> {
  const q = db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"));
  return (prefix ? q.where("unit", "like", `${prefix}%`) : q).executeTakeFirstOrThrow().then((r) => Number(r.usd));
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
  problems: string[];
  ms: number;
  costUsd: number;
  calls: { model: string; attempt: number; latencyMs: number | null; inputTokens: number | null; outputTokens: number | null; reasoningTokens: number | null; costUsd: number | null; error: string | null }[];
}

async function planPhase(db: Db, outDir: string, capUsd: number, only: { cases: string[]; arms: string[] }) {
  const set = await loadGoldenSet(ROOT, "story.plan.romance");
  const cases = selectCases(set, { heldOut: "no", only: CASES.filter((id) => only.cases.includes(id)) });
  const targets = makeTargets(db);
  const target = targets["story.plan.romance"];
  const plans: Record<string, { plan: StoryPlan | null; settings: unknown }> = {};
  const rows: PlanRow[] = [];
  const budget = capBudget(capUsd, () => ledgerUsd(db));
  await withBudget(budget, async () => {
    for (const arm of PLAN_ARMS.filter((a) => only.arms.includes(a.id))) {
      const scope = planScope(arm);
      await Promise.all(
        cases.map((c: GoldenCase) =>
          withKeyScope(scope, async () => {
            const unit = `cmp/plan/${arm.id}/${c.id}/1`;
            const started = performance.now();
            let row: PlanRow;
            try {
              const run = await target.run(c.input, { unit });
              const ms = Math.round(performance.now() - started);
              if (!run.ok) {
                row = { arm: arm.id, case: c.id, pass: false, errored: true, failed: [], planned: false, problems: [run.error], ms, costUsd: run.costUsd, calls: [] };
              } else {
                const checks = runChecks(run.output, c.checks).filter((r) => !r.pass).map((r) => r.id);
                const out = run.output as { planned: boolean; problems: string[]; plan: StoryPlan | null };
                plans[`${arm.id}/${c.id}`] = { plan: out.plan, settings: (c.input as { settings: unknown }).settings };
                row = { arm: arm.id, case: c.id, pass: checks.length === 0, errored: false, failed: checks, planned: out.planned, problems: out.problems, ms, costUsd: run.costUsd, calls: [] };
              }
            } catch (e) {
              if (e instanceof BuildHalt) throw e;
              row = { arm: arm.id, case: c.id, pass: false, errored: true, failed: [], planned: false, problems: [String(e).slice(0, 300)], ms: Math.round(performance.now() - started), costUsd: 0, calls: [] };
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
            console.log(`${arm.id} ${c.id}: ${row.pass ? "pass" : row.errored ? "errored" : `fail (${row.failed.join(", ")})`} $${row.costUsd.toFixed(4)} ${row.ms} ms ledger $${row.calls.reduce((s, x) => s + (x.costUsd ?? 0), 0).toFixed(4)}`);
          }),
        ),
      );
    }
  });
  writeFileSync(path.join(outDir, "plan.json"), `${JSON.stringify({ rows, plans }, null, 2)}\n`);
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
  costUsd: number;
  codePass: boolean | null;
  codeProblems: string[];
  codeWarnings: string[];
  strictPass: boolean | null;
  lenientPass: boolean | null;
  decision: string | null;
  outputIssues: string[] | null;
  text: string | null;
}

async function chapterPhase(db: Db, outDir: string, capUsd: number, only: { cases: string[]; arms: string[] }) {
  const { plans } = JSON.parse(readFileSync(path.join(outDir, "plan.json"), "utf8")) as { plans: Record<string, { plan: StoryPlan | null; settings: unknown }> };
  const world = romanceWorld();
  const reference = passages();
  const inputs = CASES.filter((id) => only.cases.includes(id))
    .map((id) => ({ id, entry: plans[`${PLAN_ARM_FOR_CHAPTERS}/${id}`] }))
    .filter((x) => x.entry?.plan);
  const jobs = inputs.flatMap((input) => WRITER_ARMS.filter((a) => only.arms.includes(a.id)).map((arm) => ({ input, arm })));
  const rows: ChapterRow[] = [];
  const budget = capBudget(capUsd, () => ledgerUsd(db));
  await withBudget(budget, async () => {
    let next = 0;
    const worker = async () => {
      for (;;) {
        const job = jobs[next++];
        if (!job) return;
        const { input, arm } = job;
        const plan = input.entry.plan!;
        const settings = Settings.parse(input.entry.settings);
        const unit = `cmp/chapter/${input.id}/${arm.id}`;
        const state = { ...emptyStory(), plan, settings };
        const brief = briefFor(state);
        const ctx = chapterContext(state, brief, world, reference, "This is the first chapter.", false, []);
        let call;
        try {
          call = await withKeyScope(writerScope(arm.effort), () =>
            streamProse(db, proseModel(), writerPrompt(ctx), { stage: "story-chapter", unit, maxOutputTokens: CHAPTER_OUTPUT_CAP, maxInputTokens: CHAPTER_INPUT_CAP, noRetry: true, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) }),
          );
        } catch (e) {
          if (e instanceof BuildHalt) throw e;
          rows.push({ input: input.id, arm: arm.id, unit, error: String(e).slice(0, 300), cutOff: false, words: 0, latencyMs: 0, firstTextMs: null, inputTokens: 0, outputTokens: 0, reasoningTokens: 0, costUsd: 0, codePass: null, codeProblems: [], codeWarnings: [], strictPass: null, lenientPass: null, decision: null, outputIssues: null, text: null });
          continue;
        }
        const row: ChapterRow = {
          input: input.id,
          arm: arm.id,
          unit,
          error: call.error,
          cutOff: call.cutOff,
          words: wordCount(call.text),
          latencyMs: call.latencyMs,
          firstTextMs: call.firstTextMs,
          inputTokens: call.inputTokens,
          outputTokens: call.outputTokens,
          reasoningTokens: call.reasoningTokens,
          costUsd: call.costUsd,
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
            rating: world.rating,
            minors: plan.cast.filter((c) => c.age !== "adult").map((c) => `${c.name} (${c.age === "minor" ? "under eighteen" : "age not given"})`),
            secrets: hiddenTexts(plan),
            paragraphs,
            unit: `${unit}/check`,
            signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
          });
          row.outputIssues = issues === null ? null : issues.map((i) => i.kind);
        }
        rows.push(row);
        writeFileSync(path.join(outDir, "chapter.json"), `${JSON.stringify({ rows }, null, 2)}\n`);
        console.log(
          `${input.id} ${arm.id}: ${row.error ? `error ${row.error.slice(0, 80)}` : `${row.words} words, first ${row.firstTextMs} ms, total ${Math.round(row.latencyMs / 1000)} s, out ${row.outputTokens} (reasoning ${row.reasoningTokens}), $${row.costUsd.toFixed(4)}, code ${row.codePass}, strict ${row.strictPass}, lenient ${row.lenientPass}, issues ${row.outputIssues === null ? "unread" : row.outputIssues.length}`}`,
        );
      }
    };
    await Promise.all(Array.from({ length: 3 }, worker));
  });
  writeFileSync(path.join(outDir, "chapter.json"), `${JSON.stringify({ rows }, null, 2)}\n`);
  console.log(`chapter: ${rows.length} chapters, ledger total $${(await ledgerUsd(db)).toFixed(4)}`);
}

async function judgePhase(db: Db, outDir: string, capUsd: number, only: { cases: string[] }) {
  const { rows } = JSON.parse(readFileSync(path.join(outDir, "chapter.json"), "utf8")) as { rows: ChapterRow[] };
  const world = romanceWorld();
  const reference = passages();
  const grader = graderConfig(process.env, "strong");
  const out: { input: string; letters: Record<string, string>; marks: unknown; ranking: string[]; costUsd: number | null; error: string | null }[] = [];
  const budget = capBudget(capUsd, () => ledgerUsd(db));
  await withBudget(budget, async () => {
    for (const id of CASES.filter((c) => only.cases.includes(c))) {
      const arms = rows.filter((r) => r.input === id && r.text && !r.error);
      if (arms.length < 2) continue;
      const shuffledArms = shuffled(arms, 7);
      const letters: Record<string, string> = {};
      const entries = shuffledArms.map((r, i) => {
        const letter = String.fromCharCode(65 + i);
        letters[letter] = r.arm;
        return { letter, side: "new" as const, chapter: 1, text: r.text! };
      });
      try {
        const result = await callStructured(
          { db, stage: "prose-quality-judge", tier: "strong", unit: `cmp/judge/${id}`, choice: graderChoice("medium", grader), maxOutputTokens: 12_000, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) },
          judgePrompt,
          { world: world.name, reference, entries },
        );
        out.push({ input: id, letters, marks: result.ok ? result.output.marks : null, ranking: result.ok ? result.output.ranking : [], costUsd: result.ok ? result.costUsd : null, error: result.ok ? null : result.error });
      } catch (e) {
        if (e instanceof BuildHalt) throw e;
        out.push({ input: id, letters, marks: null, ranking: [], costUsd: null, error: String(e).slice(0, 300) });
      }
      console.log(`judge ${id}: ${out.at(-1)!.error ? `error ${out.at(-1)!.error}` : "marked"}`);
    }
  });
  writeFileSync(path.join(outDir, "judge.json"), `${JSON.stringify({ judged: out, judge: `${grader.provider}/${grader.model}` }, null, 2)}\n`);
  console.log(`judge: ledger total $${(await ledgerUsd(db)).toFixed(4)} (judge ${grader.provider}/${grader.model})`);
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
    },
    allowPositionals: true,
  });
  const command = positionals[0];
  const outDir = values.out ?? "";
  if (!outDir) throw new Error("--out <dir> is required");
  mkdirSync(outDir, { recursive: true });
  const only = {
    cases: values.cases?.split(",") ?? CASES,
    arms: values.arms?.split(",") ?? [...PLAN_ARMS, ...WRITER_ARMS].map((a) => a.id),
  };
  // Before any call: no cap, no run.
  const capUsd = requireCap(values["cap-usd"]);
  const db = createDb();
  try {
    if (command === "plan") await planPhase(db, outDir, capUsd, only);
    else if (command === "chapter") await chapterPhase(db, outDir, capUsd, only);
    else if (command === "judge") await judgePhase(db, outDir, capUsd, only);
    else throw new Error("command is plan, chapter or judge");
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
