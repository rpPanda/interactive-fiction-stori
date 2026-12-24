// The supporting numbers of a story-quality run (plan task A1c), for one run folder: its run.json and one <storyId>.md page per
// story. With no command it makes no model call: the prose numbers of each chapter, the longest run a chapter shares with a book
// in the database (copying), the words its world's book never uses, Burrows' Delta to each book, and each world's ceiling
// chapter. `marks` and `voices` make PAID calls, so they refuse to start without --max-usd, and every call is reserved against
// that cap before it is sent. Story text is private: the run folder and what is written into it are never in the repository.
//
//   npx tsx scripts/quality-stats.ts ~/.opencode/plan/story-quality/runs/<run>
//   npx tsx scripts/quality-stats.ts ~/.opencode/plan/story-quality/runs/<run> marks --kinds <kinds.json> --max-usd 1
//   npx tsx scripts/quality-stats.ts ~/.opencode/plan/story-quality/runs/<run> voices --max-usd 1
//
// The kinds file is JSON: [{ "kind": "a name", "examples": ["a quote the owner marked", ...] }], at most eight kinds.
import { lstat, readFile, realpath, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { loadUnits } from "@/src/builder/extract/common";
import { BotBudget } from "@/src/botrun/spend";
import { requireCap } from "@/eval/runner/run";
import { assignPrompt, burrowsDelta, castSheet, ceilingChapter, inRepository, linesPrompt, marksPrompt, outOfBook, readRun, scoreSpeakers, sharedRun, spokenIn, storyCast, verifyPassages, wordsOf, type CastSheet, type Kind, type Page, type RunStory } from "@/eval/story-quality/stats";
import { createDb, type Db } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { withBudget } from "@/src/llm/budget";
import { callStructured, type PromptModule } from "@/src/llm/call";
import { withKeyScope } from "@/src/llm/scope";
import { graderChoice, graderConfig, graderScope, type GraderConfig } from "@/src/quality/cascade";
import { loadCastingMaterial } from "@/src/story/casting";
import { loadStory } from "@/src/story/store";
import { proseStats } from "@/src/story/telling/prose-stats";

const STAGE = "quality-stats";
const COMMANDS = ["stats", "marks", "voices"] as const;
const KINDS = z.array(z.object({ kind: z.string().min(1), examples: z.array(z.string().min(1)).min(1) })).min(1).max(8);
const FAILED_CALL = "the call failed or its answer could not be used";
const USAGE = `Usage: npx tsx scripts/quality-stats.ts <run folder> [stats | marks --kinds <file> | voices] [--max-usd <n>]
stats (the default) makes no call. marks and voices make paid calls and need --max-usd. Writes stats.json, marks.json or voices.json
in the run folder; a paid result is never overwritten.`;

interface Book {
  id: string;
  title: string;
  words: string[];
}

/** A world's ceiling chapter with the cast the speaker test gives it, or why there is none. */
type Ceiling = { address: string; label: string; key: string; speech: number; named: number; paragraphs: string[]; cast: CastSheet[] } | { none: string };

const round = (x: number, places = 3) => Math.round(x * 10 ** places) / 10 ** places;
const proseOf = (page: Page) => [...page.chapters.flatMap((c) => c.paragraphs), ...page.ending].join("\n\n");

/** The file a command writes into the run folder: never a link, and a paid result is never written over an earlier one. */
async function outputOf(dir: string, command: string): Promise<string> {
  const file = path.join(dir, command === "stats" ? "stats.json" : `${command}.json`);
  const found = await lstat(file).catch(() => null);
  if (found?.isSymbolicLink()) throw new Error(`${file} is a link: results are written to a plain file in the run folder`);
  if (command !== "stats" && found) throw new Error(`${file} exists: a paid result is never overwritten; move it aside to run again`);
  return file;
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

/** The books a world was built from, read from its sources, or every local book when the world names none. */
async function ownBooksOf(db: Db, books: Book[]): Promise<(world: string) => Book[]> {
  const sources = await db.selectFrom("world_source").select(["world_id", "work_id"]).execute();
  return (world) => {
    const own = books.filter((b) => sources.some((s) => s.world_id === world && s.work_id === b.id));
    return own.length ? own : books;
  };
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

/** The speaker test on one text: the first call lists its spoken lines, the second assigns them to the cast without their speakers. */
async function speakerTest(db: Db, prose: string, cast: CastSheet[], unit: string, config: GraderConfig) {
  const listed = await askJson(db, linesPrompt, { prose }, `${unit}/lines`, config);
  if (!listed) return null;
  const lines = spokenIn(listed, prose);
  if (!lines.length) return null;
  const assigned = await askJson(db, assignPrompt, { lines: lines.map((l) => l.line), cast }, `${unit}/assign`, config);
  return assigned ? scoreSpeakers(lines, assigned.assignments) : null;
}

/** A world's ceiling chapter, chosen by code from the units its book was built into (see ceilingChapter), with the cast sheets of the people it names. */
async function ceilingOf(db: Db, worldId: string): Promise<Ceiling> {
  const people = (await loadCastingMaterial(db, worldId)).candidates;
  if (!people.length) return { none: "the world has no stored cast material" };
  const units = (await loadUnits(db, worldId)).map((u) => ({ key: u.key, at: u.at, label: u.label, paragraphs: u.paragraphs.map((p) => p.text) }));
  if (!units.length) return { none: "the world's book has no parts with paragraphs" };
  const found = ceilingChapter(units, [...people].sort((a, b) => b.mentions - a.mentions || a.name.localeCompare(b.name)));
  if ("reason" in found) return { none: found.reason };
  const cast = found.cast.map((p) => castSheet({ name: p.name, sheet: [p.summary, p.traits].filter(Boolean).join(" "), speech: p.speech }));
  if (!cast.some((c) => c.sheet)) return { none: "the people named in it have no stored sheets" };
  return { address: found.unit.at, label: found.unit.label, key: found.unit.key, speech: found.speech, named: found.named, paragraphs: found.unit.paragraphs, cast };
}

const summaryOf = (c: Ceiling) => ("none" in c ? { none: c.none } : { address: c.address, label: c.label, key: c.key, speech: c.speech, named: c.named, cast: c.cast.map((s) => s.name) });

async function markAll(db: Db, run: RunStory[], kinds: Kind[], config: GraderConfig) {
  const stories: Record<string, unknown> = {};
  for (const s of run) {
    if (!s.page) {
      stories[s.storyId] = { failed: s.readError };
      continue;
    }
    const prose = proseOf(s.page);
    const answer = await askJson(db, marksPrompt, { kinds, prose }, `story-quality/marks/${s.storyId}`, config);
    if (!answer) stories[s.storyId] = { failed: FAILED_CALL };
    else {
      const { passages, dropped } = verifyPassages(answer, prose, kinds.map((k) => k.kind));
      stories[s.storyId] = { passages, dropped, counts: Object.fromEntries(kinds.map((k) => [k.kind, passages.filter((p) => p.kind === k.kind).length])) };
    }
  }
  return stories;
}

/** A story's voices are read from the cast in its own plan, found by the story row's id; a record with no story row fails on its own. */
async function voicesAll(db: Db, run: RunStory[], config: GraderConfig) {
  const stories: Record<string, unknown> = {};
  for (const s of run) {
    if (!s.page) {
      stories[s.storyId] = { failed: s.readError };
      continue;
    }
    const cast = await storyCast(s.dbStoryId, (id) => loadStory(db, id).then((state) => state.plan));
    if ("failed" in cast) stories[s.storyId] = cast;
    else stories[s.storyId] = (await speakerTest(db, proseOf(s.page), cast.cast, `story-quality/voices/${s.storyId}`, config)) ?? { failed: FAILED_CALL };
  }
  return stories;
}

async function voicesCeilings(db: Db, ceilings: Map<string, Ceiling>, config: GraderConfig) {
  const out: Record<string, unknown> = {};
  for (const [world, c] of ceilings) {
    if ("none" in c) {
      out[world] = { none: c.none };
      continue;
    }
    const score = await speakerTest(db, c.paragraphs.join("\n\n"), c.cast, `story-quality/voices/ceiling/${world}`, config);
    out[world] = { address: c.address, label: c.label, key: c.key, ...(score ?? { failed: FAILED_CALL }) };
  }
  return out;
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
  // The run folder is checked by its real path, so neither the repository's root, nor anything under it, nor a link to either, passes.
  const dir = await realpath(folder);
  if (await inRepository(dir, path.resolve(path.dirname(process.argv[1]), ".."))) throw new Error(`${folder} is inside the repository: a run folder holds private story text, so keep it under ~/.opencode/plan/story-quality/`);
  if (command === "marks" && !values.kinds) throw new Error(`marks needs --kinds <file>\n${USAGE}`);
  // Before a file is read or a key is read: no cap, no call.
  const capUsd = command === "stats" ? 0 : requireCap(values["max-usd"]);
  const out = await outputOf(dir, command);
  const kinds = command === "marks" ? KINDS.parse(JSON.parse(await readFile(values.kinds!, "utf8"))) : [];
  const run = await readRun(dir);
  if (!run.length) throw new Error(`${folder}/run.json lists no stories`);

  const db = createDb();
  try {
    const books = await loadBooks(db);
    const ownOf = await ownBooksOf(db, books);
    const ceilings = new Map<string, Ceiling>();
    if (command !== "marks") for (const world of [...new Set(run.filter((s) => s.page).map((s) => s.world))]) ceilings.set(world, await ceilingOf(db, world));

    if (command === "stats") {
      const numbers = run.map((s) => ({ s, n: s.page ? statsOf(s.page, ownOf(s.world), books) : null }));
      for (const { s, n } of numbers) {
        console.log(n ? `${s.storyId}: ${n.words} words, ${n.chapters.length} chapters (${n.openingsOnClockOrDate.length} open on a clock or date), longest shared run ${n.longestSharedRun} words, ${n.outOfBook.rate}% of words the book never uses, nearest book ${n.nearest}` : `${s.storyId}: not read: ${s.readError}`);
      }
      for (const [world, c] of ceilings) {
        console.log(`world ${world}: ${"none" in c ? `no ceiling: ${c.none}` : `ceiling ${c.address} (${c.label}, ${c.key}): ${c.speech} paragraphs of speech, ${c.named} of the world's people named, cast ${c.cast.map((s) => s.name).join(", ")}`}`);
      }
      const stories = Object.fromEntries(numbers.map(({ s, n }) => [s.storyId, n ? { dbStoryId: s.dbStoryId, world: s.world, ...n } : { failed: s.readError }]));
      const worlds = Object.fromEntries([...ceilings].map(([world, c]) => [world, summaryOf(c)]));
      await writeFile(out, `${JSON.stringify({ format: 1, books: books.map((b) => ({ title: b.title, words: b.words.length })), worlds, stories }, null, 2)}\n`, { mode: 0o600 });
      console.log(`wrote ${out} (private: story text in quotes and word lists; do not commit)`);
      return;
    }

    const config = graderConfig();
    const budget = new BotBudget(capUsd);
    const result = await withKeyScope(graderScope(config), () =>
      withBudget(budget, async () =>
        command === "marks"
          ? { kinds: kinds.map((k) => k.kind), stories: await markAll(db, run, kinds, config) }
          : { stories: await voicesAll(db, run, config), ceilings: await voicesCeilings(db, ceilings, config) },
      ),
    );
    await writeFile(out, `${JSON.stringify({ format: 1, model: `${config.provider}/${config.model}`, spentUsd: round(budget.spentUsd, 6), ...result }, null, 2)}\n`, { mode: 0o600, flag: "wx" });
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
