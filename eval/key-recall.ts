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

/** A key entry is found when one of its forms equals a form of a world entity. Same-kind entities are preferred. */
export function keyRecall(key: AnswerKey, entities: WorldEntity[]) {
  const formsOf = entities.map((e) => ({ e, forms: new Set([e.name, ...e.aliases].flatMap(worldForms)) }));
  const rows = key.entries.map((entry) => {
    const forms = [entry.name, ...entry.aliases].map(fold);
    const any = formsOf.filter(({ forms: f }) => forms.some((x) => f.has(x))).map(({ e }) => e);
    const sameKind = any.filter((e) => e.kind === entry.kind);
    return { entry, matches: sameKind.length ? sameKind : any };
  });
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
