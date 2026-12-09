// What a place's page gathers from the world's facts and events: who is found there, who it belongs to, where it sits, and
// which other entries may be the same place. Server code only.
import type { Db } from "@/src/db";
import { loadEvents, loadFacts, type EventRow, type FactRow } from "./facts";

export interface FoundThere {
  id: string;
  name: string;
  /** How the book puts them there, in the order it matters: "owner", "lives there", "is there". */
  roles: string[];
  /** Positions in the book's parts where it shows them there, in order. */
  parts: number[];
}

const ROLE: Record<string, { role: string; rank: number }> = {
  owns: { role: "owner", rank: 0 },
  lives_at: { role: "lives there", rank: 1 },
  located_at: { role: "is there", rank: 2 },
};

const stated = (f: FactRow) => !f.says && f.status === "accepted";

/**
 * The people the book puts at a place, from facts that someone owns, lives at or is at it and from events that happen
 * there, in the order of where each first appears. `isPerson` tells characters from the things a fact may also place.
 */
export function gatherFoundThere(placeId: string, facts: FactRow[], events: EventRow[], isPerson: (id: string) => boolean): FoundThere[] {
  const found = new Map<string, { name: string; roles: Map<string, number>; parts: Set<number> }>();
  const at = (id: string, name: string) => {
    const entry = found.get(id) ?? { name, roles: new Map(), parts: new Set() };
    found.set(id, entry);
    return entry;
  };
  for (const f of facts) {
    const role = ROLE[f.link];
    if (!role || !stated(f) || f.objectId !== placeId || !isPerson(f.subjectId)) continue;
    const entry = at(f.subjectId, f.subject);
    entry.roles.set(role.role, role.rank);
    entry.parts.add(f.from);
    if (f.until !== null) entry.parts.add(f.until);
  }
  for (const e of events) {
    if (e.place?.id !== placeId) continue;
    for (const p of e.participants) {
      if (!isPerson(p.id)) continue;
      const entry = at(p.id, p.name);
      if (!entry.roles.size) entry.roles.set("is there", ROLE.located_at.rank);
      entry.parts.add(e.column);
    }
  }
  return [...found]
    .map(([id, e]) => ({
      id,
      name: e.name,
      roles: [...e.roles].sort((a, b) => a[1] - b[1]).map(([role]) => role),
      parts: [...e.parts].sort((a, b) => a - b),
    }))
    .sort((a, b) => a.parts[0] - b.parts[0] || a.name.localeCompare(b.name));
}

/** Numbers as a person would write them in a line: 8, 42–45, 52. */
export function numberRanges(numbers: number[]): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (sorted[j + 1] === sorted[j] + 1) j += 1;
    out.push(j > i ? `${sorted[i]}–${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return out.join(", ");
}

/** Who a place belongs to as the book leaves it: the narrated owners whose ownership has not ended. */
export function ownersOf(placeId: string, facts: FactRow[]): { id: string; name: string; passages: string[] }[] {
  const owners = new Map<string, { id: string; name: string; passages: string[] }>();
  for (const f of facts) {
    if (f.link !== "owns" || f.objectId !== placeId || !stated(f) || f.until !== null) continue;
    const had = owners.get(f.subjectId);
    owners.set(f.subjectId, { id: f.subjectId, name: f.subject, passages: [...new Set([...(had?.passages ?? []), ...f.passages])] });
  }
  return [...owners.values()];
}

/** The places this one is part of, and the places that are part of it, from the narrated part_of facts that still hold. */
export function placeLinks(placeId: string, facts: FactRow[]) {
  const holding = facts.filter((f) => f.link === "part_of" && stated(f) && f.until === null);
  return {
    within: holding.filter((f) => f.subjectId === placeId).map((f) => ({ id: f.objectId, name: f.object, from: f.from, passages: f.passages })),
    parts: holding.filter((f) => f.objectId === placeId).map((f) => ({ id: f.subjectId, name: f.subject, from: f.from, passages: f.passages })),
  };
}

export interface PlaceBrief {
  id: string;
  name: string;
  aliases: string[];
  mentions: number;
  /** The place it is part of, if the book says so. */
  parent: string | null;
  owners: string[];
}

export interface PossiblySame {
  a: PlaceBrief;
  b: PlaceBrief;
  why: string;
}

const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/^the\s+/, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Pairs of places that may be one: two entries with the same name, one going by the other's name, or entries one of which
 * lies in the other (or both in the same larger place) with an owner in common. Only a suggestion; the author decides.
 */
export function possiblySame(places: PlaceBrief[]): PossiblySame[] {
  const out: PossiblySame[] = [];
  for (let i = 0; i < places.length; i++) {
    for (let j = i + 1; j < places.length; j++) {
      const [a, b] = places[i].mentions >= places[j].mentions ? [places[i], places[j]] : [places[j], places[i]];
      const [nameA, nameB] = [plain(a.name), plain(b.name)];
      const goesBy = (x: PlaceBrief, other: string) => x.aliases.some((alias) => plain(alias) === other);
      if (nameA && nameA === nameB) out.push({ a, b, why: "They have the same name." });
      else if (goesBy(a, nameB) || goesBy(b, nameA)) out.push({ a, b, why: "One of them goes by the other’s name." });
      else if (a.owners.some((o) => b.owners.includes(o)) && (a.parent === b.id || b.parent === a.id || (a.parent !== null && a.parent === b.parent))) {
        out.push({ a, b, why: "One lies in the other, or both in the same place, and they have the same owner." });
      }
    }
  }
  return out;
}

/** Every pair of places in the world that may be one. */
export async function placePairs(db: Db, worldId: string): Promise<PossiblySame[]> {
  const [places, aliases, { facts }] = await Promise.all([
    db.selectFrom("entity").select(["id", "name", "mention_count"]).where("world_id", "=", worldId).where("kind", "=", "place").where("status", "=", "active").execute(),
    db.selectFrom("entity_alias").select(["entity_id", "alias"]).where("world_id", "=", worldId).execute(),
    loadFacts(db, worldId),
  ]);
  const ids = new Set(places.map((p) => p.id));
  const aliasesOf = new Map<string, string[]>();
  for (const a of aliases) aliasesOf.set(a.entity_id, [...(aliasesOf.get(a.entity_id) ?? []), a.alias]);
  const briefs = places.map((p) => ({
    id: p.id,
    name: p.name,
    aliases: aliasesOf.get(p.id) ?? [],
    mentions: p.mention_count,
    parent: placeLinks(p.id, facts).within.find((w) => ids.has(w.id))?.id ?? null,
    owners: ownersOf(p.id, facts).map((o) => o.id),
  }));
  return possiblySame(briefs);
}

/** What the book puts at one place, from the world's facts and events. */
export async function getFoundThere(db: Db, worldId: string, placeId: string) {
  const [{ columns, facts }, { events }] = await Promise.all([loadFacts(db, worldId, placeId), loadEvents(db, worldId)]);
  const here = events.filter((e) => e.place?.id === placeId);
  const involved = [...new Set([...facts.flatMap((f) => [f.subjectId, f.objectId]), ...here.flatMap((e) => e.participants.map((p) => p.id))])];
  const people = new Set(
    involved.length
      ? (await db.selectFrom("entity").select("id").where("world_id", "=", worldId).where("id", "in", involved).where("kind", "=", "character").where("status", "=", "active").execute()).map((e) => e.id)
      : [],
  );
  return { columns, facts, found: gatherFoundThere(placeId, facts, here, (id) => people.has(id)) };
}
