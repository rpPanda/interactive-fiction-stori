// The world's part of the journal's who's who (plan/reading-ui-upgrade.md, UI-5): what the world records of a person the
// reader has met, read through the world tools' own view (src/agents/tools/world.ts) as of the story's point in the book
// and the reader's world as it stood when the story began, and cut to what the viewpoint character knows. Code only, no model.
//
// Never shown: a name the book has not used by then (the line is dropped, and so is any line that names one); a secret
// (only a sheet's summary and status are read; its secrets, wants, fears and traits never are, and no fixed fact or rule); a
// fact the view does not show (later in the book, a claim, one in dispute, one that has ended, where someone is now); a
// person the story has not yet named, or a character of the world it has not cast; a line that repeats what the plan keeps from the
// reader (`blocked`). A view that is cut by neither a seat nor a knower shows the reader's own world and the sheet, never the
// book's facts. Every line says where it comes from: the book, or the reader's earlier stories in this world.
import { worldLens, type WorldLens, type WorldView } from "@/src/agents/tools/world";
import type { Db } from "@/src/db";
import { nameIn } from "@/lib/reading-text";
import { linkType } from "@/src/world/reducer";
import { snapshotAt } from "@/src/world/snapshot";

export type WhoFrom = "book" | "earlier";
export interface WhoLine {
  text: string;
  from: WhoFrom;
}

/** The most lines the world adds to one person's entry. */
export const WORLD_LINES = 6;

/** The sheet lines read, in order: who they are, how they stand. Nothing else a sheet holds is ever shown. */
const SHEET = ["summary", "status"] as const;
const STAYS = new Set(["located_at"]);

export interface WhoInput {
  worldId: string;
  /** The version of the world the story pinned. */
  seq: number;
  /** The part of the book the story begins at (its seat); absent for a story that begins at the book's own opening. */
  asOf?: string;
  /** The reader's world as it stood when the story began, where it has one at this pin. */
  readerWorld: { id: string; ops: number } | null;
  /** Whose eyes the story is through now (view.ts's viewpoint): a person of the world is cast, and their knowledge is what the facts are cut to. The reader's own character is no one of the world. */
  viewpoint: string | null;
  cast: { name: string; worldName: string | null }[];
  /** The people the story's finished chapters have named, by cast name. */
  met: string[];
  /** Whether a line repeats what the plan keeps from the reader. */
  blocked: (text: string) => boolean;
}

