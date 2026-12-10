// Blind-judges stories written before and after a prose change, one judge call per pair, and unblinds the result.
// Makes model calls (about $0.05 a pair), on the model family that did not write the chapters (src/quality/cascade.ts: Anthropic
// where production runs on OpenAI; QUALITY_GRADER=provider/model names one). Each --pair is "<world name>|<old story .md>|<new story .md>".
// npm run prose-judge -- --pair "Pride and Prejudice|docs/stories-to-vet/old.md|docs/stories-to-vet/quality/new.md" [--out report.md]
import { lockToLocalDatabase } from "@/src/db/local-only";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createDb } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { graderChoice, graderConfig } from "@/src/quality/cascade";
import { voicePassageAddresses } from "@/src/story/telling/context";
import { loadWorldMaterial, passageTexts } from "@/src/story/world";
import { judgePrompt, lettered } from "@/eval/prose-quality/judge";
import { chaptersOf } from "./prose-stats";

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

async function main() {
  // First: before an argument is read or a pool is opened, and for every pool the process opens after (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({ options: { pair: { type: "string", multiple: true }, out: { type: "string" }, seed: { type: "string", default: "7" } } });
  if (!values.pair?.length) throw new Error('--pair "<world>|<old.md>|<new.md>" is required');
  const db = createDb();
  const grader = graderConfig(process.env, "strong");
  if (!grader.independent) console.warn(`warning: the judge ${grader.provider}/${grader.model} is of the family that wrote the chapters`);
  const report: string[] = ["| World | Side | Chapters | Voice | Craft | print / work / reject | Mean rank |", "|---|---|---|---|---|---|---|"];
  let spent = 0;
  try {
    for (const spec of values.pair) {
      const [name, oldFile, newFile] = spec.split("|");
      const world = await db.selectFrom("world").select("id").where("name", "=", name).where("archived_at", "is", null).executeTakeFirstOrThrow();
      const material = await loadWorldMaterial(db, world.id);
      const reference = await passageTexts(db, voicePassageAddresses(material));
      const chapters = (file: string) => chaptersOf(readFileSync(file, "utf8")).map((c) => c.join("\n\n"));
      const entries = lettered(chapters(oldFile), chapters(newFile), Number(values.seed));
      const result = await callStructured(
        { db, stage: "prose-quality-judge", tier: "strong", unit: `prose-quality/${name}`, choice: graderChoice("medium", grader), maxOutputTokens: 12_000 },
        judgePrompt,
        { world: name, reference, entries },
      );
      if (!result.ok) throw new Error(`judge failed for ${name}: ${result.error}`);
      spent += result.costUsd ?? 0;
      for (const side of ["old", "new"] as const) {
        const mine = entries.filter((e) => e.side === side);
        const marks = mine.map((e) => result.output.marks.find((m) => m.letter === e.letter)!);
        const ranks = mine.map((e) => result.output.ranking.indexOf(e.letter) + 1);
        const count = (v: string) => marks.filter((m) => m.verdict === v).length;
        report.push(
          `| ${name} | ${side} | ${mine.length} | ${mean(marks.map((m) => m.voice)).toFixed(1)} | ${mean(marks.map((m) => m.craft)).toFixed(1)} | ${count("print")} / ${count("work")} / ${count("reject")} | ${mean(ranks).toFixed(1)} of ${entries.length} |`,
        );
      }
      for (const e of entries) {
        const m = result.output.marks.find((x) => x.letter === e.letter)!;
        console.log(`${name} ${e.letter} = ${e.side} ch${e.chapter}: voice ${m.voice} craft ${m.craft} ${m.verdict}. ${m.note}`);
      }
    }
    report.push("", `Judge ${grader.provider}/${grader.model}, cost: $${spent.toFixed(3)}`);
    console.log(report.join("\n"));
    if (values.out) writeFileSync(values.out, `${report.join("\n")}\n`);
  } finally {
    await db.destroy();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
