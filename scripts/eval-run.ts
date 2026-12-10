// Runs a golden set (eval/golden/<set>/set.json) against a model through the production call path of the prompt it covers,
// several times per case, and reports pass rate and variance per case. Makes PAID model calls, so it refuses to start
// without --max-usd, and each call is reserved against that cap before it is sent. Needs the dev database (npm run db:up).
//
//   npm run eval -- --set story.choices --model openai/gpt-6-luna --runs 5 --max-usd 2 --label before
//   npm run eval -- --set story.choices --model openai/gpt-6-luna --runs 5 --max-usd 2 --label after
//   npm run eval -- --compare eval/golden/story.choices/runs/before.json eval/golden/story.choices/runs/after.json
//   npm run eval -- --set injection --model openai/gpt-6.1-terra --dry-run          (no calls, no cap needed)
//
// Options: --judge provider/model[:effort] (another model family than the one under test unless --allow-same-family; used only
// for cases with a rubric, strict first, then lenient where strict fails it, and a dispute for a person where they differ), --held-out no|only|also
// (default no: held-out cases are never tuned against), --cases id,id, --concurrency n, --out file, --show-held-out.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { createDb, type Db } from "@/src/db";
import { loadGoldenSet, selectCases } from "@/eval/runner/golden";
import { makeCascadeJudge } from "@/eval/runner/judge";
import { GoldenResult, renderComparison, renderReport } from "@/eval/runner/report";
import { capBudget, checkJudge, parseModel, requireCap, runGolden, type ModelSpec } from "@/eval/runner/run";
import { makeTargets, prefixCost } from "@/eval/runner/targets";
import { withBudget } from "@/src/llm/budget";
import { ROLES } from "@/src/llm/catalog";
import { SITE_EFFORTS, siteModelFor } from "@/src/llm/providers";
import { withKeyScope, type KeyScope } from "@/src/llm/scope";
import { startTelemetry } from "@/src/telemetry";

const ROOT = path.join(process.cwd(), "eval", "golden");
const KEY_ENV = { openai: "OPENAI_API_KEY", anthropic: "ANTHROPIC_API_KEY" } as const;

/**
 * The model under test runs a role as the site's keys run it when it is the site's model for that role: the site's reasoning
 * effort for the role, not the one a call site asks a reader's key for. Another model keeps what the call sites ask. A judge
 * asks for its own effort (its spec's), so it has none of this.
 */
const siteEfforts = (spec: ModelSpec): KeyScope["efforts"] =>
  Object.fromEntries(ROLES.filter((role) => spec.provider === "openai" && spec.model === siteModelFor(role)).map((role) => [role, SITE_EFFORTS[role]]));

const scopeFor = (spec: ModelSpec, efforts?: KeyScope["efforts"]): KeyScope => {
  const apiKey = process.env[KEY_ENV[spec.provider]];
  if (!apiKey) throw new Error(`no key for ${spec.provider}: set ${KEY_ENV[spec.provider]}`);
  return { owner: "eval-run", provider: spec.provider, apiKey, models: { strong: spec.model, prose: spec.model, small: spec.model }, ...(efforts ? { efforts } : {}) };
};

