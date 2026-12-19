// The S2 stress run: write a long scripted story chapter by chapter with memory, checking each chapter against the
// ledger and recording it. Done when a 100-chapter run has no contradiction the checker can find (plan, S2), and the
// checker is shown to find contradictions that are planted on purpose.
import { z } from "zod";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { BuildBudget, BuildHalt } from "@/src/llm/budget";
import { namedChoice } from "@/src/llm/providers";
import type { Brief } from "@/src/story/brief";
import { evidenceLine, inChapterOrder, recall } from "@/src/story/memory/recall";
import { checkChapter, findContradictions, remember } from "@/src/story/memory/record";
import { repairChapter } from "@/src/story/memory/repair";
import { getPack } from "@/src/packs";
import { OLDEST_OPEN_SCHEMA_VERSION, replayStory, type Finding, type StoryState } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory, loadStoryOperations } from "@/src/story/store";
import { voicePassageAddresses, voiceProfile } from "@/src/story/telling/context";
import { writerPrompt, type ChapterContext } from "@/src/story/telling/prompt";
import { streamProse } from "@/src/story/telling/stream";
import { wholeParagraphs } from "@/src/story/telling/write";
import { loadWorldMaterial, passageTexts } from "@/src/story/world";
import { PLAN } from "@/fixtures/stories/settlement";
import type { Script } from "./script";

/** The stress run's writer: cheap and fast, since it tests memory, not prose (decision, 9 December 2026). */
const writer = () => namedChoice("openai", "gpt-6-luna", "low");
const WORDS = 700;

export interface ChapterResult {
  number: number;
  words: number;
  facts: number;
  /** Contradictions found and repaired before the chapter was recorded. */
  repaired: number;
  /** Contradictions in the chapter as recorded: what the checker still finds. */
  findings: Finding[];
  /** The chapter was checked and recorded. */
  remembered: boolean;
  costUsd: number;
  error: string | null;
}

/** Repairs per chapter before it is recorded as it stands. */
export const REPAIRS = 3;
/** No call in a run may hang it: a dropped connection (a machine that slept) fails the call instead. */
const CALL_MS = 180_000;
/** The share of the cap at which no further paid call starts: the stop line. */
export const STOP_LINE = 0.8;

/** When a run began, on the database's clock: the calls it counts are those recorded from then on. */
export async function runStart(db: Db): Promise<Date> {
  const { rows } = await sql<{ now: Date }>`select now() as now`.execute(db);
  return rows[0].now;
}

/**
 * What the model calls recorded since `since` have cost, in the database the run uses, from every key owner (a second process on
 * the same database counts too: conservative). A call with no recorded cost is counted apart, not as zero.
 */
