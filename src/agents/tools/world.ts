// Read-only tools over a pinned world, for agents. Every query takes a view, so the same view always gets the same answer.
//
// The view fixes the world at one seq of its log (a snapshot, never the live projection) and may narrow it.
//
// asOf, a part of the book (a division address) or one paragraph. The cutoff is the last paragraph of that part, in book
// order (work, then paragraph), so parts inside one chapter are told apart. A record is shown as the view knows it:
// - its evidence is cut to the paragraphs at or before the cutoff, and its quote is kept only if the paragraph it quotes
//   is; a record whose passages all lie later is hidden;
// - a record with no passages is placed by its part alone, and shown only when the whole part ends at or before the cutoff;
// - a line the world wrote about the book (a rule, a confirmed fixed fact, a sheet line, a tension's stake and trigger, an
//   entry point's text, and the note of a fact, the summary of an event or a moment and its standings, the words of what someone knows) is
//   shown only if every passage it cites lies at or before the cutoff: a line that cites one early and one late passage
//   may say what the late one shows, so it is withheld whole, and the model that drafted these lines from the book may
//   have drawn on any part of it, so a line that cites nothing is withheld too. The record itself (who, what it joins,
//   where it holds; an entry point's role and the people it meets, a tension's nature and parties, once its part has
//   begun) and a direct quotation from a paragraph at or before the cutoff stay, and a search finds nothing in the text of
//   a withheld line;
// - an entity is shown once some part it was found in has begun (one with no recorded part is always shown); its
//   description, a summary of the whole book, and its mention count are withheld, and a sheet line is shown only if every
//   passage that supports it lies at or before the cutoff. Names and kinds are not cut;
// - a name is shown, and found by a lookup, only once a paragraph at or before the cutoff names it, the entity's own
//   name no less than an alias (the log keeps only the latest name as its own, and the one it had before as an alias).
//   An entity is labelled with its own name if the book has named it by then, else with the alias the book used first;
//   one the book has named in no form is labelled "an unnamed person" (place, group, thing) and its ID;
// - identity is as the log first recorded it: the log holds no evidence of where the book reveals a merge or a
//   disguise, so a cut view follows neither. An entity the log later merged away stays its own entity, with only its
//   own names, and the one that absorbed it shows none of the names it took; a persona stays its own character;
// - a rule or fixed fact that cites no passage has nothing to show it by, and is withheld from a cut view or a knower's;
// - the end of a stay is shown only when the part where it ends has ended, and a stay is marked uncertain from what the
//   view shows alone (it has no end in sight), so that a stay that ends later reads like one that never does;
// - lookups and suggestions see only the entities and names the view shows.
//
// knower, an entity ID. Facts, events, moments and knowledge are cut to what that character could know: knowledge they
// hold is each record of theirs (learns, reveals, conceals) and each reveal made to them; a fact, event or moment is
// known to them when they are party to it (subject, object, teller, participant, one side), or when a record they hold
// shares a passage with it. A disguise is seen through only by its wearer. Entities, rules and tensions are not cut, but
// a rule or fixed fact that cites no passage is withheld. A knower's view holds no book text (paragraphs, quotes,
// world_passages) unless it sets allowBookText: what the narrator saw is not what a character knows.
//
// Output is capped in characters; every string that came from the book or the world is wrapped with asData.
import { tool } from "ai";
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { asData as d } from "@/src/story/untrusted";
import { attributeMentions } from "@/src/world/mentions";
import { CORE_LINKS } from "@/src/world/operations";
import { loadMentionBlocks, locator } from "@/src/world/projection";
import { linkType, resolveEntity, resolveForFacts, storyOrderOf, type EntityState, type WorldState } from "@/src/world/reducer";
import { readerSnapshot } from "@/src/world/reader-world";
import { hasIndex, nearestPassages, SEARCH_STAGE } from "@/src/world/passage-index";
import { snapshotAt, type WorldSnapshot } from "@/src/world/snapshot";
import { embedTexts } from "@/src/story/memory/embed";

export interface WorldView {
  worldId: string;
  seq: number;
  /** A part of the book, or one paragraph, by address. Nothing later is shown. */
  asOf?: string;
  /** An entity ID. Facts and knowledge are cut to what this character could know. */
  knower?: string;
  /** Lets a knower's view read the book's own words. Off unless set; a view with no knower always may. */
  allowBookText?: boolean;
  /**
   * Lets a search send its query to the embedding service, for paragraphs of indexed books (passage-index.ts). Set only by an
   * author-side run whose authority covers that: the query is model-written and may carry context the view does not show, and
   * a reader's view (a reader's world, or a knower) never sends one. Nothing sets it yet, so searches match words.
   */
  semantic?: boolean;
  /**
   * A reader's own world (src/world/reader-world.ts): the world as that reader's stories have left it, the base at the reader
   * world's edition (`seq` then names nothing) with their operations on top. Set by the run, never by the model.
   */
  readerWorldId?: string;
  /** With a reader's world: how many of its operations the view holds, for a story that reads it as it stood when it began. All of them when absent. */
  readerWorldOps?: number;
}

/** What an entry point is called when the world's words for its role cannot be shown to a story that begins at it. */
export const NEWCOMER = "a newcomer";

