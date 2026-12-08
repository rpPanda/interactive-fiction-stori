import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { namedChoice, type ModelChoice } from "@/src/llm/providers";
import { findStockPhrases } from "@/src/story/telling/stock-phrases";
import { plannerPrompt, polishPrompt, writerPrompt, type ChapterContext } from "@/src/story/telling/prompt";
import { streamProse, type StreamedCall } from "@/src/story/telling/stream";
import { CHARACTER_SHEETS, GENRE_NOTES, SCENES, VOICE_PROFILE, WORLD_NAME, type BenchScene } from "./fixtures";
import type { BenchCall, BenchOutput, BenchRun } from "@/src/story/bench";

const STAGE = "prose-bench";
const MAX_OUTPUT_TOKENS = 16_000;
const PASSAGE_CHARS = 1_200;

type Step = { step: BenchCall["step"]; call: StreamedCall; choice: ModelChoice };
type Write = (ctx: ChapterContext, unit: string, db: Db) => Promise<Step[]>;

const luna = (effort: string) => namedChoice("openai", "gpt-6-luna", effort);

async function step(db: Db, unit: string, name: BenchCall["step"], choice: ModelChoice, prompt: Parameters<typeof streamProse>[2]): Promise<Step> {
  const call = await streamProse(db, choice, prompt, { stage: STAGE, unit: `${unit}/${name}`, maxOutputTokens: MAX_OUTPUT_TOKENS });
  return { step: name, call, choice };
}

export const WRITERS: { id: string; label: string; description: string; write: Write }[] = [
  {
    id: "luna-high",
    label: "Luna, high reasoning",
    description: "gpt-6-luna at high reasoning effort, one call",
    write: async (ctx, unit, db) => [await step(db, unit, "write", luna("high"), writerPrompt(ctx))],
  },
  {
    id: "luna-plan",
    label: "Luna, plan then write",
    description: "gpt-6-luna plans the chapter at high effort, then writes it at low effort",
    write: async (ctx, unit, db) => {
      const plan = await step(db, unit, "plan", luna("high"), plannerPrompt(ctx));
      if (plan.call.error) return [plan];
      return [plan, await step(db, unit, "write", luna("low"), writerPrompt(ctx, plan.call.text))];
    },
  },
  {
    id: "luna-polish",
    label: "Luna, with a polish pass",
    description: "gpt-6-luna writes at low effort; a stock-phrase check, then a polish pass at low effort",
    write: async (ctx, unit, db) => {
      const draft = await step(db, unit, "write", luna("low"), writerPrompt(ctx));
      if (draft.call.error) return [draft];
      const hits = findStockPhrases(draft.call.text);
      return [draft, await step(db, unit, "polish", luna("low"), polishPrompt(ctx, draft.call.text, hits))];
    },
  },
  {
    id: "sonnet",
    label: "Sonnet 5.5 (reference)",
    description: "claude-sonnet-5-5 at low reasoning effort, one call",
    write: async (ctx, unit, db) => [await step(db, unit, "write", namedChoice("anthropic", "claude-sonnet-5-5", "low"), writerPrompt(ctx))],
  },
];

const trim = (text: string) => (text.length > PASSAGE_CHARS ? `${text.slice(0, PASSAGE_CHARS).replace(/\s+\S*$/, "")} …` : text);

/** Builds a scene's context: hand-written fixtures plus the W1 world's descriptions and source passages. */
export async function sceneContext(db: Db, scene: BenchScene): Promise<ChapterContext> {
  const world = await db
    .selectFrom("world")
    .select("id")
    .where("name", "=", WORLD_NAME)
    .where("archived_at", "is", null)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!world) throw new Error(`World "${WORLD_NAME}" not found: build it with the world builder first`);

  const entities = await db
    .selectFrom("entity")
    .leftJoin("block", "block.id", "entity.first_block_id")
    .select(["entity.id", "entity.kind", "entity.name", "entity.description", "block.text as first_text"])
    .where("entity.world_id", "=", world.id)
    .where("entity.status", "=", "active")
    .where("entity.name", "in", [...new Set([...scene.worldEntities, ...scene.brief.present])])
    .execute();
  const byName = new Map(entities.map((e) => [e.name, e]));
  for (const name of scene.worldEntities) if (!byName.has(name)) throw new Error(`World has no entity "${name}"`);

  const places: ChapterContext["places"] = [];
  for (const e of entities.filter((x) => x.kind === "place" && scene.worldEntities.includes(x.name))) {
    const more = await db
      .selectFrom("entity_mention")
      .innerJoin("block", "block.id", "entity_mention.block_id")
      .select("block.text")
      .where("entity_mention.world_id", "=", world.id)
      .where("entity_mention.entity_id", "=", e.id)
      .where("block.kind", "=", "paragraph")
      .orderBy("entity_mention.count", "desc")
      .orderBy("block.position")
      .limit(2)
      .execute();
    const passages = [...new Set([e.first_text, ...more.map((m) => m.text)].filter((t): t is string => Boolean(t)))].slice(0, 2);
    places.push({ name: e.name, description: e.description, passages: passages.map(trim) });
  }

  const characters: ChapterContext["characters"] = scene.brief.present.map((name) => {
    const sheet = CHARACTER_SHEETS[name];
    if (!sheet) throw new Error(`No character sheet for "${name}"`);
    return { name, sheet, worldNote: byName.get(name)?.description };
  });
  for (const e of entities.filter((x) => x.kind === "character" && !scene.brief.present.includes(x.name))) {
    characters.push({ name: e.name, sheet: "Not on stage in this chapter; may be mentioned.", worldNote: e.description });
  }

  const blocks = await db.selectFrom("block").select(["address", "text"]).where("address", "in", scene.voicePassages).execute();
  const text = new Map(blocks.map((b) => [b.address, b.text]));
  const voicePassages = scene.voicePassages.map((a) => {
    const t = text.get(a);
    if (!t) throw new Error(`Source paragraph ${a} not found`);
    return trim(t);
  });

  return {
    voice: { profile: VOICE_PROFILE, genreNotes: scene.genres.map((g) => GENRE_NOTES[g]), tone: scene.tone, narration: scene.narration },
    characters,
    places,
    voicePassages,
    storySoFar: scene.storySoFar,
    brief: scene.brief,
  };
}

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

