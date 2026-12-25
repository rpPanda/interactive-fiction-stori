// The words of an edition's terms, from the title's own data: the printed line and the printed option groups.
import { type Edition, type OpenTerms, PRINTED_FOR_DEFAULT } from "@/lib/edition";
import { closeTo, lengthLine } from "@/lib/titles";
import { ageOf } from "@/src/story/age";
import type { CastDefault, CastPicker, CastSettings, Presence } from "@/src/story/cast-policy";
import { DEFAULT_GENRE, NARRATION_PERSONS, NARRATION_TENSES, TONE_LABEL, TONES, type Canon, type Length, type NarrationTerms, type ProtagonistPronounPreference, type Tone } from "@/src/story/terms";
import type { TitleStartPolicy } from "@/src/story/titles";

/** Browser-only handoff of a reader's age to the world's page ask (app/w/[world]/Another.tsx); Your edition no longer writes it. */
export const leadAgeStorageKey = (world: string) => `ifstori:lead-age:${world}`;

/** Printed when the reader leaves "Printed for" blank. */
export const DEFAULT_PRINTED_FOR = PRINTED_FOR_DEFAULT;

/** Shown where no closeness is one the start would take: the same words a begin refused on bad terms gives. */
export const TERMS_INCOMPLETE = "The edition’s terms are incomplete.";

/** A length other than the title's is planned for this reader, on the world's page: the link that asks for it. */
export const askHref = (worldSlug: string, length: Length, own: { cast?: CastSettings; seat?: string } = {}, kind: { genre?: string; narration?: NarrationTerms } = {}) =>
  `/w/${worldSlug}?ask=${length}${own.cast ? `&cast=${encodeURIComponent(JSON.stringify(own.cast))}` : ""}${own.seat ? `&seat=${encodeURIComponent(own.seat)}` : ""}${kind.genre && kind.genre !== DEFAULT_GENRE ? `&genre=${encodeURIComponent(kind.genre)}` : ""}${kind.narration && Object.keys(kind.narration).length ? `&narration=${encodeURIComponent(JSON.stringify(kind.narration))}` : ""}`;

/** A cast or way in other than the title's own is planned for this reader alone, on the world's page: the note that says so. */
export const castNote = () => "This cast and way in are set for you alone, and then wait on your shelf.";

export const toneLabel = (tone: Tone) => TONE_LABEL[tone];

export function isTone(value: string): value is Tone {
  return (TONES as readonly string[]).includes(value);
}

/** Whether a closeness is one the title's policy offers (TitleStartPolicy.canons). */
export function isCanon(value: string, offered: readonly Canon[]): value is Canon {
  return (offered as readonly string[]).includes(value);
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

/** Whether the reader's own description of the protagonist makes them an adult, as the engine reads it (casting.ts leadAgeOf, server only). */
export const leadIsAdult = (readerAbout: string, plannedAbout: string | null | undefined) => ageOf(readerAbout) === "adult" && ageOf(plannedAbout) !== "minor";

/**
 * The terms an edition records when its book is opened, from what the server allows for the title (`policy`). A published
 * title keeps its approved tone and telling, so no closeness, telling or pronoun it does not allow is recorded, whatever an
 * earlier copy held. A requested title keeps the closeness and telling the reader chose, but only a closeness the title
 * offers (a title planned for one keeps its own). Pronouns and the age are recorded only where the title takes them.
 */
export function openingTerms(
  policy: TitleStartPolicy,
  picked: { tone: Tone; canon: Canon; narration: NarrationTerms | undefined; protagonistPronouns: ProtagonistPronounPreference | null; protagonistAbout: string },
) {
  return {
    tone: policy.locked?.tone ?? picked.tone,
    canon: policy.canons.includes(picked.canon) ? picked.canon : null,
    narration: policy.requested ? (picked.narration ?? null) : null,
    protagonistPronouns: policy.allowPronouns ? picked.protagonistPronouns : null,
    protagonistAbout: policy.controls.protagonistAbout ? picked.protagonistAbout.trim() || null : null,
  };
}

/** Whether a stored telling is one the page offers for this title: the person and tense it shows, and the tellers and authors its plan and world allow. */
function offersNarration(narration: NarrationTerms, choices: NarrationChoices) {
  const { person, tense, teller, author } = narration;
  return (
    (person === undefined || OFFERED_PERSONS.includes(person)) &&
    (tense === undefined || OFFERED_TENSES.includes(tense)) &&
    (teller === undefined || choices.tellers.some((t) => tellerValue(t) === tellerValue(teller))) &&
    (author === undefined || choices.authors.some((a) => a.id === author))
  );
}

/**
 * The stored terms of an edition that this title still takes, as the form starts from them: a closeness only if the title
 * offers it, a telling only on a requested title and only as the page offers it, and pronouns or an age only where the title
 * takes them. The rest is left out, so the page starts from the title's own terms.
 */
export function storedTerms(policy: TitleStartPolicy, choices: NarrationChoices, stored: Edition | null | undefined) {
  return {
    canon: stored?.canon && policy.canons.includes(stored.canon) ? stored.canon : undefined,
    narration: policy.requested && stored?.narration && offersNarration(stored.narration, choices) ? stored.narration : undefined,
    protagonistPronouns: policy.allowPronouns ? stored?.protagonistPronouns : undefined,
    protagonistAbout: policy.controls.protagonistAbout ? stored?.protagonistAbout : undefined,
  };
}

/**
 * The terms a stored edition keeps under this title when it is opened from the back cover, where no edition page has checked them:
 * a closeness, telling, pronouns or age the title does not take is cleared (null) so the record never holds a value the start would
 * refuse. A published title's tone is its locked tone.
 */
export function permittedTerms(policy: TitleStartPolicy, stored: Pick<Edition, "tone" | "canon" | "narration" | "protagonistPronouns" | "protagonistAbout">): OpenTerms {
  const kept = <T>(value: T | undefined, takes: boolean) => (value === undefined ? undefined : takes ? value : null);
  return {
    tone: policy.locked ? policy.locked.tone : stored.tone,
    canon: kept(stored.canon, policy.canons.some((canon) => canon === stored.canon)),
    narration: kept(stored.narration, policy.requested),
    protagonistPronouns: kept(stored.protagonistPronouns, policy.allowPronouns),
    protagonistAbout: kept(stored.protagonistAbout, policy.controls.protagonistAbout),
  };
}
