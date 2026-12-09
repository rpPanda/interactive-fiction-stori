// Read-only tools over a pinned world, for agents. Every query takes a view, so the same view always gets the same answer.
//
// The view fixes the world at one seq of its log (a snapshot, never the live projection) and may narrow it:
// - asOf, a part of the book (a division address; a paragraph address counts as its part). Nothing placed in a later
//   part is shown: facts, events, knowledge, moments, seats, tensions, a sheet line whose passages all lie later, and
//   paragraphs. The part itself and everything before it stay.
// - knower, an entity ID. Facts, events, moments and knowledge are cut to what that character could know:
//   knowledge a character holds is every record of theirs (learns, reveals, conceals) and every reveal made to them;
//   a fact, event or moment is known to them when they are party to it (subject, object, teller, participant, one side),
//   or when a record they hold shares a passage with it. Entities, rules and tensions are not cut, and nor is text asked
//   for by address (world_passages); world_search leaves paragraphs out, since a paragraph is what the narrator saw.
// Output is capped in characters; every string that came from the book or the world is wrapped with asData.
import { tool } from "ai";
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { asData as d } from "@/src/story/untrusted";
import { loadColumns } from "@/src/viewer/map";
import { CORE_LINKS } from "@/src/world/operations";
import { locator } from "@/src/world/projection";
import { linkType, resolveEntity, resolveForFacts, storyOrderOf, type WorldState } from "@/src/world/reducer";
import { snapshotAt, type WorldSnapshot } from "@/src/world/snapshot";

export interface WorldView {
  worldId: string;
  seq: number;
  /** A part of the book, by address. Nothing later is shown. */
  asOf?: string;
  /** An entity ID. Facts and knowledge are cut to what this character could know. */
  knower?: string;
}

/** Characters one tool call may return. */
export const MAX_CHARS = 8000;
const PASSAGE_CHARS = 1500;
const SEARCH_LIMIT = 8;
const STAYS = new Set(["located_at", "lives_at"]);
const STAY_WARNING = "An open stay: the book never says it ended, so do not read where they are now from it.";
const STOP = new Set(["the", "and", "for", "was", "with", "that", "this", "from", "his", "her", "had", "are", "who", "what", "where", "when", "how", "not", "but", "did", "does", "have", "has", "were", "been", "into", "about", "they", "them", "their", "there", "which", "would", "could"]);

interface Span {
  first: number;
  last: number;
}

interface Book {
  snapshot: WorldSnapshot;
  /** The columns (chapters, stories) each part of the book covers, first to last, by division address. */
  spans: Map<string, Span>;
  /** Records in book order, 1, 2, 3… */
  rank: Map<string, number>;
}

const BOOKS_MAX = 4;
const books = new Map<string, Book>();

/** A snapshot placed in the book: where each part and each record falls. Kept per isolate. */
async function openBook(db: Db, worldId: string, seq: number): Promise<Book> {
  const key = `${worldId}:${seq}`;
  const hit = books.get(key);
  if (hit) return hit;
  const snapshot = await snapshotAt(db, worldId, seq);
  const { state } = snapshot;
  const { columns, columnOf, divisions } = await loadColumns(db, worldId);
  const index = new Map(columns.map((c, i) => [c.id, i]));
  const byId = new Map(divisions.map((x) => [x.id, x]));
  const spans = new Map<string, Span>();
  for (const division of divisions) {
    const i = index.get(columnOf.get(division.id) ?? "");
    if (i === undefined) continue;
    for (let at: typeof division | undefined = division; at; at = at.parent_id ? byId.get(at.parent_id) : undefined) {
      const span = spans.get(at.address);
      spans.set(at.address, span ? { first: Math.min(span.first, i), last: Math.max(span.last, i) } : { first: i, last: i });
    }
  }
  const records = [state.interactions, state.facts, state.events, state.knowledge].flatMap((group) => Object.entries(group).map(([id, r]) => ({ id, at: r.at, passages: r.passages, quote: r.quote })));
  const place = await locator(db, worldId, records.flatMap((r) => r.passages.slice(0, 1)), new Map());
  const book = { snapshot, spans, rank: place.rank(records) };
  books.set(key, book);
  while (books.size > BOOKS_MAX) books.delete(books.keys().next().value!);
  return book;
}