function toOutput(sceneId: string, writerId: string, sample: number, steps: Step[]): BenchOutput {
  const calls: BenchCall[] = steps.map(({ step, call, choice }) => ({
    callId: call.callId,
    step,
    model: choice.model,
    reasoningEffort: choice.reasoningEffort,
    attempt: call.attempt,
    inputTokens: call.usage?.inputTokens ?? null,
    outputTokens: call.usage?.outputTokens ?? null,
    reasoningTokens: call.usage?.outputTokenDetails.reasoningTokens ?? null,
    costUsd: call.costUsd,
    latencyMs: call.latencyMs,
    firstTextMs: call.firstTextMs,
    error: call.error,
  }));
  const last = steps[steps.length - 1].call;
  const failed = steps.find((s) => s.call.error);
  const text = failed ? null : last.text;
  const before = steps.slice(0, -1).reduce((ms, s) => ms + s.call.latencyMs, 0);
  return {
    sceneId,
    writerId,
    sample,
    text,
    words: text ? wordCount(text) : 0,
    stockPhrases: text ? findStockPhrases(text).reduce((n, h) => n + h.count, 0) : 0,
    costUsd: calls.reduce((usd, c) => usd + (c.costUsd ?? 0), 0),
    latencyMs: steps.reduce((ms, s) => ms + s.call.latencyMs, 0),
    firstWordsMs: last.firstTextMs === null ? null : before + last.firstTextMs,
    calls,
    error: failed ? `${failed.step}: ${failed.call.error}` : null,
  };
}

export interface BenchOptions {
  sceneIds?: string[];
  writerIds?: string[];
  samples: number;
  /** Stop starting new chapters once this much has been spent in this run. */
  capUsd: number;
  concurrency: number;
  onProgress?: (done: number, total: number, spentUsd: number, output: BenchOutput) => void;
}

/** Writes every scene with every writer, `samples` times each. Each sample is a fresh, independent call. */
export async function runBench(db: Db, options: BenchOptions): Promise<BenchRun> {
  const scenes = SCENES.filter((s) => !options.sceneIds || options.sceneIds.includes(s.id));
  const writers = WRITERS.filter((w) => !options.writerIds || options.writerIds.includes(w.id));
  if (!scenes.length || !writers.length) throw new Error("No scenes or writers selected");
  const runId = randomUUID();
  const contexts = new Map(await Promise.all(scenes.map(async (s) => [s.id, await sceneContext(db, s)] as const)));

  const jobs = scenes.flatMap((scene) =>
    writers.flatMap((writer) => Array.from({ length: options.samples }, (_, i) => ({ scene, writer, sample: i + 1 }))),
  );
  const outputs: BenchOutput[] = [];
  let spent = 0;
  let next = 0;
  const worker = async () => {
    while (next < jobs.length && spent < options.capUsd) {
      const { scene, writer, sample } = jobs[next++];
      const unit = `bench/${runId}/${scene.id}/${writer.id}/${sample}`;
      const output = toOutput(scene.id, writer.id, sample, await writer.write(contexts.get(scene.id)!, unit, db));
      spent += output.costUsd;
      outputs.push(output);
      options.onProgress?.(outputs.length, jobs.length, spent, output);
    }
  };
  await Promise.all(Array.from({ length: options.concurrency }, worker));

  const order = (o: BenchOutput) => [scenes.findIndex((s) => s.id === o.sceneId), writers.findIndex((w) => w.id === o.writerId), o.sample];
  outputs.sort((a, b) => {
    const [x, y] = [order(a), order(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  });
  return {
    id: runId,
    createdAt: new Date().toISOString(),
    world: WORLD_NAME,
    scenes: scenes.map((s) => ({ id: s.id, title: s.title, tests: s.tests, tone: s.tone, narration: s.narration, brief: s.brief })),
    writers: writers.map(({ id, label, description }) => ({ id, label, description })),
    outputs,
    totalCostUsd: spent,
  };
}