/** Characters one tool call may return. */
export const MAX_CHARS = 8000;
const PASSAGE_CHARS = 1500;
const SEARCH_LIMIT = 8;
const STAYS = new Set(["located_at", "lives_at"]);
const STAY_WARNING = "An open stay: the book never says it ended, so do not read where they are now from it.";
const UNNAMED: Record<string, string> = { character: "person", place: "place", faction: "group", item: "thing" };
const NO_TEXT = "this view holds no book text: it reads as a character, who knows only what the world records";
const STOP = new Set(["the", "and", "for", "was", "with", "that", "this", "from", "his", "her", "had", "are", "who", "what", "where", "when", "how", "not", "but", "did", "does", "have", "has", "were", "been", "into", "about", "they", "them", "their", "there", "which", "would", "could"]);

/** The paragraphs a part holds, as positions in book order. */
interface Span {
  start: number;
  end: number;
}

interface Book {
  snapshot: WorldSnapshot;
  /** Every paragraph of the world's books in book order: its address's place is its index. */
  paragraphs: { work: number; position: number }[];
  order: Map<string, number>;
  /** The place of each paragraph block, by block ID. */
  blocks: Map<string, number>;
  /** Where each of an entity's own names first appears, kept once a cut view needs it. */
  forms?: Map<string, number>;
  /** Each division's paragraphs, by address, containing divisions included. */
  spans: Map<string, Span>;
  /** Records in book order, 1, 2, 3… as the projection places them. */
  rank: Map<string, number>;
}

const BOOKS_MAX = 4;
const books = new Map<string, Book>();

/** A snapshot placed in the book: where each part and each record falls. Kept per isolate. */
async function openBook(db: Db, worldId: string, seq: number, readerWorldId?: string, readerWorldOps?: number): Promise<Book> {
  const own = readerWorldId ? await readerSnapshot(db, readerWorldId, readerWorldOps) : null;
  if (own && own.worldId !== worldId) throw new Error("the reader's world is another world's");
  // A reader's world changes as their stories add to it: its book is kept by how many changes it holds.
  const key = own ? `${worldId}:${own.seq}:${readerWorldId}:${own.state.seq}` : `${worldId}:${seq}`;
  const hit = books.get(key);
  if (hit) return hit;
  const snapshot = own ?? (await snapshotAt(db, worldId, seq));
  const { state } = snapshot;
  const divisions = await db
    .selectFrom("division")
    .innerJoin("world_source", "world_source.work_id", "division.work_id")
    .select(["division.id", "division.parent_id", "division.address"])
    .where("world_source.world_id", "=", worldId)
    .execute();
  const rows = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .select(["block.id", "block.address", "block.position", "block.division_id", "world_source.in_world_order"])
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph")
    .where("block.address", "is not", null)
    .orderBy("world_source.in_world_order")
    .orderBy("block.position")
    .execute();
  const byId = new Map(divisions.map((x) => [x.id, x]));
  const order = new Map<string, number>();
  const blocks = new Map<string, number>();
  const spans = new Map<string, Span>();
  rows.forEach((r, i) => {
    order.set(r.address!, i);
    blocks.set(r.id, i);
    for (let at = r.division_id ? byId.get(r.division_id) : undefined; at; at = at.parent_id ? byId.get(at.parent_id) : undefined) {
      spans.set(at.address, { start: spans.get(at.address)?.start ?? i, end: i });
    }
  });
  const records = [state.interactions, state.facts, state.events, state.knowledge].flatMap((group) => Object.entries(group).map(([id, r]) => ({ id, at: r.at, passages: r.passages, quote: r.quote })));
  const place = await locator(db, worldId, records.flatMap((r) => r.passages.slice(0, 1)), new Map());
  const book: Book = { snapshot, paragraphs: rows.map((r) => ({ work: r.in_world_order, position: r.position })), order, blocks, spans, rank: place.rank(records) };
  books.set(key, book);
  while (books.size > BOOKS_MAX) books.delete(books.keys().next().value!);
  return book;
}

/** What each entity took in when others were merged into it: their names and the parts they were found in. */
function absorbed(state: WorldState) {
  const out = new Map<string, { forms: Set<string>; divisions: Set<string> }>();
  for (const x of Object.values(state.entities)) {
    if (x.status !== "merged" || !x.mergedInto) continue;
    const taken = out.get(x.mergedInto) ?? { forms: new Set<string>(), divisions: new Set<string>() };
    for (const form of [x.name, ...x.aliases]) taken.forms.add(form);
    for (const part of x.sourceDivisions) taken.divisions.add(part);
    out.set(x.mergedInto, taken);
  }
  return out;
}

const formKey = (id: string, form: string) => `${id}\u0000${form}`;

/**
 * Where in the book each name an entity has of its own (not one it took in a merge) first appears: the paragraph's place,
 * by entity and name. A name the book never names, or names only where another entity's name is the same, has none.
 */