const partOf = (address: string) => address.replace(/\/p\d+$/, "");

/** The view applied: what is shown, and to whom. */
interface Lens {
  state: WorldState;
  mentions: Record<string, number>;
  rank: (id: string) => number;
  span: (address: string) => Span | undefined;
  /** Whether a part of the book comes at or before asOf. */
  shown: (at: string) => boolean;
  /** Whether a passage address lies at or before asOf. */
  shownPassage: (address: string) => boolean;
  name: (id: string | null) => string;
  /** Null when no knower is set. */
  knows: null | {
    knowledge: (k: WorldState["knowledge"][string]) => boolean;
    fact: (f: WorldState["facts"][string]) => boolean;
    event: (e: WorldState["events"][string]) => boolean;
    interaction: (i: WorldState["interactions"][string]) => boolean;
  };
}

async function lens(db: Db, view: WorldView): Promise<Lens> {
  const { snapshot, spans, rank } = await openBook(db, view.worldId, view.seq);
  const { state } = snapshot;
  let bound = Infinity;
  if (view.asOf) {
    const span = spans.get(partOf(view.asOf));
    if (!span) throw new Error(`asOf names no part of the book: ${view.asOf}`);
    bound = span.last;
  }
  const shown = (at: string) => {
    const span = spans.get(at);
    return !!span && span.first <= bound;
  };
  const resolved = view.knower ? resolveEntity(state, view.knower) : null;
  if (view.knower && !resolved) throw new Error(`knower is not an active entity: ${view.knower}`);
  const name = (id: string | null) => d((id && state.entities[resolveEntity(state, id) ?? id]?.name) || "someone");

  let knows: Lens["knows"] = null;
  if (resolved) {
    const me = (id: string | null) => !!id && resolveEntity(state, id) === resolved;
    const meF = (id: string | null) => !!id && resolveForFacts(state, id) === resolved;
    const holds = (k: WorldState["knowledge"][string]) => me(k.whoId) || (k.act === "reveals" && me(k.otherId));
    const heard = new Set(Object.values(state.knowledge).filter((k) => shown(k.at) && holds(k)).flatMap((k) => k.passages));
    const shares = (passages: string[]) => passages.some((p) => heard.has(p));
    knows = {
      knowledge: holds,
      fact: (f) => meF(f.subjectId) || meF(f.objectId) || me(f.says) || me(f.toldBy ?? null) || shares(f.passages),
      event: (e) => e.participants.some(me) || shares(e.passages),
      interaction: (i) => me(i.fromId) || me(i.towardId) || shares(i.passages),
    };
  }
  return {
    state,
    mentions: snapshot.mentions,
    rank: (id) => rank.get(id) ?? Number.MAX_SAFE_INTEGER,
    span: (address) => spans.get(partOf(address)),
    shown,
    shownPassage: (address) => shown(partOf(address)),
    name,
    knows,
  };
}

/** Records in book order, the first that fit within the character cap, and how many were left out. */
function capped<T>(items: T[], max = MAX_CHARS): { items: T[]; omitted: number } {
  const kept: T[] = [];
  let used = 2;
  for (const item of items) {
    used += JSON.stringify(item).length + 1;
    if (used > max && kept.length) break;
    kept.push(item);
  }
  return { items: kept, omitted: items.length - kept.length };
}

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

type Found = { id: string } | { error: string };

