// Drafts three candidate looks for a world from its profile and voice. Every candidate must
// pass checkLook before anyone sees it; one that fails is repaired once by the model or dropped.
import { randomUUID } from "node:crypto";
import { WORLDS, type WorldId } from "@/lib/catalogue";
import SOURCES from "@/lib/look-drafts/sources.json";
import { checkLook } from "@/lib/look";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { PROFILE_LABEL, VOICE_LABEL } from "@/src/world/describe";
import { PROFILE_FIELDS, VOICE_ASPECTS } from "@/src/world/operations";
import { draftPrompt, repairPrompt, STEER_MAX, toLook, type Candidate, type DraftInput } from "./prompt";
import type { Drafted, LookDrafts } from "./store";

const STAGE = "look.draft";
const CANDIDATES = 3;
const PASSAGES = 4;
const PASSAGE_CHARS = 700;
const RATIONALE_CHARS = 400;

type Line = { text: string; passages: string[] };

/**
 * The live builder world, with a profile, made from the world's source book (by work slug, in
 * lib/look-drafts/sources.json). Given an id, only that world, if it is one of them. Otherwise one
 * named exactly as the catalogue names it, else the oldest, since later worlds on a book are copies.
 */
export async function builderWorldFor(db: Db, world: WorldId, id?: string): Promise<{ id: string; name: string } | null> {
  const slug = (SOURCES as Record<string, string>)[world];
  if (!slug) return null;
  const rows = await db
    .selectFrom("world")
    .innerJoin("world_profile", "world_profile.world_id", "world.id")
    .innerJoin("world_source", "world_source.world_id", "world.id")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["world.id", "world.name"])
    .where("world.archived_at", "is", null)
    .where("work.slug", "=", slug)
    .orderBy("world.created_at")
    .execute();
  const name = WORLDS[world].name.toLowerCase();
  const match = id ? rows.find((r) => r.id === id) : (rows.find((r) => r.name.toLowerCase() === name) ?? rows[0]);
  return match ? { id: match.id, name: match.name } : null;
}

/** What the model designs from: profile and voice lines in the editor's order, devices, and a few cited passages. */
export async function worldBrief(db: Db, worldId: string, worldName: string): Promise<Omit<DraftInput, "steer">> {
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

/** Keeps the candidates that pass the floor, giving each failing one a single repair. */
export async function settleCandidates(
  candidates: Candidate[],
  repair: (candidate: Candidate, problems: string[]) => Promise<Candidate | null>,
): Promise<{ kept: Drafted[]; dropped: { name: string; problems: string[] }[] }> {
  const settled = await Promise.all(
    candidates.map(async (candidate) => {
      const rationale = candidate.rationale.trim().slice(0, RATIONALE_CHARS);
      const first = checkLook(toLook(candidate));
      if (first.look && !first.problems.length) return { kept: { look: first.look, rationale, repaired: false } };
      const problems = first.problems.map((p) => `${p.field}: ${p.message}`);
      const fixed = await repair(candidate, problems);
      if (!fixed) return { dropped: { name: candidate.name, problems } };
      const second = checkLook(toLook(fixed));
      if (second.look && !second.problems.length) return { kept: { look: second.look, rationale, repaired: true } };
      return { dropped: { name: candidate.name, problems: second.problems.map((p) => `${p.field}: ${p.message}`) } };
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
  /** The builder world to read; it must be made from the world's source book. Found from it when absent. */
  builderWorldId?: string;
  log?: (message: string) => void;
}

export async function draftLooks(db: Db, options: DraftOptions): Promise<{ drafts: LookDrafts; calls: CallLine[] }> {
  const log = options.log ?? (() => {});
  const steer = options.steer?.trim().slice(0, STEER_MAX) || null;
  const source = await builderWorldFor(db, options.world, options.builderWorldId);
  if (!source) throw new Error(`No live built world with a profile is made from the source book of ${WORLDS[options.world].name}${options.builderWorldId ? ` with id ${options.builderWorldId}` : ""}.`);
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
      params: JSON.stringify({ world: options.world, steer, prompts: [draftPrompt.id, draftPrompt.version, repairPrompt.id, repairPrompt.version] }),
    })
    .execute();
  log(`run ${runId}: drafting for ${source.name} (${source.id})`);

  const drafted = await callStructured({ db, stage: STAGE, tier: "strong", runId, unit: "draft" }, draftPrompt, { ...brief, steer });
  if (!drafted.ok) throw new Error(`The draft call failed: ${drafted.error}`);
  const raw = drafted.output.candidates.slice(0, CANDIDATES);
  if (!raw.length) throw new Error("The model drafted no looks.");
  log(`  ${raw.length} of ${CANDIDATES} candidates drafted`);

  const { kept, dropped } = await settleCandidates(raw, async (candidate, problems) => {
    log(`  repairing ${candidate.name}: ${problems.join(" ")}`);
    const fixed = await callStructured({ db, stage: STAGE, tier: "strong", runId, unit: `repair:${candidate.name.slice(0, 40)}` }, repairPrompt, {
      candidate,
      problems,
    });
    return fixed.ok ? fixed.output : null;
  });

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
    world: options.world,
    builderWorldId: source.id,
    runId,
    drafted: new Date().toISOString(),
    steer,
    costUsd,
    candidates: kept,
    dropped,
  };
  await db
    .updateTable("builder_run")
    .set({ report: JSON.stringify({ kept: kept.length, dropped, repaired: kept.filter((k) => k.repaired).length, costUsd }) })
    .where("id", "=", runId)
    .execute();
  return { drafts, calls };
}
