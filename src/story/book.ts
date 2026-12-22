// What the book says of the world's people a plan casts: their bonds and sheets, copied in by code so the model cannot change them.
import type { BookMaterial } from "./plan";
import { optedInLeads, type CastSettings } from "./cast-policy";
import { bondsAmong, leadsOf, presenceOf, roleProblem, type CastingCandidate, type CastingMaterial, type ChosenCast, type EntryPoint, type RoleSpec } from "./casting";
import { limitProblems } from "./limits";
import { surname } from "./recent";

const NOTE_MAX = 1200;
const BONDS_MAX = 60;

const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/** The book's own sheet for a character, in public fields only: never what the sheet keeps secret. */
export function noteOf(c: CastingCandidate): string {
  const parts = [
    c.summary,
    c.traits && `Traits: ${c.traits}`,
    c.wants && `Wants: ${c.wants}`,
    c.fears && `Fears: ${c.fears}`,
    c.speech && `Speech: ${c.speech}`,
  ].filter(Boolean);
  return clip(parts.join(" "), NOTE_MAX);
}

/** The bonds between the plan's world characters and each one's sheet. Everyone else (invented people) has none. */
export function bookFor(plan: Pick<Casts, "cast">, material: CastingMaterial): BookMaterial {
  const fromWorld = plan.cast.flatMap((c) => {
    const found = c.worldName ? material.candidates.find((x) => x.name === c.worldName) : undefined;
    return found ? [{ key: c.key, candidate: found }] : [];
  });
  const keyOf = new Map(fromWorld.map((x) => [x.candidate.name, x.key]));
  const bonds = bondsAmong(material, [...keyOf.keys()]).flatMap((b) => {
    const from = keyOf.get(b.from);
    const toward = keyOf.get(b.toward);
    return from && toward ? [{ from, toward, standings: b.standings, moment: b.moment }] : [];
  });
  return {
    bonds: bonds.slice(0, BONDS_MAX),
    notes: fromWorld.flatMap((x) => {
      const note = noteOf(x.candidate);
      return note ? [{ key: x.key, note }] : [];
    }),
  };
}

/** The rules a new plan's cast is held to beyond the world's own: the genre's roles, what the reader asked of the cast, the seat the story begins from, and a casting already decided. */
export interface CastRules {
  roles: RoleSpec[];
  policy: CastSettings;
  entry?: EntryPoint | null;
  /** A casting the casting agent decided and code accepted: the plan casts those people in those parts. */
  chosen?: ChosenCast | null;
  /** The roles the plan's own form can record on a cast member (a whodunit's form records the culprit and the false suspects; a genre's own form, every role): the casting's assignments to them are held exactly. Where absent, the roles the pack marks as the story's own (core). */
  carried?: string[];
}

/** What book.ts reads of a plan, whatever the shape of the plan: its cast, and when it has them the chapters and choices. planTexts reads every other field of the plan as text too. */
type Casts = {
  cast: { key: string; name: string; worldName: string | null; role?: string | null; part?: string; sheet?: string }[];
  title?: string;
  hook?: string;
  question?: string;
  stakes?: string | null;
  blurb?: string | null;
  acts?: { number: number; place: string; time: string; present: string[]; beats: string[]; mustNot?: string[]; hook: string | null }[];
  actions?: { key?: string; label: string; outcome: string; place: string | null; after?: number; present?: string[]; effects?: { cost: string | null } }[];
  threads?: { question?: string; answer?: { text: string; target?: string | null; details?: { text: string }[] }; reveals?: { text: string; meaning: string }[]; outcomes?: { line: string }[] }[];
  endings?: { hopeful: string; bittersweet: string; dark: string };
  telling?: { viewpoints: { name: string; about: string }[]; span?: string | null } | null;
};

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * How a person is named in a story's text: by their full name, or by their surname alone when no one else in the world
 * shares it ("Thorne" for Agnes Thorne, but not "Hudson" where there is a Mrs. and a Mr.).
 */