export async function ledgerSince(db: Db, since: Date): Promise<{ usd: number; unpriced: number }> {
  const row = await db
    .selectFrom("model_call")
    .select([sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"), sql<string>`count(*) filter (where cost_usd is null)`.as("unpriced")])
    .where("created_at", ">=", since)
    .executeTakeFirstOrThrow();
  return { usd: Number(row.usd), unpriced: Number(row.unpriced) };
}

/**
 * The budget every paid call of the stress run is admitted against, under withBudget: spend is what the calls recorded since the
 * run began have cost, read at each admission. A call starts only if that spend plus its worst case stays within the cap, and none
 * starts once spend has reached the stop line. A call with no recorded cost holds spend at the cap: its cost is unknown, so the run stops.
 */
export function stressBudget(db: Db, capUsd: number, since: Date): BuildBudget {
  return new BuildBudget({
    check: async () => {
      const { usd, unpriced } = await ledgerSince(db, since);
      if (unpriced) return { spentUsd: capUsd, capUsd, stopped: true };
      return { spentUsd: usd, capUsd, stopped: usd >= STOP_LINE * capUsd };
    },
  });
}

export async function runStress(
  db: Db,
  worldId: string,
  script: Script,
  { chapters, onChapter, resume, budget }: { chapters: number; onChapter?: (r: ChapterResult, storyId: string) => void; resume?: string; budget?: BuildBudget },
): Promise<{ storyId: string; results: ChapterResult[] }> {
  const settings = { protagonist: script.protagonist, tone: "wry", person: "third" as const };
  if (resume) await assertResumable(db, resume, worldId, chapters);
  // The story needs a plan to start; the stress run never plays it, it only writes the script's chapters. A run that stopped goes on from its story.
  const storyId = resume ?? (await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings }, "stress"));
  const world = await loadWorldMaterial(db, worldId);
  const passages = await passageTexts(db, voicePassageAddresses(world));
  const texts: string[] = [];
  const results: ChapterResult[] = [];

  for (let n = 1; n <= Math.min(chapters, script.beats.length); n++) {
    // A refused call inside a check is swallowed there (the check returns null), so the halt is read here, before the next chapter.
    if (budget?.halt) break;
    try {
      const stored = await db
        .selectFrom("story_chapter")
        .select("paragraphs")
        .where("story_id", "=", storyId)
        .where("number", "=", n)
        .where("branch", "=", "stress")
        .executeTakeFirst();
      // A chapter a stopped run wrote is kept as it stands and never written again; only its memory is finished, if it was not.
      // The ledger keeps no repair count, so a kept chapter counts none.
      if (stored) {
        const text = (stored.paragraphs as string[]).join("\n\n");
        const { findings, done } = await remember(db, storyId, n, text);
        const after = await loadStory(db, storyId);
        texts.push(text);
        results.push({ number: n, words: text.split(/\s+/).length, facts: Object.values(after.facts).filter((f) => f.chapter === n).length, repaired: 0, findings, remembered: done, costUsd: await chapterCost(db, storyId, n), error: null });
        onChapter?.(results.at(-1)!, storyId);
        continue;
      }
      const beat = script.beats[n - 1];
      const brief: Brief = {
        chapter: { number: n, of: script.beats.length },
        setting: { place: beat.place, time: beat.time },
        present: [script.protagonist.name, ...beat.present],
        must: [...beat.events, ...(beat.callback && beat.callback !== "none" ? [`Bring this back from earlier: ${beat.callback}`] : [])],
        should: [],
        may: [],
        mustNot: ["Do not contradict anything the established facts or the story so far say."],
        hook: beat.hook,
        targetWords: WORDS,
      };
      // A chapter the stopped run already opened is not opened again.
      if (n > (await loadStory(db, storyId)).chapter) await appendStoryOperations(db, storyId, [{ kind: "chapter.open", number: n }], "stress");
      const state = await loadStory(db, storyId);
      const unit = `story/${storyId}/stress/${n}`;
      const memory = (await recall(db, storyId, state, [beat.place, ...beat.present, ...brief.must].join("\n"), { unit }).then(inChapterOrder)).map(evidenceLine);
      const ctx: ChapterContext = {
        voice: { profile: voiceProfile(world), genreNotes: getPack("genre", "mystery", 1)!.writerNotes, tone: settings.tone, narration: { person: "third", tense: "past", focus: script.protagonist.name } },
        characters: brief.present.map((name) => ({
          name,
          sheet: name === script.protagonist.name ? `${name} (the protagonist), ${script.protagonist.about}.` : (script.cast.find((c) => c.name === name)?.sheet ?? name),
        })),
        places: [],
        voicePassages: passages,
        storySoFar: texts.length ? texts.slice(-2).map((t, i) => `Chapter ${n - Math.min(2, texts.length) + i}\n\n${t}`).join("\n\n") : "This is the first chapter.",
        memory,
        brief,
      };
      const written = await streamProse(db, writer(), writerPrompt(ctx), { stage: "stress-chapter", unit, maxOutputTokens: 6_000, maxInputTokens: 60_000, signal: AbortSignal.timeout(CALL_MS) });
      if (written.error) {
        results.push({ number: n, words: 0, facts: 0, repaired: 0, findings: [], remembered: false, costUsd: written.costUsd, error: written.error });
        onChapter?.(results.at(-1)!, storyId);
        break;
      }
      let paragraphs = wholeParagraphs(written.text, true);
      // Checked against the ledger and repaired before it is recorded, as a chapter is before a reader sees it.
      // The last check always runs on the final text, and is the one recorded: what the checker still finds.
      let repaired = 0;
      let found: Finding[] | null = null;
      for (let i = 0; ; i++) {
        // A check that fails is tried once more before it counts, without using up a repair.
        found =
          (await findContradictions(db, storyId, state, paragraphs.join("\n\n"), `${unit}/repair${i}`, AbortSignal.timeout(CALL_MS))) ??
          (await findContradictions(db, storyId, state, paragraphs.join("\n\n"), `${unit}/repair${i}-retry`, AbortSignal.timeout(CALL_MS)));
        if (!found?.length || i === REPAIRS) break;
        const fixed = await repairChapter(db, state, paragraphs, found, `${unit}/repair${i}`, AbortSignal.timeout(CALL_MS));
        if (!fixed) break;
        paragraphs = fixed;
        repaired += found.length;
      }
      const text = paragraphs.join("\n\n");
      texts.push(text);
      await db
        .insertInto("story_chapter")
        .values({ story_id: storyId, number: n, branch: "stress", brief: JSON.stringify(brief), title: `Chapter ${n}`, paragraphs: JSON.stringify(text.split("\n\n")), complete: true })
        .execute();
      // A check that failed twice leaves the chapter unremembered, which fails the gate, rather than checked afresh
      // outside the repair loop.
      const { findings, facts, done } = found ? await remember(db, storyId, n, text, { checked: found }) : { findings: [], facts: [], done: false };
      results.push({ number: n, words: text.split(/\s+/).length, facts: facts.length, repaired, findings, remembered: done, costUsd: await chapterCost(db, storyId, n), error: null });
      onChapter?.(results.at(-1)!, storyId);
    } catch (e) {
      // A halt (the cap or the stop line) ends the run where it stands: what was stored is kept, and the caller reads the halt from its budget.
      if (!(e instanceof BuildHalt)) throw e;
      break;
    }
  }
  return { storyId, results };
}

