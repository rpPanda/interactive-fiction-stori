// Usage: npm run review:apply -- --file <decisions.json>
// Applies a person's review decisions, written in a file, through the same functions as the Review tab: an accept
// becomes a logged, undoable edit; a reject can be reopened. A rejection that names a better ladder word
// ("betterWord": "affection:fond") also records the moment by hand with that word, as its own undoable edit.
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createDb } from "@/src/db";
import { acceptFlagged, rejectFlagged } from "@/src/builder/extract/review";
import type { RelationshipProposal } from "@/src/builder/relationships/run";
import { applyEdits } from "@/src/world/edits";
import { Standing } from "@/src/world/operations";

const Decisions = z.object({
  worldId: z.uuid(),
  items: z.array(z.object({ proposalId: z.uuid(), decision: z.enum(["accept", "reject"]), betterWord: z.string().optional() })),
});

async function main() {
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
      if (!(await rejectFlagged(db, file.worldId, item.proposalId))) {
        tally.failed.push(`reject ${item.proposalId}: not waiting for review`);
        continue;
      }
      tally.rejected += 1;
      if (!item.betterWord) continue;
      const row = await db.selectFrom("proposal").select("payload").where("id", "=", item.proposalId).executeTakeFirstOrThrow();
      const body = (row.payload as unknown as RelationshipProposal).body;
      const [axis, word] = item.betterWord.split(":");
      const better = Standing.safeParse({ axis, word });
      if (!body || !better.success) {
        tally.failed.push(`better word ${item.proposalId}: ${body ? `"${item.betterWord}" is not a standing` : "no moment to record"}`);
        continue;
      }
      const standings = [...body.standings.filter((s) => s.axis !== better.data.axis), better.data];
      const result = await applyEdits(db, file.worldId, [{ kind: "relationship.interact", interactionId: randomUUID(), ...body, standings }], "builder:review", item.proposalId);
      if (result.rejected.length) tally.failed.push(`better word ${item.proposalId}: ${result.rejected[0].reason}`);
      else tally.recorded += 1;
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
