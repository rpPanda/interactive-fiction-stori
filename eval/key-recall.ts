// Answer-key recall: which key entries the world has. Used by scripts and tests only, never by product code.
import { normalizeForMatch } from "@/src/world/mentions";

export interface KeyEntry {
  kind: string;
  name: string;
  aliases: string[];
  importance: "major" | "minor" | "mentioned";
}

export interface AnswerKey {
  work: string;
  entries: KeyEntry[];
}

export interface WorldEntity {
  id: string;
  kind: string;
  name: string;
  aliases: string[];
}

const ARTICLE = /^(the|a|an) /;
const TITLE = /^(mr|mrs|ms|miss|dr|sir|lady|lord|captain|colonel|inspector) /;

const fold = (form: string) => normalizeForMatch(form).toLowerCase().replace(ARTICLE, "");

/** A world form, plus the same without its title when a full name remains: "Mr. Charles McCarthy" also gives "charles mccarthy". */
function worldForms(form: string): string[] {
  const folded = fold(form);
  const untitled = folded.replace(TITLE, "");
  return untitled !== folded && untitled.includes(" ") ? [folded, untitled] : [folded];
}

/** The world entities a key entry names: one of its forms equals one of theirs. Same-kind entities are preferred. */
export function matchEntities(entry: Pick<KeyEntry, "kind" | "name" | "aliases">, entities: WorldEntity[]): WorldEntity[] {
  const forms = [entry.name, ...entry.aliases].map(fold);
  const any = entities.filter((e) => [e.name, ...e.aliases].flatMap(worldForms).some((f) => forms.includes(f)));
  const sameKind = any.filter((e) => e.kind === entry.kind);
  return sameKind.length ? sameKind : any;
}

/** A key entry is found when one of its forms equals a form of a world entity. */
export function keyRecall(key: AnswerKey, entities: WorldEntity[]) {
  const rows = key.entries.map((entry) => ({ entry, matches: matchEntities(entry, entities) }));
  const share = (list: typeof rows) => (list.length ? list.filter((r) => r.matches.length).length / list.length : 1);
  const major = rows.filter((r) => r.entry.importance === "major");
  return {
    recall: share(rows),
    majorRecall: share(major),
    missing: rows.filter((r) => !r.matches.length).map((r) => `${r.entry.kind}: ${r.entry.name} (${r.entry.importance})`),
    split: rows
      .filter((r) => new Set(r.matches.map((m) => m.id)).size > 1)
      .map((r) => ({ key: r.entry.name, entities: r.matches.map((m) => `${m.kind}: ${m.name}`) })),
  };
}

export interface RelationshipKeyEntry {
  from: string;
  toward: string;
  axis: string;
  words: string[];
  /** "any": some moment shows one of the words; "end": the last word held for the axis is one of them. */
  when: "any" | "end";
  note?: string;
}

export interface RelationshipKey {
  work: string;
  entries: RelationshipKeyEntry[];
}

export interface WorldInteraction {
  fromId: string;
  towardId: string;
  standings: { axis: string; word: string }[];
}

/**
 * Relationship recall. Names resolve through the entity key's aliases to world characters; interactions are in book order.
 * A miss says whether the pair was there at all, so a person can tell a wrong word from a missing relationship.
 */
export function relationshipRecall(key: RelationshipKey, entityKey: AnswerKey, entities: WorldEntity[], interactions: WorldInteraction[]) {
  // The key's own name first: a shared alias ("Miss Bennet") would otherwise pull in a sister.
  const resolve = (name: string) => {
    const entry = entityKey.entries.find((e) => e.name === name) ?? { kind: "character", name, aliases: [] };
    const byName = matchEntities({ ...entry, aliases: [] }, entities);
    return new Set((byName.length ? byName : matchEntities(entry, entities)).map((e) => e.id));
  };
  const rows = key.entries.map((entry) => {
    const from = resolve(entry.from);
    const toward = resolve(entry.toward);
    const words = interactions
      .filter((i) => from.has(i.fromId) && toward.has(i.towardId))
      .flatMap((i) => i.standings.filter((s) => s.axis === entry.axis).map((s) => s.word));
    const found = entry.when === "end" ? entry.words.includes(words[words.length - 1] ?? "") : words.some((w) => entry.words.includes(w));
    const pair = interactions.some((i) => from.has(i.fromId) && toward.has(i.towardId));
    return { entry, found, seen: words, pair, resolved: from.size > 0 && toward.size > 0 };
  });
  return {
    recall: rows.length ? rows.filter((r) => r.found).length / rows.length : 1,
    rows,
  };
}

export interface FactKeyEntry {
  subject: string;
  links: string[];
  object: string;
  when: "any" | "end";
  note?: string;
}

export interface FactKey {
  work: string;
  entries: FactKeyEntry[];
}

export interface WorldFact {
  subjectId: string;
  link: string;
  objectId: string;
  /** Null when the narration states it; a claim never counts. */
  saysId: string | null;
  /** Null while it still holds at the end. */
  until: number | null;
}

/** Fact recall: a key fact is found when a narrated world fact joins the same entities by one of its links. */
export function factRecall(key: FactKey, entityKey: AnswerKey, entities: WorldEntity[], facts: WorldFact[], symmetric: (link: string) => boolean) {
  const resolve = (name: string) => {
    const entry = entityKey.entries.find((e) => e.name === name) ?? { kind: "character", name, aliases: [] };
    const byName = matchEntities({ ...entry, aliases: [] }, entities);
    return new Set((byName.length ? byName : matchEntities(entry, entities)).map((e) => e.id));
  };
  const rows = key.entries.map((entry) => {
    const s = resolve(entry.subject);
    const o = resolve(entry.object);
    const joins = (f: WorldFact) => (s.has(f.subjectId) && o.has(f.objectId)) || (symmetric(f.link) && s.has(f.objectId) && o.has(f.subjectId));
    const pairFacts = facts.filter((f) => !f.saysId && joins(f));
    const matching = pairFacts.filter((f) => entry.links.includes(f.link) && (entry.when === "any" || f.until === null));
    return { entry, found: matching.length > 0, seen: pairFacts.map((f) => f.link), resolved: s.size > 0 && o.size > 0 };
  });
  return { recall: rows.length ? rows.filter((r) => r.found).length / rows.length : 1, rows };
}