async function formsOf(db: Db, worldId: string, book: Book): Promise<Map<string, number>> {
  if (book.forms) return book.forms;
  const { state } = book.snapshot;
  const taken = absorbed(state);
  const own = Object.values(state.entities)
    .filter((e) => e.status !== "retired")
    .flatMap((e) => [e.name, ...e.aliases.filter((a) => !taken.get(e.id)?.forms.has(a))].map((form) => ({ id: formKey(e.id, form), names: [form], sourceDivisions: e.sourceDivisions })));
  const found = attributeMentions(await loadMentionBlocks(db, worldId), own);
  const forms = new Map<string, number>();
  for (const { id } of own) {
    const first = found.byEntity.get(id)?.firstBlockId;
    const place = first ? book.blocks.get(first) : undefined;
    if (place !== undefined) forms.set(id, place);
  }
  book.forms = forms;
  return forms;
}

/** A record as the view shows it. */
interface Seen {
  passages: string[];
  quote: string;
}

interface Placed {
  at: string;
  passages: string[];
  quote: string;
}

/** The view applied: what is shown, and to whom. */
interface Lens {
  state: WorldState;
  /** Mentions in the whole book of each active entity. */
  mentions: Record<string, number>;
  /** Whether asOf cuts the book. */
  scoped: boolean;
  bookText: boolean;
  rank: (id: string) => number;
  span: (address: string) => Span | undefined;
  /** The record with its evidence cut to the view, or null when the view does not show it. */
  see: (record: Placed) => Seen | null;
  /** Whether a part has begun by the cutoff. */
  started: (at: string) => boolean;
  /** Whether a part has ended by the cutoff. */
  ended: (at: string) => boolean;
  /** The passages at or before the cutoff; null when it has some and all lie later. For a record's evidence, which is cut to what lies early; a line the world wrote is shown by `wholly`. */
  evidence: (passages: string[]) => string[] | null;
  /** Whether a line the world wrote (a sheet line, a profile or voice line, a rule) may be shown: every passage it cites lies at or before the cutoff, and it cites some. True for a view that is not cut. */
  wholly: (passages: string[]) => boolean;
  /** The text of a record the world wrote about the book (a fact's note, an event's or a moment's summary, what someone knows): the text itself where `wholly` holds for the record's citations, else nothing. */
  words: (passages: string[], text: string) => string;
  /** Whether an entity is already met as of the view. */
  met: (id: string) => boolean;
  /** The entity an ID stands for in the view, or null: a view that is cut follows no merge. */
  identity: (id: string) => string | null;
  /** The character a fact about an ID is about: through merges, and through a disguise only where the view may know it. */
  forFacts: (id: string) => string | null;
  /** The entities a lookup may find. */
  known: () => EntityState[];
  /** The aliases of an entity the view shows. */
  aliases: (entity: EntityState) => string[];
  /** The names a lookup may match: its own name and aliases, those the view shows. */
  names: (entity: EntityState) => string[];
  /** What the view calls an entity: a name it shows, else a neutral label. Already wrapped as data. */
  label: (entity: EntityState) => string;
  /**
   * What a prompt built from this view may call an entity, unwrapped (the caller wraps it): its own name if a paragraph at or
   * before the cutoff uses it, else the alias the book used first, else a neutral "an unnamed person". The entity's ID stays
   * its identity; the name the book only uses later is never what a story that begins earlier calls it.
   */
  shown: (entity: EntityState) => string;
  /** Whether the entity's own name is not yet used by the book at the cutoff, so a story that begins there may not use it. Never for a view that is not cut. */
  nameHidden: (entity: EntityState) => boolean;
  /** Whether a rule or fixed fact that cites passages, or none, may be shown: one that cites none, only to a view that is neither cut nor a knower's. */
  grounded: (passages: string[]) => boolean;
  /** Where a record lies in the book, for a range. */
  position: (record: Placed) => number;
  /** The last paragraph shown, for a search of the book's text. */
  limit: { work: number; position: number } | null;
  paragraph: (address: string) => boolean;
  name: (id: string | null) => string;
  /** Null when no knower is set. */
  knows: null | {
    knowledge: (k: WorldState["knowledge"][string]) => boolean;
    fact: (f: WorldState["facts"][string], passages: string[]) => boolean;
    event: (e: WorldState["events"][string], passages: string[]) => boolean;
    interaction: (i: WorldState["interactions"][string], passages: string[]) => boolean;
  };
}

