// The quality report's measures, and the sample a person checks for precision. Server code only.
import { createHash } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { STAGE as FACTS, type FactsRunReport } from "@/src/builder/facts/run";
import { STAGE as RELATIONSHIPS, type RelationshipRunReport } from "@/src/builder/relationships/run";
import { REVIEWED_STAGES } from "@/src/builder/extract/review";
import { linkLabel, standingWords } from "@/src/world/describe";
import type { Standing } from "@/src/world/operations";
import { snapshotToken, type WorldState } from "@/src/world/reducer";
import { loadColumns } from "./map";

/** What a person checks, and how many of each per book in a world's sample: up to 50 accepted facts, as W2 asks. */
export const SAMPLE = { fact: 50, moment: 15, event: 8, knowledge: 7 } as const;
export type SampleKind = keyof typeof SAMPLE;
export const SAMPLE_KINDS = Object.keys(SAMPLE) as SampleKind[];

export interface SampleItem {
  kind: SampleKind;
  id: string;
  claim: string;
  quote: string;
  passage: string | null;
  passageText: string;
  /** The record's fingerprint now; a verdict given to another fingerprint is stale. */
  token: string;
}

/** A fixed pseudo-random order for a world: the same sample every time, different for every world. */
const rank = (worldId: string, id: string) => createHash("sha256").update(`${worldId}:${id}`).digest("hex");

/** The record a sample item stands for, as it is now, for its fingerprint. */
export function sampleRecord(state: WorldState, kind: SampleKind, id: string): unknown {
  return kind === "fact" ? state.facts[id] : kind === "moment" ? state.interactions[id] : kind === "event" ? state.events[id] : state.knowledge[id];
}

/** The world's sample: a fixed draw from what the world now holds, each item in words with its evidence. */
export async function getSample(db: Db, worldId: string, state: WorldState): Promise<SampleItem[]> {
  const names = new Map((await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).execute()).map((e) => [e.id, e.name]));
  const name = (id: string | null) => (id ? (names.get(id) ?? "someone") : "");
  // Per book: each record belongs to the book its part is in.
  const division = new Map((await db.selectFrom("division").innerJoin("world_source", "world_source.work_id", "division.work_id").innerJoin("work", "work.id", "division.work_id").select(["division.id", "work.slug"]).where("world_source.world_id", "=", worldId).execute()).map((d) => [d.id, d.slug]));
  const bookOf = (divisionId: string) => division.get(divisionId) ?? "";
  const pick = <T extends { id: string; division_id: string }>(rows: T[], n: number) =>
    [...new Set(rows.map((r) => bookOf(r.division_id)))].flatMap((book) =>
      rows
        .filter((r) => bookOf(r.division_id) === book)
        .sort((a, b) => (rank(worldId, a.id) < rank(worldId, b.id) ? -1 : 1))
        .slice(0, n),
    );

  const [facts, moments, events, knowledge] = await Promise.all([
    // Accepted facts only: claims never count as true, and a disputed fact is already in doubt.
    db
      .selectFrom("world_fact")
      .select(["id", "division_id", "subject_id", "link", "object_id", "says_id", "passages", "quote"])
      .where("world_id", "=", worldId)
      .where("says_id", "is", null)
      .where("status", "=", "accepted")
      .execute(),
    db.selectFrom("relationship_interaction").select(["id", "division_id", "from_id", "toward_id", "standings", "summary", "passages", "quote"]).where("world_id", "=", worldId).execute(),
    db.selectFrom("world_event").select(["id", "division_id", "summary", "passages", "quote"]).where("world_id", "=", worldId).execute(),
    db.selectFrom("world_knowledge").select(["id", "division_id", "who_id", "act", "what", "other_id", "passages", "quote"]).where("world_id", "=", worldId).execute(),
  ]);
  const items: Omit<SampleItem, "passageText" | "token">[] = [
    ...pick(facts, SAMPLE.fact).map((f) => ({
      kind: "fact" as const,
      id: f.id,
      claim: `${f.says_id ? `${name(f.says_id)} says that ` : ""}${name(f.subject_id)} ${linkLabel(f.link, {})} ${name(f.object_id)}.`,
      quote: f.quote,
      passage: f.passages[0] ?? null,
    })),
    ...pick(moments, SAMPLE.moment).map((m) => ({
      kind: "moment" as const,
      id: m.id,
      claim: `${name(m.from_id)} ${standingWords(m.standings as unknown as Standing[])} ${name(m.toward_id)}: ${m.summary}`,
      quote: m.quote,
      passage: m.passages[0] ?? null,
    })),
    ...pick(events, SAMPLE.event).map((e) => ({ kind: "event" as const, id: e.id, claim: e.summary, quote: e.quote, passage: e.passages[0] ?? null })),
    ...pick(knowledge, SAMPLE.knowledge).map((k) => ({
      kind: "knowledge" as const,
      id: k.id,
      claim: `${name(k.who_id)} ${k.act}${k.other_id ? ` ${k.act === "reveals" ? "to" : "from"} ${name(k.other_id)}` : ""}: ${k.what}`,
      quote: k.quote,
      passage: k.passages[0] ?? null,
    })),
  ];
  const addresses = items.flatMap((i) => (i.passage ? [i.passage] : []));
  const texts = new Map(
    addresses.length ? (await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute()).map((b) => [b.address!, b.text]) : [],
  );
  return items.map((i) => ({ ...i, passageText: i.passage ? (texts.get(i.passage) ?? "") : "", token: snapshotToken(sampleRecord(state, i.kind, i.id)) }));
}

