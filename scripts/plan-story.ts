// Plans one story with the planner and prints it with its checks. Makes model calls (about $0.03 to $0.08).
// npm run plan-story -- --world "<world name>" --name "<protagonist>" [--about "<one line>"] [--tone tense] [--person third] [--mode close|alternating|narrator|time-jumps] [--canon keep|depart|after] [--out file.json]
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { allRoutes } from "@/src/story/headless";
import { TELLING_MODES } from "@/src/story/plan";
import { planStory } from "@/src/story/planner";
import { recentPlans } from "@/src/story/recent";
import { Settings } from "@/src/story/state";
import { loadWorldMaterial } from "@/src/story/world";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  const { values } = parseArgs({
    options: {
      world: { type: "string" },
      name: { type: "string" },
      about: { type: "string", default: "" },
      tone: { type: "string", default: "tense" },
      person: { type: "string", default: "third" },
      mode: { type: "string" },
      canon: { type: "string" },
      out: { type: "string" },
    },
  });
  if (!values.world || !values.name) throw new Error("--world and --name are required");
  const stopTelemetry = startTelemetry("edition-of-one-plan-story");
  const db = createDb();
  try {
    const world = await db.selectFrom("world").select("id").where("name", "=", values.world).where("archived_at", "is", null).executeTakeFirst();
    if (!world) throw new Error(`No world named "${values.world}"`);
    const settings = Settings.parse({ protagonist: { name: values.name, about: values.about }, tone: values.tone, person: values.person, ...(values.canon ? { canon: values.canon } : {}) });
    const mode = values.mode ? TELLING_MODES.find((m) => m === values.mode) : undefined;
    if (values.mode && !mode) throw new Error(`--mode is one of ${TELLING_MODES.join(", ")}`);
    const started = performance.now();
    const result = await planStory(db, { world: await loadWorldMaterial(db, world.id), settings, recent: await recentPlans(db, world.id), mode }, `plan/${Date.now()}`);
    const calls = await db.selectFrom("model_call").select(["prompt_id", "cost_usd", "latency_ms", "error"]).where("id", "in", result.callIds).execute();
    console.table(calls);
    console.log(`${((performance.now() - started) / 1000).toFixed(0)} s`);
    if (!result.ok) {
      console.log("Rejected:", result.problems);
      return;
    }
    const { routes } = allRoutes(result.plan, settings);
    for (const r of routes) console.log(`  ${r.actions.join(" → ").padEnd(50)} ${r.ending}`);
    if (values.out) await writeFile(values.out, JSON.stringify({ settings, plan: result.plan }, null, 2));
    else console.log(JSON.stringify(result.plan, null, 2));
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
