// Records one real agent run's model calls into a fixture file, for the replay tests (plan/book-engine J5, src/agents/replay.ts).
// Makes PAID calls, so it refuses to start without --max-usd and holds the run to it with the build budget; it never runs in a test.
// Recorded outputs may quote the world's book text: record only from a world whose text may be committed (a public-domain book).
//   npm run record-agent -- --agent casting --world "The Adventures of Sherlock Holmes" --pack mystery --max-usd 0.3 --model openai/gpt-6-luna --out tests/fixtures/agents/casting-holmes.json
// Only the casting agent is wired. The showrunner's fixtures are authored (tests/showrunner.test.ts); recording it needs a planned spine.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { capBudget, parseModel, requireCap } from "@/eval/runner/run";
import { prefixCost } from "@/eval/runner/targets";
import { recordingModel, writeFixture } from "@/src/agents/replay";
import { createDb } from "@/src/db";
import { withBudget } from "@/src/llm/budget";
import { namedChoice } from "@/src/llm/providers";
import { getPack } from "@/src/packs";
import { DEFAULT_CAST } from "@/src/story/cast-policy";
import { castWithAgent } from "@/src/story/casting-agent";
import { entryPointsOf, loadCastingMaterial } from "@/src/story/casting";
import { startTelemetry } from "@/src/telemetry";
import { pinFor } from "@/src/world/snapshot";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { agent: { type: "string" }, world: { type: "string" }, pack: { type: "string", default: "mystery" }, model: { type: "string", default: "openai/gpt-6-luna" }, "max-usd": { type: "string" }, out: { type: "string" } } });
  if (process.env.VITEST) throw new Error("recording makes paid calls and never runs in a test");
  if (values.agent !== "casting") throw new Error("--agent casting is the only agent wired for recording");
  if (!values.world || !values.out) throw new Error("--world and --out are required");
  // Before anything is built or any key is read: no cap, no run.
  const capUsd = requireCap(values["max-usd"]);
  const spec = parseModel(values.model!);
  const pack = getPack("genre", values.pack!);
  if (!pack) throw new Error(`no genre pack ${values.pack}`);

  const stopTelemetry = startTelemetry("edition-of-one-record-agent");
  const db = createDb();
  try {
    const world = await db.selectFrom("world").select("id").where("name", "=", values.world).where("archived_at", "is", null).executeTakeFirstOrThrow();
    const seq = await pinFor(db, world.id);
    const entry = (await entryPointsOf(db, world.id, seq))[0] ?? null;
    const material = await loadCastingMaterial(db, world.id, seq, { asOf: entry?.at });
    const choice = namedChoice(spec.provider, spec.model, spec.effort ?? "low");
    const unit = `record-agent/${Date.now()}`;
    const { model, fixture } = recordingModel(choice.languageModel, { agent: `casting (${pack.id})`, note: `recorded ${new Date().toISOString().slice(0, 10)} from "${values.world}" at version ${seq}, ${spec.provider}/${spec.model}` });
    const result = await withBudget(capBudget(capUsd, () => prefixCost(db, unit)), () =>
      castWithAgent({ db, worldId: world.id, seq, material, pack, policy: DEFAULT_CAST, entry, unit, choice: { ...choice, languageModel: model } }),
    );
    const file = path.resolve(values.out!);
    await mkdir(path.dirname(file), { recursive: true });
    writeFixture(file, fixture());
    console.log(`${result.outcome}: ${result.steps} steps, $${result.costUsd.toFixed(4)} of $${capUsd}, ${fixture().calls.length} calls recorded to ${values.out}`);
    if (result.outcome !== "submitted") process.exitCode = 1;
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
