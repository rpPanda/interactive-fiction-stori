// Facts, events and knowledge as the viewer reads them, and the world as it stands after any part. Server code only.
import type { Db } from "@/src/db";
import { CORE_LINKS } from "@/src/world/operations";
import { loadColumns, type Column } from "./map";

export interface FactRow {
  id: string;
  subjectId: string;
  subject: string;
  link: string;
  label: string;
  objectId: string;
  object: string;
  says: { id: string; name: string } | null;
  certainty: string;
  status: string;
  note: string;
  /** Column positions across the world's books: where it starts, and where it stops (null while it holds). */
  from: number;
  until: number | null;
  passages: string[];
  quote: string;
}

/** Facts in book order, optionally only those naming one entity. */
export async function loadFacts(db: Db, worldId: string, entityId?: string) {
  const { columns, columnOf } = await loadColumns(db, worldId);
  const partOf = new Map(columns.map((c, i) => [c.id, i]));
  const position = (divisionId: string | null) => (divisionId ? partOf.get(columnOf.get(divisionId) ?? "") : undefined);
  let q = db
    .selectFrom("world_fact as f")
    .innerJoin("entity as s", (j) => j.onRef("s.world_id", "=", "f.world_id").onRef("s.id", "=", "f.subject_id"))
    .innerJoin("entity as o", (j) => j.onRef("o.world_id", "=", "f.world_id").onRef("o.id", "=", "f.object_id"))
    .leftJoin("entity as w", (j) => j.onRef("w.world_id", "=", "f.world_id").onRef("w.id", "=", "f.says_id"))
    .leftJoin("world_link as l", (j) => j.onRef("l.world_id", "=", "f.world_id").onRef("l.name", "=", "f.link"))
    .select([
      "f.id",
      "f.subject_id",
      "s.name as subject",
      "f.link",
      "l.label",
      "f.object_id",
      "o.name as object",
      "f.says_id",
      "w.name as says",
      "f.certainty",
      "f.status",
      "f.note",
      "f.division_id",
      "f.until_division_id",
      "f.passages",
      "f.quote",
      "f.book_order",
    ])
    .where("f.world_id", "=", worldId);
  if (entityId) q = q.where((eb) => eb.or([eb("f.subject_id", "=", entityId), eb("f.object_id", "=", entityId)]));
  const rows = await q.execute();
  const facts: FactRow[] = rows.flatMap((r) => {
    const from = position(r.division_id);
    if (from === undefined) return [];
    return [
      {
        id: r.id,
        subjectId: r.subject_id,
        subject: r.subject,
        link: r.link,
        label: (Object.hasOwn(CORE_LINKS, r.link) ? CORE_LINKS[r.link].label : undefined) ?? r.label ?? r.link.replace(/_/g, " "),
        objectId: r.object_id,
        object: r.object,
        says: r.says_id ? { id: r.says_id, name: r.says ?? "?" } : null,
        certainty: r.certainty,
        status: r.status,
        note: r.note,
        from,
        until: position(r.until_division_id) ?? null,
        passages: r.passages,
        quote: r.quote,
      },
    ];
  });
  const order = new Map(rows.map((r) => [r.id, r.book_order]));
  facts.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return { columns, facts };
}

/** A narrated fact holds after part `t` when it started at or before `t` and has not stopped by the end of `t`. */
export const holdsAfter = (f: FactRow, t: number) => !f.says && f.from <= t && (f.until === null || f.until > t);

export interface EventRow {
  id: string;
  column: number;
  summary: string;
  participants: { id: string; name: string }[];
  place: { id: string; name: string } | null;
  told: string;
  /** For an event told after the fact, once placed: the event it follows in the story, or null when it came before the book. */
  after: string | null;
  placed: boolean;
  passages: string[];
  quote: string;
}

/**
 * Events in story order: each event told after the fact goes straight after the event it follows (or before the book's
 * first event), and the rest keep the order the book tells them. An event not yet placed stays where it is told.
 */
export function storyOrder(events: EventRow[]): EventRow[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  const followers = new Map<string | null, EventRow[]>();
  const placed = (e: EventRow) => e.told === "recalled" && e.placed && (e.after === null || byId.has(e.after));
  for (const e of events) if (placed(e)) followers.set(e.after, [...(followers.get(e.after) ?? []), e]);
  const out: EventRow[] = [];
  const seen = new Set<string>();
  const visit = (e: EventRow) => {
    if (seen.has(e.id)) return;
    seen.add(e.id);
    out.push(e);
    for (const f of followers.get(e.id) ?? []) visit(f);
  };
  for (const f of followers.get(null) ?? []) visit(f);
  for (const e of events) if (!placed(e)) visit(e);
  // Anything left hangs off a loop or an event that is gone: keep it, in the order told.
  for (const e of events) visit(e);
  return out;
}

