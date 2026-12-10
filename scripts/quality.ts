// Usage: npm run quality -- --world <world id>
// Scores a world against the answer keys for its books (entities, relationships, facts) and saves the result as the
// world's quality run, which the Quality page shows beside the measures it computes itself.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { factRecall, keyRecall, relationshipRecall, type AnswerKey, type FactKey, type RelationshipKey } from "@/eval/key-recall";
import { createDb } from "@/src/db";
import { loadFacts } from "@/src/viewer/facts";
import { loadInteractions } from "@/src/viewer/relationships";
import { CORE_LINKS } from "@/src/world/operations";

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { world: { type: "string" } } });
  if (!values.world) throw new Error("--world <id> is required");
  const worldId = values.world;
  const db = createDb();
  try {
    const works = await db
      .selectFrom("world_source")
      .innerJoin("work", "work.id", "world_source.work_id")
      .select("work.slug")
      .where("world_source.world_id", "=", worldId)
      .execute();
    const entities = await db.selectFrom("entity").select(["id", "kind", "name"]).where("world_id", "=", worldId).where("status", "=", "active").execute();
    const aliases = await db.selectFrom("entity_alias").select(["entity_id", "alias"]).where("world_id", "=", worldId).execute();
    const world = entities.map((e) => ({ ...e, aliases: aliases.filter((a) => a.entity_id === e.id).map((a) => a.alias) }));
    const { interactions } = await loadInteractions(db, worldId);
    const { columns, facts } = await loadFacts(db, worldId);
    const declared = new Map((await db.selectFrom("world_link").select(["name", "both_ways"]).where("world_id", "=", worldId).execute()).map((l) => [l.name, l.both_ways]));
    const symmetric = (link: string) => (Object.hasOwn(CORE_LINKS, link) ? CORE_LINKS[link].symmetric : (declared.get(link) ?? false));
    const read = async <T>(file: string) => (existsSync(file) ? (JSON.parse(await readFile(file, "utf8")) as T) : null);

    const books = [];
    for (const { slug } of works) {
      const key = await read<AnswerKey>(`eval/keys/${slug}.json`);
      if (!key) continue;
      // Each book is scored on its own records, so a later book cannot change an earlier one's ending.
      const own = new Set(columns.map((c, i) => (c.workSlug === slug ? i : -1)).filter((i) => i >= 0));
      const lastOwn = Math.max(...own);
      const entityRecall = keyRecall(key, world);
      const relKey = await read<RelationshipKey>(`eval/relationship-keys/${slug}.json`);
      const rel = relKey ? relationshipRecall(relKey, key, world, interactions.filter((i) => i.at.startsWith(`${slug}/`))) : null;
      const factKey = await read<FactKey>(`eval/fact-keys/${slug}.json`);
      const fact = factKey
        ? factRecall(
            factKey,
            key,
            world,
            // Narrated, undisputed facts the book itself shows: started in it, or evidenced by one of its passages.
            facts.filter((f) => f.status === "accepted" && (own.has(f.from) || f.passages.some((p) => p.startsWith(`${slug}/`)))).map((f) => ({ subjectId: f.subjectId, link: f.link, objectId: f.objectId, saysId: f.says?.id ?? null, until: f.until !== null && f.until <= lastOwn ? f.until : null })),
            symmetric,
          )
        : null;
      const missing = <R extends { found: boolean }>(rows: R[], describe: (r: R) => string) => rows.filter((r) => !r.found).map(describe);
      books.push({
        work: slug,
        entities: { recall: entityRecall.recall, majorRecall: entityRecall.majorRecall, keyed: key.entries.length, missing: entityRecall.missing },
        relationships: rel
          ? {
              recall: rel.recall,
              keyed: rel.rows.length,
              missing: missing(rel.rows, (r) => `${r.entry.from} → ${r.entry.toward} ${r.entry.axis} ${r.entry.words.join("/")} (${r.entry.when}): ${r.pair ? `holds ${r.seen.join(" → ") || "nothing on this axis"}` : "no moment for this pair"}`),
            }
          : null,
        facts: fact
          ? {
              recall: fact.recall,
              keyed: fact.rows.length,
              missing: missing(fact.rows, (r) => `${r.entry.subject} ${r.entry.links.join("/")} ${r.entry.object} (${r.entry.when}): ${!r.resolved ? "a name did not resolve" : r.seen.length ? `has ${r.seen.join(", ")}` : "no fact joins them"}`),
            }
          : null,
      });
    }
    const report = { books, scoredAt: new Date().toISOString() };
    await db.insertInto("builder_run").values({ id: randomUUID(), world_id: worldId, stage: "quality", params: "{}", report: JSON.stringify(report) }).execute();
    for (const b of books) {
      console.log(`${b.work}`);
      console.log(`  entities ${(b.entities.recall * 100).toFixed(1)}% of ${b.entities.keyed}`);
      if (b.relationships) console.log(`  relationships ${(b.relationships.recall * 100).toFixed(1)}% of ${b.relationships.keyed}`);
      if (b.facts) console.log(`  facts ${(b.facts.recall * 100).toFixed(1)}% of ${b.facts.keyed}`);
      for (const m of [...(b.relationships?.missing ?? []), ...(b.facts?.missing ?? [])]) console.log(`    missing: ${m}`);
    }
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