export function namesOf(person: Pick<CastingCandidate, "name">, material: CastingMaterial): RegExp {
  const family = surname(person.name);
  const shared = [...material.candidates.map((c) => c.name), ...(material.allNames ?? [])].filter((n) => n !== person.name && surname(n) === family).length > 0;
  const forms = [person.name, ...(family.length >= 3 && !shared ? [family] : [])];
  return new RegExp(`(?<![\\p{L}])(?:${forms.map(escaped).join("|")})(?![\\p{L}])`, "iu");
}

/** Plan fields that are not the story's own text: what code copies in from the world (the book's notes), and what only names a thing. */
const NOT_TEXT = new Set(["book", "genre", "castPolicy", "seat", "asOf", "length", "canon", "signature"]);
/** A string that only names something (a key, a kind, a pack id), as the plan's keys are written: no text a brief is made of. */
const IDENTIFIER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Every string in a value, wherever it sits, except (unless `named`) ones that only name something, and the fields `skip` names. */
function strings(value: unknown, skip: ReadonlySet<string> = new Set(), named = false): string[] {
  if (typeof value === "string") return !named && IDENTIFIER.test(value) ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((v) => strings(v, skip, named));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => (skip.has(k) ? [] : strings(v, skip, named)));
  return [];
}

/**
 * Where a plan holds text a story is made of, as the story speaks it to a model or a reader: every string of the plan,
 * field by field, so a field a later engine adds (a telling's sections, their marks and foreshadowing, a misreading, a
 * document) is read without anyone listing it. The cast's names are not text (who is cast is checked on its own).
 */
function planTexts(plan: Casts): { where: string; text: string }[] {
  const named: Record<string, (item: Record<string, unknown>, i: number) => string> = {
    cast: (c) => `the cast sheet of "${String(c.name)}"`,
    acts: (a) => `chapter ${String(a.number)}`,
    actions: (a) => `the choice "${String(a.label)}"${a.key ? ` (action "${String(a.key)}")` : ""}`,
    tellings: (t) => `the telling of chapter ${String(t.chapter)}`,
    misreadings: (_, i) => `the misreading ${i + 1}`,
    parts: (p) => `the part "${String(p.title)}"`,
    threads: () => "the thread",
  };
  const whole: Record<string, string> = { telling: "how the story is told", endings: "the endings" };
  const skipped = new Set(["key", "worldName"]);
  return Object.entries(plan as Record<string, unknown>).flatMap(([field, value]) => {
    if (NOT_TEXT.has(field) || value == null) return [];
    if (Array.isArray(value) && named[field]) return value.map((item, i) => ({ where: named[field](item as Record<string, unknown>, i), text: strings(item, field === "cast" ? new Set([...skipped, "name"]) : skipped).join("\n") }));
    return [{ where: whole[field] ?? (typeof value === "string" ? `the ${field}` : `the plan's ${field}`), text: strings(value, skipped).join("\n") }];
  });
}

/**
 * How often a cast member is on stage over the plan's chapters, counting the choices that bring someone on: `sure` the
 * chapters they are in whatever the reader chose (in the chapter's own cast, or brought on by every choice that leads to it),
 * `most` the chapters they may be in on some route (or by some choice).
 */
function staging(plan: Casts, key: string): { sure: number; most: number } {
  let sure = 0;
  let most = 0;
  for (const act of plan.acts ?? []) {
    // The choices offered after the chapter before lead to this one.
    const leading = (plan.actions ?? []).filter((a) => a.after === act.number - 1);
    if (act.present.includes(key)) {
      sure++;
      most++;
    } else if (leading.length) {
      if (leading.every((a) => a.present?.includes(key))) sure++;
      if (leading.some((a) => a.present?.includes(key))) most++;
    }
  }
  return { sure, most };
}

/**
 * The names no text of a story may use: those of the people the reader kept absent (names the story already has, as a
 * candidate's), and those the book has not used by where the story begins (`hidden`: the world's own names for people not
 * yet met, or met under another name). A hidden name is never put in a message that reaches a model: it is a name the story
 * is not to know, and a message that echoed it would tell it.
 */
export function keptOut(material: CastingMaterial, policy: CastSettings): { name: string; hidden: boolean }[] {
  const leads = leadsOf(material);
  return [
    ...material.candidates.flatMap((p) => (!p.dead && presenceOf(p, policy, leads) === "absent" ? [{ name: p.name, hidden: false }] : [])),
    ...(material.later ?? []).map((name) => ({ name, hidden: true })),
  ];
}

