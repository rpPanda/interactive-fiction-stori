// Usage: npm run key-recall -- --world <world id>
// Compares a world's entities with the answer key for its work.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { keyRecall, relationshipRecall, type AnswerKey, type RelationshipKey } from "@/eval/key-recall";
import { loadInteractions } from "@/src/viewer/relationships";
import { createDb } from "@/src/db";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { world: { type: "string" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const db = createDb();
  try {
    const works = await db
      .selectFrom("world_source")
      .innerJoin("work", "work.id", "world_source.work_id")
      .select("work.slug")
      .where("world_source.world_id", "=", values.world)
      .execute();
    const entities = await db
      .selectFrom("entity")
      .select(["id", "kind", "name"])
      .where("world_id", "=", values.world)
      .where("status", "=", "active")
      .execute();
    const aliases = await db.selectFrom("entity_alias").select(["entity_id", "alias"]).where("world_id", "=", values.world).execute();
    const world = entities.map((e) => ({ ...e, aliases: aliases.filter((a) => a.entity_id === e.id).map((a) => a.alias) }));
    for (const { slug } of works) {
      const key = JSON.parse(await readFile(`eval/keys/${slug}.json`, "utf8")) as AnswerKey;
      const result = keyRecall(key, world);
      console.log(`${slug}: recall ${(result.recall * 100).toFixed(1)}% of ${key.entries.length}, major ${(result.majorRecall * 100).toFixed(1)}%`);
      console.log(`  missing: ${result.missing.join("; ") || "none"}`);
      for (const s of result.split) console.log(`  split: ${s.key} -> ${s.entities.join(" | ")}`);
      const relFile = `eval/relationship-keys/${slug}.json`;
      if (!existsSync(relFile)) continue;
      const relKey = JSON.parse(await readFile(relFile, "utf8")) as RelationshipKey;
      const { interactions } = await loadInteractions(db, values.world);
      // Each book is scored on its own moments, so a later book cannot change an earlier one's ending.
      const rel = relationshipRecall(relKey, key, world, interactions.filter((i) => i.at.startsWith(`${slug}/`)));
      console.log(`${slug} relationships: recall ${(rel.recall * 100).toFixed(1)}% of ${relKey.entries.length}`);
      for (const r of rel.rows.filter((x) => !x.found)) {
        const why = !r.resolved ? "a name did not resolve" : !r.pair ? "no moment for this pair and direction" : `holds ${r.seen.join(" → ") || "nothing on this axis"}`;
        console.log(`  missing: ${r.entry.from} → ${r.entry.toward} ${r.entry.axis} ${r.entry.words.join("/")} (${r.entry.when}): ${why}`);
      }
    }
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
