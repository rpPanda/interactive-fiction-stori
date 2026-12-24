// The supporting numbers of a story-quality run (plan task A1c), for one run folder. With no command it makes no model call: the
// prose numbers of each chapter, the longest run a chapter shares with a book in the database (copying), the words the story's
// book never uses, and Burrows' Delta from the story to each book. `marks` and `voices` make PAID calls, so they refuse to start
// without --max-usd, and every call is reserved against that cap before it is sent. Story text is private: the output stays in
// the run folder, and is never committed.
//
//   npx tsx scripts/quality-stats.ts ~/.opencode/plan/story-quality/runs/<run>
//   npx tsx scripts/quality-stats.ts ~/.opencode/plan/story-quality/runs/<run> marks --kinds <kinds.json> --max-usd 1
//   npx tsx scripts/quality-stats.ts ~/.opencode/plan/story-quality/runs/<run> voices --max-usd 1
//
// The kinds file is JSON: [{ "kind": "a name", "examples": ["a quote the owner marked", ...] }], at most eight kinds.
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { BotBudget } from "@/src/botrun/spend";
import { requireCap } from "@/eval/runner/run";
import { assignPrompt, burrowsDelta, linesPrompt, marksPrompt, outOfBook, pageOf, scoreSpeakers, sharedRun, spokenIn, verifyPassages, wordsOf, type CastSheet, type Kind } from "@/eval/story-quality/stats";
import { createDb, type Db } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { withBudget } from "@/src/llm/budget";
import { callStructured, type PromptModule } from "@/src/llm/call";
import { withKeyScope } from "@/src/llm/scope";
import { graderChoice, graderConfig, graderScope, type GraderConfig } from "@/src/quality/cascade";
import { loadStory } from "@/src/story/store";
import { proseStats } from "@/src/story/telling/prose-stats";

const STAGE = "quality-stats";
const COMMANDS = ["stats", "marks", "voices"] as const;
const KINDS = z.array(z.object({ kind: z.string().min(1), examples: z.array(z.string().min(1)).min(1) })).min(1).max(8);
const USAGE = `Usage: npx tsx scripts/quality-stats.ts <run folder> [stats | marks --kinds <file> | voices] [--max-usd <n>]
stats (the default) makes no call. marks and voices make paid calls and need --max-usd. Writes stats.json, marks.json or voices.json
in the run folder; a paid result is never overwritten.`;

type Page = ReturnType<typeof pageOf>;
interface Book {
  id: string;
  title: string;
  words: string[];
}

const round = (x: number, places = 3) => Math.round(x * 10 ** places) / 10 ** places;
const proseOf = (page: Page) => [...page.chapters.flatMap((c) => c.paragraphs), ...page.ending].join("\n\n");

async function storiesIn(folder: string): Promise<{ id: string; page: Page }[]> {
  const files = (await readdir(folder)).filter((f) => f.endsWith(".md")).sort();
  return Promise.all(files.map(async (f) => ({ id: f.slice(0, -3), page: pageOf(await readFile(path.join(folder, f), "utf8")) })));
}

async function loadBooks(db: Db): Promise<Book[]> {
  const works = await db.selectFrom("work").select(["id", "title"]).orderBy("title").execute();
  return Promise.all(
    works.map(async (w) => {
      const rows = await db.selectFrom("block").select("text").where("work_id", "=", w.id).where("kind", "=", "paragraph").orderBy("position").execute();
      return { id: w.id, title: w.title, words: wordsOf(rows.map((r) => r.text).join("\n")) };
    }),
  );
}

/** The books a story is set in: its world's works, or every local book when the world names none. */
async function booksOf(db: Db, ids: string[], books: Book[]): Promise<Map<string, Book[]>> {
  const stories = await db.selectFrom("story").select(["id", "world_id"]).where("id", "in", ids).execute();
  const sources = await db.selectFrom("world_source").select(["world_id", "work_id"]).execute();
  return new Map(
    ids.map((id) => {
      const world = stories.find((s) => s.id === id)?.world_id;
      const works = new Set(sources.filter((s) => s.world_id === world).map((s) => s.work_id));
      const own = books.filter((b) => works.has(b.id));
      return [id, own.length ? own : books];
    }),
  );
}

