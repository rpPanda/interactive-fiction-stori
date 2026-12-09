// Relationships as the viewer reads them: interactions in book order, and where each pair stands at any part. Server code only.
import type { Db } from "@/src/db";
import { sql } from "kysely";
import { quoteStart } from "@/src/builder/relationships/check";
import { AXES, type Axis, type Standing } from "@/src/world/operations";
import { loadColumns, type Column, type MapRow } from "./map";

export interface InteractionRow {
  id: string;
  fromId: string;
  towardId: string;
  columnId: string;
  at: string;
  summary: string;
  standings: Standing[];
  passages: string[];
  quote: string;
  certainty: "stated" | "implied";
}

/**
 * A world's interactions in book order, each placed in its column: by paragraph, then where the quote starts in it, then
 * the order they were recorded in. Optionally only those of one character, or of one pair.
 */
export async function loadInteractions(db: Db, worldId: string, only?: { entityId: string; otherId?: string }) {
  const { columns, columnOf } = await loadColumns(db, worldId);
  let query = db
    .selectFrom("relationship_interaction as ri")
    .innerJoin("division", "division.id", "ri.division_id")
    .innerJoin("world_source", (j) => j.onRef("world_source.work_id", "=", "division.work_id").on("world_source.world_id", "=", worldId))
    .leftJoin("block", "block.id", "ri.block_id")
    .select([
      "ri.id",
      "ri.from_id",
      "ri.toward_id",
      "ri.division_id",
      "ri.block_id",
      "division.address",
      "ri.summary",
      "ri.standings",
      "ri.passages",
      "ri.quote",
      "ri.certainty",
      "block.text as block_text",
      sql<string | null>`(select min(o.seq) from operation o where o.world_id = ri.world_id and o.kind = 'relationship.interact' and o.payload->>'interactionId' = ri.id::text)`.as("seq"),
    ])
    .where("ri.world_id", "=", worldId);
  if (only?.otherId) {
    const [a, b] = [only.entityId, only.otherId];
    query = query.where((eb) => eb.or([eb.and([eb("ri.from_id", "=", a), eb("ri.toward_id", "=", b)]), eb.and([eb("ri.from_id", "=", b), eb("ri.toward_id", "=", a)])]));
  } else if (only) {
    query = query.where((eb) => eb.or([eb("ri.from_id", "=", only.entityId), eb("ri.toward_id", "=", only.entityId)]));
  }
  const fetched = await query
    .orderBy("world_source.in_world_order")
    .orderBy("division.position")
    .orderBy("block.position", (o) => o.nullsLast())
    .execute();
  // Within one paragraph, the moment whose quote comes first comes first; ties go to the earlier operation.
  const startOf = (r: (typeof fetched)[number]) => {
    const at = r.block_text ? quoteStart(r.quote, r.block_text) : -1;
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  const rank = new Map(fetched.map((r, i) => [r.id, i]));
  const rows = [...fetched].sort((x, y) => {
    const sameParagraph = rank.get(x.id)! - rank.get(y.id)!;
    if (x.block_id !== y.block_id || x.division_id !== y.division_id) return sameParagraph;
    return startOf(x) - startOf(y) || Number(x.seq ?? 0) - Number(y.seq ?? 0);
  });
  const interactions: InteractionRow[] = rows.flatMap((r) => {
    const columnId = columnOf.get(r.division_id);
    if (!columnId) return [];
    return [
      {
        id: r.id,
        fromId: r.from_id,
        towardId: r.toward_id,
        columnId,
        at: r.address,
        summary: r.summary,
        standings: r.standings as unknown as Standing[],
        passages: r.passages,
        quote: r.quote,
        certainty: r.certainty as InteractionRow["certainty"],
      },
    ];
  });
  return { columns, interactions };
}

/** The two IDs of a pair in a fixed order, so A–B and B–A are one pair. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}.${b}` : `${b}.${a}`);

/** How many pairs of characters have a recorded moment. */
export async function countPairs(db: Db, worldId: string): Promise<number> {
  const row = await db
    .selectFrom("relationship_interaction")
    .select(sql<number>`count(distinct (least(from_id, toward_id), greatest(from_id, toward_id)))::int`.as("n"))
    .where("world_id", "=", worldId)
    .executeTakeFirst();
  return row?.n ?? 0;
}

/** One row per pair of characters, inked by how many interactions fall in each part. Counted in SQL: the chart needs no order. */
export async function getPairsMap(db: Db, worldId: string): Promise<{ columns: Column[]; rows: MapRow[] }> {
  const { columns, columnOf } = await loadColumns(db, worldId);
  const counts = await db
    .selectFrom("relationship_interaction")
    .select([
      sql<string>`least(from_id, toward_id)`.as("a"),
      sql<string>`greatest(from_id, toward_id)`.as("b"),
      "division_id",
      sql<number>`count(*)::int`.as("n"),
    ])
    .where("world_id", "=", worldId)
    .groupBy([sql`least(from_id, toward_id)`, sql`greatest(from_id, toward_id)`, "division_id"])
    .execute();
  const ids = [...new Set(counts.flatMap((c) => [c.a, c.b]))];
  const names = new Map(
    ids.length
      ? (await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "in", ids).execute()).map((e) => [e.id, e.name])
      : [],
  );
  const rows = new Map<string, MapRow>();
  for (const c of counts) {
    const column = columnOf.get(c.division_id);
    if (!column) continue;
    const key = `${c.a}.${c.b}`;
    const row = rows.get(key) ?? {
      id: key,
      name: [names.get(c.a) ?? "?", names.get(c.b) ?? "?"].sort().join(" and "),
      kind: "pair",
      description: "",
      mentions: 0,
      cells: new Map<string, number>(),
      status: [],
    };
    row.mentions += c.n;
    row.cells.set(column, (row.cells.get(column) ?? 0) + c.n);
    rows.set(key, row);
  }
  // Most interactions first: the relationships the book spends most time on.
  return { columns, rows: [...rows.values()].sort((x, y) => y.mentions - x.mentions || x.name.localeCompare(y.name)) };
}

