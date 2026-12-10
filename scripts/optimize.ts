// Post-run optimizer (plan/book-engine J7), development only, never live: a strong model reads a bot run's failures (chapters
// held, repairs, interlude waits, contradictions left, grader disputes, failed calls) with the model calls behind them and
// proposes patches to packs or prompts as a markdown page under eval/proposals/, for a person to accept. It edits no engine
// file. Makes one PAID model call, so it refuses to start without --max-usd, and the call is reserved against that cap first.
// Needs the dev database (npm run db:up): the calls are read from model_call by the ids in the report.
//
//   npm run optimize -- --report eval/botruns/2026-12-10-abc.json --max-usd 1
//   npm run optimize -- --report eval/botruns/2026-12-10-abc.json --max-usd 1 --model anthropic/claude-opus-5-5
//   npm run optimize -- --report eval/botruns/2026-12-10-abc.json --dry-run     (shows what would be read: no call, no cap needed)
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { parseModel, requireCap } from "@/eval/runner/run";
import { collectEvidence, askModel, optimize, selectFailures, PROPOSALS_DIR } from "@/src/botrun/optimize";
import { BotBudget, botScope, modelLabel } from "@/src/botrun/spend";
import type { RunReport } from "@/src/botrun/types";
import { createDb } from "@/src/db";
import { withBudget } from "@/src/llm/budget";
import { withKeyScope } from "@/src/llm/scope";
import { startTelemetry } from "@/src/telemetry";

const OPTIMIZER_OWNER = "botrun-optimize";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      report: { type: "string" },
      "max-usd": { type: "string" },
      model: { type: "string" },
      "dry-run": { type: "boolean", default: false },
    },
  });
  if (process.env.NODE_ENV === "production") throw new Error("the optimizer is for development: it does not run in production");
  if (!values.report) throw new Error("--report <botrun.json> is required");
  // Before the report is read, a key is read or the database is opened: no cap, no call.
  const capUsd = values["dry-run"] ? 0 : requireCap(values["max-usd"]);
  const model = values.model ? parseModel(values.model) : null;
  if (model?.effort) throw new Error("--model takes no :effort: each production call sets its own reasoning effort");
  const report = JSON.parse(await readFile(values.report, "utf8")) as RunReport;
  if (report.format !== 1 || !Array.isArray(report.failures)) throw new Error(`${values.report} is not a bot run report (npm run botrun)`);

  if (values["dry-run"]) {
    const picked = selectFailures(report);
    console.log(`${report.failures.length} failures in ${values.report}; ${picked.length} would be read, with up to 4 model calls each:`);
    for (const { label, failure } of picked) console.log(`  [${label}] ${failure.kind}${failure.chapter ? ` ch${failure.chapter}` : ""}: ${failure.detail.slice(0, 100)} (${failure.callIds.length} calls)`);
    console.log(`dry run: no call made. A real run needs --max-usd. Pages go to ${PROPOSALS_DIR}/.`);
    return;
  }

  const scope = botScope(model, process.env, OPTIMIZER_OWNER);
  const stopTelemetry = startTelemetry("edition-of-one-optimize");
  const db = createDb();
  try {
    const budget = new BotBudget(capUsd);
    const result = await withKeyScope(scope, () =>
      withBudget(budget, () =>
        optimize(report, values.report!, {
          evidence: (r) => collectEvidence(db, r),
          propose: (input) => askModel(db, input, `optimize/${Date.now().toString(36)}`),
          spentUsd: () => budget.spentUsd,
        }, { model: modelLabel(model) }),
      ),
    );
    if (!result.ok) {
      console.log(`no proposals: ${result.reason}${budget.stopped ? ` (${budget.stopped.message})` : ""}`);
      return;
    }
    console.log(`${result.proposals} proposals in ${result.file}, $${budget.spentUsd.toFixed(3)} of $${capUsd.toFixed(2)}. Nothing was applied.`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
