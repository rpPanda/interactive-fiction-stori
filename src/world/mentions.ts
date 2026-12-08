// Finds where each entity is mentioned, from the corpus and the entities' names. Pure and deterministic.

const ABBREVIATIONS = /\b(Mr|Mrs|Ms|Dr|St|Messrs|Mme|Mlle|Col|Capt|Rev|Prof|Lt|Gen|Sgt)\./g;

/** The form both book text and names are compared in: plain quotes, no italics marks, no abbreviation stops. */
export function normalizeForMatch(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201B\u02BC]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/_/g, "")
    .replace(ABBREVIATIONS, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when no word after a leading article is capitalised, such as "the photograph". */
export function isCommonNoun(alias: string): boolean {
  const words = alias.trim().split(/\s+/);
  if (/^(the|a|an)$/i.test(words[0] ?? "")) words.shift();
  return !words.some((w) => /^\p{Lu}/u.test(w));
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function aliasPattern(aliases: string[]): RegExp | null {
  const unique = [...new Set(aliases.filter(Boolean))].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
  if (!unique.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${unique.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}])`, "gu");
}

/** Forms to search for: the normalised name, plus a capitalised form when it starts in lower case. */
function searchForms(alias: string): string[] {
  const normal = normalizeForMatch(alias);
  // A name of only stripped characters ("_") would match everywhere and never advance.
  if (!/[\p{L}\p{N}]/u.test(normal)) return [];
  const first = normal.charAt(0);
  return first !== first.toUpperCase() ? [normal, first.toUpperCase() + normal.slice(1)] : [normal];
}

export interface MentionBlock {
  id: string;
  position: number;
  text: string;
  /** Address of the block's division and of every division above it. */
  divisionAddresses: string[];
}

export interface MentionEntity {
  id: string;
  /** The entity's name first, then its aliases. */
  names: string[];
  sourceDivisions: string[];
}

export interface EntityMentions {
  count: number;
  firstBlockId: string | null;
  byBlock: Map<string, number>;
  byAlias: Map<string, number>;
}

export interface MentionResult {
  byEntity: Map<string, EntityMentions>;
  /** Names or aliases (as written on the entity) that more than one entity carries. */
  ambiguousAliases: Set<string>;
  ambiguousMentions: number;
}

interface Owner {
  entityId: string;
  alias: string;
  local: boolean;
  /** The entity's own name, not one of its aliases. */
  isName: boolean;
}

interface Match {
  start: number;
  end: number;
  form: string;
}

const isWordChar = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

function findAll(text: string, forms: string[]): Match[] {
  const matches: Match[] = [];
  for (const form of forms) {
    if (!form) continue;
    for (let at = text.indexOf(form); at !== -1; at = text.indexOf(form, at + 1)) {
      if (!isWordChar(text[at - 1]) && !isWordChar(text[at + form.length])) {
        matches.push({ start: at, end: at + form.length, form });
      }
    }
  }
  return matches;
}

const significantWordCount = (form: string) => form.split(" ").filter((w, i) => i > 0 || !/^(the|a|an)$/i.test(w)).length;

/**
 * Keeps the longest match at each place. A shorter match inside a longer one also counts when it names
 * a different entity and is several words ("Lord Ashby" in "Lord Ashby's woods"), a possessive
 * ("Pell's" in "Pell's ledger") or an entity's own name after "of" ("Quell" in "the Duke of Quell",
 * but not "Star" in "Lone Star").
 * A single-word alias inside a longer name ("Pell" in "Mrs Pell") does not.
 */
function resolveOverlaps(text: string, matches: Match[], owners: Map<string, Owner[]>): Match[] {
  const sorted = [...matches].sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const kept: Match[] = [];
  for (const m of sorted) {
    const containers = kept.filter((k) => k.start <= m.start && k.end >= m.end);
    const crosses = kept.some((k) => k.start < m.end && m.start < k.end && !(k.start <= m.start && k.end >= m.end));
    if (crosses) continue;
    if (containers.length) {
      const mine = owners.get(m.form) ?? [];
      const own = new Set(mine.map((o) => o.entityId));
      const sameEntity = containers.some((c) => (owners.get(c.form) ?? []).some((o) => own.has(o.entityId)));
      const possessive = text.startsWith("'s", m.end);
      const ownName = mine.length === 1 && mine[0].isName && text.slice(Math.max(0, m.start - 3), m.start) === "of ";
      if (sameEntity || (significantWordCount(m.form) < 2 && !possessive && !ownName)) continue;
    }
    kept.push(m);
  }
  return kept.sort((a, b) => a.start - b.start);
}

export function attributeMentions(blocks: MentionBlock[], entities: MentionEntity[]): MentionResult {
  const owners = new Map<string, Owner[]>();
  for (const entity of entities) {
    for (const alias of new Set(entity.names)) {
      for (const form of searchForms(alias)) {
        const list = owners.get(form) ?? [];
        if (!list.some((o) => o.entityId === entity.id)) {
          list.push({ entityId: entity.id, alias, local: isCommonNoun(alias), isName: alias === entity.names[0] });
        }
        owners.set(form, list);
      }
    }
  }

  const ambiguousAliases = new Set<string>();
  for (const list of owners.values()) {
    if (new Set(list.map((o) => o.entityId)).size > 1) list.forEach((o) => ambiguousAliases.add(o.alias));
  }

  const scope = new Map(entities.map((e) => [e.id, new Set(e.sourceDivisions)]));
  const byEntity = new Map<string, EntityMentions>(
    entities.map((e) => [e.id, { count: 0, firstBlockId: null, byBlock: new Map(), byAlias: new Map() }]),
  );
  const forms = [...owners.keys()];
  let ambiguousMentions = 0;

  for (const block of [...blocks].sort((a, b) => a.position - b.position)) {
    const text = normalizeForMatch(block.text);
    const isLocal = (o: Owner) => block.divisionAddresses.some((d) => scope.get(o.entityId)?.has(d));
    for (const match of resolveOverlaps(text, findAll(text, forms), owners)) {
      // Common nouns only count where the entity was found. A shared name goes to the one entity found here, if only one was.
      let candidates = (owners.get(match.form) ?? []).filter((o) => !o.local || isLocal(o));
      if (new Set(candidates.map((c) => c.entityId)).size > 1) {
        const here = candidates.filter(isLocal);
        if (new Set(here.map((c) => c.entityId)).size === 1) candidates = here;
      }
      const entityIds = new Set(candidates.map((c) => c.entityId));
      if (entityIds.size > 1) ambiguousMentions += 1;
      if (entityIds.size !== 1) continue;
      const { entityId, alias } = candidates[0];
      const m = byEntity.get(entityId)!;
      m.count += 1;
      m.firstBlockId ??= block.id;
      m.byBlock.set(block.id, (m.byBlock.get(block.id) ?? 0) + 1);
      m.byAlias.set(alias, (m.byAlias.get(alias) ?? 0) + 1);
    }
  }
  return { byEntity, ambiguousAliases, ambiguousMentions };
}
