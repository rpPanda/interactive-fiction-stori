// Usage: npm run quality:import-checks -- --file <checks.json>
// Inserts sample verdicts a person gave elsewhere, in the rows the sample page writes ({ token, record } snapshots).
// A verdict whose fingerprint no longer matches its item counts as stale on the Quality page, as one given there would.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createDb } from "@/src/db";

const Rows = z.array(
  z.object({
    world_id: z.uuid(),
    item_kind: z.enum(["fact", "moment", "event", "knowledge"]),
    item_id: z.uuid(),
    snapshot: z.object({ token: z.string().min(1), record: z.unknown() }),
    holds: z.boolean(),
    note: z.string().max(200).nullable(),
  }),
);

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { file: { type: "string" } } });
  if (!values.file) throw new Error("--file <checks.json> is required");
  const rows = Rows.parse(JSON.parse(await readFile(values.file, "utf8")));
  const db = createDb();
  try {
    const inserted = rows.length
      ? await db
          .insertInto("sample_check")
          .values(rows.map((r) => ({ ...r, snapshot: JSON.stringify(r.snapshot) })))
          .onConflict((oc) => oc.columns(["world_id", "item_kind", "item_id"]).doNothing())
          .returning("item_id")
          .execute()
      : [];
    console.log(`inserted ${inserted.length} of ${rows.length}; ${rows.length - inserted.length} already had a verdict`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
