// What the book says of the world's people a plan casts: their bonds and sheets, copied in by code so the model cannot change them.
import type { BookMaterial } from "./plan";
import { bondsAmong, type CastingCandidate, type CastingMaterial } from "./casting";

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
/** What book.ts reads of a plan: its cast, whatever the shape of the plan. */
type Casts = { cast: { key: string; name: string; worldName: string | null }[] };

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

/** Problems with who the plan casts from the world: someone the world does not have, or someone the book has dead. */
export function castProblems(plan: Casts, material: CastingMaterial): string[] {
  const names = plan.cast.map((c) => c.name.trim().toLowerCase());
  const twice = names.flatMap((n, i) => (names.indexOf(n) < i ? [`two cast members are named "${n}"; each person has one name, so a viewpoint can name only one of them`] : []));
  return [...twice, ...plan.cast.flatMap((c) => {
    if (!c.worldName) {
      const taken = [...material.candidates.map((x) => x.name), ...(material.allNames ?? [])].map((n) => n.trim().toLowerCase());
      const same = taken.includes(c.name.trim().toLowerCase());
      return same ? [`cast member "${c.name}" has the name of a character of the world; set worldName to it exactly, or give the invented person another name`] : [];
    }
    const found = material.candidates.find((x) => x.name === c.worldName);
    if (!found) return [`cast member "${c.name}" has worldName "${c.worldName}", which is not one of the world's characters as listed; use the name exactly, or invent the person (worldName null)`];
    if (found.dead) return [`cast member "${c.name}" is dead in the book and may not appear alive in a story`];
    return [];
  })];
}
