// False-alarm guard for the narrow check: runs it alone over the saved chapters of a stress run, each against the
// ledger as it stood before that chapter, and lists what it flags. A saved chapter is one the run's checks left
// clean, except the chapters named in the run's report, so what it flags elsewhere is for a person to judge.
// Makes model calls (Luna; under a cent a chapter).
// npm run -s narrow-guard -- --report eval/stress/runs/<run>.json --out <file.json>
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { ledgerBefore, loadStressStory } from "@/eval/stress/run";
import { checkChapter } from "@/src/story/memory/record";
import { startTelemetry } from "@/src/telemetry";

const AT_ONCE = 5;

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { report: { type: "string" }, out: { type: "string" } } });
  const run = JSON.parse(await readFile(values.report!, "utf8")) as { storyId: string; chapters: number; contradictions: { chapter: number }[] };
  const stopTelemetry = startTelemetry("edition-of-one-narrow-guard");
  const db = createDb();
  try {
    const state = await loadStressStory(db, run.storyId);
    const left = new Set(run.contradictions.map((c) => c.chapter));
    const numbers = Array.from({ length: run.chapters }, (_, i) => i + 1);
    const rows: { chapter: number; leftByRun: boolean; failed: boolean; findings: { factId: string; quote: string; explanation: string }[] }[] = [];
    for (let i = 0; i < numbers.length; i += AT_ONCE) {
      rows.push(
        ...(await Promise.all(
          numbers.slice(i, i + AT_ONCE).map(async (n) => {
            const chapter = await db
              .selectFrom("story_chapter")
              .select("paragraphs")
              .where("story_id", "=", run.storyId)
              .where("number", "=", n)
              .where("branch", "=", "stress")
              .executeTakeFirstOrThrow();
            const checks = await checkChapter(db, run.storyId, ledgerBefore(state, n), (chapter.paragraphs as string[]).join("\n\n"), `narrow-guard/${run.storyId}/${n}`, AbortSignal.timeout(180_000), { only: "narrow" });
            return { chapter: n, leftByRun: left.has(n), failed: checks === null, findings: (checks?.narrow ?? []).map(({ factId, quote, explanation }) => ({ factId, quote, explanation })) };
          }),
        )),
      );
    }
    const clean = rows.filter((r) => !r.leftByRun);
    console.log(
      `${clean.length} chapters the run judged clean: ${clean.filter((r) => r.findings.length).length} flagged, ${clean.reduce((n, r) => n + r.findings.length, 0)} findings, ${rows.filter((r) => r.failed).length} checks failed`,
    );
    for (const r of rows.filter((x) => x.findings.length)) for (const f of r.findings) console.log(`  ch${r.chapter}${r.leftByRun ? " (left by the run)" : ""} ${f.factId}: "${f.quote}" ${f.explanation}`);
    if (values.out) await writeFile(values.out, `${JSON.stringify({ storyId: run.storyId, rows }, null, 2)}\n`);
  } finally {
    await db.destroy();
    await stopTelemetry();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
