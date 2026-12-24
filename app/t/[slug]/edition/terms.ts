// The words of an edition's terms, from the title's own data: the printed line and the printed option groups.
import { PRINTED_FOR_DEFAULT } from "@/lib/edition";
import { chapterRange, closeTo, lengthKind, lengthLine } from "@/lib/titles";
import { CAST_DEFAULTS, PRESENCES, type CastDefault, type CastPicker, type CastSettings, type Presence } from "@/src/story/cast-policy";
import { CANONS, DEFAULT_GENRE, LENGTHS, NARRATION_PERSONS, NARRATION_TENSES, TONE_LABEL, TONES, type Canon, type Length, type NarrationTerms, type Tone } from "@/src/story/terms";

/** Temporary, browser-only handoff from Your edition to its world-page ask. */
export const leadAgeStorageKey = (world: string) => `ifstori:lead-age:${world}`;

/** "Begins after they end" waits for S3: until the engine plans it, a reader is offered only these two. */
export const OFFERED_CANONS = CANONS.filter((c) => c !== "after");

/** Printed when the reader leaves "Printed for" blank. */
export const DEFAULT_PRINTED_FOR = PRINTED_FOR_DEFAULT;

/** What each length offers as its detail line on Your edition. */
export const LENGTH_DETAIL: Record<Length, string> = {
  short: chapterRange("short"),
  medium: chapterRange("medium"),
  novel: chapterRange("novel"),
};

export function isLength(value: string): value is Length {
  return (LENGTHS as readonly string[]).includes(value);
}

/** A length other than the title's is planned for this reader, on the world's page: the note that says so. */
export const planNote = (length: Length) => `${lengthKind(length)} is planned for you alone, and then waits on your shelf.`;

/** The button that asks for it. */
export const askLabel = (length: Length) => `Ask for ${lengthKind(length).toLowerCase()}`;

/**
 * Where it is asked: the world's page starts the ask once on opening (app/w/[world]/Another.tsx), with the cast and way in the
 * reader set, the genre the title is in (the mystery is left out: it is the plain ask) and how they asked to have it told.
 */
export const askHref = (worldSlug: string, length: Length, own: { cast?: CastSettings; seat?: string } = {}, kind: { genre?: string; narration?: NarrationTerms } = {}) =>
  `/w/${worldSlug}?ask=${length}${own.cast ? `&cast=${encodeURIComponent(JSON.stringify(own.cast))}` : ""}${own.seat ? `&seat=${encodeURIComponent(own.seat)}` : ""}${kind.genre && kind.genre !== DEFAULT_GENRE ? `&genre=${encodeURIComponent(kind.genre)}` : ""}${kind.narration && Object.keys(kind.narration).length ? `&narration=${encodeURIComponent(JSON.stringify(kind.narration))}` : ""}`;

/** A cast or way in other than the title's own is planned for this reader alone, on the world's page: the note that says so. */
export const castNote = () => "This cast and way in are set for you alone, and then wait on your shelf.";

export function isPresence(value: string): value is Presence {
  return (PRESENCES as readonly string[]).includes(value);
}

export function isCastDefault(value: string): value is CastDefault {
  return (CAST_DEFAULTS as readonly string[]).includes(value);
}

export const toneLabel = (tone: Tone) => TONE_LABEL[tone];

export function isTone(value: string): value is Tone {
  return (TONES as readonly string[]).includes(value);
}

export function isCanon(value: string): value is Canon {
  return (OFFERED_CANONS as readonly string[]).includes(value);
}

/** The option shown for each degree of closeness to the books; worded as the back cover's defaults line words it. */
export function canonLabel(canon: Canon, author: string | null) {
  if (canon === "keep") return `Close to ${closeTo(author)}`;
  return canon === "depart" ? "May depart from them" : "Begins after they end";
}

export function canonHint(world: string, author: string | null) {
  return `${world} as ${author ? `${author} wrote it` : "the books have it"}, or freer.`;
}

const CANON_IN_LINE: Record<Canon, (author: string | null) => string> = {
  keep: (author) => `close to ${closeTo(author)}`,
  depart: () => "free to depart from the books",
  after: () => "beginning after the books end",
};

/** "A short story of 3 chapters, close to Doyle’s book, and tense." */
export function termsLine({ length = "short", chapters, canon, tone, author }: { length?: Length; chapters?: number; canon: Canon; tone: Tone; author: string | null }) {
  return `${lengthLine(length, chapters)}, ${CANON_IN_LINE[canon](author)}, and ${tone}.`;
}

const LEAD_LINE: Record<CastDefault, string | null> = { "leads-present": null, "leads-central": "The leading people at the centre", "leads-absent": "Without the leading people" };