async function lens(db: Db, view: WorldView): Promise<Lens> {
  const book = await openBook(db, view.worldId, view.seq, view.readerWorldId, view.readerWorldOps);
  const { state } = book.snapshot;
  let cutoff = Infinity;
  if (view.asOf) {
    const end = book.order.get(view.asOf) ?? book.spans.get(view.asOf)?.end;
    if (end === undefined) throw new Error(`asOf names no part of the book with text: ${view.asOf}`);
    cutoff = end;
  }
  const lies = (address: string) => (book.order.get(address) ?? Infinity) <= cutoff;
  const started = (at: string) => {
    const span = book.spans.get(at);
    return !!span && span.start <= cutoff;
  };
  const ended = (at: string) => {
    const span = book.spans.get(at);
    return !!span && span.end <= cutoff;
  };
  const evidence = (passages: string[]) => {
    const kept = passages.filter(lies);
    return passages.length && !kept.length ? null : kept;
  };
  const wholly = (passages: string[]) => cutoff === Infinity || (passages.length > 0 && passages.every(lies));
  const words = (passages: string[], text: string) => (wholly(passages) ? text : "");
  const see = (r: Placed): Seen | null => {
    if (!book.spans.has(r.at)) return null;
    if (cutoff === Infinity) return { passages: r.passages, quote: r.quote };
    if (!started(r.at)) return null;
    if (!r.passages.length) return ended(r.at) ? { passages: [], quote: r.quote } : null;
    const kept = r.passages.filter(lies);
    if (!kept.length) return null;
    return { passages: kept, quote: kept[0] === r.passages[0] ? r.quote : "" };
  };
  const scoped = cutoff !== Infinity;
  const forms = scoped ? await formsOf(db, view.worldId, book) : null;
  const taken = absorbed(state);
  const identity = (id: string) => {
    if (!scoped) return resolveEntity(state, id);
    const e = state.entities[id];
    return e && e.status !== "retired" ? id : null;
  };
  const resolved = view.knower ? identity(view.knower) : null;
  if (view.knower && !resolved) throw new Error(`knower is not an active entity: ${view.knower}`);
  const forFacts = (id: string) => {
    const r = identity(id);
    if (!r || scoped) return r;
    const wearer = resolveForFacts(state, r);
    return !wearer || wearer === r || !resolved || resolved === r || resolved === wearer ? wearer : r;
  };
  const met = (id: string) => {
    if (!scoped) return true;
    const e = state.entities[id];
    if (!e) return false;
    // What an entity took in a merge says nothing of where it was first met.
    const own = e.sourceDivisions.filter((part) => !taken.get(id)?.divisions.has(part));
    if (own.length) return own.some(started);
    if (!e.sourceDivisions.length) return true;
    // Met once the book uses any name of its own for them: the name they have now, or one they went by before.
    return [e.name, ...e.aliases.filter((a) => !taken.get(id)?.forms.has(a))].some((form) => (forms!.get(formKey(id, form)) ?? Infinity) <= cutoff);
  };
  const named = (e: EntityState, form: string) => (forms!.get(formKey(e.id, form)) ?? Infinity) <= cutoff;
  const aliases = (e: EntityState) => (scoped ? e.aliases.filter((a) => !taken.get(e.id)?.forms.has(a) && named(e, a)) : e.aliases);
  const names = (e: EntityState) => (scoped ? [...(named(e, e.name) ? [e.name] : []), ...aliases(e)] : [e.name, ...e.aliases]);
  const earliestAlias = (e: EntityState) => {
    const first = (a: string) => forms!.get(formKey(e.id, a))!;
    return aliases(e).sort((a, b) => first(a) - first(b) || (a < b ? -1 : 1))[0];
  };
  const label = (e: EntityState) => {
    if (!scoped || named(e, e.name)) return d(e.name);
    return d(earliestAlias(e) ?? `an unnamed ${UNNAMED[e.kind] ?? "thing"} (${e.id})`);
  };
  const shown = (e: EntityState) => (!scoped || named(e, e.name) ? e.name : (earliestAlias(e) ?? `an unnamed ${UNNAMED[e.kind] ?? "thing"}`));
  const nameHidden = (e: EntityState) => scoped && !named(e, e.name);
  const known = () => Object.values(state.entities).filter((e) => (scoped ? e.status !== "retired" : e.status === "active") && met(e.id));
  const name = (id: string | null) => {
    const e = id ? state.entities[identity(id) ?? id] : undefined;
    return e ? label(e) : "someone";
  };

  let knows: Lens["knows"] = null;
  if (resolved) {
    const me = (id: string | null) => !!id && identity(id) === resolved;
    const meF = (id: string | null) => !!id && (identity(id) === resolved || forFacts(id) === resolved);
    const holds = (k: WorldState["knowledge"][string]) => me(k.whoId) || (k.act === "reveals" && me(k.otherId));
    const heard = new Set(Object.values(state.knowledge).flatMap((k) => (holds(k) ? (see(k)?.passages ?? []) : [])));
    const shares = (passages: string[]) => passages.some((p) => heard.has(p));
    knows = {
      knowledge: holds,
      fact: (f, passages) => meF(f.subjectId) || meF(f.objectId) || me(f.says) || me(f.toldBy ?? null) || shares(passages),
      event: (e, passages) => e.participants.some(me) || shares(passages),
      interaction: (i, passages) => me(i.fromId) || me(i.towardId) || shares(passages),
    };
  }
  return {
    state,
    mentions: book.snapshot.mentions,
    scoped,
    bookText: !view.knower || view.allowBookText === true,
    rank: (id) => book.rank.get(id) ?? Number.MAX_SAFE_INTEGER,
    span: (address) => book.spans.get(address),
    see,
    started,
    ended,
    evidence,
    wholly,
    words,
    met,
    identity,
    forFacts,
    known,
    aliases,
    names,
    label,
    shown,
    nameHidden,
    grounded: (passages) => passages.length > 0 || !(scoped || knows),
    position: (r) => book.order.get(r.passages[0]) ?? book.spans.get(r.at)?.start ?? Infinity,
    limit: cutoff === Infinity ? null : book.paragraphs[cutoff],
    paragraph: lies,
    name,
    knows,
  };
}