/** A resume only goes on with a story this runner made in this world, before any paid call: never a reader's story, never fewer chapters than are stored. */
async function assertResumable(db: Db, storyId: string, worldId: string, chapters: number): Promise<void> {
  const story = await db.selectFrom("story").select(["world_id", "reader_id", "key_owner"]).where("id", "=", storyId).executeTakeFirst();
  if (!story) throw new Error(`--resume: there is no story ${storyId}`);
  if (story.world_id !== worldId) throw new Error(`--resume: story ${storyId} belongs to another world than the one chosen`);
  const first = await db.selectFrom("story_operation").select("actor").where("story_id", "=", storyId).orderBy("seq").limit(1).executeTakeFirst();
  const chaptersBy = (branch: "=" | "<>") => db.selectFrom("story_chapter").select((eb) => eb.fn.countAll<string>().as("n")).where("story_id", "=", storyId).where("branch", branch, "stress").executeTakeFirstOrThrow().then((r) => Number(r.n));
  if (first?.actor !== "stress" || story.reader_id || story.key_owner || (await chaptersBy("<>")) > 0) throw new Error(`--resume: story ${storyId} was not made by the stress run`);
  const stored = await chaptersBy("=");
  if (chapters < stored) throw new Error(`--resume: --chapters ${chapters} is fewer than the ${stored} chapters already stored`);
}

/** What the model calls made for one chapter of a stress story have cost: all of them, whichever run made them. */
async function chapterCost(db: Db, storyId: string, n: number): Promise<number> {
  const cost = await db
    .selectFrom("model_call")
    .select((eb) => eb.fn.sum<string>("cost_usd").as("usd"))
    .where((eb) => eb.or([eb("unit", "like", `story/${storyId}/%/${n}`), eb("unit", "like", `story/${storyId}/%/${n}/%`)]))
    .executeTakeFirst();
  return Number(cost?.usd ?? 0);
}

/**
 * A stress story's ledger. Stories begun under the old rules are closed to the engine, but their ledger is what a
 * saved run's plants and chapters are scored against, so it is replayed with the stress plan the run was given.
 */
export async function loadStressStory(db: Db, storyId: string): Promise<StoryState> {
  const [first, ...rest] = await loadStoryOperations(db, storyId);
  if (first.schemaVersion >= OLDEST_OPEN_SCHEMA_VERSION || first.body.kind !== "story.start") return loadStory(db, storyId);
  return replayStory([{ ...first, body: { ...first.body, plan: PLAN } }, ...rest]);
}

/** The story as it stood when a chapter was checked: only facts recorded before it, as they then were. */
export function ledgerBefore(state: StoryState, chapter: number): StoryState {
  const facts = Object.fromEntries(
    Object.entries(state.facts)
      .filter(([, f]) => f.chapter < chapter)
      .map(([id, f]) => [id, { ...f, retiredIn: f.retiredIn !== null && f.retiredIn < chapter ? f.retiredIn : null }]),
  );
  return { ...state, chapter, facts };
}

