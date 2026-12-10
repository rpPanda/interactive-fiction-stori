// Usage: npx tsx scripts/draft-looks.ts --world <catalogue world id> [--steer "..."] [--from <builder world id>]
// Drafts three candidate looks from the world's profile and voice into lib/look-drafts/<world>.json.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { checkLook } from "@/lib/look";
import { createDb } from "@/src/db";
import { draftLooks } from "@/src/looks/draft";
import { isWorldId, writeLookDrafts } from "@/src/looks/store";
import { startTelemetry } from "@/src/telemetry";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const stopTelemetry = startTelemetry("edition-of-one-looks");
  const { values } = parseArgs({ options: { world: { type: "string" }, steer: { type: "string" }, from: { type: "string" } } });
  if (!values.world || !isWorldId(values.world)) throw new Error("--world <holmes|austen> is required");
  const world = values.world;
  const db = createDb();
  try {
    const { drafts, calls } = await draftLooks(db, { world, steer: values.steer, builderWorldId: values.from, log: (m) => console.log(m) });
    await writeLookDrafts(world, drafts);
    for (const c of calls) {
      console.log(
        `  call ${c.unit}: ${c.model} in ${c.inputTokens} out ${c.outputTokens} (reasoning ${c.reasoningTokens}) $${c.costUsd?.toFixed(6)}${c.error ? ` error: ${c.error}` : ""}`,
      );
    }
    for (const c of drafts.candidates) {
      const { problems } = checkLook(c.look);
      console.log(`  checkLook "${c.look.name}"${c.repaired ? " (repaired)" : ""}: ${problems.length ? problems.map((p) => p.message).join(" ") : "passes"}`);
    }
    for (const d of drafts.dropped) console.log(`  dropped "${d.name}": ${d.problems.join(" ")}`);
    console.log(`  ${drafts.candidates.length} kept, ${drafts.dropped.length} dropped, $${drafts.costUsd.toFixed(6)}`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