/** Events in the order the book tells them: by part, then by the paragraph that shows them. */
export async function loadEvents(db: Db, worldId: string) {
  const { columns, columnOf } = await loadColumns(db, worldId);
  const order = new Map(columns.map((c, i) => [c.id, i]));
  const rows = await db
    .selectFrom("world_event as e")
    .select(["e.id", "e.division_id", "e.summary", "e.participants", "e.place_id", "e.told", "e.after_id", "e.placed", "e.passages", "e.quote", "e.book_order as position"])
    .where("e.world_id", "=", worldId)
    .execute();
  const ids = [...new Set(rows.flatMap((r) => [...r.participants, ...(r.place_id ? [r.place_id] : [])]))];
  const names = new Map(
    ids.length ? (await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "in", ids).execute()).map((e) => [e.id, e.name]) : [],
  );
  const events: EventRow[] = rows.flatMap((r) => {
    const column = order.get(columnOf.get(r.division_id) ?? "");
    if (column === undefined) return [];
    return [
      {
        id: r.id,
        column,
        summary: r.summary,
        participants: r.participants.filter((p) => names.has(p)).map((p) => ({ id: p, name: names.get(p)! })),
        place: r.place_id && names.has(r.place_id) ? { id: r.place_id, name: names.get(r.place_id)! } : null,
        told: r.told,
        after: r.after_id,
        placed: r.placed,
        passages: r.passages,
        quote: r.quote,
      },
    ];
  });
  const at = new Map(rows.map((r) => [r.id, r.position]));
  events.sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  return { columns, events };
}

export interface KnowledgeRow {
  id: string;
  column: number;
  whoId: string;
  who: string;
  act: string;
  what: string;
  other: { id: string; name: string } | null;
  passages: string[];
  quote: string;
}

/** Who learns, reveals or conceals what, in book order; optionally only what one character knows or tells. */
export async function loadKnowledge(db: Db, worldId: string, entityId?: string) {
  const { columns, columnOf } = await loadColumns(db, worldId);
  const order = new Map(columns.map((c, i) => [c.id, i]));
  let q = db
    .selectFrom("world_knowledge as k")
    .innerJoin("entity as w", (j) => j.onRef("w.world_id", "=", "k.world_id").onRef("w.id", "=", "k.who_id"))
    .leftJoin("entity as o", (j) => j.onRef("o.world_id", "=", "k.world_id").onRef("o.id", "=", "k.other_id"))
    .select(["k.id", "k.division_id", "k.who_id", "w.name as who", "k.act", "k.what", "k.other_id", "o.name as other", "k.passages", "k.quote", "k.book_order as position"])
    .where("k.world_id", "=", worldId);
  if (entityId) q = q.where((eb) => eb.or([eb("k.who_id", "=", entityId), eb("k.other_id", "=", entityId)]));
  const rows = await q.execute();
  const items: KnowledgeRow[] = rows.flatMap((r) => {
    const column = order.get(columnOf.get(r.division_id) ?? "");
    if (column === undefined) return [];
    return [
      {
        id: r.id,
        column,
        whoId: r.who_id,
        who: r.who,
        act: r.act,
        what: r.what,
        other: r.other_id ? { id: r.other_id, name: r.other ?? "?" } : null,
        passages: r.passages,
        quote: r.quote,
      },
    ];
  });
  const at = new Map(rows.map((r) => [r.id, r.position]));
  items.sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  return { columns, items };
}

/** Facts about where people are, kept apart from the rest when the world is shown at a point in time. */
export const WHEREABOUTS = new Set(["located_at", "lives_at"]);

/** The world after part `t`: narrated facts that hold, where everyone is, what has become known. */
export async function worldAfter(db: Db, worldId: string, t: number) {
  const [{ columns, facts }, { items }] = await Promise.all([loadFacts(db, worldId), loadKnowledge(db, worldId)]);
  const holding = facts.filter((f) => holdsAfter(f, t));
  return {
    column: columns[t] as Column | undefined,
    whereabouts: holding.filter((f) => WHEREABOUTS.has(f.link)),
    ties: holding.filter((f) => !WHEREABOUTS.has(f.link)),
    ended: facts.filter((f) => !f.says && f.until === t),
    claims: facts.filter((f) => f.says && f.from <= t),
    knowledge: items.filter((k) => k.column <= t),
  };
}