/** Who a message means by a name kept out, in words that are safe to send a model: the visible name of someone absent, never a hidden one. */
export const keptOutSubject = ({ name, hidden }: { name: string; hidden: boolean }) =>
  hidden ? "a name the book has not used by this point in the story (the world gives it to someone only later)" : `"${name}", who is absent from this book at the reader's wish,`;

/**
 * The briefs that name someone kept out: the text each chapter's brief holds, on every route it was made for, read string by
 * string, so what code and the plan's marks, foreshadowing, documents and misreadings put into a brief is read as it stands.
 */
export function briefNaming(briefs: { chapter: { number: number } }[], material: CastingMaterial, policy: CastSettings): string[] {
  return [
    ...new Set(
      keptOut(material, policy).flatMap((kept) => {
        const form = namesOf({ name: kept.name }, material);
        const brief = briefs.find((b) => strings(b, new Set(), true).some((t) => form.test(t)));
        return brief ? [`${keptOutSubject(kept)} is named in the brief for chapter ${brief.chapter.number}`] : [];
      }),
    ),
  ];
}

/** Problems with how present the plan's cast is, against what the reader asked: who is absent, featured, a cameo or in the background, the leads, the casting decided, and the seat. */
function presenceProblems(plan: Casts, material: CastingMaterial, rules: CastRules): string[] {
  const { policy, roles } = rules;
  const leads = leadsOf(material);
  const problems: string[] = [];
  const cast = plan.cast.flatMap((c) => {
    const person = c.worldName ? material.candidates.find((x) => x.name === c.worldName) : undefined;
    return person ? [{ member: c, person, spec: c.role ? roles.find((r) => r.role === c.role) : undefined, presence: presenceOf(person, policy, leads) }] : [];
  });
  const chapters = plan.acts?.length ?? 0;
  // A spine knows its chapters' own cast but not yet the choices that bring people on: counted once the plan has its choices.
  const counted = chapters > 0 && (plan.actions?.length ?? 0) > 0;

  for (const { member, person, spec, presence } of cast) {
    if (person.dead) continue;
    if (presence === "absent") problems.push(`"${member.name}" is absent from this book at the reader's wish and may not be cast`);
    if (presence === "background" && spec?.core) problems.push(`"${member.name}" is to stay in the background at the reader's wish, and the ${spec.role} role is one the story turns on`);
    if (spec?.spareLeads && leads.has(person.name) && !optedInLeads(policy)) problems.push(`"${member.name}" is one of the world's leading characters, kept out of the ${spec.role} role; cast someone else in it`);
    if (spec) {
      const why = roleProblem(material, person, spec);
      if (why) problems.push(`cast member "${member.name}" cannot take the ${spec.role} role: ${why}`);
    }
    if (presence === "cameo" && counted && staging(plan, member.key).most > 1) problems.push(`"${member.name}" is a cameo at the reader's wish: on stage in at most one chapter, and some route, with the choices that bring them on, has them in ${staging(plan, member.key).most}`);
  }

  for (const spec of roles) {
    const holders = plan.cast.filter((c) => c.role === spec.role);
    if (spec.max !== undefined && holders.length > spec.max) problems.push(`${holders.length} cast members have the ${spec.role} role; at most ${spec.max} may`);
  }

  for (const person of material.candidates) {
    if (person.dead) continue;
    const presence = presenceOf(person, policy, leads);
    const members = cast.filter((c) => c.person === person);
    if (presence === "featured") {
      const half = Math.ceil(chapters / 2);
      if (!members.length) problems.push(`"${person.name}" is to be featured at the reader's wish: cast them, with worldName set to the name exactly`);
      else if (counted && !members.some((m) => staging(plan, m.member.key).sure >= half)) problems.push(`"${person.name}" is to be featured at the reader's wish: on stage in at least ${half} of the ${chapters} chapters whatever the reader chooses (the chapter's present, or every choice that leads to it bringing them on)`);
    }
  }

  // Nobody the reader kept out of the book, and nobody the book has not yet met where the story begins, is named in the story's text.
  const texts = planTexts(plan);
  const named = new Set<string>();
  for (const kept of keptOut(material, policy)) {
    const where = texts.find((t) => namesOf({ name: kept.name }, material).test(t.text));
    if (where) named.add(`${keptOutSubject(kept)} is named in ${where.where}`);
  }
  problems.push(...named);

  // Every assignment the casting made is held: each person is cast, and given the role wherever the plan's form can record one.
  const held = (role: string | null) => role !== null && (rules.carried ?? roles.filter((r) => r.core).map((r) => r.role)).includes(role);
  for (const pick of rules.chosen?.picks ?? []) {
    if (pick.name) {
      const member = plan.cast.find((c) => c.worldName === pick.name);
      if (!member) problems.push(`the casting decided for this story has "${pick.name}" in ${pick.role ? `the ${pick.role} role` : "the cast"}: cast them, with worldName set to the name exactly`);
      else if (held(pick.role) && member.role !== pick.role) problems.push(`the casting decided for this story has "${pick.name}" in the ${pick.role} role, and the plan gives "${member.name}" ${member.role ? `the ${member.role} role` : "no role of the genre"}`);
    } else if (held(pick.role)) {
      const held = plan.cast.find((c) => c.role === pick.role && c.worldName !== null);
      if (held) problems.push(`the casting decided that nobody in the world fits the ${pick.role} role, and the plan gives it to "${held.name}", from the world: invent someone`);
    }
  }

  const seat = rules.entry;
  if (seat && roles.some((r) => r.seat)) {
    const met = seat.meets.flatMap((name) => {
      const person = material.candidates.find((c) => c.name === name);
      return person && !person.dead && presenceOf(person, policy, leads) !== "absent" ? [person.name] : [];
    });
    const meeting = cast.filter((c) => met.includes(c.person.name));
    if (met.length && !meeting.length) problems.push(`the story begins as ${seat.role}, where the reader meets ${met.join(" and ")}: cast at least one of them`);
    else if (meeting.length && chapters && !meeting.some((m) => plan.acts![0].present.includes(m.member.key))) problems.push(`the story begins as ${seat.role}, where the reader meets ${met.join(" and ")}: chapter 1 puts at least one of them on stage (present)`);
  }
  return problems;
}