function statsOf(page: Page, own: Book[], books: Book[]) {
  const words = wordsOf(proseOf(page));
  const chapters = page.chapters.map((c) => {
    const chapterWords = wordsOf(c.paragraphs.join("\n"));
    return { number: c.number, ...proseStats(c.paragraphs), sharedRun: Math.max(0, ...books.map((b) => sharedRun(chapterWords, b.words))) };
  });
  const delta = burrowsDelta(words, Object.fromEntries(books.map((b) => [b.title, b.words])));
  return {
    words: words.length,
    chapters,
    openingsOnClockOrDate: chapters.filter((c) => c.opening === "stamp").map((c) => c.number),
    longestSharedRun: Math.max(0, ...chapters.map((c) => c.sharedRun)),
    outOfBook: outOfBook(words, own.flatMap((b) => b.words)),
    delta: Object.fromEntries(Object.entries(delta).map(([title, d]) => [title, round(d)])),
    nearest: Object.entries(delta).sort((a, b) => a[1] - b[1])[0]?.[0] ?? null,
  };
}

/** One paid call, admitted by the run's budget through callStructured; null when the call failed or its answer is not usable. */
const askJson = <I, O>(db: Db, prompt: PromptModule<I, O>, input: I, unit: string, config: GraderConfig): Promise<O | null> =>
  callStructured({ db, stage: STAGE, tier: "strong", unit, choice: graderChoice("high", config), maxOutputTokens: 16_000, maxInputTokens: 200_000 }, prompt, input).then((r) => (r.ok ? r.output : null));

/** The speaker test on one text: the first call lists the lines, the second assigns them without their speakers. */
async function speakerTest(db: Db, prose: string, cast: CastSheet[] | null, unit: string, config: GraderConfig) {
  const listed = await askJson(db, linesPrompt, { prose }, `${unit}/lines`, config);
  if (!listed) return null;
  const lines = spokenIn(listed, prose);
  if (!lines.length) return null;
  // A book's chapter has no cast sheets here: its names, as the first read gave them, stand in.
  const sheets = cast ?? [...new Set(lines.map((l) => l.speaker))].map((name) => ({ name, sheet: "" }));
  const assigned = await askJson(db, assignPrompt, { lines: lines.map((l) => l.line), cast: sheets }, `${unit}/assign`, config);
  return assigned ? scoreSpeakers(lines, assigned.assignments) : null;
}

async function firstChapter(db: Db, workId: string): Promise<{ label: string; paragraphs: string[] } | null> {
  const divisions = await db.selectFrom("division").select(["id", "label"]).where("work_id", "=", workId).where("level", "=", 1).orderBy("position").execute();
  for (const d of divisions) {
    const rows = await db.selectFrom("block").select("text").where("division_id", "=", d.id).where("kind", "=", "paragraph").orderBy("position").execute();
    if (rows.length) return { label: d.label, paragraphs: rows.map((r) => r.text) };
  }
  return null;
}

async function markAll(db: Db, pages: { id: string; page: Page }[], kinds: Kind[], config: GraderConfig) {
  const stories: Record<string, unknown> = {};
  for (const { id, page } of pages) {
    const prose = proseOf(page);
    const answer = await askJson(db, marksPrompt, { kinds, prose }, `story-quality/marks/${id}`, config);
    if (!answer) stories[id] = { failed: "the call failed or its answer could not be used" };
    else {
      const { passages, dropped } = verifyPassages(answer, prose, kinds.map((k) => k.kind));
      stories[id] = { passages, dropped, counts: Object.fromEntries(kinds.map((k) => [k.kind, passages.filter((p) => p.kind === k.kind).length])) };
    }
  }
  return stories;
}

