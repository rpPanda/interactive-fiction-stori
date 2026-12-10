// Drafts three whole kits for a world from its profile and voice, and from the author's vibe brief when it has one
// (plan/book-engine/g-art-and-vibe.md, G10). Every candidate must pass checkKit before anyone sees it; one that fails is
// repaired once by the model or dropped. Each keeps its rationale and one line of reason per group. Without a brief the
// drafter works from the profile alone, as it always has.
import { randomUUID } from "node:crypto";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import { checkKit } from "@/lib/kit";
import { VibeBrief } from "@/lib/vibe";
import type { Db } from "@/src/db";
import { callOrReuse } from "@/src/builder/extract/common";
import { loadOperations } from "@/src/world/log";
import { PROFILE_LABEL, VOICE_LABEL } from "@/src/world/describe";
import { PROFILE_FIELDS, VOICE_ASPECTS } from "@/src/world/operations";
import { replay } from "@/src/world/reducer";
import { builderWorldFor } from "./world";
import { draftPrompt, repairPrompt, STEER_MAX, toKit, type Candidate, type DraftInput } from "./prompt";
import { GROUP_ORDER } from "./variables";
import type { Drafted, LookDrafts } from "./store";

const STAGE = "look.draft";
const CANDIDATES = 3;
const PASSAGES = 4;
const PASSAGE_CHARS = 700;
const RATIONALE_CHARS = 400;
const REASON_CHARS = 240;

/** The vibe brief the world's log holds, or null. */
export async function briefOf(db: Db, worldId: string): Promise<VibeBrief | null> {
  return replay(await loadOperations(db, worldId)).brief?.brief ?? null;
}

type Line = { text: string; passages: string[] };

/** What the model designs from: profile and voice lines in the editor's order, devices, and a few cited passages. */
export async function worldBrief(db: Db, worldId: string, worldName: string): Promise<Omit<DraftInput, "steer" | "brief">> {
  const row = await db.selectFrom("world_profile").selectAll().where("world_id", "=", worldId).executeTakeFirst();
  const profile = (row?.profile ?? {}) as Record<string, Line>;
  const voice = (row?.voice ?? {}) as Record<string, Line>;
  const devices = Object.values((row?.devices ?? {}) as Record<string, Line & { name: string }>);
  // Voice samples first: they carry how the book sounds. Then where it is set.
  const cited = [...VOICE_ASPECTS.map((a) => voice[a]), profile.setting, profile.period].flatMap((l) => l?.passages.slice(0, 1) ?? []);
  const addresses = [...new Set(cited)].slice(0, PASSAGES);
  const blocks = addresses.length ? await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute() : [];
  const text = new Map(blocks.map((b) => [b.address, b.text]));
  return {
    worldName,
    profile: PROFILE_FIELDS.filter((f) => profile[f]?.text).map((f) => ({ label: PROFILE_LABEL[f], text: profile[f].text })),
    voice: VOICE_ASPECTS.filter((a) => voice[a]?.text).map((a) => ({ label: VOICE_LABEL[a], text: voice[a].text })),
    devices: devices.map((d) => ({ name: d.name, text: d.text })),
    passages: addresses.flatMap((a) => {
      const t = text.get(a);
      return t ? [t.length > PASSAGE_CHARS ? `${t.slice(0, PASSAGE_CHARS).replace(/\s+\S*$/, "")}…` : t] : [];
    }),
  };
}

const oneLine = (text: string | undefined, max: number) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** The reason for each group, one line each, from whatever the model wrote. */
function reasonsOf(candidate: Candidate): Record<string, string> {
  return Object.fromEntries(GROUP_ORDER.flatMap((g) => (candidate.reasons?.[g]?.trim() ? [[g, oneLine(candidate.reasons[g], REASON_CHARS)]] : [])));
}