/** An entity by ID or by exact name or alias, as the model gave it. */
function find(state: WorldState, ref: string): Found {
  const text = ref.trim();
  if (state.entities[text]) return { id: text };
  const lower = text.toLowerCase();
  const hits = Object.values(state.entities)
    .filter((e) => e.status === "active" && [e.name, ...e.aliases].some((n) => n.toLowerCase() === lower))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  if (hits.length === 1) return { id: hits[0].id };
  if (!hits.length) {
    const near = Object.values(state.entities)
      .filter((e) => e.status === "active" && [e.name, ...e.aliases].some((n) => n.toLowerCase().includes(lower) || (lower.includes(n.toLowerCase()) && n.length > 2)))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .slice(0, 5);
    const maybe = near.length ? `; did you mean ${near.map((e) => `${d(e.name)} (${e.id})`).join(", ")}?` : "; try world_search";
    return { error: `no entity called "${d(text)}"${maybe}` };
  }
  return { error: `"${d(text)}" names more than one entity: ${hits.map((h) => `${d(h.name)} (${h.kind}, ${h.id})`).join("; ")}. Use an ID.` };
}

const isError = (found: Found): found is { error: string } => "error" in found;

/** Whether an entity is already met as of the view: some part it was found in is at or before asOf. */
function met(l: Lens, id: string): boolean {
  const parts = l.state.entities[id]?.sourceDivisions ?? [];
  return !parts.length || parts.some(l.shown);
}

const linkLabel = (state: WorldState, link: string) => linkType(state, link)?.label ?? link.replace(/_/g, " ");
const paragraph = (address: string) => Number(/\/p(\d+)$/.exec(address)?.[1] ?? Infinity);

/** One entity as of the view, by ID or exact name. */
export async function worldEntity(db: Db, view: WorldView, ref: string) {
  const l = await lens(db, view);
  const found = find(l.state, ref);
  if (isError(found)) return found;
  const id = resolveEntity(l.state, found.id);
  const entity = id ? l.state.entities[id] : undefined;
  if (!entity || !met(l, entity.id)) return { error: `no entity called "${d(ref)}" in the book so far` };
  const lines = Object.entries(l.state.sheets[entity.id] ?? {})
    .filter(([, line]) => !line.passages.length || line.passages.some(l.shownPassage))
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const { age, status, ...sheet } = Object.fromEntries(lines.map(([field, line]) => [field, d(line.text)]));
  return {
    id: entity.id,
    kind: entity.kind,
    name: d(entity.name),
    aliases: entity.aliases.map(d),
    description: d(entity.description),
    age: age ?? null,
    status: status ?? null,
    sheet,
    mentions: l.mentions[entity.id] ?? 0,
  };
}

/** Facts and claims about one entity, or between two, in book order. With neither, all of them. */
export async function worldFacts(db: Db, view: WorldView, args: { about?: string; between?: string[] }) {
  const l = await lens(db, view);
  if (args.between && args.between.length !== 2) return { error: "between names two entities" };
  const ids: string[] = [];
  for (const ref of [args.about, ...(args.between ?? [])]) {
    if (!ref) continue;
    const found = find(l.state, ref);
    if (isError(found)) return found;
    const id = resolveForFacts(l.state, found.id);
    if (!id) return { error: `"${d(ref)}" is not an active entity` };
    ids.push(id);
  }
  const about = args.about ? ids[0] : undefined;
  const pair = args.between ? ids.slice(-2) : [];
  const rows = Object.entries(l.state.facts).flatMap(([id, f]) => {
    const subject = resolveForFacts(l.state, f.subjectId);
    const object = resolveForFacts(l.state, f.objectId);
    const says = f.says ? resolveEntity(l.state, f.says) : null;
    if (!subject || !object || subject === object || (f.says && !says) || !l.shown(f.at)) return [];
    if (l.knows && !l.knows.fact(f)) return [];
    if (about && subject !== about && object !== about) return [];
    if (pair.length && !(pair.includes(subject) && pair.includes(object))) return [];
    // A stay's end that lies beyond asOf is not yet told.
    const until = f.until && l.shown(f.until) ? f.until : null;
    return [
      {
        rank: l.rank(id),
        fact: {
          id,
          subjectId: subject,
          subject: l.name(subject),
          link: d(linkLabel(l.state, f.link)),
          objectId: object,
          object: l.name(object),
          from: f.at,
          until,
          certainty: f.certainty,
          status: f.status,
          ...(says ? { claimedBy: l.name(says) } : {}),
          ...(STAYS.has(f.link) && f.until === null && !says ? { uncertain: STAY_WARNING } : {}),
          note: d(f.note),
          quote: d(f.quote),
          passages: f.passages,
        },
      },
    ];
  });
  return capped(rows.sort((a, b) => a.rank - b.rank).map((r) => r.fact));
}