/** The view applied, for code that reads the world as the view does (casting a story that begins at an entry seat). */
export { lens as worldLens };
export type { Lens as WorldLens };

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

/**
 * An entity of the view by ID or by exact name or alias, as the model gave it. Entities the view has not yet met, and
 * aliases it does not yet show, are not found and are never offered in a suggestion: the answer is the one for a name
 * that does not exist.
 */
function find(l: Lens, ref: string): Found {
  const text = ref.trim();
  const direct = l.state.entities[text] ? l.identity(text) : null;
  if (direct && l.met(direct)) return { id: direct };
  const lower = text.toLowerCase();
  const visible = l.known().sort((a, b) => (a.id < b.id ? -1 : 1));
  const hits = visible.filter((e) => l.names(e).some((n) => n.toLowerCase() === lower));
  if (hits.length === 1) return { id: hits[0].id };
  if (!hits.length) {
    const near = visible.filter((e) => l.names(e).some((n) => n.toLowerCase().includes(lower) || (lower.includes(n.toLowerCase()) && n.length > 2))).slice(0, 5);
    const maybe = near.length ? `; did you mean ${near.map((e) => `${l.label(e)} (${e.id})`).join(", ")}?` : "; try world_search";
    return { error: `no entity called "${d(text)}"${maybe}` };
  }
  return { error: `"${d(text)}" names more than one entity: ${hits.map((h) => `${l.label(h)} (${h.kind}, ${h.id})`).join("; ")}. Use an ID.` };
}

const isError = (found: Found): found is { error: string } => "error" in found;

const linkLabel = (state: WorldState, link: string) => linkType(state, link)?.label ?? link.replace(/_/g, " ");
const paragraphNumber = (address: string) => Number(/\/p(\d+)$/.exec(address)?.[1] ?? Infinity);
/** A quote, if the view may read the book's own words. */
const quoted = (l: Lens, seen: Seen) => (l.bookText ? d(seen.quote) : "");

/** One entity as of the view, by ID or exact name. */
export async function worldEntity(db: Db, view: WorldView, ref: string) {
  const l = await lens(db, view);
  const found = find(l, ref);
  if (isError(found)) return found;
  const entity = l.state.entities[found.id];
  const lines = Object.entries(l.state.sheets[entity.id] ?? {})
    .filter(([field, line]) => field !== "samples" && l.wholly(line.passages))
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const { age, status, ...sheet } = Object.fromEntries(lines.map(([field, line]) => [field, d(line.text)]));
  return {
    id: entity.id,
    kind: entity.kind,
    name: l.label(entity),
    aliases: l.aliases(entity).map(d).filter((a) => a !== l.label(entity)),
    description: l.scoped ? null : d(entity.description),
    age: age ?? null,
    status: status ?? null,
    sheet,
    mentions: l.scoped ? null : (l.mentions[entity.id] ?? 0),
  };
}

/** Facts and claims about one entity, or between two, in book order. With neither, all of them. */
export async function worldFacts(db: Db, view: WorldView, args: { about?: string; between?: string[] }) {
  const l = await lens(db, view);
  if (args.between && args.between.length !== 2) return { error: "between names two entities" };
  const ids: string[] = [];
  for (const ref of [args.about, ...(args.between ?? [])]) {
    if (!ref) continue;
    const found = find(l, ref);
    if (isError(found)) return found;
    const id = l.forFacts(found.id);
    if (!id) return { error: `"${d(ref)}" is not an active entity` };
    ids.push(id);
  }
  const about = args.about ? ids[0] : undefined;
  const pair = args.between ? ids.slice(-2) : [];
  const rows = Object.entries(l.state.facts).flatMap(([id, f]) => {
    const subject = l.forFacts(f.subjectId);
    const object = l.forFacts(f.objectId);
    const says = f.says ? l.identity(f.says) : null;
    const seen = l.see(f);
    if (!subject || !object || subject === object || (f.says && !says) || !seen) return [];
    if (l.knows && !l.knows.fact(f, seen.passages)) return [];
    if (about && subject !== about && object !== about) return [];
    if (pair.length && !(pair.includes(subject) && pair.includes(object))) return [];
    // A stay's end is told only once the part where it ends is behind the view; its warning follows what is shown.
    const until = f.until && (!l.scoped || l.ended(f.until)) ? f.until : null;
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
          ...(STAYS.has(f.link) && until === null && !says ? { uncertain: STAY_WARNING } : {}),
          note: d(l.words(f.passages, f.note)),
          quote: quoted(l, seen),
          passages: seen.passages,
        },
      },
    ];
  });
  return capped(rows.sort((a, b) => a.rank - b.rank).map((r) => r.fact));
}