/** Verdicts given so far, keyed by kind and ID, with the fingerprint each was given to. */
export async function getChecks(db: Db, worldId: string) {
  const rows = await db.selectFrom("sample_check").select(["item_kind", "item_id", "snapshot", "holds", "note"]).where("world_id", "=", worldId).execute();
  return new Map(rows.map((r) => [`${r.item_kind}:${r.item_id}`, { holds: r.holds, note: r.note, token: (r.snapshot as { token?: string }).token ?? "" }]));
}

/** Precision per kind: of the sampled items checked against their current fingerprint, the share that hold. */
export function precisionOf(sample: SampleItem[], checks: Awaited<ReturnType<typeof getChecks>>) {
  return Object.fromEntries(
    SAMPLE_KINDS.map((kind) => {
      const mine = sample.filter((i) => i.kind === kind);
      const verdicts = mine.map((i) => checks.get(`${kind}:${i.id}`)).filter((c, k) => c && c.token === mine[k].token) as { holds: boolean }[];
      const holds = verdicts.filter((v) => v.holds).length;
      return [kind, { sampled: mine.length, checked: verdicts.length, holds, precision: verdicts.length ? holds / verdicts.length : null }];
    }),
  ) as Record<SampleKind, { sampled: number; checked: number; holds: number; precision: number | null }>;
}

/** The measures the page computes itself: pass rates and judge verdicts per stage, open flags, coverage, cost and time. */
export async function getQuality(db: Db, worldId: string) {
  const runs = await db
    .selectFrom("builder_run")
    .select(["id", "stage", "report", "created_at"])
    .where("world_id", "=", worldId)
    .where("report", "is not", null)
    .orderBy("created_at")
    .execute();
  const rel = runs.filter((r) => r.stage === RELATIONSHIPS).map((r) => r.report as unknown as RelationshipRunReport);
  const facts = runs.filter((r) => r.stage === FACTS).map((r) => r.report as unknown as FactsRunReport);
  const sum = <T>(list: T[], f: (x: T) => number) => list.reduce((n, x) => n + (f(x) ?? 0), 0);
  const stages = [
    {
      stage: "Relationships",
      runs: rel.length,
      proposed: sum(rel, (r) => r.proposed),
      accepted: sum(rel, (r) => r.accepted),
      flagged: sum(rel, (r) => r.flagged),
      rejected: sum(rel, (r) => r.rejected),
      supports: sum(rel, (r) => r.judge.supports),
      partly: sum(rel, (r) => r.judge.partly),
      no: sum(rel, (r) => r.judge.no),
    },
    ...(["fact", "event", "knowledge"] as const).map((k) => ({
      stage: k === "fact" ? "Facts" : k === "event" ? "Events" : "Knowledge",
      runs: facts.length,
      proposed: sum(facts, (r) => r.byKind[k].proposed),
      accepted: sum(facts, (r) => r.byKind[k].accepted),
      flagged: sum(facts, (r) => r.byKind[k].flagged),
      rejected: sum(facts, (r) => r.byKind[k].rejected),
      supports: null,
      partly: null,
      no: null,
    })),
  ];
  const judgeFacts = { supports: sum(facts, (r) => r.judge.supports), partly: sum(facts, (r) => r.judge.partly), no: sum(facts, (r) => r.judge.no) };
  const coverage = facts.flatMap((r) => r.coverage).sort((a, b) => a.perThousand - b.perThousand);
  const flags = await db
    .selectFrom("proposal")
    .select(["stage", sql<string>`coalesce(payload->>'kind', 'moment')`.as("kind"), (eb) => eb.fn.countAll<number>().as("n")])
    .where("world_id", "=", worldId)
    .where("stage", "in", REVIEWED_STAGES)
    .where("status", "=", "flagged")
    .groupBy(["stage", sql`coalesce(payload->>'kind', 'moment')`])
    .execute();
  const cost = await db
    .selectFrom("model_call")
    .innerJoin("builder_run", "builder_run.id", "model_call.run_id")
    .select(["builder_run.stage", sql<string>`coalesce(sum(model_call.cost_usd), 0)`.as("usd"), sql<number>`count(*)::int`.as("calls")])
    .where("builder_run.world_id", "=", worldId)
    .groupBy("builder_run.stage")
    .execute();
  const seconds = runs.reduce((n, r) => n + Number((r.report as { wallSeconds?: number }).wallSeconds ?? 0), 0);
  const quality = [...runs].reverse().find((r) => r.stage === "quality");
  const { columns } = await loadColumns(db, worldId);
  return {
    stages,
    judgeFacts,
    coverage,
    partCount: columns.length,
    flags: flags.map((f) => ({ kind: f.kind, n: Number(f.n) })),
    cost: cost.map((c) => ({ stage: c.stage, usd: Number(c.usd), calls: c.calls })),
    seconds,
    recall: quality ? { at: quality.created_at, report: quality.report as unknown as QualityRunReport } : null,
  };
}

/** What npm run quality saves. */
export interface QualityRunReport {
  books: {
    work: string;
    entities: { recall: number; majorRecall: number; keyed: number; missing: string[] };
    relationships: { recall: number; keyed: number; missing: string[] } | null;
    facts: { recall: number; keyed: number; missing: string[] } | null;
  }[];
}