export async function worldStanding(db: Db, view: WorldView, aRef: string, bRef: string) {
  const l = await lens(db, view);
  const [a, b] = [find(l.state, aRef), find(l.state, bRef)];
  if (isError(a)) return a;
  if (isError(b)) return b;
  const [from, toward] = [resolveEntity(l.state, a.id), resolveEntity(l.state, b.id)];
  if (!from || !toward) return { error: "both must be active entities" };
  const direction = (x: string, y: string) => {
    const moments = Object.entries(l.state.interactions)
      .filter(([, i]) => resolveEntity(l.state, i.fromId) === x && resolveEntity(l.state, i.towardId) === y && l.shown(i.at) && (!l.knows || l.knows.interaction(i)))
      .sort(([p], [q]) => l.rank(p) - l.rank(q));
    // Where they stand is the latest word on each axis, as the viewer reads it.
    const now: Record<string, string> = {};
    for (const [, i] of moments) for (const s of i.standings) now[s.axis] = s.word;
    const list = moments.map(([id, i]) => ({
      id,
      at: i.at,
      summary: d(i.summary),
      standings: i.standings.map((s) => `${s.axis}: ${s.word}`),
      certainty: i.certainty,
      quote: d(i.quote),
      passages: i.passages,
    }));
    return { now, ...capped(list, MAX_CHARS / 2) };
  };
  return { a: l.name(from), b: l.name(toward), aTowardB: direction(from, toward), bTowardA: direction(toward, from) };
}

export async function worldTimeline(db: Db, view: WorldView, range: { from?: string; to?: string } = {}) {
  const l = await lens(db, view);
  const [from, to] = [range.from, range.to].map((part) => (part ? l.span(part) : undefined));
  if (range.from && !from) return { error: `no part of the book at ${d(range.from)}` };
  if (range.to && !to) return { error: `no part of the book at ${d(range.to)}` };
  const told = Object.keys(l.state.events).sort((p, q) => l.rank(p) - l.rank(q));
  const events = storyOrderOf(l.state, told).flatMap((id) => {
    const e = l.state.events[id];
    const here = l.span(e.at);
    if (!here || !l.shown(e.at) || (from && here.first < from.first) || (to && here.first > to.last)) return [];
    if (l.knows && !l.knows.event(e)) return [];
    return [
      {
        id,
        at: e.at,
        told: e.told,
        summary: d(e.summary),
        participants: e.participants.map((p) => l.name(p)),
        place: e.placeId ? l.name(e.placeId) : null,
        quote: d(e.quote),
        passages: e.passages,
      },
    ];
  });
  return capped(events);
}

export async function worldKnowledge(db: Db, view: WorldView, whoRef: string) {
  const l = await lens(db, view);
  const found = find(l.state, whoRef);
  if (isError(found)) return found;
  const who = resolveEntity(l.state, found.id);
  if (!who) return { error: `"${d(whoRef)}" is not an active entity` };
  const rows = Object.entries(l.state.knowledge)
    .filter(([, k]) => resolveEntity(l.state, k.whoId) === who && l.shown(k.at) && (!l.knows || l.knows.knowledge(k)))
    .sort(([p], [q]) => l.rank(p) - l.rank(q))
    .map(([id, k]) => ({
      id,
      who: l.name(who),
      act: k.act,
      what: d(k.what),
      ...(k.otherId ? { [k.act === "reveals" ? "to" : "from"]: l.name(k.otherId) } : {}),
      at: k.at,
      certainty: k.certainty,
      quote: d(k.quote),
      passages: k.passages,
    }));
  return capped(rows);
}