async function voicesAll(db: Db, pages: { id: string; page: Page }[], own: Map<string, Book[]>, config: GraderConfig) {
  const stories: Record<string, unknown> = {};
  const ceilings: Record<string, unknown> = {};
  for (const { id, page } of pages) {
    const prose = proseOf(page);
    const plan = (await loadStory(db, id)).plan;
    if (!plan) {
      stories[id] = { failed: "the story has no plan to name its cast" };
      continue;
    }
    const cast = plan.cast.map((c) => ({ name: c.name, sheet: [c.part, c.sheet, c.speech ? `Speech: ${c.speech}` : ""].filter(Boolean).join(" ") }));
    const score = await speakerTest(db, prose, cast, `story-quality/voices/${id}`, config);
    stories[id] = score ?? { failed: "the call failed or its answer could not be used" };
    const book = own.get(id)?.[0];
    if (book && !ceilings[book.id]) {
      const chapter = await firstChapter(db, book.id);
      if (chapter) {
        const ceiling = await speakerTest(db, chapter.paragraphs.join("\n\n"), null, `story-quality/voices/book-${book.id}`, config);
        ceilings[book.id] = { book: book.title, chapter: chapter.label, ...(ceiling ?? { failed: "the call failed or its answer could not be used" }) };
      }
    }
  }
  return { stories, ceilings: Object.values(ceilings) };
}

async function writeNew(file: string, data: unknown) {
  await writeFile(file, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx", mode: 0o600 });
}

async function main() {
  // First: before an argument is read or a pool is opened (src/db/local-only.ts).
  lockToLocalDatabase();
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { kinds: { type: "string" }, "max-usd": { type: "string" }, help: { type: "boolean", short: "h" } },
  });
  if (values.help) return console.log(USAGE);
  const [folder, command = "stats"] = positionals;
  if (!folder || !(COMMANDS as readonly string[]).includes(command)) throw new Error(USAGE);
  if (path.resolve(folder).startsWith(process.cwd() + path.sep)) throw new Error(`${folder} is inside the repository: a run folder holds private story text, so keep it under ~/.opencode/plan/story-quality/`);
  if (command === "marks" && !values.kinds) throw new Error(`marks needs --kinds <file>\n${USAGE}`);
  // Before a file is read or a key is read: no cap, no call.
  const capUsd = command === "stats" ? 0 : requireCap(values["max-usd"]);
  const out = path.join(folder, command === "stats" ? "stats.json" : `${command}.json`);
  if (command !== "stats" && existsSync(out)) throw new Error(`${out} exists: a paid result is never overwritten; move it aside to run again`);
  const kinds = command === "marks" ? KINDS.parse(JSON.parse(await readFile(values.kinds!, "utf8"))) : [];
  const pages = await storiesIn(folder);
  if (!pages.length) throw new Error(`${folder} holds no story pages (<story id>.md)`);

  const db = createDb();
  try {
    const books = await loadBooks(db);
    const own = await booksOf(db, pages.map((p) => p.id), books);
    if (command === "stats") {
      const stories = Object.fromEntries(pages.map(({ id, page }) => [id, statsOf(page, own.get(id) ?? books, books)]));
      for (const [id, s] of Object.entries(stories)) {
        console.log(`${id}: ${s.words} words, ${s.chapters.length} chapters (${s.openingsOnClockOrDate.length} open on a clock or date), longest shared run ${s.longestSharedRun} words, ${s.outOfBook.rate}% of words the book never uses, nearest book ${s.nearest}`);
      }
      await writeFile(out, `${JSON.stringify({ format: 1, books: books.map((b) => ({ title: b.title, words: b.words.length })), stories }, null, 2)}\n`, { mode: 0o600 });
      console.log(`wrote ${out} (private: story text in quotes and word lists; do not commit)`);
      return;
    }
    const config = graderConfig();
    const budget = new BotBudget(capUsd);
    const result = await withKeyScope(graderScope(config), () =>
      withBudget(budget, async () =>
        command === "marks"
          ? { kinds: kinds.map((k) => k.kind), stories: await markAll(db, pages, kinds, config) }
          : voicesAll(db, pages, own, config),
      ),
    );
    await writeNew(out, { format: 1, model: `${config.provider}/${config.model}`, spentUsd: round(budget.spentUsd, 6), ...result });
    console.log(`wrote ${out}: $${budget.spentUsd.toFixed(3)} of $${capUsd.toFixed(2)} spent (private: do not commit)`);
  } finally {
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("quality-stats.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