export type Standings = Partial<Record<Axis, Standing["word"]>>;

/** Where one character stands toward the other after each interaction in turn: the latest word per axis wins. */
export function standingsOver(interactions: InteractionRow[], fromId: string, towardId: string) {
  const now: Standings = {};
  const arcs: Partial<Record<Axis, Standing["word"][]>> = {};
  for (const i of interactions) {
    if (i.fromId !== fromId || i.towardId !== towardId) continue;
    for (const s of i.standings) {
      (now as Record<string, string>)[s.axis] = s.word;
      const arc = (arcs[s.axis] ??= []);
      if (arc[arc.length - 1] !== s.word) arc.push(s.word);
    }
  }
  return { now, arcs };
}

/** Standings back as a list, in axis order. */
export const standingList = (now: Standings): Standing[] => AXES.flatMap((axis) => (now[axis] ? [{ axis, word: now[axis] } as Standing] : []));

/** A pair's interactions in book order, and the passages they cite. */
export async function getPair(db: Db, worldId: string, a: string, b: string) {
  const people = await db
    .selectFrom("entity")
    .select(["id", "name", "kind", "status", "description"])
    .where("world_id", "=", worldId)
    .where("id", "in", [a, b])
    .execute();
  const first = people.find((p) => p.id === a);
  const second = people.find((p) => p.id === b);
  if (!first || !second) return null;
  const { columns, interactions: mine } = await loadInteractions(db, worldId, { entityId: a, otherId: b });
  const addresses = [...new Set(mine.flatMap((i) => i.passages))];
  const blocks = addresses.length ? await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute() : [];
  return { first, second, columns, interactions: mine, texts: new Map(blocks.map((x) => [x.address!, x.text])) };
}

/** One character's pairs: the other character, how many interactions, and where each stands toward the other at the end. */
export async function getCharacterRelationships(db: Db, worldId: string, entityId: string) {
  const { interactions } = await loadInteractions(db, worldId, { entityId });
  const others = [...new Set(interactions.map((i) => (i.fromId === entityId ? i.towardId : i.fromId)))];
  if (!others.length) return [];
  const names = new Map(
    (await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "in", others).execute()).map((e) => [e.id, e.name]),
  );
  return others
    .map((other) => {
      const pair = interactions.filter((i) => i.fromId === other || i.towardId === other);
      return {
        id: other,
        name: names.get(other) ?? "?",
        count: pair.length,
        theirs: standingsOver(pair, other, entityId).now,
        mine: standingsOver(pair, entityId, other).now,
      };
    })
    .sort((x, y) => y.count - x.count || x.name.localeCompare(y.name));
}


/** Flagged interactions waiting for a person, with their parties followed through merges; most-named parties first. */
export async function getFlaggedInteractions(db: Db, worldId: string) {
  const rows = await db
    .selectFrom("proposal")
    .select(["id", "unit", "payload", "reason", "created_at"])
    .where("world_id", "=", worldId)
    .where("stage", "=", "relationships")
    .where("status", "=", "flagged")
    .execute();
  const entities = await db.selectFrom("entity").select(["id", "name", "status", "merged_into", "mention_count"]).where("world_id", "=", worldId).execute();
  const byId = new Map(entities.map((e) => [e.id, e]));
  const resolve = (id: string) => {
    let e = byId.get(id);
    for (let hops = 0; e?.status === "merged" && e.merged_into && hops < 20; hops++) e = byId.get(e.merged_into);
    return e?.status === "active" ? e : undefined;
  };
  return rows
    .flatMap((r) => {
      const p = r.payload as unknown as RelationshipProposalView;
      if (!p.body) return [];
      const from = resolve(p.body.fromId);
      const toward = resolve(p.body.towardId);
      if (!from || !toward || from.id === toward.id) return [];
      return [{ id: r.id, reason: r.reason ?? "", proposal: p, from, toward, weight: Math.min(from.mention_count, toward.mention_count) }];
    })
    .sort((a, b) => b.weight - a.weight || a.proposal.body!.at.localeCompare(b.proposal.body!.at));
}

/** The parts of a stored relationship proposal the viewer reads. */
export interface RelationshipProposalView {
  body: Omit<InteractionRow, "id" | "columnId"> | null;
  unitLabel: string;
  checks: { quote: string; names: string | null; judge: { verdict: string; reason: string } | null };
}