/** The material a story is built from beyond the cast: tensions, entry points, rules and the author's confirmed fixed facts. */
export async function worldMaterial(db: Db, view: WorldView) {
  const l = await lens(db, view);
  const inOrder = <T extends { id: string; at: string }>(rows: T[]) => rows.sort((a, b) => (l.span(a.at)?.first ?? 0) - (l.span(b.at)?.first ?? 0) || (a.id < b.id ? -1 : 1));
  const share = MAX_CHARS / 4;
  return {
    tensions: capped(
      inOrder(
        Object.entries(l.state.tensions)
          .filter(([, t]) => l.shown(t.from))
          .map(([id, t]) => ({ id, at: t.from, nature: t.nature, parties: t.parties.map((p) => l.name(p)), stake: d(t.stake), trigger: d(t.trigger), passages: t.passages })),
      ),
      share,
    ),
    entryPoints: capped(
      inOrder(Object.entries(l.state.seats).filter(([, s]) => l.shown(s.at)).map(([id, s]) => ({ id, at: s.at, role: d(s.role), text: d(s.text), meets: s.meets.map((m) => l.name(m)), passages: s.passages }))),
      share,
    ),
    rules: capped(
      Object.entries(l.state.rules)
        .sort(([p, a], [q, b]) => (a.binding === b.binding ? (p < q ? -1 : 1) : a.binding === "hard" ? -1 : 1))
        .map(([id, r]) => ({ id, binding: r.binding, text: d(r.text), passages: r.passages })),
      share,
    ),
    fixedFacts: capped(
      Object.entries(l.state.invariants)
        .filter(([, i]) => i.confirmed)
        .sort(([p], [q]) => (p < q ? -1 : 1))
        .map(([id, i]) => ({ id, text: d(i.text), passages: i.passages })),
      share,
    ),
  };
}

/** The book's text at the addresses, in the order asked; addresses that are not in this book, or lie past asOf, are named and left out. */
export async function worldPassages(db: Db, view: WorldView, addresses: string[]) {
  const l = await lens(db, view);
  const wanted = [...new Set(addresses)].slice(0, 20);
  const rows = wanted.length
    ? await db
        .selectFrom("block")
        .innerJoin("world_source", "world_source.work_id", "block.work_id")
        .select(["block.address", "block.text"])
        .where("world_source.world_id", "=", view.worldId)
        .where("block.address", "in", wanted)
        .execute()
    : [];
  const text = new Map(rows.map((r) => [r.address, r.text]));
  const open = wanted.filter((a) => text.has(a) && l.shownPassage(a));
  const out = capped(open.map((address) => ({ address, text: d(cut(text.get(address)!, PASSAGE_CHARS)) })));
  return { passages: out.items, omitted: out.omitted, missing: wanted.filter((a) => !open.includes(a)) };
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, "\\$&");

const tokensOf = (query: string) => {
  const all = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [])].filter((t) => t.length > 1);
  const meaningful = all.filter((t) => !STOP.has(t));
  return meaningful.length ? meaningful : all;
};

/** How well a text answers a query: the share of its words found, and a bonus when the whole phrase is. */
const scoreOf = (text: string, tokens: string[], phrase: string) => {
  const lower = text.toLowerCase();
  const matched = tokens.filter((t) => lower.includes(t)).length;
  return matched ? matched / tokens.length + (lower.includes(phrase) ? 0.5 : 0) : 0;
};

function excerpt(text: string, tokens: string[]) {
  const lower = text.toLowerCase();
  const at = Math.min(...tokens.map((t) => lower.indexOf(t)).filter((i) => i >= 0), text.length);
  const start = Math.max(0, at - 100);
  return `${start ? "…" : ""}${cut(text.slice(start), 300)}`;
}