type Cast = WhoInput["cast"][number];
const lastWord = (name: string) => name.split(" ").at(-1)!;
/** How a person's name may show in a line: in full, or by a surname (only a capitalised name of a few words has one; an alias like "the man who came" does not). */
const forms = (name: string) => [name, ...(lastWord(name) !== name && /^\p{Lu}/u.test(name) && name.split(" ").length <= 4 ? [lastWord(name)] : [])].filter((n) => n.length >= 3);
const capital = (text: string) => text.replace(/^./u, (c) => c.toUpperCase());
const sentence = (text: string) => (/[.!?…”’"')]$/u.test(text) ? text : `${text}.`);

/** What the world adds to each met person's entry, by cast name; a person with nothing to add is left out. */
export async function worldWho(db: Db, input: WhoInput): Promise<Record<string, WhoLine[]>> {
  // Only a character of the world has anything to add, and finding it means reading the whole world and book.
  if (!input.cast.some((c) => c.worldName && input.met.includes(c.name))) return {};
  const view: WorldView = {
    worldId: input.worldId,
    seq: input.seq,
    ...(input.asOf ? { asOf: input.asOf } : {}),
    ...(input.readerWorld ? { readerWorldId: input.readerWorld.id, readerWorldOps: input.readerWorld.ops } : {}),
  };
  const open = await worldLens(db, view);
  const entityOf = (c: Cast) => {
    if (!c.worldName) return null;
    const hits = open.known().filter((e) => e.kind === "character" && open.shown(e) === c.worldName);
    return hits.length === 1 ? hits[0] : null;
  };
  // Only a viewpoint who is cast from the world has what they know to cut the facts to; the reader's own character is no one of the world.
  const self = input.cast.find((c) => c.name === input.viewpoint);
  const knower = self ? entityOf(self) : null;
  let l: WorldLens = open;
  if (knower) l = await worldLens(db, { ...view, knower: knower.id }).catch(() => open);

  const people = new Map<string, string>();
  for (const name of input.met) {
    const c = input.cast.find((x) => x.name === name);
    const e = c && entityOf(c);
    if (e) people.set(e.id, name);
  }
  if (!people.size) return {};

  const metNames = input.cast.filter((c) => input.met.includes(c.name)).flatMap((c) => [c.name, c.worldName ?? ""]).filter(Boolean).sort((a, b) => b.length - a.length);
  const strangers = [
    ...input.cast.filter((c) => !input.met.includes(c.name)).flatMap((c) => [c.name, c.worldName ?? ""]),
    ...open.known().filter((e) => e.kind === "character" && !people.has(e.id)).flatMap((e) => [open.shown(e), ...open.names(e)]),
  ].flatMap((n) => (n ? forms(n) : []));
  const hiddenNames = Object.values(open.state.entities).filter((e) => open.nameHidden(e)).flatMap((e) => (e.kind === "character" ? forms(e.name) : [e.name]));
  // A line may name the people met by their full names freely; what is left of it must name no one else, nor a name the book has not used yet.
  const clean = (text: string) => {
    const rest = metNames.reduce((r, n) => r.replaceAll(n, " "), text);
    return !input.blocked(text) && ![...strangers, ...hiddenNames].some((n) => nameIn(rest, n));
  };

  const base = (await snapshotAt(db, input.worldId, input.seq)).state;
  const out = new Map<string, WhoLine[]>();
  const add = (who: string, line: WhoLine) => {
    const lines = out.get(who) ?? [];
    if (!lines.some((x) => x.text === line.text)) out.set(who, [...lines, line]);
  };

  for (const [id, who] of people) {
    for (const field of SHEET) {
      const line = l.state.sheets[id]?.[field];
      if (!line || !l.wholly(line.passages) || !line.text.trim()) continue;
      const text = sentence(capital(line.text.trim()));
      if (clean(text)) add(who, { text, from: base.sheets[id]?.[field]?.text === line.text ? "book" : "earlier" });
    }
  }

  const named = (id: string) => {
    const who = people.get(id);
    if (who) return who;
    const e = l.state.entities[id];
    // A character the story has not cast is no one this reader has met; a place or thing is named as the book has named it by then.
    return e && e.kind !== "character" && l.met(id) && !l.nameHidden(e) ? l.shown(e) : null;
  };
  const rows = Object.entries(l.state.facts).sort(([a], [b]) => l.rank(a) - l.rank(b));
  for (const [id, f] of rows) {
    const [subject, object] = [l.forFacts(f.subjectId), l.forFacts(f.objectId)];
    const seen = l.see(f);
    if (!subject || !object || subject === object || !seen || f.says || f.status !== "accepted" || STAYS.has(f.link)) continue;
    // An ended fact is history, not who they are; one that ends in a part the view has not reached still holds.
    if (f.until !== null && (!l.scoped || l.ended(f.until))) continue;
    if (l.knows && !l.knows.fact(f, seen.passages)) continue;
    const mine = base.facts[id] !== undefined && JSON.stringify(base.facts[id]) === JSON.stringify(f);
    // Nothing cuts the book's facts for a reader who is no one of the world and has no seat: only the reader's own world is theirs to know.
    if (mine && !l.scoped && !l.knows) continue;
    const [a, b] = [named(subject), named(object)];
    if (!a || !b) continue;
    const text = `${a} ${linkType(l.state, f.link)?.label ?? f.link.replace(/_/g, " ")} ${b}.`;
    if (!clean(text)) continue;
    for (const end of [subject, object]) if (people.has(end)) add(people.get(end)!, { text, from: mine ? "book" : "earlier" });
  }

  return Object.fromEntries([...out].map(([who, lines]) => [who, lines.slice(0, WORLD_LINES)]));
}
