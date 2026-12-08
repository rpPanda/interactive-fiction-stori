// Survey, after the model: checks every name against the text, merges windows, and proposes entities. Pure.

import { createHash } from "node:crypto";
import { DESCRIPTION_MAX, NAME_MAX } from "@/src/world/operations";
import { aliasPattern, isCommonNoun, normalizeForMatch } from "@/src/world/mentions";
import type { SurveyEntity, SurveyOutput } from "./prompt";
import type { SurveyWindow } from "./windows";

const IMPORTANCE_RANK = { major: 3, minor: 2, mentioned: 1 } as const;
const PRONOUNS = new Set(
  "i me my mine myself we us our ours you your yours he him his she her hers it its they them their theirs".split(" "),
);
const HONORIFICS = new Set(
  "mr mrs ms miss master dr doctor sir lady lord captain capt colonel col major general inspector sergeant professor prof rev reverend st saint king queen prince princess duke duchess count countess baron baroness".split(" "),
);

export interface Candidate {
  key: string;
  windowIndex: number;
  kind: SurveyEntity["kind"];
  name: string;
  aliases: string[];
  description: string;
  importance: SurveyEntity["importance"];
  sourceDivisions: string[];
  mentionsInWindow: number;
  formCounts: Record<string, number>;
}

export interface Rejection {
  windowIndex: number;
  name: string;
  kind: string;
  reason: string;
}

export interface DroppedAlias {
  windowIndex: number;
  entity: string;
  alias: string;
  reason: "not in text" | "single common word" | "description, not a name" | "possessive form" | "pronoun" | "too long";
}

export interface MergedEntity {
  entityId: string;
  kind: SurveyEntity["kind"];
  name: string;
  aliases: string[];
  description: string;
  importance: SurveyEntity["importance"];
  sourceDivisions: string[];
  candidateKeys: string[];
}

export interface SurveyAssembly {
  candidates: Candidate[];
  rejections: Rejection[];
  droppedAliases: DroppedAlias[];
  entities: MergedEntity[];
  possibleMerges: { form: string; entities: string[] }[];
  kindConflicts: { name: string; kinds: string[]; chosen: string | null }[];
}

const countIn = (text: string, form: string) => {
  const pattern = aliasPattern([form]);
  return pattern ? [...text.matchAll(pattern)].length : 0;
};

/** Occurrences of a name in normalised text, also accepting a capitalised first letter. */
function occurrences(normalText: string, name: string): number {
  const form = normalizeForMatch(name);
  const capitalised = form.charAt(0).toUpperCase() + form.slice(1);
  return countIn(normalText, form) + (capitalised !== form ? countIn(normalText, capitalised) : 0);
}

const significantWords = (form: string) => {
  const words = normalizeForMatch(form).split(" ");
  if (/^(the|a|an)$/i.test(words[0] ?? "")) words.shift();
  return words;
};

/** Given names, when the form has one: the first word that is not a title, if a surname follows. Titles such as "the King of X" have none. */
function givenName(form: string): string | null {
  const words = significantWords(form).filter((w) => !HONORIFICS.has(w.toLowerCase()));
  if (words.some((w) => !/^\p{Lu}/u.test(w))) return null;
  return words.length >= 2 ? words[0] : null;
}