/**
 * Searches the cast, facts, events, knowledge and (with no knower) paragraphs for the words of a query. This is a plain
 * text match, not a meaning search: no block or fact of a world has an embedding stored (only a story's own facts do).
 */
export async function worldSearch(db: Db, view: WorldView, query: string, limit = SEARCH_LIMIT) {
  const l = await lens(db, view);
  const tokens = tokensOf(query);
  if (!tokens.length) return { error: "the query has no words to look for" };
  const phrase = query.trim().toLowerCase();
  const hits: { kind: string; ref: string; at?: string; score: number; text: string }[] = [];
  const add = (kind: string, ref: string, score: number, text: string, at?: string) => {
    if (score) hits.push({ kind, ref, score, text: d(cut(text, 300)), ...(at ? { at } : {}) });
  };

  for (const e of Object.values(l.state.entities)) {
    if (e.status !== "active" || !met(l, e.id)) continue;
    add("entity", e.id, scoreOf(`${e.name} ${e.aliases.join(" ")} ${e.description}`, tokens, phrase), `${e.name} (${e.kind}): ${e.description}`);
  }
  for (const [id, f] of Object.entries(l.state.facts)) {
    const [subject, object] = [resolveForFacts(l.state, f.subjectId), resolveForFacts(l.state, f.objectId)];
    if (!subject || !object || !l.shown(f.at) || (l.knows && !l.knows.fact(f))) continue;
    const line = `${l.state.entities[subject].name} ${linkLabel(l.state, f.link)} ${l.state.entities[object].name}`;
    add("fact", id, scoreOf(`${line} ${f.note} ${f.quote}`, tokens, phrase), `${line}. ${f.note} ${f.quote}`.trim(), f.at);
  }
  for (const [id, e] of Object.entries(l.state.events)) {
    if (!l.shown(e.at) || (l.knows && !l.knows.event(e))) continue;
    add("event", id, scoreOf(`${e.summary} ${e.quote}`, tokens, phrase), `${e.summary} ${e.quote}`.trim(), e.at);
  }
  for (const [id, k] of Object.entries(l.state.knowledge)) {
    if (!l.shown(k.at) || (l.knows && !l.knows.knowledge(k))) continue;
    add("knowledge", id, scoreOf(`${k.what} ${k.quote}`, tokens, phrase), `${l.state.entities[resolveEntity(l.state, k.whoId) ?? k.whoId]?.name ?? "someone"} ${k.act}: ${k.what}`, k.at);
  }
  if (!l.knows) {
    const matches = sql<number>`(${sql.join(tokens.map((t) => sql`(case when block.text ilike ${`%${escapeLike(t)}%`} then 1 else 0 end)`), sql` + `)})`;
    const rows = await db
      .selectFrom("block")
      .innerJoin("world_source", "world_source.work_id", "block.work_id")
      .select(["block.address", "block.text"])
      .where("world_source.world_id", "=", view.worldId)
      .where("block.kind", "=", "paragraph")
      .where("block.address", "is not", null)
      .where(sql<boolean>`${matches} > 0`)
      .orderBy(matches, (o) => o.desc())
      .orderBy("world_source.in_world_order")
      .orderBy("block.position")
      .limit(200)
      .execute();
    for (const r of rows) if (r.address && l.shownPassage(r.address)) add("passage", r.address, scoreOf(r.text, tokens, phrase), excerpt(r.text, tokens), partOf(r.address));
  }
  const order = (h: (typeof hits)[number]) => (h.kind === "passage" ? paragraph(h.ref) : l.rank(h.ref));
  const top = hits
    .sort((a, b) => b.score - a.score || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || order(a) - order(b) || (a.ref < b.ref ? -1 : 1))
    .slice(0, Math.max(1, Math.min(limit, 20)));
  return capped(top.map(({ score, ...h }) => ({ ...h, score: Math.round(score * 100) / 100 })));
}

