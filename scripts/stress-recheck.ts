// Runs the current contradiction check and repair on contradictions an earlier stress run left, each against the
// chapter's text and the ledger as it stood before that chapter, and sorts them: now repaired, now excluded, or
// still flagged. Makes model calls (Luna; a few cents).
// npm run -s stress-recheck -- --labels eval/stress/run1-labels.json --report eval/stress/runs/<run>.json
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { ledgerBefore, REPAIRS } from "@/eval/stress/run";
import { findContradictions } from "@/src/story/memory/record";
import { repairChapter } from "@/src/story/memory/repair";
import type { Finding } from "@/src/story/state";
import { loadStory } from "@/src/story/store";
import { startTelemetry } from "@/src/telemetry";

const CHECKS = 2;

interface Label {
  chapter: number;
  factId: string;
  label: "slip" | "change";
  note: string;
}

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: { labels: { type: "string" }, report: { type: "string" }, out: { type: "string" }, "force-repair": { type: "boolean", default: false } },
  });
  const labels = JSON.parse(await readFile(values.labels!, "utf8")) as { story: string; items: Label[] };
  const run = JSON.parse(await readFile(values.report!, "utf8")) as { storyId: string; contradictions: (Finding & { chapter: number })[] };
  const stopTelemetry = startTelemetry("edition-of-one-stress-recheck");
  const db = createDb();
  try {
    const storyId = run.storyId;
    const state = await loadStory(db, storyId);
    const rows: Record<string, unknown>[] = [];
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
      if (values["force-repair"]) {
        // Repair from the finding the run recorded, without needing a check to find it again, and show what changed
        // for a reader to judge; then check the result twice.
        const finding = { kind: "contradiction" as const, factId: original.factId, quote: original.quote, explanation: original.explanation };
        const fixed = await repairChapter(db, before, paragraphs, [finding], `${unit}/force`);
        const changed = fixed ? fixed.flatMap((p, i) => (p === paragraphs[i] ? [] : [{ index: i, before: paragraphs[i], after: p }])) : [];
        let flags = 0;
        for (let i = 0; i < CHECKS && fixed; i++) {
          const f = await findContradictions(db, storyId, before, fixed.join("\n\n"), `${unit}/force-check${i}`);
          if (f?.some((x) => x.factId === item.factId)) flags++;
        }
        rows.push({ ...item, fact: before.facts[item.factId]?.text, finding: original.explanation, repaired: Boolean(fixed), changed, flaggedAfter: `${flags} of ${CHECKS}` });
        console.log(`ch${item.chapter} ${item.factId} repair ${fixed ? `changed ${changed.length} paragraph(s)` : "made no change"}, flagged after ${flags}/${CHECKS}`);
        continue;
      }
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
    const slipsExcluded = rows.filter((r) => r.label === "slip" && "outcome" in r && r.outcome === "excluded");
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
