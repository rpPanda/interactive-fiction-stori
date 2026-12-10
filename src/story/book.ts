// What the book says of the world's people a plan casts: their bonds and sheets, copied in by code so the model cannot change them.
import type { BookMaterial } from "./plan";
import { optedInLeads, type CastSettings } from "./cast-policy";
import { bondsAmong, leadsOf, presenceOf, roleProblem, type CastingCandidate, type CastingMaterial, type EntryPoint, type RoleSpec } from "./casting";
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
export function bookFor(plan: Casts, material: CastingMaterial): BookMaterial {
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

/** The rules a new plan's cast is held to beyond the world's own: the genre's roles, what the reader asked of the cast, and the seat the story begins from. */
export interface CastRules {
  roles: RoleSpec[];
  policy: CastSettings;
  entry?: EntryPoint | null;
}

/** What book.ts reads of a plan, whatever the shape of the plan: its cast, and when it has them the chapters and choices, whose text must not name an absent person. */
type Casts = {
  cast: { key: string; name: string; worldName: string | null; role?: string | null; part?: string; sheet?: string }[];
  title?: string;
  hook?: string;
  question?: string;
  stakes?: string | null;
  blurb?: string | null;
  acts?: { number: number; place: string; time: string; present: string[]; beats: string[]; mustNot?: string[]; hook: string | null }[];
  actions?: { label: string; outcome: string; place: string | null; effects?: { cost: string | null } }[];
};

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * How a person is named in a story's text: by their full name, or by their surname alone when no one else in the world
 * shares it ("Holmes" for Sherlock Holmes, but not "Hudson" where there is a Mrs. and a Mr.).
 */
export function namesOf(person: Pick<CastingCandidate, "name">, material: CastingMaterial): RegExp {
  const family = surname(person.name);
  const shared = [...material.candidates.map((c) => c.name), ...(material.allNames ?? [])].filter((n) => n !== person.name && surname(n) === family).length > 0;
  const forms = [person.name, ...(family.length >= 3 && !shared ? [family] : [])];
  return new RegExp(`(?<![\\p{L}])(?:${forms.map(escaped).join("|")})(?![\\p{L}])`, "iu");
}

/** The places in a plan's text where a story speaks to a model or a reader: what a brief is made of, and the cover. */
function briefTexts(plan: Casts): { where: string; text: string }[] {
  return [
    { where: "the title", text: plan.title ?? "" },
    { where: "the hook", text: plan.hook ?? "" },
    { where: "the question", text: plan.question ?? "" },
    { where: "the stakes", text: plan.stakes ?? "" },
    { where: "the blurb", text: plan.blurb ?? "" },
    ...plan.cast.flatMap((c) => [{ where: `the cast sheet of "${c.name}"`, text: `${c.part ?? ""} ${c.sheet ?? ""}` }]),
    ...(plan.acts ?? []).flatMap((a) => [
      { where: `chapter ${a.number}`, text: [a.place, a.time, a.hook ?? "", ...a.beats, ...(a.mustNot ?? [])].join("\n") },
    ]),
    ...(plan.actions ?? []).map((a) => ({ where: `the choice "${a.label}"`, text: [a.label, a.outcome, a.place ?? "", a.effects?.cost ?? ""].join("\n") })),
  ];
}

/** Problems with how present the plan's cast is, against what the reader asked: who is absent, featured, a cameo or in the background, and the leads. */
function presenceProblems(plan: Casts, material: CastingMaterial, rules: CastRules): string[] {
  const { policy, roles } = rules;
  const leads = leadsOf(material);
  const problems: string[] = [];
  const cast = plan.cast.flatMap((c) => {
    const person = c.worldName ? material.candidates.find((x) => x.name === c.worldName) : undefined;
    return person ? [{ member: c, person, spec: c.role ? roles.find((r) => r.role === c.role) : undefined, presence: presenceOf(person, policy, leads) }] : [];
  });
  const chapters = plan.acts?.length ?? 0;
  const onStage = (key: string) => (plan.acts ?? []).filter((a) => a.present.includes(key)).length;

  for (const { member, person, spec, presence } of cast) {
    if (person.dead) continue;
    if (presence === "absent") problems.push(`"${member.name}" is absent from this book at the reader's wish and may not be cast`);
    if (presence === "background" && spec?.core) problems.push(`"${member.name}" is to stay in the background at the reader's wish, and the ${spec.role} role is one the story turns on`);
    if (spec?.spareLeads && leads.has(person.name) && !optedInLeads(policy)) problems.push(`"${member.name}" is one of the world's leading characters, kept out of the ${spec.role} role; cast someone else in it`);
    if (spec) {
      const why = roleProblem(material, person, spec);
      if (why) problems.push(`cast member "${member.name}" cannot take the ${spec.role} role: ${why}`);
    }
    if (presence === "cameo" && chapters && onStage(member.key) > 1) problems.push(`"${member.name}" is a cameo at the reader's wish: on stage in at most one chapter, not ${onStage(member.key)}`);
  }

  for (const person of material.candidates) {
    if (person.dead) continue;
    const presence = presenceOf(person, policy, leads);
    const members = cast.filter((c) => c.person === person);
    if (presence === "featured") {
      if (!members.length) problems.push(`"${person.name}" is to be featured at the reader's wish: cast them, with worldName set to the name exactly`);
      else if (chapters && !members.some((m) => onStage(m.member.key) >= Math.ceil(chapters / 2))) problems.push(`"${person.name}" is to be featured at the reader's wish: on stage (present) in at least ${Math.ceil(chapters / 2)} of the ${chapters} chapters`);
    }
    if (presence === "absent") {
      const form = namesOf(person, material);
      const where = briefTexts(plan).find((t) => form.test(t.text));
      if (where) problems.push(`"${person.name}" is absent from this book at the reader's wish, and is named in ${where.where}`);
    }
  }

  const seat = rules.entry;
  if (seat && roles.some((r) => r.seat)) {
    const met = seat.meets.flatMap((name) => {
      const person = material.candidates.find((c) => c.name === name);
      return person && !person.dead && presenceOf(person, policy, leads) !== "absent" ? [person.name] : [];
    });
    if (met.length && !cast.some((c) => met.includes(c.person.name))) problems.push(`the story begins as ${seat.role}, where the reader meets ${met.join(" and ")}: cast at least one of them`);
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
        const taken = [...material.candidates.map((x) => x.name), ...(material.allNames ?? [])].map((n) => n.trim().toLowerCase());
        const same = taken.includes(c.name.trim().toLowerCase());
        return same ? [`cast member "${c.name}" has the name of a character of the world; set worldName to it exactly, or give the invented person another name`] : [];
      }
      const found = material.candidates.find((x) => x.name === c.worldName);
      if (!found) return [`cast member "${c.name}" has worldName "${c.worldName}", which is not one of the world's characters as listed; use the name exactly, or invent the person (worldName null)`];
      if (found.dead) return [`cast member "${c.name}" is dead in the book and may not appear alive in a story`];
      return [];
    }),
    ...(rules ? presenceProblems(plan, material, rules) : []),
  ];
}
