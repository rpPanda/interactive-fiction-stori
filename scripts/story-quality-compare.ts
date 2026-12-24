// Puts two stored stories side by side for a person to score blind (eval/story-quality/rubric.md). Reads the local database
// only, writes nothing to it and calls no model.
import { lockToLocalDatabase } from "@/src/db/local-only";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { assignLabels, LABELS, proseWords, renderPage, type ShownStory } from "@/eval/story-quality/format";
import { createDb, type Db } from "@/src/db";
import { displayCopy } from "@/src/story/display-copy";
import { loadStory } from "@/src/story/store";
import { storyView } from "@/src/story/view";

const DEFAULT_SEED = "story-quality";
const USAGE = `Usage: npx tsx scripts/story-quality-compare.ts --story <id> --story <id> --out <new dir> [--seed <text>] [--chapter-1]
Writes <dir>/pages/A.md and B.md to read, and <dir>/key.json saying which is which: do not open the key before scoring.
--chapter-1 shows the first chapter and its choices only. The output holds story text: keep it local and private, never commit it.`;

async function shownStory(db: Db, storyId: string, chapterOne: boolean): Promise<ShownStory> {
  // Passive: the reader's own view, without the reconciling, marking and picture drawing a real reading starts.
  const view = await storyView(db, storyId, { passive: true });
  if (!view) throw new Error(`no story ${storyId}`);
  const { offered } = await loadStory(db, storyId);
  const chapters = chapterOne ? view.chapters.slice(0, 1) : view.chapters;
  if (!chapters.length || chapters.some((c) => !c.complete)) throw new Error(`${storyId}: a chapter to be shown is not written yet`);
  if (chapterOne && !offered[1]?.length) throw new Error(`${storyId}: chapter 1 has no choices offered yet`);
  if (!chapterOne && !view.ending) throw new Error(`${storyId}: only a finished story can be compared in full (--chapter-1 compares openings)`);
  return {
    chapters: chapters.map((c) => ({
      paragraphs: c.paragraphs,
      // Which choice was taken is left out of an opening: one story may have been read further than the other.
      choices: (offered[c.number] ?? []).map((o) => ({ label: displayCopy(o.label), taken: !chapterOne && o.action === c.chosen?.id })),
    })),
    ending: chapterOne ? null : view.ending!.epilogue,
  };
}

async function callsOf(db: Db, storyId: string) {
  const calls = await db.selectFrom("model_call").select(["provider", "model", "cost_usd", "latency_ms"]).where("unit", "like", `story/${storyId}/%`).execute();
  const priced = calls.length > 0 && calls.every((c) => c.cost_usd !== null);
  return {
    models: [...new Set(calls.map((c) => `${c.provider}/${c.model}`))].sort(),
    costUsd: priced ? Number(calls.reduce((n, c) => n + Number(c.cost_usd), 0).toFixed(6)) : "unknown",
    modelCallLatencyMs: calls.length ? calls.reduce((n, c) => n + c.latency_ms, 0) : "unknown",
  };
}

export async function compareStories(db: Db, ids: [string, string], { seed = DEFAULT_SEED, chapterOne = false }: { seed?: string; chapterOne?: boolean } = {}) {
  return db.transaction().setIsolationLevel("repeatable read").execute(async (trx) => {
    await sql`set transaction read only`.execute(trx);
    const pages: string[] = [];
    const stories: Record<string, unknown> = {};
    for (const [i, storyId] of assignLabels(ids, seed).entries()) {
      const story = await shownStory(trx, storyId, chapterOne);
      pages.push(renderPage(LABELS[i], story));
      stories[LABELS[i]] = { storyId, proseWordsShown: proseWords(story), ...(await callsOf(trx, storyId)) };
    }
    const key = {
      seed,
      mode: chapterOne ? "chapter-1" : "full",
      callScope: "every model_call row whose unit starts story/<id>/, for the whole story whatever is shown; latency is summed over calls, not wall time",
      stories,
    };
    return { pages, key };
  });
}

/** Writes a comparison to a directory that must not exist yet, so an earlier key and its pages are never overwritten. */
export async function writeComparison(out: string, { pages, key }: Awaited<ReturnType<typeof compareStories>>) {
  await mkdir(path.dirname(path.resolve(out)), { recursive: true });
  await mkdir(out, { mode: 0o700 });
  await mkdir(path.join(out, "pages"), { mode: 0o700 });
  for (const [i, page] of pages.entries()) await writeFile(path.join(out, "pages", `${LABELS[i]}.md`), page, { mode: 0o600, flag: "wx" });
  await writeFile(path.join(out, "key.json"), `${JSON.stringify(key, null, 2)}\n`, { mode: 0o600, flag: "wx" });
}

async function main() {
  // First: before an argument is read or a pool is opened (src/db/local-only.ts).
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      story: { type: "string", multiple: true },
      out: { type: "string" },
      seed: { type: "string" },
      "chapter-1": { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) return console.log(USAGE);
  const ids = values.story ?? [];
  if (ids.length !== 2 || ids[0] === ids[1] || !values.out) throw new Error(USAGE);
  const db = createDb();
  try {
    await writeComparison(values.out, await compareStories(db, [ids[0], ids[1]], { seed: values.seed, chapterOne: values["chapter-1"] }));
    console.log(`wrote ${values.out}/pages and ${values.out}/key.json (private: do not commit)`);
  } finally {
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("story-quality-compare.ts")) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
