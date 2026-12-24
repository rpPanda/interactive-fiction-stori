// Replans the two shelf stories the owner named with the current planner and writer, and lays each stored story beside its new
// one as blinded pages: A and B, with which is old decided at random and kept in a key outside the pages. The stored stories
// are not in the local copy, so their chapters and settings come from the shelf export (--export). Each story's world is the
// local world with the id its planner calls name in the export. The protagonist and tone come from the stored choice prompt,
// the telling from the stored plan, and the output check from the stored review stage; the about line is not in the export.
// The first choice is taken at every branch. --resume slug=storyId writes a story that an earlier run planned and created,
// without planning it again. Runs only against the local copy eoo_ab, and every paid call counts against one budget counted
// from that copy's ledger. Judge the pairs next with prose-judge.
//   DATABASE_URL=postgres://eoo:eoo@localhost:54391/eoo_ab npx tsx scripts/shelf-ab.ts --export <json> --out <dir> [--cap <usd>] [--preflight] [--resume slug=storyId]
import { lockToLocalDatabase } from "@/src/db/local-only";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";
import { BuildBudget, withBudget, type BudgetSource } from "@/src/llm/budget";
import { TELLING_MODES, type StoryPlan } from "@/src/story/plan";
import { planStory } from "@/src/story/planner";
import { keepWriting, makeChoice, startStory } from "@/src/story/play";
import { recentPlans } from "@/src/story/recent";
import { Settings } from "@/src/story/state";
import { loadStory } from "@/src/story/store";
import { storyView } from "@/src/story/view";
import { loadWorldMaterial } from "@/src/story/world";

const CAP_USD = 0.4;
const PLAN_ATTEMPTS = 2;
const WRITE_DEADLINE_MS = 30 * 60_000;
const COPY = "/eoo_ab";
const STORIES = [
  { slug: "the-missing-relief-roll", id: "b6eda2f5-c293-4349-9f9d-189e1def1669" },
  { slug: "a-visit-prolonged", id: "281c9568-395c-40a4-b207-b88118a32222" },
];

interface Chapter {
  number: number;
  title: string;
  paragraphs: string[];
}