const list = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`);

/** The role a seat is given when its own lies past the story's cutoff (NEWCOMER in src/agents/tools/world.ts). */
const GENERIC_ROLE = /^an? newcomer$/i;

/**
 * What each seat is called on the edition page, in lower case: its role. A seat whose role is withheld is only "a newcomer",
 * so it goes by the people it meets there ("a newcomer who meets Ana and Bo"); seats still alike are told apart by their
 * order ("a newcomer who meets Ana (2)").
 */
export function seatLabels(seats: CastPicker["seats"]): Map<string, string> {
  const labels = new Map<string, string>();
  const seen = new Map<string, number>();
  for (const s of seats) {
    const base = GENERIC_ROLE.test(s.role.trim()) && s.meets?.length ? `${s.role} who meets ${list(s.meets)}` : s.role;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    labels.set(s.id, n === 1 ? base : `${base} (${n})`);
  }
  return labels;
}

/** What the reader chose of the cast and the way in, as one printed line under the terms ("Agnes Thorne featured. Coming in as a lodger."); null when nothing is chosen. */
export function castLine({ cast, seat, picker }: { cast: CastSettings; seat: string; picker: CastPicker }): string | null {
  const named = (presence: Presence) => picker.people.filter((p) => cast.presence[p.id] === presence).map((p) => p.name);
  const featured = named("featured");
  const absent = named("absent");
  const cameo = named("cameo");
  const place = picker.seats.find((s) => s.id === seat);
  const parts = [
    LEAD_LINE[cast.default],
    featured.length ? `${list(featured)} featured` : null,
    cameo.length ? `${list(cameo)} in a cameo` : null,
    absent.length ? `Without ${list(absent)}` : null,
    place ? `Coming in as ${seatLabels(picker.seats).get(place.id)}` : null,
  ].filter((x): x is string => x !== null);
  return parts.length ? `${parts.join(". ")}.` : null;
}

/**
 * The persons and tenses the edition page offers for how a story is told (plan/book-engine/c-author-and-narrator.md, C9).
 * The engine writes them all; second person and present tense raise the stock-phrase rate, so they are offered only once
 * the prose bench clears them (the plan's own risk): widen these two lists then, and the page shows the choices.
 */
export const OFFERED_PERSONS: readonly (typeof NARRATION_PERSONS)[number][] = ["third"];
export const OFFERED_TENSES: readonly (typeof NARRATION_TENSES)[number][] = ["past"];

export const PERSON_LABEL = { third: "Third person", second: "Second person" } as const;
export const TENSE_LABEL = { past: "Past tense", present: "Present tense" } as const;

/** What the page knows of how a title may be told, worked out on the server from the title's plan and the author packs. */
export interface NarrationChoices {
  /** Who may tell the whole story, as the plan allows: the protagonist, and a chronicler or a third party from its cast. */
  tellers: { kind: "protagonist" | "chronicler" | "third-party"; name: string | null }[];
  /** The author packs a story may be written in; the world's own voice first. */
  authors: { id: string; label: string }[];
  /** How the reader asked to have this title told when they asked for it (the plan keeps it): what the page starts from, in place of the defaults. */
  asked?: NarrationTerms;
}

/** The value a teller option carries in the form. */
export const tellerValue = (t: { kind: string; name: string | null }) => (t.name ? `${t.kind}:${t.name}` : t.kind);

/** The words of a teller option: "The protagonist", "Dr. Corder, writing it up", "Mr. Farrant, who saw it". */
export function tellerLabel(t: { kind: string; name: string | null }) {
  if (t.kind === "protagonist" || !t.name) return "As the story is told";
  return t.kind === "chronicler" ? `${t.name}, writing it up afterwards` : `${t.name}, who was there`;
}

/** What the reader picked, as the engine takes it: only what differs from the title's own, so a default begins the title as it stands. */
export function narrationTerms(picked: { person: string; tense: string; teller: string; author: string }, choices: NarrationChoices): NarrationTerms | undefined {
  const teller = choices.tellers.find((t) => tellerValue(t) === picked.teller);
  const terms: NarrationTerms = {
    ...(picked.person !== "third" && (NARRATION_PERSONS as readonly string[]).includes(picked.person) ? { person: picked.person as NarrationTerms["person"] } : {}),
    ...(picked.tense !== "past" && (NARRATION_TENSES as readonly string[]).includes(picked.tense) ? { tense: picked.tense as NarrationTerms["tense"] } : {}),
    ...(teller && teller.kind !== "protagonist" ? { teller } : {}),
    ...(picked.author && picked.author !== "world-voice" && choices.authors.some((a) => a.id === picked.author) ? { author: picked.author } : {}),
  };
  // A title asked for with a way of telling keeps it unless the reader says otherwise: choosing the defaults says so, as an empty answer.
  return Object.keys(terms).length ? terms : choices.asked ? {} : undefined;
}

/** What the page offers for a title: who may tell it, as its plan allows, and the author packs, the world's own voice first. */
export function narrationChoices(tellers: NarrationChoices["tellers"], authors: { id: string; label: string }[], asked?: NarrationTerms): NarrationChoices {
  const own = authors.filter((a) => a.id === "world-voice").map((a) => ({ id: a.id, label: "The book’s own voice" }));
  return { tellers, authors: [...own, ...authors.filter((a) => a.id !== "world-voice")], ...(asked && Object.keys(asked).length ? { asked } : {}) };
}
