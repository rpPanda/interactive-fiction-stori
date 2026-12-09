// Draws the place pictures covers need: one per place, once per world, for the places that open a title on a ready
// world's shelf. PAID (OpenAI Images, about $0.013 a picture); counts against its own $2.00 cap, from model_call.
// npm run draw-plates -- [--world <world id>] [--limit 5] [--dry-run]
// npm run draw-plates -- --backfill-ratings   (no model call: records the rating existing pictures count as drawn under)
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { backfillRatings } from "@/src/plates/backfill";
import { drawPlates, PLATE_CAP_USD } from "@/src/plates/draw";

async function main() {
  const { values } = parseArgs({ options: { world: { type: "string" }, limit: { type: "string", default: "5" }, "dry-run": { type: "boolean", default: false }, "backfill-ratings": { type: "boolean", default: false } } });
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new Error("--limit must be a whole number, 1 or more");
  const db = createDb();
  try {
    if (values["backfill-ratings"]) {
      const done = await backfillRatings(db);
      for (const w of done.written) console.log(`recorded ${w.rating} for ${w.worldId}/${w.placeKey}`);
      for (const k of done.skipped) console.log(`skipped ${k}: its world has no rating`);
      console.log(`${done.written.length} picture(s) recorded; no model was called`);
      return;
    }
    const report = await drawPlates(db, { worldId: values.world, limit, dryRun: values["dry-run"] });
    if (values["dry-run"]) {
      console.log(`dry run: nothing drawn, nothing spent. ${report.wouldDraw.length} picture(s) would be drawn (limit ${limit}).`);
      for (const w of report.wouldDraw) console.log(`\n${w.placeName}  [world ${w.worldId}, place ${w.placeKey}]\n${w.prompt}`);
    } else {
      for (const d of report.drawn) console.log(`drew ${d.placeName}: ${d.costUsd === null ? "cost unknown" : `$${d.costUsd.toFixed(4)}`} -> ${d.file}`);
      for (const f of report.failed) console.log(`failed ${f.placeName}: ${f.error}`);
    }
    for (const u of report.unmatched) console.log(`no place answers to "${u.line}" (world ${u.worldId}): that cover stays type only`);
    for (const id of report.noLook) console.log(`world ${id} has no readable look: skipped`);
    const stop = { cap: "stopped at the cap", limit: "stopped at the limit", failures: "stopped after repeated failures" };
    console.log(`\nimage spend so far $${report.spentUsd.toFixed(4)} of $${PLATE_CAP_USD.toFixed(2)}${report.stoppedBy ? `; ${stop[report.stoppedBy]}` : ""}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
