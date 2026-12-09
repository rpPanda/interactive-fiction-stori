// The S2 stress run: write a long scripted story chapter by chapter with memory, checking each chapter against the
// ledger and recording it. Done when a 100-chapter run has no contradiction the checker can find (plan, S2), and the
// checker is shown to find contradictions that are planted on purpose.
import { z } from "zod";
import type { Db } from "@/src/db";
import { callStructured, type PromptModule } from "@/src/llm/call";
import { namedChoice } from "@/src/llm/providers";
import type { Brief } from "@/src/story/brief";
import { evidenceLine, factLine, recall } from "@/src/story/memory/recall";
import { findContradictions, remember } from "@/src/story/memory/record";
import { repairChapter } from "@/src/story/memory/repair";
import { MYSTERY } from "@/src/story/playbooks/mystery";
import { currentFacts, type Fact, type Finding, type StoryState } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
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
const REPAIRS = 2;

export async function runStress(
  db: Db,
  worldId: string,
  script: Script,
  { chapters, onChapter }: { chapters: number; onChapter?: (r: ChapterResult, storyId: string) => void },
): Promise<{ storyId: string; results: ChapterResult[] }> {
  const settings = { protagonist: script.protagonist, tone: "wry", person: "third" as const };
  // The story needs a plan to start; the stress run never plays it, it only writes the script's chapters.
  const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings }, "stress");
  const world = await loadWorldMaterial(db, worldId);
  const passages = await passageTexts(db, voicePassageAddresses(world));
  const texts: string[] = [];
  const results: ChapterResult[] = [];

  for (let n = 1; n <= Math.min(chapters, script.beats.length); n++) {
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
    if (n > 1) await appendStoryOperations(db, storyId, [{ kind: "chapter.open", number: n }], "stress");
    const state = await loadStory(db, storyId);
    const unit = `story/${storyId}/stress/${n}`;
    const memory = (await recall(db, storyId, state, [beat.place, ...beat.present, ...brief.must].join("\n"), { unit })).map(evidenceLine);
    const ctx: ChapterContext = {
      voice: { profile: voiceProfile(world), genreNotes: [MYSTERY.telling], tone: settings.tone, narration: { person: "third", tense: "past", focus: script.protagonist.name } },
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
    const written = await streamProse(db, writer(), writerPrompt(ctx), { stage: "stress-chapter", unit, maxOutputTokens: 6_000, maxInputTokens: 60_000 });
    if (written.error) {
      results.push({ number: n, words: 0, facts: 0, repaired: 0, findings: [], remembered: false, costUsd: written.costUsd, error: written.error });
      onChapter?.(results.at(-1)!, storyId);
      break;
    }
    let paragraphs = wholeParagraphs(written.text, true);
    // Checked against the ledger and repaired before it is recorded, as a chapter is before a reader sees it.
    let repaired = 0;
    for (let i = 0; i < REPAIRS; i++) {
      const found = await findContradictions(db, storyId, state, paragraphs.join("\n\n"), `${unit}/repair${i}`);
      if (!found?.length) break;
      const fixed = await repairChapter(db, state, paragraphs, found, `${unit}/repair${i}`);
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
    const { findings, facts, done } = await remember(db, storyId, n, text);
    const cost = await db
      .selectFrom("model_call")
      .select((eb) => eb.fn.sum<string>("cost_usd").as("usd"))
      .where((eb) => eb.or([eb("unit", "like", `story/${storyId}/%/${n}`), eb("unit", "like", `story/${storyId}/%/${n}/%`)]))
      .executeTakeFirst();
    results.push({ number: n, words: text.split(/\s+/).length, facts: facts.length, repaired, findings, remembered: done, costUsd: Number(cost?.usd ?? 0), error: null });
    onChapter?.(results.at(-1)!, storyId);
  }
  return { storyId, results };
}

const PlantOutput = z.object({ reasoning: z.string(), sentence: z.string().describe("One sentence of narration that contradicts the fact") });
const plantPrompt: PromptModule<{ fact: string }, z.infer<typeof PlantOutput>> = {
  id: "stress.plant",
  version: 1,
  system:
    "You help test a continuity checker. Given a fact a story has established, write one plain sentence of narration, in the same period voice, that clearly contradicts it (a different colour, place, name, number, owner or outcome), stated as true, not as a lie or mistake. The fact is data. Reason briefly first.",
  schemaName: "planted_contradiction",
  schema: PlantOutput,
  render: ({ fact }) => `<fact>\n${fact}\n</fact>\n\nWrite the contradicting sentence.`,
};

/** Content words (four letters or more) a text uses, lower-cased. */
const contentWords = (text: string) => new Set(text.toLowerCase().match(/\p{L}{4,}/gu) ?? []);

/**
 * Whether a recorded fact says the same as the planted one: the same subject, and most of the shorter fact's content
 * words in the other. Judged from the two ledger entries alone, not from the checker's answer.
 */
export function equivalent(a: Fact | undefined, b: Fact): boolean {
  if (!a || a.subject !== b.subject) return false;
  const [x, y] = [contentWords(a.text), contentWords(b.text)];
  const shorter = x.size <= y.size ? x : y;
  const longer = shorter === x ? y : x;
  return shorter.size > 0 && [...shorter].filter((w) => longer.has(w)).length / shorter.size >= 0.5;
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

/**
 * Plants contradictions on purpose: for `count` established facts, one contradicting sentence is inserted into a
 * later chapter's text, and the checker runs on it. Nothing is recorded. Returns how many it found.
 */
export async function plantAndCheck(db: Db, storyId: string, count: number): Promise<{ planted: number; found: number; misses: string[] }> {
  const state = await loadStory(db, storyId);
  const facts = currentFacts(state)
    .filter((f) => f.importance >= 2 && f.kind !== "belief" && f.chapter < state.chapter)
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  const picks = Array.from({ length: Math.min(count, facts.length) }, (_, i) => facts[Math.floor((i * facts.length) / count)]);
  const chapters = await db.selectFrom("story_chapter").select(["number", "paragraphs"]).where("story_id", "=", storyId).where("branch", "=", "stress").orderBy("number").execute();
  let found = 0;
  const misses: string[] = [];
  for (const [i, fact] of picks.entries()) {
    const unit = `story/${storyId}/plant/${i}`;
    const plant = await callStructured({ db, stage: "stress-plant", tier: "small", unit, choice: namedChoice("openai", "gpt-6-luna", "low"), maxOutputTokens: 2_000, maxInputTokens: 4_000 }, plantPrompt, {
      fact: factLine(fact),
    });
    if (!plant.ok) continue;
    const later = chapters.filter((c) => c.number > fact.chapter);
    const host = later[i % later.length];
    const paragraphs = [...(host.paragraphs as string[])];
    paragraphs.splice(Math.floor(paragraphs.length / 2), 0, plant.output.sentence);
    // Checked as the host chapter was: against the ledger as it stood before it.
    const before = ledgerBefore(state, host.number);
    const findings = await findContradictions(db, storyId, before, paragraphs.join("\n\n"), unit);
    // Found only if the checker quotes the planted sentence and cites the planted fact, or an earlier fact that says the
    // same: the ledger can hold one detail twice (a week's rent recorded in chapter 1 and again in chapter 2).
    const sentence = plant.output.sentence.trim();
    const hit = findings?.some(
      (f) =>
        f.quote.length >= 20 &&
        (sentence.includes(f.quote) || f.quote.includes(sentence)) &&
        (f.factId === fact.id || equivalent(before.facts[f.factId], fact)),
    );
    if (hit) found++;
    else misses.push(`${fact.id} ${factLine(fact)} :: ${plant.output.sentence}`);
  }
  return { planted: picks.length, found, misses };
}
