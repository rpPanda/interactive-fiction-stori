import { lookOfKit } from "@/lib/kit";
import { placeText, plateInstruction, type PlateSubject } from "@/lib/plate-prompt";
import { validateReadingExperience } from "@/lib/reading-experience";
import { FACE, LOOSENESS } from "@/src/art/brief";
import { subjectOf, type PlateWorld } from "@/src/plates/context";
import { matchPlace, type WorldPlace } from "@/src/plates/resolve";
import { RATINGS, type Rating } from "@/src/world/operations";

const STYLE_ID = /^[a-z][a-z0-9-]{0,39}$/;
const DETAILS_MAX = 4;
const ALT_MAX = 280;

export interface MemoryArtInput {
  /** The stored experience snapshot. It is revalidated against this edition's chapter count. */
  experience: unknown;
  plannedChapters: number;
  chapter: {
    number: number;
    complete: boolean;
    error: string | null;
    gate: "held" | "released" | null;
    /** As stored: plain prose. A place is found by its name in the text, as the reading page finds place plates. */
    paragraphs: readonly string[];
  };
  /** The ordered, committed choices before this chapter; chapter one has none. */
  preChapterPrefix: { committed: boolean; actions: readonly string[] };
  /** Private identity inputs. These are returned separately and must not be sent to an image provider. */
  edition: { id: string; snapshot: number };
  style: { id: string; version: number; allowed: boolean };
  currentRating: Rating;
  briefRating: Rating;
  interiorArtEnabled: boolean;
  /** The pinned places, sheets and era used to resolve and draw the reader's place plates. */
  world: PlateWorld;
}

export type MemoryArtIneligibleReason =
  | "invalid-experience"
  | "interior-not-selected"
  | "chapter-not-selectable"
  | "final-chapter"
  | "chapter-out-of-range"
  | "chapter-not-selected"
  | "chapter-not-verified"
  | "route-not-committed"
  | "interior-art-disabled"
  | "style-not-allowed"
  | "rating-not-allowed"
  | "identity-incomplete"
  | "no-safe-material";

export interface MemoryArtBrief {
  rating: Rating;
  instruction: string;
}

export type MemoryArtSelection =
  | { eligible: false; reason: MemoryArtIneligibleReason }
  | {
      eligible: true;
      /** G2's deterministic private-storage inputs; never provider-facing. */
      identity: {
        editionId: string;
        chapter: number;
        acceptedRoute: string[];
        snapshot: number;
        style: { id: string; version: number };
      };
      /** The only part of this result that may be sent to an image provider. */
      brief: MemoryArtBrief;
      alt: string;
      fallback: string;
    };

const ineligible = (reason: MemoryArtIneligibleReason): MemoryArtSelection => ({ eligible: false, reason });

const safeDetails = (subject: PlateSubject) =>
  subject.details.filter((detail): detail is string => typeof detail === "string" && Boolean(detail.trim()) && !FACE.test(detail)).slice(0, DETAILS_MAX);

/**
 * Selects a private chapter-memory art job without I/O. Keep `identity` away from providers and pass only `brief`.
 */
export function selectMemoryArt(input: MemoryArtInput): MemoryArtSelection {
  const experience = validateReadingExperience(input.experience, { plannedChapters: input.plannedChapters });
  if (!experience.success) return ineligible("invalid-experience");
  if (experience.value.interior !== "selected") return ineligible("interior-not-selected");

  const { number } = input.chapter;
  if (!Number.isInteger(number) || number < 1) return ineligible("chapter-not-selectable");
  if (number === input.plannedChapters) return ineligible("final-chapter");
  if (number > input.plannedChapters) return ineligible("chapter-out-of-range");
  if (!experience.value.chapters.includes(number)) return ineligible("chapter-not-selected");
  if (!input.chapter.complete || input.chapter.error !== null || input.chapter.gate !== "released") return ineligible("chapter-not-verified");
  if (!input.preChapterPrefix.committed || input.preChapterPrefix.actions.length !== number - 1 || input.preChapterPrefix.actions.some((action) => !action.trim())) {
    return ineligible("route-not-committed");
  }
  if (!input.interiorArtEnabled) return ineligible("interior-art-disabled");
  if (!input.style.allowed || !STYLE_ID.test(input.style.id) || !Number.isInteger(input.style.version) || input.style.version < 1) {
    return ineligible("style-not-allowed");
  }
  if (
    !RATINGS.includes(input.currentRating) ||
    !RATINGS.includes(input.briefRating) ||
    LOOSENESS[input.briefRating] > LOOSENESS[input.currentRating]
  ) {
    return ineligible("rating-not-allowed");
  }
  if (!input.edition.id.trim() || !Number.isInteger(input.edition.snapshot) || input.edition.snapshot < 1) return ineligible("identity-incomplete");

  // matchPlace returns only the longest name in a line, so each name is tested alone. A shorter name written inside another
  // place's name in the same paragraph is part of that name, not a second place.
  const named = new Map<string, WorldPlace>();
  for (const line of input.chapter.paragraphs) {
    const written = input.world.places.flatMap((candidate) =>
      candidate.names.filter((name) => matchPlace([{ ...candidate, names: [name] }], line) !== null).map((name) => ({ place: candidate, name })),
    );
    for (const mention of written) {
      const insideOther = written.some(
        (other) => other.place.id !== mention.place.id && matchPlace([{ ...mention.place, names: [mention.name] }], other.name) !== null,
      );
      if (!insideOther) named.set(mention.place.id, mention.place);
    }
  }
  // A chapter that names more than one place has no one place to picture, so it is omitted rather than guessed.
  if (named.size !== 1) return ineligible("no-safe-material");
  const [place] = named.values();
  if (safeDetails(subjectOf(place, input.world.sheets[place.id])).length === 0) return ineligible("no-safe-material");

  const subject: PlateSubject = {
    name: "The place",
    details: safeDetails(subjectOf(place, input.world.sheets[place.id])),
  };
  const instruction = plateInstruction(lookOfKit(experience.value.kit), subject, input.briefRating, input.world.era);
  const alt = placeText(subject, ALT_MAX);

  return {
    eligible: true,
    identity: {
      editionId: input.edition.id,
      chapter: number,
      acceptedRoute: [...input.preChapterPrefix.actions],
      snapshot: input.edition.snapshot,
      style: { id: input.style.id, version: input.style.version },
    },
    brief: { rating: input.briefRating, instruction },
    alt,
    fallback: "This chapter is available without an illustration.",
  };
}
