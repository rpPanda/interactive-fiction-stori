// Runs the current contradiction check and repair on contradictions an earlier stress run left, each against the
// chapter's text and the ledger as it stood before that chapter, and sorts them: now repaired, now excluded, or
// still flagged. Makes model calls (Luna; a few cents).
// npm run -s stress-recheck -- --labels eval/stress/run1-labels.json --report eval/stress/runs/<run>.json
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { ledgerBefore } from "@/eval/stress/run";
import { findContradictions } from "@/src/story/memory/record";
import { repairChapter } from "@/src/story/memory/repair";
import { loadStory } from "@/src/story/store";
import { startTelemetry } from "@/src/telemetry";

const CHECKS = 2;
const REPAIRS = 2;

interface Label {
  chapter: number;
  factId: string;
  label: "slip" | "change";
  note: string;
}

async function main() {
  const { values } = parseArgs({ options: { labels: { type: "string" }, report: { type: "string" }, out: { type: "string" } } });
  const labels = JSON.parse(await readFile(values.labels!, "utf8")) as { story: string; items: Label[] };
  const run = JSON.parse(await readFile(values.report!, "utf8")) as { storyId: string; contradictions: { chapter: number; factId: string; quote: string }[] };
  const stopTelemetry = startTelemetry("edition-of-one-stress-recheck");
  const db = createDb();
  try {
    const storyId = run.storyId;
    const state = await loadStory(db, storyId);
    const rows = [];
    for (const item of labels.items) {
      const original = run.contradictions.find((c) => c.chapter === item.chapter && c.factId === item.factId)!;
      const row = await db
        .selectFrom("story_chapter")
        .select("paragraphs")
        .where("story_id", "=", storyId)
        .where("number", "=", item.chapter)
        .where("branch", "=", "stress")
        .executeTakeFirstOrThrow();
      const before = ledgerBefore(state, item.chapter);
      let paragraphs = row.paragraphs as string[];
      const unit = `story/${storyId}/recheck/${item.chapter}/${item.factId}`;
      // Flagged at first by how many of two independent checks.
      const firsts = [];
      for (let i = 0; i < CHECKS; i++) firsts.push(await findContradictions(db, storyId, before, paragraphs.join("\n\n"), `${unit}/check${i}`));
      const flags = firsts.filter((f) => f?.some((x) => x.factId === item.factId)).length;
      let outcome: "excluded" | "now repaired" | "still flagged" = "excluded";
      let repairs = 0;
      if (flags > 0) {
        let found = firsts.find((f) => f?.some((x) => x.factId === item.factId))!;
        for (;;) {
          if (!found.some((x) => x.factId === item.factId)) {
            outcome = "now repaired";
            break;
          }
          if (repairs === REPAIRS) {
            outcome = "still flagged";
            break;
          }
          const fixed = await repairChapter(db, before, paragraphs, found, `${unit}/repair${repairs}`);
          repairs++;
          if (!fixed) {
            outcome = "still flagged";
            break;
          }
          paragraphs = fixed;
          const again = await findContradictions(db, storyId, before, paragraphs.join("\n\n"), `${unit}/final${repairs}`);
          if (again === null) {
            outcome = "still flagged";
            break;
          }
          found = again;
        }
      }
      rows.push({ ...item, flaggedBy: `${flags} of ${CHECKS}`, repairs, outcome, passage: original.quote });
      console.log(`ch${item.chapter} ${item.factId} ${item.label.padEnd(6)} flagged ${flags}/${CHECKS}, ${repairs} repairs → ${outcome}`);
    }
    const slipsExcluded = rows.filter((r) => r.label === "slip" && r.outcome === "excluded");
    console.log(`\n${slipsExcluded.length ? `FAIL: ${slipsExcluded.length} real slip(s) excluded` : "OK: no real slip excluded"}`);
    if (values.out) await writeFile(values.out, `${JSON.stringify({ storyId, rows }, null, 2)}\n`);
    if (slipsExcluded.length) process.exitCode = 1;
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
