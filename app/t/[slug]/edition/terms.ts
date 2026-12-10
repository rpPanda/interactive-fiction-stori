// The words of an edition's terms, from the title's own data: the printed line and the printed option groups.
import { PRINTED_FOR_DEFAULT } from "@/lib/edition";
import { closeTo, lengthKind, lengthLine, planningTime } from "@/lib/titles";
import { CAST_DEFAULTS, PRESENCES, type CastDefault, type CastPicker, type CastSettings, type Presence } from "@/src/story/cast-policy";
import { CANONS, LENGTHS, TONE_LABEL, TONES, type Canon, type Length, type Tone } from "@/src/story/terms";

/** "Begins after they end" waits for S3: until the engine plans it, a reader is offered only these two. */
export const OFFERED_CANONS = CANONS.filter((c) => c !== "after");

/** Printed when the reader leaves "Printed for" blank. */
export const DEFAULT_PRINTED_FOR = PRINTED_FOR_DEFAULT;

/** What each length offers as its detail line on Your edition. */
export const LENGTH_DETAIL: Record<Length, string> = {
  short: "three chapters, about 20 minutes",
  medium: "about ten chapters, about an hour",
  novel: "about twenty chapters, about two hours",
};

export function isLength(value: string): value is Length {
  return (LENGTHS as readonly string[]).includes(value);
}

/** A length other than the title's is planned for this reader, on the world's page: the note that says so. */
export const planNote = (length: Length) => `${lengthKind(length)} is planned for you alone, in ${planningTime(length)}, and then waits on your shelf.`;

/** The button that asks for it. */
export const askLabel = (length: Length) => `Ask for ${lengthKind(length).toLowerCase()}`;

/** Where it is asked: the world's page starts the ask once on opening (app/w/[world]/Another.tsx), with the cast and way in the reader set. */
export const askHref = (worldSlug: string, length: Length, own: { cast?: CastSettings; seat?: string } = {}) =>
  `/w/${worldSlug}?ask=${length}${own.cast ? `&cast=${encodeURIComponent(JSON.stringify(own.cast))}` : ""}${own.seat ? `&seat=${encodeURIComponent(own.seat)}` : ""}`;

/** A cast or way in other than the title's own is planned for this reader alone, on the world's page: the note that says so. */
export const castNote = (length: Length) => `This cast and way in are set for you alone, in ${planningTime(length)}, and then wait on your shelf.`;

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

/** "A short story of about 20 minutes, close to Doyle’s book, and tense." */
export function termsLine({ length = "short", canon, tone, author }: { length?: Length; canon: Canon; tone: Tone; author: string | null }) {
  return `${lengthLine(length)}, ${CANON_IN_LINE[canon](author)}, and ${tone}.`;
}

const LEAD_LINE: Record<CastDefault, string | null> = { "leads-present": null, "leads-central": "The leading people at the centre", "leads-absent": "Without the leading people" };

const list = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`);

/** What the reader chose of the cast and the way in, as one printed line under the terms ("Holmes featured. Coming in as a lodger."); null when nothing is chosen. */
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
    place ? `Coming in as ${place.role}` : null,
  ].filter((x): x is string => x !== null);
  return parts.length ? `${parts.join(". ")}.` : null;
}