/** A candidate checked as the kit it describes; one that is not shaped like a kit at all fails like any other, rather than ending the run. */
function checked(candidate: Candidate): ReturnType<typeof checkKit> {
  try {
    return checkKit(toKit(candidate));
  } catch {
    return { kit: null, problems: [{ field: "$", message: "the answer was not shaped like a kit" }] };
  }
}

const problemLines = (problems: { field: string; message: string }[]) => problems.map((p) => `${p.field}: ${p.message}`);

/** Keeps the candidates whose kit passes the floor, giving each failing one a single repair. */
export async function settleCandidates(
  candidates: Candidate[],
  repair: (candidate: Candidate, problems: string[]) => Promise<Candidate | null>,
): Promise<{ kept: Drafted[]; dropped: { name: string; problems: string[] }[] }> {
  const settled = await Promise.all(
    candidates.map(async (candidate) => {
      const rationale = oneLine(candidate.rationale, RATIONALE_CHARS);
      const first = checked(candidate);
      if (first.kit && !first.problems.length) return { kept: { look: first.kit, rationale, reasons: reasonsOf(candidate), repaired: false } };
      const problems = problemLines(first.problems);
      const fixed = await repair(candidate, problems);
      if (!fixed) return { dropped: { name: candidate.name, problems } };
      const second = checked(fixed);
      // The repair is told to keep the idea, so the first reasons stand unless the repaired kit wrote its own.
      if (second.kit && !second.problems.length) return { kept: { look: second.kit, rationale, reasons: { ...reasonsOf(candidate), ...reasonsOf(fixed) }, repaired: true } };
      return { dropped: { name: candidate.name, problems: problemLines(second.problems) } };
    }),
  );
  return {
    kept: settled.flatMap((s) => (s.kept ? [s.kept] : [])),
    dropped: settled.flatMap((s) => (s.dropped ? [s.dropped] : [])),
  };
}

export interface CallLine {
  unit: string | null;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  reasoningTokens: number | null;
  costUsd: number | null;
  error: string | null;
}

export interface DraftOptions {
  world: WorldId;
  steer?: string | null;
  /** The author's vibe brief; read from the world's log when absent. */
  brief?: VibeBrief | null;
  /** The builder world to read; it must be made from the world's source book. Found from it when absent. */
  builderWorldId?: string;
  log?: (message: string) => void;
}

export async function draftLooks(db: Db, options: DraftOptions): Promise<{ drafts: LookDrafts; calls: CallLine[] }> {
  const source = await builderWorldFor(db, options.world, options.builderWorldId);
  if (!source) throw new Error(`No live built world with a profile is made from the source book of ${WORLDS[options.world].name}${options.builderWorldId ? ` with id ${options.builderWorldId}` : ""}.`);
  return draftLooksFrom(db, source, { label: options.world, steer: options.steer, brief: options.brief, log: options.log });
}

/** Drafts for any builder world, such as one built from an author's book. The drafts belong to the caller to keep. */
export async function draftWorldLooks(db: Db, worldId: string, options: { steer?: string | null; brief?: VibeBrief | null; reuseRunIds?: string[]; log?: (message: string) => void } = {}) {
  const world = await db.selectFrom("world").select(["id", "name"]).where("id", "=", worldId).executeTakeFirst();
  if (!world) throw new Error(`No world ${worldId}.`);
  return draftLooksFrom(db, world, { label: world.id, ...options });
}

/**
 * The model's three kits for one input, each checked and given its one repair. The same path production takes and the
 * golden set runs (eval/golden/look.draft), so what is measured is what ships. `unit` names the calls for the run's cost.
 */