export async function worldStanding(db: Db, view: WorldView, aRef: string, bRef: string) {
  const l = await lens(db, view);
  const [a, b] = [find(l, aRef), find(l, bRef)];
  if (isError(a)) return a;
  if (isError(b)) return b;
  const direction = (x: string, y: string) => {
    const moments = Object.entries(l.state.interactions).flatMap(([id, i]) => {
      const seen = l.see(i);
      if (!seen || l.identity(i.fromId) !== x || l.identity(i.towardId) !== y) return [];
      return !l.knows || l.knows.interaction(i, seen.passages) ? [{ id, i, seen }] : [];
    });
    moments.sort((p, q) => l.rank(p.id) - l.rank(q.id));
    // Where they stand is the latest word on each axis, as the viewer reads it, from the moments whose text the view may show.
    const now: Record<string, string> = {};
    for (const { i } of moments) if (l.wholly(i.passages)) for (const s of i.standings) now[s.axis] = s.word;
    const list = moments.map(({ id, i, seen }) => ({
      id,
      at: i.at,
      summary: d(l.words(i.passages, i.summary)),
      standings: l.wholly(i.passages) ? i.standings.map((s) => `${s.axis}: ${s.word}`) : [],
      certainty: i.certainty,
      quote: quoted(l, seen),
      passages: seen.passages,
    }));
    return { now, ...capped(list, MAX_CHARS / 2) };
  };
  return { a: l.name(a.id), b: l.name(b.id), aTowardB: direction(a.id, b.id), bTowardA: direction(b.id, a.id) };
}

export async function worldTimeline(db: Db, view: WorldView, range: { from?: string; to?: string } = {}) {
  const l = await lens(db, view);
  const [from, to] = [range.from, range.to].map((part) => (part ? l.span(part) : undefined));
  if (range.from && !from) return { error: `no part of the book at ${d(range.from)}` };
  if (range.to && !to) return { error: `no part of the book at ${d(range.to)}` };
  const told = Object.keys(l.state.events).sort((p, q) => l.rank(p) - l.rank(q));
  const events = storyOrderOf(l.state, told).flatMap((id) => {
    const e = l.state.events[id];
    const seen = l.see(e);
    if (!seen || (from && l.position(e) < from.start) || (to && l.position(e) > to.end)) return [];
    if (l.knows && !l.knows.event(e, seen.passages)) return [];
    return [
      {
        id,
        at: e.at,
        told: e.told,
        summary: d(l.words(e.passages, e.summary)),
        participants: e.participants.map((p) => l.name(p)),
        place: e.placeId ? l.name(e.placeId) : null,
        quote: quoted(l, seen),
        passages: seen.passages,
      },
    ];
  });
  return capped(events);
}

export async function worldKnowledge(db: Db, view: WorldView, whoRef: string) {
  const l = await lens(db, view);
  const found = find(l, whoRef);
  if (isError(found)) return found;
  const rows = Object.entries(l.state.knowledge)
    .flatMap(([id, k]) => {
      const seen = l.see(k);
      return seen && l.identity(k.whoId) === found.id && (!l.knows || l.knows.knowledge(k)) ? [{ id, k, seen }] : [];
    })
    .sort((p, q) => l.rank(p.id) - l.rank(q.id))
    .map(({ id, k, seen }) => ({
      id,
      who: l.name(found.id),
      act: k.act,
      what: d(l.words(k.passages, k.what)),
      ...(k.otherId ? { [k.act === "reveals" ? "to" : "from"]: l.name(k.otherId) } : {}),
      at: k.at,
      certainty: k.certainty,
      quote: quoted(l, seen),
      passages: seen.passages,
    }));
  return capped(rows);
}

/** The material a story is built from beyond the cast: tensions, entry points, rules and the author's confirmed fixed facts. */
export async function worldMaterial(db: Db, view: WorldView) {
  const l = await lens(db, view);
  const inOrder = <T extends { id: string; at: string }>(rows: T[]) => rows.sort((a, b) => (l.span(a.at)?.start ?? 0) - (l.span(b.at)?.start ?? 0) || (a.id < b.id ? -1 : 1));
  const share = MAX_CHARS / 4;
  return {
    // A tension stands from its part: its nature and parties are shown once the part has begun. Its stake and trigger are the
    // model's words about the book, and are shown only where it cites passages and every one is at or before the cutoff.
    tensions: capped(
      inOrder(
        Object.entries(l.state.tensions).flatMap(([id, t]) =>
          l.started(t.from)
            ? [{ id, at: t.from, nature: t.nature, parties: t.parties.map((p) => l.name(p)), stake: d(l.words(t.passages, t.stake)), trigger: d(l.words(t.passages, t.trigger)), passages: l.evidence(t.passages) ?? [] }]
            : [],
        ),
      ),
      share,
    ),
    entryPoints: capped(
      // An entry point whose part has begun is its role and the people it meets; its text only where it cites passages and every one is early.
      inOrder(
        Object.entries(l.state.seats).flatMap(([id, s]) =>
          l.started(s.at) ? [{ id, at: s.at, role: d(l.words(s.passages, s.role) || NEWCOMER), text: d(l.words(s.passages, s.text)), meets: s.meets.map((m) => l.name(m)), passages: l.evidence(s.passages) ?? [] }] : [],
        ),
      ),
      share,
    ),
    rules: capped(
      Object.entries(l.state.rules)
        .sort(([p, a], [q, b]) => (a.binding === b.binding ? (p < q ? -1 : 1) : a.binding === "hard" ? -1 : 1))
        .flatMap(([id, r]) => {
          const passages = l.evidence(r.passages);
          return passages && l.grounded(r.passages) && l.wholly(r.passages) ? [{ id, binding: r.binding, text: d(r.text), passages }] : [];
        }),
      share,
    ),
    fixedFacts: capped(
      Object.entries(l.state.invariants)
        .filter(([, i]) => i.confirmed)
        .sort(([p], [q]) => (p < q ? -1 : 1))
        .flatMap(([id, i]) => {
          const passages = l.evidence(i.passages);
          return passages && l.grounded(i.passages) && l.wholly(i.passages) ? [{ id, text: d(i.text), passages }] : [];
        }),
      share,
    ),
  };
}

