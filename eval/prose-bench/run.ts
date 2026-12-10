import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { namedChoice, type ModelChoice } from "@/src/llm/providers";
import { findStockPhrases } from "@/src/story/telling/stock-phrases";
import { plannerPrompt, polishPrompt, scenePrompt, writerPrompt, type ChapterContext } from "@/src/story/telling/prompt";
import { streamProse, type StreamedCall } from "@/src/story/telling/stream";
import { CHARACTER_SHEETS, GENRE_NOTES, SCENES, VOICE_PROFILE, WORLD_NAME, type BenchScene } from "./fixtures";
import { longBrief, SCENE_MARK } from "./scenes";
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

/** The scenes of a chapter written one call each, every call given the scenes before it. */
const writeScenes: Write = async (ctx, unit, db) => {
  const context = { ...ctx, brief: longBrief(ctx.brief, true) };
  const steps: Step[] = [];
  const before: string[][] = [];
  for (let n = 1; n <= context.brief.scenes!.length; n++) {
    const done = await step(db, `${unit}/${n}`, "scene", namedChoice("openai", "gpt-6.1-terra", "medium"), scenePrompt(context, n, before));
    steps.push(done);
    if (done.call.error) break;
    before.push(done.call.text.split(/\n\s*\n/));
  }
  return steps;
};

/** `explicit`: run only when named by --writers, so that a run with no choice of writers costs what it did. */
export const WRITERS: { id: string; label: string; description: string; write: Write; explicit?: boolean }[] = [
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
    id: "terra-medium",
    label: "Terra, medium reasoning",
    description: "gpt-6.1-terra at medium reasoning effort, one call",
    write: async (ctx, unit, db) => [await step(db, unit, "write", namedChoice("openai", "gpt-6.1-terra", "medium"), writerPrompt(ctx))],
  },
  {
    id: "terra-high",
    label: "Terra, high reasoning",
    description: "gpt-6.1-terra at high reasoning effort, one call",
    write: async (ctx, unit, db) => [await step(db, unit, "write", namedChoice("openai", "gpt-6.1-terra", "high"), writerPrompt(ctx))],
  },
  {
    id: "terra-long",
    label: "Terra, medium reasoning, a long chapter in one call",
    description: "gpt-6.1-terra at medium reasoning effort, one call, for the chapter length of a chapter in scenes (the genre's pacing): the control of the scene writer",
    explicit: true,
    write: async (ctx, unit, db) => [await step(db, unit, "write", namedChoice("openai", "gpt-6.1-terra", "medium"), writerPrompt({ ...ctx, brief: longBrief(ctx.brief, false) }))],
  },
  {
    id: "terra-scenes",
    label: "Terra, medium reasoning, scene by scene",
    description: "gpt-6.1-terra at medium reasoning effort, one call a scene, each given the chapter's brief and the scenes before it: the chapter writer of a story begun with the scene form",
    explicit: true,
    write: writeScenes,
  },
  {
    id: "sonnet",
    label: "Sonnet 5.5 (reference)",
    description: "claude-sonnet-5-5 at low reasoning effort, one call",
    write: async (ctx, unit, db) => [await step(db, unit, "write", namedChoice("anthropic", "claude-sonnet-5-5", "low"), writerPrompt(ctx))],
  },
];

const trim = (text: string) => (text.length > PASSAGE_CHARS ? `${text.slice(0, PASSAGE_CHARS).replace(/\s+\S*$/, "")} …` : text);

/** Builds a scene's context: hand-written fixtures, plus the W1 world's place descriptions and hand-picked source passages. */
export async function sceneContext(db: Db, scene: BenchScene): Promise<ChapterContext> {
  const world = await db
    .selectFrom("world")
    .select("id")
    .where("name", "=", WORLD_NAME)
    .where("archived_at", "is", null)
    .orderBy("created_at", "desc")
    .executeTakeFirst();
  if (!world) throw new Error(`World "${WORLD_NAME}" not found: build it with the world builder first`);

  const found = scene.worldPlaces.length
    ? await db
        .selectFrom("entity")
        .select(["name", "description"])
        .where("world_id", "=", world.id)
        .where("status", "=", "active")
        .where("kind", "=", "place")
        .where("name", "in", scene.worldPlaces)
        .execute()
    : [];
  const places: ChapterContext["places"] = scene.worldPlaces.map((name) => {
    const place = found.find((p) => p.name === name);
    if (!place) throw new Error(`World has no place "${name}"`);
    return { name, description: place.description, passages: [] };
  });

  // Only the fixture sheets: W1's one-line descriptions come from whole cases and can give away a scene's secrets.
  const characters: ChapterContext["characters"] = scene.brief.present.map((name) => {
    const sheet = CHARACTER_SHEETS[name];
    if (!sheet) throw new Error(`No character sheet for "${name}"`);
    return { name, sheet };
  });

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
    callIds: call.callIds,
    step,
    model: choice.model,
    reasoningEffort: choice.reasoningEffort,
    attempts: call.attempts,
    inputTokens: call.inputTokens,
    outputTokens: call.outputTokens,
    reasoningTokens: call.reasoningTokens,
    costUsd: call.costUsd,
    latencyMs: call.latencyMs,
    firstTextMs: call.firstTextMs,
    error: call.error,
  }));
  const last = steps[steps.length - 1].call;
  const failed = steps.find((s) => s.call.error);
  // A chapter written in scenes is its scenes' texts, each set apart by the mark the run's checks split it at; its first words are its first scene's.
  const scenes = steps.filter((s) => s.step === "scene");
  const text = failed ? null : scenes.length ? scenes.map((s) => s.call.text).join(`\n\n${SCENE_MARK}\n\n`) : last.text;
  const before = scenes.length ? 0 : steps.slice(0, -1).reduce((ms, s) => ms + s.call.latencyMs, 0);
  return {
    sceneId,
    writerId,
    sample,
    text,
    words: text ? wordCount(text) : 0,
    stockPhrases: text ? findStockPhrases(text).reduce((n, h) => n + h.count, 0) : 0,
    costUsd: calls.reduce((usd, c) => usd + c.costUsd, 0),
    latencyMs: steps.reduce((ms, s) => ms + s.call.latencyMs, 0),
    firstWordsMs: (scenes.length ? scenes[0].call : last).firstTextMs === null ? null : before + (scenes.length ? scenes[0].call : last).firstTextMs!,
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
  /** Called with the run so far after every chapter, so a crash loses nothing already paid for. */
  onSave?: (run: BenchRun) => Promise<void>;
  /**
   * Add writers to an earlier run instead of starting fresh: its chapters are kept and its briefs reused, so every writer
   * answers the same brief. The result is a new run, so marks made on the old one do not land on reshuffled letters.
   */
  base?: BenchRun;
}

