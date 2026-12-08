// Usage: npm run key-recall -- --world <world id>
// Compares a world's entities with the answer key for its work.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { keyRecall, type AnswerKey } from "@/eval/key-recall";
import { createDb } from "@/src/db";

async function main() {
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
    }
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