/**
 * Problems with who the plan casts from the world: someone the world does not have, or someone the book has dead. With
 * `rules` (a new plan, never a replay of a stored one) also the genre's role rules and what the reader asked of the cast.
 */
export function castProblems(plan: Casts, material: CastingMaterial, rules?: CastRules): string[] {
  const names = plan.cast.map((c) => c.name.trim().toLowerCase());
  const twice = names.flatMap((n, i) => (names.indexOf(n) < i ? [`two cast members are named "${n}"; each person has one name, so a viewpoint can name only one of them`] : []));
  return [
    ...twice,
    ...plan.cast.flatMap((c) => {
      if (!c.worldName) {
        const mine = c.name.trim().toLowerCase();
        const hidden = (material.later ?? []).some((n) => n.trim().toLowerCase() === mine);
        const taken = [...material.candidates.map((x) => x.name), ...(material.allNames ?? [])].map((n) => n.trim().toLowerCase());
        // A name the book has not used by this point is not confirmed to be anyone's: the message does not say it belongs to a character of the world.
        if (hidden) return [`cast member "${c.name}" has a name the story cannot use at this point; give the invented person another name`];
        return taken.includes(mine) ? [`cast member "${c.name}" has the name of a character of the world; set worldName to it exactly, or give the invented person another name`] : [];
      }
      const found = material.candidates.find((x) => x.name === c.worldName);
      if (!found) return [`cast member "${c.name}" has worldName "${c.worldName}", which is not one of the world's characters as listed; use the name exactly, or invent the person (worldName null)`];
      if (found.dead) return [`cast member "${c.name}" is dead in the book and may not appear alive in a story`];
      return [];
    }),
    ...(rules ? [...presenceProblems(plan, material, rules), ...limitProblems(plan, material.limits)] : []),
  ];
}
