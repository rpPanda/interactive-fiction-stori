// Usage: npm run review:apply -- --file <decisions.json>
// Applies a person's review decisions, written in a file, through the same functions as the Review tab: an accept
// becomes a logged, undoable edit; a reject can be reopened. A rejection that names a better ladder word
// ("betterWord": "affection:fond") also records the moment by hand with that word, as its own undoable edit.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createDb } from "@/src/db";
import { acceptFlagged, rejectFlaggedInTransaction } from "@/src/builder/extract/review";
import type { RelationshipProposal } from "@/src/builder/relationships/run";
import { applyEditsInTransaction } from "@/src/world/edits";
import { OperationRejected } from "@/src/world/reducer";
import { Standing, type OperationBody } from "@/src/world/operations";

const Decisions = z.object({
  worldId: z.uuid(),
  items: z.array(z.object({ proposalId: z.uuid(), decision: z.enum(["accept", "reject"]), betterWord: z.string().optional() })),
});

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { file: { type: "string" } } });
  if (!values.file) throw new Error("--file <decisions.json> is required");
  const file = Decisions.parse(JSON.parse(await readFile(values.file, "utf8")));
  const db = createDb();
  const tally = { accepted: 0, rejected: 0, recorded: 0, failed: [] as string[] };
  try {
    for (const item of file.items) {
      if (item.decision === "accept") {
        const result = await acceptFlagged(db, file.worldId, item.proposalId);
        if (result.ok) tally.accepted += 1;
        else tally.failed.push(`accept ${item.proposalId}: ${result.error}`);
        continue;
      }
      // A correction is checked first, then the rejection and the corrected moment commit together or not at all.
      let correction: OperationBody | null = null;
      if (item.betterWord) {
        const row = await db.selectFrom("proposal").select("payload").where("id", "=", item.proposalId).executeTakeFirst();
        const body = row ? (row.payload as unknown as RelationshipProposal).body : null;
        const [axis, word] = item.betterWord.split(":");
        const better = Standing.safeParse({ axis, word });
        if (!body || !better.success) {
          tally.failed.push(`reject ${item.proposalId}: ${body ? `"${item.betterWord}" is not a standing` : "no moment to correct"}; nothing done`);
          continue;
        }
        correction = { kind: "relationship.interact", interactionId: randomUUID(), ...body, standings: [...body.standings.filter((s) => s.axis !== better.data.axis), better.data] };
      }
      try {
        const done = await db.transaction().execute(async (trx) => {
          if (!(await rejectFlaggedInTransaction(trx, file.worldId, item.proposalId))) return false;
          if (correction) {
            const result = await applyEditsInTransaction(trx, file.worldId, [correction], "builder:review", item.proposalId);
            if (result.rejected.length) throw new OperationRejected(result.rejected[0].reason);
          }
          return true;
        });
        if (!done) tally.failed.push(`reject ${item.proposalId}: not waiting for review`);
        else {
          tally.rejected += 1;
          if (correction) tally.recorded += 1;
        }
      } catch (e) {
        if (!(e instanceof OperationRejected)) throw e;
        tally.failed.push(`reject ${item.proposalId}: the correction was refused (${e.message}); nothing done`);
      }
    }
    console.log(JSON.stringify(tally, null, 2));
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