async function readResult(file: string) {
  return GoldenResult.parse(JSON.parse(await readFile(file, "utf8")));
}

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values, positionals } = parseArgs({
    options: {
      set: { type: "string" },
      model: { type: "string" },
      judge: { type: "string" },
      runs: { type: "string", default: "3" },
      "max-usd": { type: "string" },
      label: { type: "string" },
      out: { type: "string" },
      cases: { type: "string" },
      "held-out": { type: "string", default: "no" },
      "show-held-out": { type: "boolean", default: false },
      concurrency: { type: "string", default: "2" },
      "allow-same-family": { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      compare: { type: "boolean", default: false },
    },
    allowPositionals: true,
  });

  if (values.compare) {
    const [before, after] = positionals;
    if (!before || !after) throw new Error("--compare takes two result files: before.json after.json");
    console.log(renderComparison(await readResult(before), await readResult(after)));
    return;
  }

  if (!values.set) throw new Error("--set <id> is required (a folder of eval/golden)");
  if (!values.model) throw new Error("--model provider/model is required");
  const heldOut = values["held-out"] as "no" | "only" | "also";
  if (!["no", "only", "also"].includes(heldOut)) throw new Error("--held-out is no, only or also");
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1 || runs > 20) throw new Error("--runs is a whole number from 1 to 20");
  const concurrency = Number(values.concurrency);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) throw new Error("--concurrency is a whole number from 1 to 8");

  // Before anything is built or any key is read: no cap, no run.
  const capUsd = values["dry-run"] ? 0 : requireCap(values["max-usd"]);
  const model = parseModel(values.model);
  if (model.effort) throw new Error("--model takes no :effort: each production call sets its own reasoning effort, and the eval keeps it");
  const judgeSpec = values.judge ? parseModel(values.judge) : null;
  if (judgeSpec) checkJudge(model, judgeSpec, { allowSameFamily: values["allow-same-family"] });

  const set = await loadGoldenSet(ROOT, values.set);
  const cases = selectCases(set, { heldOut, only: values.cases?.split(",") });
  if (!cases.length) throw new Error("no case selected");
  const rubrics = cases.filter((c) => c.rubric).length;

  if (values["dry-run"]) {
    const targets = makeTargets(undefined as unknown as Db);
    const used = [...new Set(cases.map((c) => c.target ?? set.target))];
    const missing = used.filter((t) => !targets[t]);
    if (missing.length) throw new Error(`no target for ${missing.join(", ")}`);
    console.log(`${set.id} v${set.version}: ${cases.length} cases (${cases.filter((c) => c.heldOut).length} held out, ${cases.filter((c) => c.adversarial).length} adversarial) x ${runs} runs = ${cases.length * runs} target runs`);
    console.log(`model ${model.provider}/${model.model}${judgeSpec ? `, judge ${judgeSpec.provider}/${judgeSpec.model} for ${rubrics} cases with a rubric` : rubrics ? `, no judge: the ${rubrics} cases with a rubric will be reported ungraded, not as passes` : ""}`);
    console.log(`prompts: ${used.flatMap((t) => targets[t].prompts().map((p) => `${p.id} v${p.version}`)).join(", ")}`);
    console.log("dry run: no calls made. A real run needs --max-usd.");
    return;
  }

  const label = values.label ?? new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(label)) throw new Error("--label is letters, digits, dots, dashes and underscores");
  const runId = `${label}-${Date.now().toString(36)}`;
  const unitPrefix = `eval/${runId}`;
  const scope = scopeFor(model, siteEfforts(model));
  const judgeScope = judgeSpec ? scopeFor(judgeSpec) : null;

  const stopTelemetry = startTelemetry("edition-of-one-eval");
  const db = createDb();
  try {
    const startedAt = new Date().toISOString();
    const budget = capBudget(capUsd, () => prefixCost(db, `${unitPrefix}/`));
    // Every judge call runs inside the judge's own key scope (makeJudge), so its model, key owner and error redaction are its own.
    const judge = judgeScope ? makeCascadeJudge(db, judgeScope, judgeSpec!.effort ?? "low") : undefined;
    const output = await withKeyScope(scope, () =>
      withBudget(budget, () =>
        runGolden({
          set,
          cases,
          runs,
          targets: makeTargets(db),
          judge,
          unitPrefix,
          concurrency,
          onRecord: (r) => process.stderr.write(`${r.pass ? "." : r.errored ? "E" : "F"}`),
        }),
      ),
    );
    process.stderr.write("\n");
    const spentUsd = await prefixCost(db, `${unitPrefix}/`);
    const result: GoldenResult = {
      format: 1,
      set: set.id,
      setVersion: set.version,
      label,
      startedAt,
      model: `${model.provider}/${model.model}`,
      judge: judgeSpec ? `${judgeSpec.provider}/${judgeSpec.model}` : null,
      prompts: output.prompts,
      runsPerCase: runs,
      capUsd,
      spentUsd,
      halted: output.halted,
      cases: output.cases,
      records: output.records,
    };
    const out = values.out ?? path.join(ROOT, set.id, "runs", `${label}.json`);
    await mkdir(path.dirname(out), { recursive: true });
    await writeFile(out, `${JSON.stringify(result, null, 2)}\n`);
    console.log(renderReport(result, { showHeldOut: values["show-held-out"] }));
    console.log(`saved ${path.relative(process.cwd(), out)}`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
