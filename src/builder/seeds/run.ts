// Story sifting (plan/book-engine/i-world-builder-additions.md, I3; INA: story sifting, Felt): a small model looks through the
// world's tensions, facts (claims included), events and knowledge for dramatic patterns from a closed list (a debt with a
// secret and a rival, a hidden thing and someone who would look) and proposes story seeds, each a premise resting on records the
// world holds. Logged as `seed.add` operations for the author to review on the Material page. Offline work, run for the author's
// world by scripts/material.ts: it reads the world as the book and its author made it, never a reader's world, and writes
// nothing to a character or to any record but its own seeds, so a reader's story never starts it and nothing cascades.
//
// Contract: input a digest of the world (the twenty most-named people, and up to 30 tensions, 50 facts and claims, 40 events and
// 40 pieces of knowledge that involve them, each under a ref); output up to six seeds, each one of the closed patterns, its
// premise, its people and the records it rests on, by ref. One structured call by the small model, no tools, no repair; limits
// SEEDS_LIMITS (a deadline, a cap on spending reserved before each attempt, a cap on the call's input and output); failure
// impact: none, no seeds are added and a rerun asks again. Prompt: derive.seeds v1.
//
// Injection exposure: reads the world's records, which are text a model drew from the book (untrusted, wrapped as data in the
// prompt). Holds no tools. Code resolves every ref (an unknown ref is dropped, and a seed with fewer than one person or two
// records is refused), refuses a premise that names someone the world does not have, adds any world character the premise names
// to the seed's people, scans every string (checkText, and the reducer scans again), takes the seed's passages from the records
// it rests on, and writes it "proposed". A seed reaches a planner or a next-read suggestion only once the author has approved it,
// and then as data in a tag, its people validated against the world.
import { randomUUID } from "node:crypto";
import type { Db } from "@/src/db";
import { checkText } from "@/src/agents/data";
import { linkLabel } from "@/src/world/describe";
import { loadColumns } from "@/src/viewer/map";
import { runStage, type StageLimits, type StageOptions } from "@/src/builder/material/stage";
import { currentState } from "@/src/world/edits";
import { appendInTransaction, loadOperations } from "@/src/world/log";
import { PARTICIPANTS_MAX, PASSAGES_MAX, SEED_PREMISE_MAX, SEED_REFS_MAX, type OperationBody } from "@/src/world/operations";
import { projectInTransaction } from "@/src/world/projection";
import { replay, resolveEntity, resolveForFacts, type WorldState } from "@/src/world/reducer";
import { namesIn } from "./names";
import { seedPrompt, SEED_VERSION, type SeedInput } from "./prompt";

export const STAGE = "seeds";
export const SEEDS_LIMITS: StageLimits = { deadlineMs: 300_000, budgetUsd: 0.3, maxOutputTokens: 4_000, maxInputTokens: 30_000 };
export const CAST_MAX = 20;
export const SEEDS_MAX = 40;
const CAPS = { tensions: 30, facts: 50, events: 40, knowledge: 40 } as const;
/** Links that say where someone is or how places lie, which make no pattern of their own. */
const SETTING_LINKS = new Set(["located_at", "lives_at", "part_of", "connected_to", "knows"]);

type RefKind = "c" | "t" | "f" | "v" | "k";
export interface Digest {
  input: SeedInput;
  refs: Map<string, { kind: RefKind; id: string }>;
}

const spread = <T>(items: T[], n: number): T[] => (items.length <= n ? items : Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))]));

