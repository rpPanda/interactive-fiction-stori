// The contradictions of a story-quality run that stand: the findings of one or more `quality-measure.ts count` reports are pooled,
// each is read again against the whole story CONFIRM_READINGS times, and those most readings confirm are counted. Makes PAID calls,
// so it refuses to start without --max-usd. The report quotes the stories: it is private and is written beside the counts.
//
//   npx tsx scripts/quality-confirm.ts --run <folder> --count <count.json> [--count <count.json> ...] --max-usd <dollars> --out <file>
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { z } from "zod";
import { requireIndependent } from "@/eval/prose-quality/judge";
import { requireCap } from "@/eval/runner/run";
import { confirmedFindings, confirmPrompt, CONFIRM_READINGS, ContinuityFinding, pooledFindings, type ConfirmVerdict } from "@/eval/story-quality/continuity";
import { createDb } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { RunBudget, withBudget } from "@/src/llm/budget";
import { callStructured } from "@/src/llm/call";
import { graderChoice, graderConfig } from "@/src/quality/cascade";
import { privatePath, readCountInputs, readRun } from "./quality-measure";

const Counted = z.object({ run: z.string(), stories: z.array(z.object({ storyId: z.string(), passes: z.array(z.object({ findings: z.array(ContinuityFinding).nullable() })) })) });

async function main() {
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { run: { type: "string" }, count: { type: "string", multiple: true }, "max-usd": { type: "string" }, out: { type: "string" } } });
  if (!values.run || !values.count?.length || !values.out) throw new Error("give --run, one or more --count, --max-usd and --out");
  const maxUsd = requireCap(values["max-usd"]);
  const out = privatePath(values.out);
  const run = await readRun(values.run);
  const counts = await Promise.all(values.count.map(async (file) => Counted.parse(JSON.parse(await readFile(privatePath(file), "utf8")))));
  const other = counts.find((c) => c.run !== run.run);
  if (other) throw new Error(`a count is of ${other.run}, not of ${run.run}`);
  const inputs = await readCountInputs(run);
  const choice = graderChoice("medium", requireIndependent(graderConfig(process.env, "strong")));
  const db = createDb();
  const unit = `story-quality/confirm/${randomUUID()}`;
  try {
    // One story at a time: the budget holds every open call at its worst, and three stories at once would need a cap many times the cost.
    const stories = await withBudget(new RunBudget(maxUsd), async () => {
      const done = [];
      for (const { storyId, text } of inputs) {
        const found = counts.flatMap((c) => c.stories.filter((s) => s.storyId === storyId).flatMap((s) => s.passes.flatMap((p) => p.findings ?? [])));
        const findings = pooledFindings(text, found);
        const readings: ConfirmVerdict[][] = findings.length
          ? await Promise.all(
              Array.from({ length: CONFIRM_READINGS }, async (_, i) => {
                const result = await callStructured(
                  { db, stage: "quality-continuity", tier: "strong", unit: `${unit}/${storyId}/${i + 1}`, choice, maxInputTokens: 256_000, maxOutputTokens: 32_000 },
                  confirmPrompt,
                  { story: text, findings },
                );
                if (!result.ok) throw new Error(`${storyId}: ${result.error}`);
                // A reading that leaves findings out is no reading of them: the report must not take silence for a "no".
                if (findings.some((_, n) => !result.output.verdicts.some((v) => v.finding === n + 1))) throw new Error(`${storyId}: a reading left findings without a verdict; run it again`);
                return result.output.verdicts;
              }),
            )
          : [];
        const confirmed = confirmedFindings(findings, readings);
        const words = text.split(/\s+/).filter(Boolean).length;
        done.push({ storyId, words, pooled: findings.length, confirmed: confirmed.length, per10kWords: Math.round((confirmed.length * 1_000_000) / words) / 100, confirmedFindings: confirmed, findings, readings });
      }
      return done;
    });
    await writeFile(out, `${JSON.stringify({ run: run.run, counts: values.count, grader: `${choice.provider}/${choice.model}`, stories }, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    for (const s of stories) console.log(`${s.storyId}: ${s.confirmed} of ${s.pooled} findings stand, ${s.per10kWords} per 10,000 words`);
    const words = stories.reduce((sum, s) => sum + s.words, 0);
    const confirmed = stories.reduce((sum, s) => sum + s.confirmed, 0);
    console.log(`all: ${confirmed} in ${words} words, ${((confirmed * 10_000) / words).toFixed(2)} per 10,000 words\nwrote private report to ${out}`);
  } finally {
    await db.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
