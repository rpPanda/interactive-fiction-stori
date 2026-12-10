// The words of a voice sheet for a telling (plan/book-engine/c-author-and-narrator.md, C3, C6 and C7): who tells, in what
// person and tense, how they know, the form they write in, and the author pack whose voice it is. Pure text, so the
// writer's prompt, the polish pass and the bench build the same sheet. Used only by stories told under the telling
// profile; a story begun before it keeps its narration line (prompt.ts, narrationLine).
import type { AuthorPack } from "@/src/packs/schema";
import type { Form, PlanDocument, TellingProfile } from "@/src/story/plan-telling";

/** The writer's variant for each form: the marks it opens with, and what the form lets its writer do. */
export const FORM_LINES: Record<Form, string> = {
  prose: "",
  letter:
    "Form: a letter. Open with a line `@date` giving the date as the writer would head it, then a line `@salutation` addressing the person it is to, then the letter in paragraphs, in the writer's own hand and register, written to that person and not to the reader; close with a line `@signature` holding the sign-off and name. It holds what the writer chooses to tell that person, and nothing they could not know.",
  diary:
    "Form: a diary. Each entry opens with a line `@date` giving the day as the writer would head it; the entry follows in paragraphs, private, unguarded and selective, written that evening or the next morning, never addressed to a reader. Do not explain to the diary what the writer already knows.",
  "case-notes":
    "Form: case notes. Each entry opens with a line `@date`, then terse paragraphs: what was observed, then what was concluded, kept apart; the abbreviations and dashes of a working professional; no scene-setting, and no feeling that is not recorded as an observation.",
  testimony:
    'Form: a statement taken down. Open with a line `@heading` naming the witness and the occasion ("Statement of Mrs. Hudson, taken at the police station"); then question and answer, each its own paragraph beginning "Q." or "A."; the witness answers what is asked, in their own words, and does not volunteer what they could not know.',
  document:
    "Form: a document of the story's world (a notice, a deed, an extract, a cutting) in its own conventions. Open with a line `@heading` giving its head or title; then the document in its own words, with an editor's note in square brackets where one is needed.",
};

const ROLE: Record<TellingProfile["narrator"]["teller"]["kind"], string> = {
  protagonist: "the protagonist",
  cast: "a character in the story",
  "third-party": "a witness outside the plot's moving parts, who never decides anything in it",
  chronicler: "someone writing it up after the fact",
  frame: "an outside voice presenting the material",
};

/** How the section is told, as one paragraph of the voice sheet: person, tense, teller, how they know, distance, vantage and reliability. */
export function narratorLine(profile: TellingProfile, focus: string, protagonist: string, documents: Pick<PlanDocument, "key" | "title">[] = []): string {
  const n = profile.narrator;
  const t = n.teller;
  const who = t.kind === "protagonist" ? protagonist : (t.name ?? "the frame voice");
  const tense = `${n.tense} tense`;
  const person =
    n.person === 1
      ? `first person ("I" is ${who})`
      : n.person === 2
        ? `second person ("you" is ${focus})`
        : t.kind === "protagonist"
          ? `third person, staying with ${focus}`
          : `third person, told by ${who} about ${focus} and the others, with no "I"`;
  const role = t.kind === "protagonist" && n.person !== 1 ? "" : ` ${who} is ${ROLE[t.kind]}.`;
  const knows = {
    witnessed: ` ${who} tells only what ${who} sees, hears, is told in the scene or works out, and never what only someone else could know.`,
    "told-by": ` ${who} tells only what ${t.source ?? "someone"} told them, and says so where it matters; nothing they could not have been told.`,
    read: ` ${who} tells only what is in ${documents.find((d) => d.key === t.source)?.title ?? t.source ?? "the document"}, and only the parts of it the brief gives.`,
    omniscient: ` ${who} may tell what the brief gives, and nothing the brief marks as must not.`,
  }[t.howTheyKnow];
  const thoughts = t.kind !== "protagonist" && t.howTheyKnow === "witnessed" ? ` ${focus}'s thoughts are known only from what ${focus} says and does.` : "";
  const distance = { close: "Stay close: inside what the teller sees and feels.", middle: "Keep a middle distance: scene and report in turn.", far: "Stand back: report and summary more than scene." }[n.distance];
  const vantage =
    n.vantage === "retrospective"
      ? "The teller looks back from afterwards. They may hint at what was to come only in the words the section's foreshadowing lines give, and invent no hint of their own."
      : "The teller tells it as it happens, with no knowledge of what follows.";
  const reliability = {
    reliable: "",
    partial: ` ${who} tells it as they saw it, and leaves out what they did not see or would rather not say. They do not lie outright.`,
    unreliable: ` ${who} tells it their own way: they may be mistaken, or tell it to their own credit. Carry any misreading the section's "may" gives without correcting it or hinting that it is wrong.`,
  }[n.reliability];
  return `Narration: ${person}, ${tense}.${role}${knows}${thoughts} ${distance} ${vantage}${reliability}`;
}

/** The lines an author pack adds to a voice sheet: its notes, what its prose dwells on, the phrases it prefers and never uses. Nothing for the world's own voice, which comes from the world. */
export function authorLines(pack: AuthorPack | undefined, voice: string | null): string[] {
  const lines: string[] = [];
  if (pack && pack.source === "pack") {
    lines.push(`Author: ${pack.label}.`, ...pack.notes.map((l) => `- ${l}`));
    if (pack.dwellsOn.length) lines.push(`The prose dwells on: ${pack.dwellsOn.join("; ")}.`);
    if (pack.preferred.length) lines.push(`Preferred: ${pack.preferred.join("; ")}.`);
    if (pack.banned.length) lines.push(`Never: ${pack.banned.join("; ")}.`);
  }
  if (voice) lines.push(`In the teller's own hand: ${voice}`);
  return lines;
}

/** What the frame author's pack holds in every section, whatever a section's own author adds: its banned phrases. */
export const houseRules = (frame: AuthorPack | undefined): string[] => (frame && frame.source === "pack" && frame.banned.length ? [`The book's house style holds in every section. Never: ${frame.banned.join("; ")}.`] : []);
