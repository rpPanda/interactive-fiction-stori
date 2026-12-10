// Exports the plans the golden test replays (tests/golden/golden.test.ts): every version-2 story plan and every
// complete pool plan in the local database, as plan JSON and nothing else (no story ids, readers, settings or prose),
// de-duplicated and in a stable order, to fixtures/golden/db-plans.json. Read-only; no model calls.
// npm run export-golden            (DATABASE_URL, or the Compose database)
import { lockToLocalDatabase } from "@/src/db/local-only";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { createDb } from "@/src/db";

const OUT = path.join(process.cwd(), "fixtures", "golden", "db-plans.json");

/** A plan under the rules this golden test is about: the novel rules (endings are tones) with a culprit and clues. */
const isPlan = (plan: unknown): plan is Record<string, unknown> => {
  const p = plan as { secrets?: unknown; clues?: unknown; endings?: { hopeful?: unknown }; acts?: unknown } | null;
  return Boolean(p && typeof p === "object" && p.secrets && Array.isArray(p.clues) && Array.isArray(p.acts) && typeof p.endings?.hopeful === "string");
};

const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v);

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const db = createDb();
  try {
    const pool = await db.selectFrom("story_plan_pool").select("plan").orderBy("created_at").execute();
    const started = await db.selectFrom("story_operation").select("payload").where("kind", "=", "story.start").where("schema_version", "=", 2).orderBy("created_at").execute();
    const found = [
      ...pool.map((r) => ({ source: "pool", plan: r.plan })),
      ...started.map((r) => ({ source: "story", plan: (r.payload as { plan?: unknown }).plan })),
    ].filter((x) => isPlan(x.plan));
    const seen = new Set<string>();
    const plans = found.flatMap((x) => {
      const plan = sorted(x.plan);
      const key = JSON.stringify(plan);
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ source: x.source, plan }];
    });
    plans.sort((a, b) => JSON.stringify(a.plan).localeCompare(JSON.stringify(b.plan)));
    await mkdir(path.dirname(OUT), { recursive: true });
    await writeFile(OUT, `${JSON.stringify(plans, null, 2)}\n`);
    console.log(`${plans.length} distinct plans (${found.length} found): ${plans.filter((p) => p.source === "pool").length} pool, ${plans.filter((p) => p.source === "story").length} story`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