/**
 * The tools of one view, which they close over: the model's arguments can name an entity or a part of the book to look
 * at, never the world, the seq, asOf or the knower. Keys use underscores because providers allow no dots in a tool's
 * name. Each is read-only, answers the same for the same view, and returns a problem it can act on as a result, as
 * `{ error }`; only a real failure (the database) throws.
 */
export function worldTools(db: Db, view: WorldView) {
  const entity = z.string().min(1).max(200);
  return {
    world_search: tool({
      description:
        "Find anything in the world or the book that mentions the words of a query: cast, facts, events, knowledge and (when no knower is set) paragraphs. Plain word match, not meaning. Use it when you do not know an ID or address. Returns hits with kind, ref (an ID or paragraph address), a short text and a score.",
      inputSchema: z.object({
        query: z.string().min(1).max(200).describe("Words to look for, such as a name, a place or a thing that happened"),
        limit: z.number().int().min(1).max(20).optional().describe("How many hits, 8 by default"),
      }),
      execute: ({ query, limit }) => worldSearch(db, view, query, limit),
    }),
    world_entity: tool({
      description: "One character, place, faction or item: aliases, description, age, status, the sheet the world keeps for it, and how often the book names it. Use it to check who or what an ID or name is.",
      inputSchema: z.object({ id: entity.describe("The entity's ID, or its exact name or alias") }),
      execute: ({ id }) => worldEntity(db, view, id),
    }),
    world_facts: tool({
      description: `Facts and claims in book order, each with the part where it holds, a quote and its source paragraphs. Give about for one entity, or between for two. A fact marked uncertain is a stay (located_at, lives_at) the book never ends: do not read where someone is now from it. A fact with claimedBy is one character's word, not the narrator's. Link types: ${Object.keys(CORE_LINKS).join(", ")} and any the world declares.`,
      inputSchema: z.object({
        about: entity.optional().describe("An entity's ID or exact name: its facts"),
        between: z.array(entity).length(2).optional().describe("Two entities' IDs or exact names: the facts that join them"),
      }),
      execute: (args) => worldFacts(db, view, args),
    }),
    world_standing: tool({
      description: "How one character regards another, moment by moment in book order, in both directions, with the word each axis (trust, affection, respect, fear) stands at now. Use it before writing how two people treat each other.",
      inputSchema: z.object({ a: entity.describe("One character's ID or exact name"), b: entity.describe("The other character's ID or exact name") }),
      execute: ({ a, b }) => worldStanding(db, view, a, b),
    }),
    world_timeline: tool({
      description: "Events in story order (an event the book tells after the fact stands where it happened), each with participants, place and source paragraphs. Without from and to, the whole book as far as it is shown.",
      inputSchema: z.object({
        from: z.string().max(200).optional().describe("A part of the book by address, such as the-lantern-keepers/2: events from there"),
        to: z.string().max(200).optional().describe("A part of the book by address: events up to the end of it"),
      }),
      execute: (range) => worldTimeline(db, view, range),
    }),
    world_knowledge: tool({
      description: "What one character learns, reveals or conceals, and to or from whom, in book order. Use it to know who could say what.",
      inputSchema: z.object({ who: entity.describe("The character's ID or exact name") }),
      execute: ({ who }) => worldKnowledge(db, view, who),
    }),
    world_material: tool({
      description: "What the world offers a story beyond its cast: tensions with their parties and triggers, entry points for a newcomer, rules (hard ones first) and the facts the author confirmed as fixed.",
      inputSchema: z.object({}),
      execute: () => worldMaterial(db, view),
    }),
    world_passages: tool({
      description: "The book's own words at paragraph addresses, such as the-lantern-keepers/2/p1, as listed in the passages of facts, events and moments. Returns the text of each, at most 20 addresses.",
      inputSchema: z.object({ addresses: z.array(entity).min(1).max(20).describe("Paragraph addresses") }),
      execute: ({ addresses }) => worldPassages(db, view, addresses),
    }),
  };
}
