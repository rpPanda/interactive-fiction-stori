// Prose numbers over the stories saved in docs/stories-to-vet/ (no model calls): length, dialogue share, sentence length,
// the longest stretch without speech, how each chapter opens, time-skip phrases, and the soft warnings of grade.ts.
// npm run prose-stats [-- --dir docs/stories-to-vet] [--out report.md]
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { MYSTERY } from "@/src/story/playbooks/mystery";
import { proseStats, proseWarnings, sentenceLengths, type ProseStats } from "@/src/story/telling/prose-stats";

const round = (x: number, places = 1) => Math.round(x * 10 ** places) / 10 ** places;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const sd = (a: number[]) => {
  const m = mean(a);
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
};

function storyFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === "runs" || name === "memory" ? [] : storyFiles(full);
    return /^\d.*\.md$/.test(name) ? [full] : [];
  });
}

/** A saved story's chapters: the paragraphs between "## n. Title" and "**Choices offered", epilogue marks included. */
export function chaptersOf(markdown: string): string[][] {
  const chapters: string[][] = [];
  let open = false;
  for (const line of markdown.split("\n")) {
    if (/^## \d+\. /.test(line)) {
      chapters.push([]);
      open = true;
    } else if (/^\*\*Choices offered/.test(line)) open = false;
    else if (open && line.trim() && !/^---/.test(line) && line.trim() !== "* * *") chapters.at(-1)!.push(line.trim());
  }
  return chapters;
}

export interface StoryReport {
  story: string;
  chapters: number;
  wordsPerChapter: number;
  dialoguePct: number;
  sentenceMean: number;
  sentenceSd: number;
  longestNoDialogue: number;
  runsOver400: number;
  stampOpenings: number;
  timeSkips: number;
  warnings: number;
}

export function reportFor(story: string, chapters: string[][]): StoryReport {
  const stats: ProseStats[] = chapters.map(proseStats);
  const words = stats.reduce((n, s) => n + s.words, 0);
  const sentences = sentenceLengths(chapters.flat());
  const targets = { dialogue: MYSTERY.prose.dialogue, sentenceMean: MYSTERY.prose.sentenceMean, noDialogueCap: MYSTERY.prose.noDialogueCap };
  return {
    story,
    chapters: chapters.length,
    wordsPerChapter: Math.round(words / (chapters.length || 1)),
    dialoguePct: round(stats.reduce((n, s) => n + s.dialoguePct * s.words, 0) / (words || 1)),
    sentenceMean: round(mean(sentences)),
    sentenceSd: round(sd(sentences)),
    longestNoDialogue: Math.max(0, ...stats.map((s) => s.longestNoDialogue)),
    runsOver400: stats.filter((s) => s.longestNoDialogue > 400).length,
    stampOpenings: stats.filter((s) => s.opening === "stamp").length,
    timeSkips: stats.reduce((n, s) => n + s.timeSkips, 0),
    warnings: stats.reduce((n, s, i) => n + proseWarnings(s, targets, { chapter: i + 1, allowTimeSkips: false }).length, 0),
  };
}

export function totalsOf(root: string, files: string[]) {
  const reports = files.map((f) => reportFor(path.relative(root, f), chaptersOf(readFileSync(f, "utf8"))));
  const all = files.flatMap((f) => chaptersOf(readFileSync(f, "utf8")));
  return { reports, total: reportFor("all", all) };
}

function main() {
  const { values } = parseArgs({ options: { dir: { type: "string", default: "docs/stories-to-vet" }, out: { type: "string" } } });
  const root = path.resolve(values.dir!);
  const files = storyFiles(root).sort();
  const { reports, total } = totalsOf(root, files);
  console.table(reports);
  console.log(total);
  if (values.out) {
    const head = Object.keys(total) as (keyof StoryReport)[];
    const lines = [`| ${head.join(" | ")} |`, `|${head.map(() => "---").join("|")}|`, ...[...reports, total].map((r) => `| ${head.map((h) => r[h]).join(" | ")} |`)];
    writeFileSync(values.out, `${lines.join("\n")}\n`);
  }
}

if (process.argv[1]?.endsWith("prose-stats.ts")) main();
