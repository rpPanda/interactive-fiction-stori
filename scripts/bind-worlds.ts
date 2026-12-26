// Usage: npx tsx scripts/bind-worlds.ts [--world <id>] [--again]
// Draws a binding (src/looks/binding.ts) for each world on the shelves that has a look and none of its own yet, and sets it in the
// world's kit: worlds built since bindings were drawn have one from their build. --again draws one even where there is one.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { withBudget, RunBudget } from "@/src/llm/budget";
import { draftBindings } from "@/src/looks/binding";
import { currentKitForWorld } from "@/src/looks/current";
import { briefOf, DRAFT_BUDGET_USD, worldBrief } from "@/src/looks/draft";
import { readyWorldsWithTitles } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { world: { type: "string" }, again: { type: "boolean" } } });
  const db = createDb();
  try {
    for (const world of await readyWorldsWithTitles(db)) {
      if (values.world && world.id !== values.world) continue;
      const kit = await currentKitForWorld(world.id, { seq: null, db });
      if (kit.cover && !values.again) continue;
      const about = { ...(await worldBrief(db, world.id, world.name)), steer: null, brief: await briefOf(db, world.id) };
      const bound = await withBudget(new RunBudget(DRAFT_BUDGET_USD), () => draftBindings({ db, stage: "look.draft", tier: "strong" }, { world: about, looks: [kit] }, { log: console.log }));
      const binding = bound?.[0];
      if (!binding) continue;
      const { rejected } = await applyEdits(db, world.id, [{ kind: "kit.set", kit: { ...kit, cover: binding }, source: "bound by scripts/bind-worlds.ts" }], "builder:bind");
      console.log(rejected.length ? `${world.name}: ${rejected[0].reason}` : `${world.name}: ${binding.stamps?.emblem.of} and ${binding.stamps?.companion.of}. ${binding.invitation}`);
    }
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