interface Exported extends Record<string, unknown> {
  title: string;
  story_id: string;
  plan: { canon: string; length: string; telling: { mode: string; person: string } };
  chapters: Chapter[];
  model_calls: { stage: string; unit: string; request: unknown }[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const promptOf = (request: unknown): string => (typeof request === "string" ? JSON.parse(request) : request as { prompt: string }).prompt;

/** The stored choice prompt opens "Protagonist: Hastings. Tone: tense." (a format the choice writer states on every call). */
function protagonistOf(stored: Exported) {
  for (const call of stored.model_calls) {
    if (call.stage !== "story-choices") continue;
    const m = /^Protagonist: (.+)\. Tone: (.+)\.$/.exec(promptOf(call.request).split("\n")[0]);
    if (m) return { name: m[1], tone: m[2] };
  }
  throw new Error(`${stored.title}: no stored choice prompt names the protagonist and tone`);
}

/** The world a stored story was planned in: the unit of its planner call reads pool/<world id>/<time>. */
function worldOf(stored: Exported) {
  const call = stored.model_calls.find((c) => c.stage === "story-plan");
  if (!call) throw new Error(`${stored.title}: no stored planner call names its world`);
  return call.unit.split("/")[1];
}

function settingsOf(stored: Exported) {
  const { name, tone } = protagonistOf(stored);
  const outputCheck = stored.model_calls.some((c) => c.stage === "story-review");
  return Settings.parse({
    protagonist: { name, about: "" },
    tone,
    person: stored.plan.telling.person,
    canon: stored.plan.canon,
    length: stored.plan.length,
    ...(outputCheck ? { outputCheck: true } : {}),
  });
}

const words = (chapters: Chapter[]) => chapters.reduce((n, c) => n + c.paragraphs.join(" ").split(/\s+/).filter(Boolean).length, 0);

const markdown = (chapters: Chapter[]) => chapters.map((c) => `## ${c.number}. ${c.title}\n\n${c.paragraphs.join("\n\n")}\n`).join("\n");

async function writeToEnd(db: Db, storyId: string, slug: string) {
  let halted: unknown = null;
  const writeOn = () => {
    const job = keepWriting(db, storyId, {});
    job.catch((error: unknown) => {
      halted ??= error;
    });
    return job;
  };
  const deadline = Date.now() + WRITE_DEADLINE_MS;
  let writing = writeOn();
  for (;;) {
    if (halted) throw halted;
    if (Date.now() > deadline) throw new Error(`${slug}: the new story was not finished in time`);
    const view = await storyView(db, storyId);
    if (!view) throw new Error(`${slug}: the new story is missing`);
    if (view.failed) throw new Error(`${slug}: a chapter could not be written`);
    if (view.ending) break;
    const current = view.chapters.at(-1)!;
    if (current.complete && current.choices.length) {
      await writing;
      await makeChoice(db, storyId, current.choices[0].id);
      writing = writeOn();
    } else {
      await sleep(2_000);
    }
  }
  await writing;
  return (await storyView(db, storyId))!;
}

async function replan(db: Db, stored: Exported, slug: string, out: string, spentUsd: () => Promise<number>, resumeId?: string) {
  const before = await spentUsd();
  const worldId = worldOf(stored);
  const settings = settingsOf(stored);
  const mode = TELLING_MODES.find((m) => m === stored.plan.telling.mode);
  if (!mode) throw new Error(`${slug}: the stored telling mode ${stored.plan.telling.mode} is not one of ${TELLING_MODES.join(", ")}`);
  const world = await loadWorldMaterial(db, worldId);

  const refusedPlans: string[][] = [];
  let newId = resumeId;
  let title = "";
  if (!newId) {
    let planned: StoryPlan | null = null;
    for (let attempt = 1; attempt <= PLAN_ATTEMPTS && !planned; attempt++) {
      const result = await planStory(db, { world, settings, recent: await recentPlans(db, worldId), mode }, `shelf-ab/${slug}/plan-${attempt}`);
      if (result.ok) planned = result.plan;
      else refusedPlans.push(result.problems);
    }
    const planUsd = (await spentUsd()) - before;
    if (!planned) return { slug, storedStory: stored.story_id, worldId, planned: false, refusedPlans, planUsd };
    newId = await startStory(db, worldId, planned, settings);
    title = planned.title;
  } else {
    title = (await loadStory(db, newId)).plan?.title ?? slug;
  }
  const storyId = newId;
  const planUsd = (await spentUsd()) - before;

  const finished = await writeToEnd(db, storyId, slug);
  const newChapters: Chapter[] = finished.chapters.map((c) => ({ number: c.number, title: c.title, paragraphs: c.paragraphs.map((p) => p.text) }));
  const chapterRows = await db.selectFrom("story_chapter").select(["number", "retries", "error"]).where("story_id", "=", storyId).orderBy("number").execute();

  const dir = path.join(out, slug);
  mkdirSync(dir, { recursive: true });
  const oldMd = markdown(stored.chapters);
  const newMd = markdown(newChapters);
  writeFileSync(path.join(dir, "old.md"), oldMd);
  writeFileSync(path.join(dir, "new.md"), newMd);
  const oldIsA = Math.random() < 0.5;
  const pages = path.join(out, "pages", slug);
  mkdirSync(pages, { recursive: true });
  writeFileSync(path.join(pages, "A.md"), oldIsA ? oldMd : newMd);
  writeFileSync(path.join(pages, "B.md"), oldIsA ? newMd : oldMd);
  writeFileSync(
    path.join(out, `key-${slug}.json`),
    JSON.stringify({ A: oldIsA ? "stored" : "new", B: oldIsA ? "new" : "stored", storedStory: stored.story_id, newStory: storyId, newTitle: title }, null, 2),
  );

  return {
    slug,
    storedStory: stored.story_id,
    newStory: storyId,
    worldId,
    newTitle: title,
    resumed: Boolean(resumeId),
    planAttempts: resumeId ? 0 : refusedPlans.length + 1,
    refusedPlans,
    chapters: { stored: stored.chapters.length, new: newChapters.length },
    words: { stored: words(stored.chapters), new: words(newChapters) },
    ending: finished.ending?.tone ?? null,
    chapterRetries: chapterRows.map((r) => ({ number: r.number, retries: r.retries, error: r.error })),
    planUsd,
    storyUsd: (await spentUsd()) - before,
  };
}

async function main() {
  lockToLocalDatabase();
  const { values } = parseArgs({
    options: {
      export: { type: "string" },
      out: { type: "string" },
      cap: { type: "string" },
      preflight: { type: "boolean", default: false },
      resume: { type: "string", multiple: true },
    },
  });
  if (!values.export || !values.out) throw new Error("--export <shelf json> and --out <dir> are required");
  if (!(process.env.DATABASE_URL ?? "").endsWith(COPY)) throw new Error(`DATABASE_URL must name the local copy ${COPY}: the shelf is never written`);
  const out = values.out;
  const capUsd = values.cap ? Number(values.cap) : CAP_USD;
  const resumes = new Map<string, string>();
  for (const item of values.resume ?? []) {
    const [slug, id] = item.split("=");
    if (!slug || !id) throw new Error(`--resume takes slug=storyId, not ${item}`);
    resumes.set(slug, id);
  }
  const shelf = JSON.parse(readFileSync(values.export, "utf8")) as { stories: Exported[] };
  const stories = STORIES.map(({ slug, id }) => {
    const stored = shelf.stories.find((s) => s.story_id === id);
    if (!stored) throw new Error(`${slug}: ${id} is not in ${values.export}`);
    return { slug, stored };
  });

  const db = createDb();
  try {
    if (values.preflight) {
      for (const { slug, stored } of stories) {
        const world = await loadWorldMaterial(db, worldOf(stored));
        console.log(JSON.stringify({ slug, world: world.name, settings: settingsOf(stored), mode: stored.plan.telling.mode, storedChapters: stored.chapters.length, storedWords: words(stored.chapters) }, null, 2));
      }
      return;
    }

    mkdirSync(out, { recursive: true });
    const ledger = async () => Number((await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).executeTakeFirstOrThrow()).usd);
    const baseline = await ledger();
    const spentUsd = async () => (await ledger()) - baseline;
    const source: BudgetSource = {
      check: async () => {
        const spent = await spentUsd();
        return { spentUsd: spent, capUsd, stopped: spent >= capUsd - 0.02 };
      },
    };
    const selected = resumes.size ? stories.filter(({ slug }) => resumes.has(slug)) : stories;
    const reportPath = path.join(out, "report.json");
    const earlier = existsSync(reportPath) ? (JSON.parse(readFileSync(reportPath, "utf8")).stories as { slug: string }[]) : [];
    const kept = earlier.filter((record) => !selected.some(({ slug }) => slug === record.slug));
    const results: unknown[] = [];
    await withBudget(new BuildBudget(source), async () => {
      for (const { slug, stored } of selected) {
        try {
          results.push(await replan(db, stored, slug, out, spentUsd, resumes.get(slug)));
        } catch (error) {
          results.push({ slug, storedStory: stored.story_id, error: error instanceof Error ? error.message : String(error) });
        }
        writeFileSync(reportPath, JSON.stringify({ capUsd, spentUsd: await spentUsd(), stories: [...kept, ...results] }, null, 2));
      }
    });
    console.log(JSON.stringify({ capUsd, spentUsd: await spentUsd(), stories: results }, null, 2));
  } finally {
    await db.destroy();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