/** What the model reads of the world: the most-named people, and the records that involve them, each under a ref. */
export function seedDigest(state: WorldState, mentions: Map<string, number>, order: Map<string, number>, labels: Map<string, string>, workTitles: string): Digest {
  const castIds = Object.values(state.entities)
    .filter((e) => e.status === "active" && e.kind === "character")
    .sort((a, b) => (mentions.get(b.id) ?? 0) - (mentions.get(a.id) ?? 0) || a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
    .slice(0, CAST_MAX)
    .map((e) => e.id);
  const cast = new Set(castIds);
  const refs: Digest["refs"] = new Map();
  const name = (id: string | null) => (id ? (state.entities[resolveEntity(state, id) ?? id]?.name ?? "someone") : "someone");
  const involves = (ids: (string | null)[]) => ids.some((x) => x && cast.has(resolveForFacts(state, x) ?? ""));
  const line = (kind: RefKind, id: string, n: number, rest: string) => {
    refs.set(`${kind}${n}`, { kind, id });
    return `${kind}${n} | ${rest}`;
  };
  const place = (at: string) => order.get(at) ?? Number.MAX_SAFE_INTEGER;
  const tensions = Object.entries(state.tensions)
    .filter(([, t]) => involves(t.parties))
    .slice(0, CAPS.tensions)
    .map(([id, t], i) => line("t", id, i + 1, `${t.nature} | ${t.parties.map(name).join(", ")} | ${t.stake}`));
  const facts = Object.entries(state.facts)
    .filter(([, f]) => !SETTING_LINKS.has(f.link) && involves([f.subjectId, f.objectId, f.says]))
    .sort(([, a], [, b]) => Number(Boolean(b.says)) - Number(Boolean(a.says)) || place(a.at) - place(b.at))
    .slice(0, CAPS.facts)
    .map(([id, f], i) => line("f", id, i + 1, `${f.says ? `claim by ${name(f.says)}, not settled: ` : ""}${name(f.subjectId)} ${linkLabel(f.link, state.links)} ${name(f.objectId)}${f.until ? " (no longer)" : ""}${f.status === "disputed" ? " (disputed)" : ""}`));
  const events = spread(
    Object.entries(state.events)
      .filter(([, e]) => involves(e.participants))
      .sort(([ia, a], [ib, b]) => place(a.at) - place(b.at) || (ia < ib ? -1 : 1)),
    CAPS.events,
  ).map(([id, e], i) => line("v", id, i + 1, `${labels.get(e.at) ?? e.at} | ${e.summary} | ${e.participants.map(name).join(", ")}`));
  const knowledge = Object.entries(state.knowledge)
    .filter(([, k]) => involves([k.whoId, k.otherId]))
    .sort(([, a], [, b]) => Number(b.act !== "learns") - Number(a.act !== "learns") || place(a.at) - place(b.at))
    .slice(0, CAPS.knowledge)
    .map(([id, k], i) => line("k", id, i + 1, `${name(k.whoId)} ${k.act}${k.otherId ? ` ${k.act === "reveals" ? "to" : "from"} ${name(k.otherId)}` : ""}: ${k.what}`));
  const people = castIds.map((id, i) => line("c", id, i + 1, `${state.entities[id].name} | ${state.sheets[id]?.summary?.text ?? state.entities[id].description}`));
  return { input: { workTitles, cast: people, tensions, facts, events, knowledge }, refs };
}

export interface SeedsOptions extends StageOptions {
  dryRun?: boolean;
}

export async function siftSeeds(db: Db, options: SeedsOptions) {
  const { worldId } = options;
  const state = await currentState(db, worldId);
  const [{ columns }, mentionRows, works] = await Promise.all([
    loadColumns(db, worldId),
    db.selectFrom("entity").select(["id", "mention_count"]).where("world_id", "=", worldId).execute(),
    db.selectFrom("world_source").innerJoin("work", "work.id", "world_source.work_id").select("work.title").where("world_source.world_id", "=", worldId).orderBy("world_source.in_world_order").execute(),
  ]);
  const digest = seedDigest(
    state,
    new Map(mentionRows.map((r) => [r.id, r.mention_count])),
    new Map(columns.map((c, i) => [c.address, i])),
    new Map(columns.map((c) => [c.address, c.label])),
    works.map((w) => w.title).join(", "),
  );

  const { runId, report } = await runStage(db, STAGE, options, SEEDS_LIMITS, [{ id: seedPrompt.id, version: SEED_VERSION }], async (ctx) => {
    const failures: string[] = [];
    const refused: { premise: string; reason: string }[] = [];
    const proposed: OperationBody[] = [];
    // Nothing to sift in a world with fewer than two records: no call is paid for.
    const records = digest.input.tensions.length + digest.input.facts.length + digest.input.events.length + digest.input.knowledge.length;
    if (records >= 2) {
      const result = await ctx.call(seedPrompt, digest.input, "sift");
      if (!result.ok) failures.push(result.error);
      else {
        const consider = (s: (typeof result.output.seeds)[number]) => {
          const premise = s.premise.trim();
          const refuse = (reason: string) => void refused.push({ premise: premise.slice(0, 80), reason });
          const refOf = (ref: string) => digest.refs.get(ref.trim());
          const people = [...new Set(s.people.map(refOf).flatMap((r) => (r?.kind === "c" ? [r.id] : [])))];
          const on = [...new Set(s.restsOn.map(refOf).flatMap((r) => (r && r.kind !== "c" ? [`${r.kind}:${r.id}`] : [])))].map((x) => ({ kind: x[0] as RefKind, id: x.slice(2) }));
          const of = (kind: RefKind) => on.filter((r) => r.kind === kind).map((r) => r.id).slice(0, SEED_REFS_MAX);
          if (!premise || premise.length > SEED_PREMISE_MAX) return void refuse(premise ? `the premise is over ${SEED_PREMISE_MAX} characters` : "no premise");
          const flags = checkText(premise);
          if (flags.length) return void refuse(`its words read as aimed at a model (${flags.join(", ")})`);
          const named = namesIn(state, premise);
          if (named.unknown.length) return void refuse(`it names ${named.unknown.join(", ")}, who is not in the world`);
          // The seed is about everyone its premise names, as well as those the model listed.
          const entities = [...new Set([...people, ...named.known])].slice(0, PARTICIPANTS_MAX);
          if (!entities.length) return void refuse("it is about no one in the list");
          if (on.length < 2) return void refuse("it rests on fewer than two records of the list");
          const [facts, events, knowledge, tensions] = [of("f"), of("v"), of("k"), of("t")];
          const passages = [
            ...new Set([
              ...tensions.flatMap((id) => state.tensions[id].passages),
              ...facts.flatMap((id) => state.facts[id].passages),
              ...events.flatMap((id) => state.events[id].passages),
              ...knowledge.flatMap((id) => state.knowledge[id].passages),
            ]),
          ].slice(0, PASSAGES_MAX);
          proposed.push({ kind: "seed.add", seedId: randomUUID(), pattern: s.pattern, premise, entities, facts, events, knowledge, tensions, passages, status: "proposed" });
        };
        result.output.seeds.forEach(consider);
      }
    }
    const summary = { records, asked: proposed.length + refused.length, failures, refused };
    if (options.dryRun) return { ...summary, proposed: proposed.length, stored: 0, bodies: proposed };
    // Written under the world lock: a seed with the same pattern about the same people as one the world holds (a hidden one
    // included) is not proposed again, and a world holds a bounded number.
    const appended = await db.transaction().execute(async (trx) => {
      await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
      const now = replay(await loadOperations(trx, worldId));
      const held = new Set(Object.values(now.seeds ?? {}).map((s) => `${s.pattern}|${[...s.entities].sort().join(",")}`));
      const room = Math.max(0, SEEDS_MAX - Object.keys(now.seeds ?? {}).length);
      const bodies = proposed.filter((b) => b.kind === "seed.add" && !held.has(`${b.pattern}|${[...b.entities].sort().join(",")}`)).slice(0, room);
      const result = await appendInTransaction(trx, worldId, bodies.map((body) => ({ body, layer: "extracted" as const, actor: STAGE })));
      if (result.applied.length) await projectInTransaction(trx, worldId);
      return result;
    });
    return { ...summary, refused: [...refused, ...appended.rejected.map((r) => ({ premise: "operation", reason: r.reason }))], proposed: proposed.length, stored: appended.applied.length, bodies: [] as OperationBody[] };
  });
  return { runId, ...report };
}