export async function draftKits(
  db: Db,
  input: DraftInput,
  ctx: { runId?: string; unit?: string; reuse?: string[]; signal?: AbortSignal; log?: (message: string) => void },
): Promise<{ kept: Drafted[]; dropped: { name: string; problems: string[] }[] }> {
  const log = ctx.log ?? (() => {});
  const reuse = ctx.reuse ?? [];
  const prefix = ctx.unit ? `${ctx.unit}/` : "";
  const drafted = await callOrReuse({ db, stage: STAGE, tier: "strong", runId: ctx.runId, unit: `${prefix}draft`, signal: ctx.signal }, draftPrompt, input, reuse);
  if (!drafted.ok) throw new Error(`The draft call failed: ${drafted.error}`);
  const raw = drafted.output.candidates.slice(0, CANDIDATES);
  if (!raw.length) throw new Error("The model drafted no kits.");
  log(`  ${raw.length} of ${CANDIDATES} candidates drafted`);

  return settleCandidates(raw, async (candidate, problems) => {
    log(`  repairing ${candidate.name}: ${problems.join(" ")}`);
    const fixed = await callOrReuse(
      { db, stage: STAGE, tier: "strong", runId: ctx.runId, unit: `${prefix}repair:${candidate.name.slice(0, 40)}`, signal: ctx.signal },
      repairPrompt,
      { candidate, problems },
      reuse,
    );
    return fixed.ok ? fixed.output : null;
  });
}

async function draftLooksFrom(
  db: Db,
  source: { id: string; name: string },
  options: { label: string; steer?: string | null; brief?: VibeBrief | null; reuseRunIds?: string[]; log?: (message: string) => void },
): Promise<{ drafts: LookDrafts; calls: CallLine[] }> {
  const log = options.log ?? (() => {});
  const steer = options.steer?.trim().slice(0, STEER_MAX) || null;
  // Parsed again whatever its source: a brief reaches the prompt only in the shape the schema allows.
  const given = options.brief === undefined ? await briefOf(db, source.id) : options.brief;
  const vibe = given ? VibeBrief.parse(given) : null;
  const brief = await worldBrief(db, source.id, source.name);
  if (!brief.profile.length && !brief.voice.length) {
    throw new Error(`${source.name} has no profile or voice yet; draft them under /worlds first.`);
  }

  const runId = randomUUID();
  await db
    .insertInto("builder_run")
    .values({
      id: runId,
      world_id: source.id,
      stage: STAGE,
      params: JSON.stringify({ world: options.label, steer, brief: vibe, prompts: [draftPrompt.id, draftPrompt.version, repairPrompt.id, repairPrompt.version] }),
    })
    .execute();
  log(`run ${runId}: drafting for ${source.name} (${source.id})`);

  const { kept, dropped } = await draftKits(db, { ...brief, steer, brief: vibe }, { runId, reuse: options.reuseRunIds ?? [], log });

  const calls: CallLine[] = (
    await db
      .selectFrom("model_call")
      .select(["unit", "provider", "model", "input_tokens", "output_tokens", "reasoning_tokens", "cost_usd", "error"])
      .where("run_id", "=", runId)
      .orderBy("created_at")
      .execute()
  ).map((c) => ({
    unit: c.unit,
    model: `${c.provider}/${c.model}`,
    inputTokens: c.input_tokens,
    outputTokens: c.output_tokens,
    reasoningTokens: c.reasoning_tokens,
    costUsd: c.cost_usd === null ? null : Number(c.cost_usd),
    error: c.error,
  }));
  const costUsd = Number(calls.reduce((sum, c) => sum + (c.costUsd ?? 0), 0).toFixed(6));
  const drafts: LookDrafts = {
    world: options.label,
    builderWorldId: source.id,
    runId,
    drafted: new Date().toISOString(),
    steer,
    brief: vibe,
    costUsd,
    candidates: kept,
    dropped,
  };
  // The run keeps the drafts themselves, so the world's latest kits can be read back by the kit editor without a file.
  await db
    .updateTable("builder_run")
    .set({ report: JSON.stringify({ kept: kept.length, dropped, repaired: kept.filter((k) => k.repaired).length, costUsd, drafts }) })
    .where("id", "=", runId)
    .execute();
  return { drafts, calls };
}
