import type { PlateSubject } from "@/lib/plate-prompt";
import { validateReadingExperience } from "@/lib/reading-experience";
import { asData } from "@/src/builder/as-data";
import { RATINGS, type Rating } from "@/src/world/operations";

const FACE = /\b(faces?|facial|portraits?|likeness(?:es)?|features|eyes?|smil\w+|frown\w*|expressions?|resembl\w+|looks? like|photograph\w*|photo)\b/i;
const STYLE_ID = /^[a-z][a-z0-9-]{0,39}$/;
const SUBJECT_MAX = 320;
const DETAILS_MAX = 4;
const OBJECTS_MAX = 4;
const DESCRIPTION_MAX = 1_200;
const ALT_MAX = 280;
const INSTRUCTION = "Illustrate the place and objects only. Do not show people, faces, portraits, or likenesses.";

export interface MemoryArtInput {
  /** The stored experience snapshot. It is revalidated against this edition's chapter count. */
  experience: unknown;
  plannedChapters: number;
  chapter: {
    number: number;
    complete: boolean;
    error: string | null;
    gate: "held" | "released" | null;
  };
  /** The ordered choices from the accepted story route; chapter one has none. */
  route: { committed: boolean; actions: readonly string[] };
  /** Private identity inputs. These are returned separately and must not be sent to an image provider. */
  edition: { id: string; snapshot: number };
  style: { id: string; version: number; allowed: boolean };
  rating: { value: Rating | null; allowed: boolean };
  interiorArtEnabled: boolean;
  /** World place/object subjects only; their names are deliberately never included in the brief. */
  visuals: { place?: PlateSubject | null; objects?: readonly PlateSubject[] };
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
  description: string;
  alt: string;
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
      fallback: { kind: "text-only"; text: string };
    };

const ineligible = (reason: MemoryArtIneligibleReason): MemoryArtSelection => ({ eligible: false, reason });

function safeDescription(subject: PlateSubject | null | undefined): string | null {
  if (!subject) return null;
  const seen = new Set<string>();
  const details = subject.details.slice(0, DETAILS_MAX).flatMap((detail) => {
    const text = detail?.replace(/\s+/gu, " ").trim();
    if (!text || FACE.test(text) || seen.has(text)) return [];
    seen.add(text);
    return [asData(text).replace(/<{3,}/gu, (marker) => "‹".repeat(marker.length)).replace(/>{3,}/gu, (marker) => "›".repeat(marker.length))];
  });
  const joined = details.join(" ").trim();
  if (!joined) return null;
  return joined.length <= SUBJECT_MAX ? joined : `${joined.slice(0, SUBJECT_MAX).replace(/\s+\S*$/u, "")}…`;
}

function clipped(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/\s+\S*$/u, "")}…`;
}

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
  if (!input.route.committed || input.route.actions.length !== number - 1 || input.route.actions.some((action) => !action.trim())) {
    return ineligible("route-not-committed");
  }
  if (!input.interiorArtEnabled) return ineligible("interior-art-disabled");
  if (!input.style.allowed || !STYLE_ID.test(input.style.id) || !Number.isInteger(input.style.version) || input.style.version < 1) {
    return ineligible("style-not-allowed");
  }
  if (!input.rating.allowed || !input.rating.value || !RATINGS.includes(input.rating.value)) return ineligible("rating-not-allowed");
  if (!input.edition.id.trim() || !Number.isInteger(input.edition.snapshot) || input.edition.snapshot < 1) return ineligible("identity-incomplete");

  const place = safeDescription(input.visuals.place);
  const objects = [...new Set((input.visuals.objects ?? []).slice(0, OBJECTS_MAX).flatMap((subject) => {
    const description = safeDescription(subject);
    return description ? [description] : [];
  }))].filter((description) => description !== place);
  if (!place && objects.length === 0) return ineligible("no-safe-material");

  const description = clipped(
    [place ? `Place: ${place}` : null, objects.length ? `Objects: ${objects.join("; ")}` : null]
      .filter((line): line is string => line !== null)
      .join("\n"),
    DESCRIPTION_MAX,
  );
  const alt = clipped(
    `${[place, ...objects]
      .filter((material): material is string => material !== null)
      .map((material) => material.replace(/[.!?]+$/u, ""))
      .join("; ")}.`,
    ALT_MAX,
  );

  return {
    eligible: true,
    identity: {
      editionId: input.edition.id,
      chapter: number,
      acceptedRoute: [...input.route.actions],
      snapshot: input.edition.snapshot,
      style: { id: input.style.id, version: input.style.version },
    },
    brief: { rating: input.rating.value, instruction: INSTRUCTION, description, alt },
    fallback: { kind: "text-only", text: "This chapter is available without an illustration." },
  };
}