/** Writes every scene with every writer, `samples` times each. Each sample is a fresh, independent call. */
export async function runBench(db: Db, options: BenchOptions): Promise<BenchRun> {
  const base = options.base;
  if (base && options.sceneIds) throw new Error("An extended run keeps the base run's scenes; --scenes cannot be used with --extend");
  // An extended run reuses what the base run's writers were given: brief, tone and narration.
  const scenes = SCENES.filter((s) => (base ? base.scenes.some((b) => b.id === s.id) : !options.sceneIds || options.sceneIds.includes(s.id))).map(
    (s) => {
      const saved = base?.scenes.find((b) => b.id === s.id);
      return saved ? { ...s, brief: saved.brief, tone: saved.tone, narration: saved.narration } : s;
    },
  );
  const writers = WRITERS.filter((w) => (options.writerIds ? options.writerIds.includes(w.id) : !w.explicit));
  if (!scenes.length || !writers.length) throw new Error("No scenes or writers selected");
  if (base && writers.some((w) => base.writers.some((b) => b.id === w.id))) throw new Error("A writer is already in the base run");
  for (const [name, value] of [["samples", options.samples], ["concurrency", options.concurrency]] as const) {
    if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a whole number of at least 1`);
  }
  if (!(options.capUsd > 0)) throw new Error("cap must be more than 0");
  const most = Math.max(...scenes.map((s) => (base?.outputs.filter((o) => o.sceneId === s.id).length ?? 0) + writers.length * options.samples));
  if (most > 26) throw new Error("At most 26 chapters per scene: they are lettered A to Z");
  const contexts = new Map(await Promise.all(scenes.map(async (s) => [s.id, await sceneContext(db, s)] as const)));
  const run: BenchRun = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    world: WORLD_NAME,
    scenes: base?.scenes ?? scenes.map((s) => ({ id: s.id, title: s.title, tests: s.tests, tone: s.tone, narration: s.narration, brief: s.brief })),
    writers: [...(base?.writers ?? []), ...writers.map(({ id, label, description }) => ({ id, label, description }))],
    outputs: structuredClone(base?.outputs ?? []),
    totalCostUsd: base?.totalCostUsd ?? 0,
    complete: false,
  };
  const order = (o: BenchOutput) => [run.scenes.findIndex((s) => s.id === o.sceneId), run.writers.findIndex((w) => w.id === o.writerId), o.sample];
  const byOrder = (a: BenchOutput, b: BenchOutput) => {
    const [x, y] = [order(a), order(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  };

  const jobs = scenes.flatMap((scene) =>
    writers.flatMap((writer) => Array.from({ length: options.samples }, (_, i) => ({ scene, writer, sample: i + 1 }))),
  );
  let next = 0;
  let spent = 0;
  let done = 0;
  let saving = Promise.resolve();
  const worker = async () => {
    while (next < jobs.length && spent < options.capUsd) {
      const { scene, writer, sample } = jobs[next++];
      const unit = `bench/${run.id}/${scene.id}/${writer.id}/${sample}`;
      let output: BenchOutput;
      try {
        output = toOutput(scene.id, writer.id, sample, await writer.write(contexts.get(scene.id)!, unit, db));
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        output = { sceneId: scene.id, writerId: writer.id, sample, text: null, words: 0, stockPhrases: 0, costUsd: 0, latencyMs: 0, firstWordsMs: null, calls: [], error };
      }
      spent += output.costUsd;
      run.totalCostUsd += output.costUsd;
      run.outputs.push(output);
      run.outputs.sort(byOrder);
      options.onProgress?.(++done, jobs.length, spent, output);
      if (options.onSave) {
        const snapshot = structuredClone(run);
        saving = saving.then(() => options.onSave!(snapshot));
      }
    }
  };
  await Promise.all(Array.from({ length: options.concurrency }, worker));
  run.complete = true;
  await saving;
  await options.onSave?.(run);
  return run;
}