/** The book's text at the addresses, in the order asked; addresses that are not in this book, or lie past asOf, are named and left out. */
export async function worldPassages(db: Db, view: WorldView, addresses: string[]) {
  const l = await lens(db, view);
  if (!l.bookText) return { error: NO_TEXT };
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
  const open = wanted.filter((a) => text.has(a) && l.paragraph(a));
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
 * The paragraphs nearest the query, of works their owner has opted in to an index (passage-index.ts). Nothing is sent to the
 * embedding service unless the view may read book text and an index holds a paragraph it may show; a failed call leaves
 * the search to its words.
 */
async function nearest(db: Db, view: WorldView, l: Lens, query: string) {
  if (!view.semantic || view.readerWorldId || view.knower || !l.bookText) return [];
  try {
    if (!(await hasIndex(db, view.worldId, l.limit))) return [];
    const [vector] = (await embedTexts(db, [query], `world/${view.worldId}/search`, undefined, { stage: SEARCH_STAGE, promptId: "world.search" })) ?? [];
    return vector ? await nearestPassages(db, view.worldId, vector, l.limit) : [];
  } catch (e) {
    // The index is optional: a database without the migration, or a failed read, leaves the search to its words.
    console.warn(`world_search: no semantic index (${e instanceof Error ? e.message : "unknown error"})`);
    return [];
  }
}

/**
 * Searches the cast, facts, events, knowledge and (where the view holds book text) paragraphs for the words of a query, and
 * paragraphs of an indexed work for its meaning (passage-index.ts), falling back to the words alone where there is no index,
 * no key or a failed call. What the view hides is left out before any ranking or any call that sends the query.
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
  // A passage found by both the words and the meaning keeps its higher score, once.
  const passage = (address: string, score: number, text: string) => {
    const prior = hits.find((h) => h.kind === "passage" && h.ref === address);
    if (prior) prior.score = Math.max(prior.score, score);
    else add("passage", address, score, text, address.replace(/\/p\d+$/, ""));
  };

  for (const e of l.known()) {
    const named = l.names(e).join(" ");
    add("entity", e.id, scoreOf(l.scoped ? named : `${named} ${e.description}`, tokens, phrase), l.scoped ? `${l.label(e)} (${e.kind})` : `${l.label(e)} (${e.kind}): ${e.description}`);
  }
  for (const [id, f] of Object.entries(l.state.facts)) {
    const [subject, object] = [l.forFacts(f.subjectId), l.forFacts(f.objectId)];
    const seen = l.see(f);
    if (!subject || !object || !seen || (l.knows && !l.knows.fact(f, seen.passages))) continue;
    const line = `${l.name(subject)} ${linkLabel(l.state, f.link)} ${l.name(object)}`;
    const quote = l.bookText ? seen.quote : "";
    const note = l.words(f.passages, f.note);
    add("fact", id, scoreOf(`${line} ${note} ${quote}`, tokens, phrase), `${line}. ${note} ${quote}`.trim(), f.at);
  }
  for (const [id, e] of Object.entries(l.state.events)) {
    const seen = l.see(e);
    if (!seen || (l.knows && !l.knows.event(e, seen.passages))) continue;
    const quote = l.bookText ? seen.quote : "";
    // What the view may not read of the record is not searched, and a record with nothing to read is no hit.
    const text = `${l.words(e.passages, e.summary)} ${quote}`.trim();
    if (text) add("event", id, scoreOf(text, tokens, phrase), text, e.at);
  }
  for (const [id, k] of Object.entries(l.state.knowledge)) {
    const seen = l.see(k);
    if (!seen || (l.knows && !l.knows.knowledge(k))) continue;
    const quote = l.bookText ? seen.quote : "";
    const what = l.words(k.passages, k.what);
    if (what || quote) add("knowledge", id, scoreOf(`${what} ${quote}`, tokens, phrase), `${l.name(k.whoId)} ${k.act}: ${what || quote}`, k.at);
  }
  if (l.bookText) {
    const matches = sql<number>`(${sql.join(tokens.map((t) => sql`(case when block.text ilike ${`%${escapeLike(t)}%`} then 1 else 0 end)`), sql` + `)})`;
    let paragraphs = db
      .selectFrom("block")
      .innerJoin("world_source", "world_source.work_id", "block.work_id")
      .select(["block.address", "block.text"])
      .where("world_source.world_id", "=", view.worldId)
      .where("block.kind", "=", "paragraph")
      .where("block.address", "is not", null)
      .where(sql<boolean>`${matches} > 0`);
    // The cutoff goes into the query, so the row limit counts only paragraphs the view may read.
    if (l.limit) paragraphs = paragraphs.where(sql<boolean>`(world_source.in_world_order, block.position) <= (${l.limit.work}, ${l.limit.position})`);
    const rows = await paragraphs
      .orderBy(matches, (o) => o.desc())
      .orderBy("world_source.in_world_order")
      .orderBy("block.position")
      .limit(200)
      .execute();
    for (const r of rows) if (r.address && l.paragraph(r.address)) passage(r.address, scoreOf(r.text, tokens, phrase), excerpt(r.text, tokens));
    for (const h of await nearest(db, view, l, query)) if (l.paragraph(h.address)) passage(h.address, h.similarity, cut(h.text, 300));
  }
  const order = (h: (typeof hits)[number]) => (h.kind === "passage" ? paragraphNumber(h.ref) : l.rank(h.ref));
  const top = hits
    .sort((a, b) => b.score - a.score || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || order(a) - order(b) || (a.ref < b.ref ? -1 : 1))
    .slice(0, Math.max(1, Math.min(limit, 20)));
  return capped(top.map(({ score, ...h }) => ({ ...h, score: Math.round(score * 100) / 100 })));
}

/**
 * The tools of one view, which they close over: the model's arguments can name an entity or a part of the book to look
 * at, never the world, the seq, asOf, the knower or the book-text flag, and a call that sends one is refused by the
 * strict schema with an error the model can read. Keys use underscores because providers allow no dots in a tool's
 * name. Each is read-only, answers the same for the same view, and returns a problem it can act on as a result, as
 * `{ error }`; only a real failure (the database) throws.
 */
export function worldTools(db: Db, view: WorldView) {
  const entity = z.string().min(1).max(200);
  return {
    world_search: tool({
      description:
        "Find anything in the world or the book that mentions the words of a query: cast, facts, events, knowledge and (where the view holds book text) paragraphs. Plain word match, not meaning. Use it when you do not know an ID or address. Returns hits with kind, ref (an ID or paragraph address), a short text and a score.",
      inputSchema: z.strictObject({
        query: z.string().min(1).max(200).describe("Words to look for, such as a name, a place or a thing that happened"),
        limit: z.number().int().min(1).max(20).optional().describe("How many hits, 8 by default"),
      }),
      execute: ({ query, limit }) => worldSearch(db, view, query, limit),
    }),
    world_entity: tool({
      description: "One character, place, faction or item: aliases, description, age, status, the sheet the world keeps for it, and how often the book names it. Use it to check who or what an ID or name is. When the view is cut at a part of the book, the description and count are withheld and the sheet shows only what the book up to there supports.",
      inputSchema: z.strictObject({ id: entity.describe("The entity's ID, or its exact name or alias") }),
      execute: ({ id }) => worldEntity(db, view, id),
    }),
    world_facts: tool({
      description: `Facts and claims in book order, each with the part where it holds, a quote and its source paragraphs. Give about for one entity, or between for two. A fact marked uncertain is a stay (located_at, lives_at) the book never ends: do not read where someone is now from it. A fact with claimedBy is one character's word, not the narrator's. Link types: ${Object.keys(CORE_LINKS).join(", ")} and any the world declares.`,
      inputSchema: z.strictObject({
        about: entity.optional().describe("An entity's ID or exact name: its facts"),
        between: z.array(entity).length(2).optional().describe("Two entities' IDs or exact names: the facts that join them"),
      }),
      execute: (args) => worldFacts(db, view, args),
    }),
    world_standing: tool({
      description: "How one character regards another, moment by moment in book order, in both directions, with the word each axis (trust, affection, respect, fear) stands at now. Use it before writing how two people treat each other.",
      inputSchema: z.strictObject({ a: entity.describe("One character's ID or exact name"), b: entity.describe("The other character's ID or exact name") }),
      execute: ({ a, b }) => worldStanding(db, view, a, b),
    }),
    world_timeline: tool({
      description: "Events in story order (an event the book tells after the fact stands where it happened), each with participants, place and source paragraphs. Without from and to, the whole book as far as it is shown.",
      inputSchema: z.strictObject({
        from: z.string().max(200).optional().describe("A part of the book by address, such as the-lantern-keepers/2: events from there"),
        to: z.string().max(200).optional().describe("A part of the book by address: events up to the end of it"),
      }),
      execute: (range) => worldTimeline(db, view, range),
    }),
    world_knowledge: tool({
      description: "What one character learns, reveals or conceals, and to or from whom, in book order. Use it to know who could say what.",
      inputSchema: z.strictObject({ who: entity.describe("The character's ID or exact name") }),
      execute: ({ who }) => worldKnowledge(db, view, who),
    }),
    world_material: tool({
      description: "What the world offers a story beyond its cast: tensions with their parties and triggers, entry points for a newcomer, rules (hard ones first) and the facts the author confirmed as fixed.",
      inputSchema: z.strictObject({}),
      execute: () => worldMaterial(db, view),
    }),
    world_passages: tool({
      description: "The book's own words at paragraph addresses, such as the-lantern-keepers/2/p1, as listed in the passages of facts, events and moments. Returns the text of each, at most 20 addresses. Not available in a view that reads as a character.",
      inputSchema: z.strictObject({ addresses: z.array(entity).min(1).max(20).describe("Paragraph addresses") }),
      execute: ({ addresses }) => worldPassages(db, view, addresses),
    }),
  };
}