/** A deterministic entity ID from kind and name, so a rebuild gives the same world. */
export function entityIdFor(kind: string, name: string): string {
  const hex = createHash("sha256").update(`${kind}:${normalizeForMatch(name)}`).digest("hex");
  const variant = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function verifyWindow(window: SurveyWindow, output: SurveyOutput, dropped: DroppedAlias[], rejections: Rejection[]): Candidate[] {
  const text = normalizeForMatch(window.text);
  const out: Candidate[] = [];
  output.entities.forEach((e, i) => {
    // Italics marks copied from the text are not part of a name.
    const clean = (f: string) => f.replace(/_/g, "").trim();
    e = { ...e, name: clean(e.name), aliases: e.aliases.map(clean) };
    const forms = [...new Set([e.name, ...e.aliases].filter(Boolean))];
    const found: { form: string; count: number }[] = [];
    for (const form of forms) {
      if (form.length > NAME_MAX) {
        dropped.push({ windowIndex: window.index, entity: e.name, alias: form, reason: "too long" });
        continue;
      }
      if (PRONOUNS.has(form.toLowerCase())) {
        dropped.push({ windowIndex: window.index, entity: e.name, alias: form, reason: "pronoun" });
        continue;
      }
      // "Ashby's" is already counted as a mention of "Ashby"; as an alias it only adds noise.
      if (form !== e.name && /['\u2019]s$/.test(form)) {
        dropped.push({ windowIndex: window.index, entity: e.name, alias: form, reason: "possessive form" });
        continue;
      }
      const count = occurrences(text, form);
      if (!count) {
        dropped.push({ windowIndex: window.index, entity: e.name, alias: form, reason: "not in text" });
        continue;
      }
      if (form !== e.name && isCommonNoun(form) && significantWords(form).length < 2) {
        dropped.push({ windowIndex: window.index, entity: e.name, alias: form, reason: "single common word" });
        continue;
      }
      // Only an item may be known by a common-noun phrase; for anyone or anywhere else it is a description.
      if (form !== e.name && e.kind !== "item" && isCommonNoun(form)) {
        dropped.push({ windowIndex: window.index, entity: e.name, alias: form, reason: "description, not a name" });
        continue;
      }
      found.push({ form, count });
    }
    const nameFound = found.find((f) => f.form === e.name);
    const name = nameFound ? e.name : [...found].sort((a, b) => b.count - a.count)[0]?.form;
    if (!name) {
      rejections.push({ windowIndex: window.index, name: e.name, kind: e.kind, reason: "no name or alias found in the text" });
      return;
    }
    if (e.importance !== "major" && found.every((f) => isCommonNoun(f.form))) {
      rejections.push({ windowIndex: window.index, name: e.name, kind: e.kind, reason: "unnamed and not major" });
      return;
    }
    out.push({
      key: `${window.index}:${i}`,
      windowIndex: window.index,
      kind: e.kind,
      name,
      aliases: found.map((f) => f.form).filter((f) => f !== name),
      description: e.description.trim().slice(0, DESCRIPTION_MAX),
      importance: e.importance,
      sourceDivisions: window.divisionAddresses,
      mentionsInWindow: found.reduce((n, f) => n + f.count, 0),
      formCounts: Object.fromEntries(found.map((f) => [f.form, f.count])),
    });
  });
  return out;
}

export function assembleSurvey(windows: SurveyWindow[], outputs: (SurveyOutput | null)[]): SurveyAssembly {
  const dropped: DroppedAlias[] = [];
  const rejections: Rejection[] = [];
  const candidates = windows.flatMap((w) => (outputs[w.index] ? verifyWindow(w, outputs[w.index]!, dropped, rejections) : []));

  // One name given two kinds in the same window is one thing seen two ways: it takes the kind most candidates gave it.
  // Across windows only, the same name may be two things (a general and a town), so both stay and are reported.
  const kindConflicts: { name: string; kinds: string[]; chosen: string | null }[] = [];
  const byName = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const key = significantWords(c.name).join(" ");
    byName.set(key, [...(byName.get(key) ?? []), c]);
  }
  for (const [name, group] of byName) {
    const kinds = [...new Set(group.map((c) => c.kind))];
    if (kinds.length < 2) continue;
    const sameWindow = group.some((c) => group.some((d) => d.windowIndex === c.windowIndex && d.kind !== c.kind));
    if (!sameWindow) {
      kindConflicts.push({ name, kinds: kinds.sort(), chosen: null });
      continue;
    }
    const count = (k: Candidate["kind"]) => group.filter((c) => c.kind === k).length;
    const first = (k: Candidate["kind"]) => Math.min(...group.filter((c) => c.kind === k).map((c) => c.windowIndex));
    const chosen = [...kinds].sort((a, b) => count(b) - count(a) || first(a) - first(b))[0];
    for (const c of group) c.kind = chosen;
    kindConflicts.push({ name, kinds: kinds.sort(), chosen });
  }

  // Union candidates of one kind that share a name, or a form of two or more words, unless their given names differ.
  const parent = candidates.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const members = (root: number) => candidates.filter((_, i) => find(i) === root);
  // Two groups stay apart when given names differ, or when one window listed them as different entities.
  const conflicts = (a: number, b: number) => {
    const given = (c: Candidate) => givenName(c.name);
    for (const x of members(find(a))) {
      for (const y of members(find(b))) {
        if (x.windowIndex === y.windowIndex && x.name !== y.name) return true;
        const gx = given(x);
        const gy = given(y);
        if (gx && gy && gx !== gy) return true;
      }
    }
    return false;
  };
  const union = (x: number, y: number) => {
    const a = find(x);
    const b = find(y);
    if (a !== b && !conflicts(a, b)) parent[Math.max(a, b)] = Math.min(a, b);
  };
  const formKey = (kind: string, form: string) => `${kind}\u0000${significantWords(form).join(" ")}`;
  // Equal names always join. An alias joins only when it is a full name: "Miss Pell" or "the Captain" may be several people.
  const fullName = (form: string) => significantWords(form).filter((w) => !HONORIFICS.has(w.toLowerCase())).length >= 2;
  const byForm = new Map<string, number[]>();
  candidates.forEach((c, i) => {
    for (const form of [c.name, ...c.aliases]) {
      if (form !== c.name && !fullName(form)) continue;
      const key = formKey(c.kind, form);
      byForm.set(key, [...(byForm.get(key) ?? []), i]);
    }
  });
  for (const indices of byForm.values()) for (const i of indices.slice(1)) union(indices[0], i);

  // A group known only by one word joins the single other group with a fuller name ending in that word ("Pell" → "Mrs. Pell").
  const groupForms = () => {
    const forms = new Map<number, Set<string>>();
    candidates.forEach((c, i) => {
      const set = forms.get(find(i)) ?? new Set<string>();
      for (const f of [c.name, ...c.aliases]) set.add(significantWords(f).join(" "));
      forms.set(find(i), set);
    });
    return forms;
  };
  const forms = groupForms();
  for (const [root, own] of forms) {
    const word = [...own][0];
    if (own.size !== 1 || word.includes(" ")) continue;
    const kind = candidates[root].kind;
    const targets = [...forms].filter(
      ([other, set]) =>
        other !== root &&
        candidates[other].kind === kind &&
        [...set].some((f) => f.includes(" ") && f.split(" ").at(-1) === word),
    );
    if (targets.length === 1) union(root, targets[0][0]);
  }

  const groups = new Map<number, Candidate[]>();
  candidates.forEach((c, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), c]));

  const entities: MergedEntity[] = [...groups.values()].map((group) => {
    // A full name over a single word; then the name most windows used; then the one the text uses most; then the shorter.
    const windowsNaming = new Map<string, number>();
    const textCount = new Map<string, number>();
    for (const c of group) {
      windowsNaming.set(c.name, (windowsNaming.get(c.name) ?? 0) + 1);
      for (const [form, n] of Object.entries(c.formCounts)) textCount.set(form, (textCount.get(form) ?? 0) + n);
    }
    const full = (n: string) => (significantWords(n).length > 1 ? 1 : 0);
    const name = [...windowsNaming.keys()].sort(
      (a, b) =>
        full(b) - full(a) ||
        windowsNaming.get(b)! - windowsNaming.get(a)! ||
        (textCount.get(b) ?? 0) - (textCount.get(a) ?? 0) ||
        a.length - b.length ||
        (a < b ? -1 : 1),
    )[0];
    const lead = [...group].sort(
      (a, b) => IMPORTANCE_RANK[b.importance] - IMPORTANCE_RANK[a.importance] || a.windowIndex - b.windowIndex,
    )[0];
    return {
      entityId: entityIdFor(lead.kind, name),
      kind: lead.kind,
      name,
      aliases: [...new Set(group.flatMap((c) => [c.name, ...c.aliases]))].filter((a) => a !== name).sort(),
      description: lead.description,
      importance: lead.importance,
      sourceDivisions: [...new Set(group.flatMap((c) => c.sourceDivisions))].sort(),
      candidateKeys: group.map((c) => c.key),
    };
  });

  // Two groups landing on one ID (same kind and name) become one entity.
  const byId = new Map<string, MergedEntity>();
  for (const e of entities) {
    const existing = byId.get(e.entityId);
    if (!existing) {
      byId.set(e.entityId, e);
      continue;
    }
    existing.aliases = [...new Set([...existing.aliases, ...e.aliases])].filter((a) => a !== existing.name).sort();
    existing.sourceDivisions = [...new Set([...existing.sourceDivisions, ...e.sourceDivisions])].sort();
    existing.candidateKeys.push(...e.candidateKeys);
  }
  const merged = [...byId.values()].sort((a, b) => (a.entityId < b.entityId ? -1 : 1));

  const singleForms = new Map<string, Set<string>>();
  for (const e of merged) {
    for (const form of [e.name, ...e.aliases]) {
      if (significantWords(form).length !== 1) continue;
      const key = formKey(e.kind, form);
      singleForms.set(key, (singleForms.get(key) ?? new Set()).add(e.name));
    }
  }
  const possibleMerges = [...singleForms]
    .filter(([, names]) => names.size > 1)
    .map(([key, names]) => ({ form: key.split("\u0000")[1], entities: [...names].sort() }));

  return { candidates, rejections, droppedAliases: dropped, entities: merged, possibleMerges, kindConflicts };
}