export const PlantSet = z.object({
  about: z.string(),
  story: z.string(),
  plants: z.array(
    z.object({
      factId: z.string(),
      kind: z.enum(["detail", "event", "status"]),
      host: z.number().int().positive(),
      sentence: z.string().min(1),
      source: z.string(),
      replaces: z.string().optional(),
      /** For the narrow check's plants: the kind of slip, scored apart from the others. */
      slip: z.enum(["off the page", "wrong speaker"]).optional(),
    }),
  ),
});
export type PlantSet = z.infer<typeof PlantSet>;

/** What makes a plant set unfit to score: repeated targets, a target not current before its host, a kind that is not its fact's. */
export function plantSetProblems(set: PlantSet, state: StoryState): string[] {
  const problems: string[] = [];
  const ids = set.plants.map((p) => p.factId);
  if (new Set(ids).size !== ids.length) problems.push("a fact is targeted twice");
  for (const p of set.plants) {
    const fact = ledgerBefore(state, p.host).facts[p.factId];
    if (!fact) problems.push(`${p.factId} is not in the ledger before chapter ${p.host}`);
    else if (fact.retiredIn !== null) problems.push(`${p.factId} is retired before chapter ${p.host}`);
    else if (fact.kind !== p.kind) problems.push(`${p.factId} is a ${fact.kind}, not a ${p.kind}`);
  }
  return problems;
}

export interface PlantResult {
  factId: string;
  kind: string;
  caught: boolean;
  slip?: string;
  /** Which checks caught it: each general check in turn, then the narrow one. */
  by: { general: boolean[]; narrow: boolean };
  /** The checks could not run, twice (a dropped connection, a truncated answer): counted as missed, and reported. */
  failed: boolean;
  sentence: string;
}

/**
 * Checks a fixed set of planted contradictions, committed before the run it scores: each sentence is inserted into
 * the middle of its host chapter and checked against the ledger as it stood before that chapter. Nothing is recorded.
 * A plant is caught only if the checker cites its exact fact and quotes the sentence.
 */
export async function checkPlants(db: Db, set: PlantSet, unit: string, { only, budget }: { only?: "narrow"; budget?: BuildBudget } = {}): Promise<PlantResult[]> {
  const state = await loadStressStory(db, set.story);
  const problems = plantSetProblems(set, state);
  if (problems.length) throw new Error(`plant set ${set.story}: ${problems.join("; ")}`);
  const results: PlantResult[] = [];
  for (const [i, plant] of set.plants.entries()) {
    // As in the chapters: a refused call inside a check is swallowed, so the halt is read before the next plant is scored.
    if (budget?.halt) break;
    try {
      const host = await db
        .selectFrom("story_chapter")
        .select("paragraphs")
        .where("story_id", "=", set.story)
        .where("number", "=", plant.host)
        .where("branch", "=", "stress")
        .executeTakeFirstOrThrow();
      const paragraphs = [...(host.paragraphs as string[])];
      paragraphs.splice(Math.floor(paragraphs.length / 2), 0, plant.sentence);
      const before = ledgerBefore(state, plant.host);
      if (!before.facts[plant.factId]) throw new Error(`plant ${i}: ${plant.factId} is not in the ledger before chapter ${plant.host}`);
      const sentence = plant.sentence.trim();
      // A check that could not run is tried once more, as the stress loop does, so a dropped call is not scored as a miss.
      const text = paragraphs.join("\n\n");
      const checks =
        (await checkChapter(db, set.story, before, text, `${unit}/${i}`, AbortSignal.timeout(CALL_MS), { only })) ??
        (await checkChapter(db, set.story, before, text, `${unit}/${i}-retry`, AbortSignal.timeout(CALL_MS), { only }));
      const hit = (findings: Finding[]) => findings.some((f) => f.factId === plant.factId && f.quote.length >= 20 && (sentence.includes(f.quote) || f.quote.includes(sentence)));
      const by = { general: (checks?.general ?? []).map(hit), narrow: hit(checks?.narrow ?? []) };
      results.push({ factId: plant.factId, kind: plant.kind, caught: by.narrow || by.general.some(Boolean), slip: plant.slip, by, failed: checks === null, sentence });
    } catch (e) {
      // A halt ends the scoring where it stands: the plants not yet checked are left out, and the caller reads the halt from its budget.
      if (!(e instanceof BuildHalt)) throw e;
      break;
    }
  }
  return results;
}
