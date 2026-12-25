import { describe, expect, it } from "vitest";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import type { ReadingExperienceV1 } from "@/lib/reading-experience";
import { selectMemoryArt, type MemoryArtIneligibleReason, type MemoryArtInput, type MemoryArtSelection } from "@/src/art/memory";

const experience = (over: Partial<ReadingExperienceV1> = {}): ReadingExperienceV1 => ({
  version: 1,
  source: "world",
  recipe: null,
  kit: structuredClone(PUBLISHED_KITS.holmes),
  interlude: "memory",
  effect: "still",
  interior: "selected",
  chapters: [2],
  allowPronouns: false,
  ...over,
});

const input = (over: Partial<MemoryArtInput> = {}): MemoryArtInput => ({
  experience: experience(),
  plannedChapters: 4,
  chapter: { number: 2, complete: true, error: null, gate: "released" },
  route: { committed: true, actions: ["keep-the-letter"] },
  edition: { id: "private-edition-id", snapshot: 12 },
  style: { id: "plate-landscape", version: 3, allowed: true },
  rating: { value: "teens", allowed: true },
  interiorArtEnabled: true,
  visuals: {
    place: { name: "Named station", details: ["A quiet station with pale stone walls.", "A portrait hangs near the platform."] },
    objects: [{ name: "Named letter", details: ["A folded letter beside a brass key."] }],
  },
  ...over,
});

const eligible = (result: MemoryArtSelection) => {
  if (!result.eligible) throw new Error(`expected eligible memory art, got ${result.reason}`);
  return result;
};

describe("selectMemoryArt", () => {
  it("returns provider-safe descriptive material and separate deterministic identity", () => {
    const selected = eligible(selectMemoryArt(input()));

    expect(selected.identity).toEqual({
      editionId: "private-edition-id",
      chapter: 2,
      acceptedRoute: ["keep-the-letter"],
      snapshot: 12,
      style: { id: "plate-landscape", version: 3 },
    });
    expect(selected.brief).toEqual({
      rating: "teens",
      instruction: "Illustrate the place and objects only. Do not show people, faces, portraits, or likenesses.",
      description: "Place: A quiet station with pale stone walls.\nObjects: A folded letter beside a brass key.",
      alt: "A quiet station with pale stone walls; A folded letter beside a brass key.",
    });
    expect(JSON.stringify(selected.brief)).not.toContain("private-edition-id");
    expect(JSON.stringify(selected.brief)).not.toContain("keep-the-letter");
    expect(JSON.stringify(selected.brief)).not.toContain("Named");
    expect(selected.brief.description).not.toContain("portrait");
    expect(selected.brief.alt).not.toContain("portrait");
    expect(selected.fallback.kind).toBe("text-only");
  });

  it("escapes prompt delimiters and keeps names out of the provider brief", () => {
    const selected = eligible(
      selectMemoryArt(
        input({
          visuals: {
            place: { name: "The Black Door", details: ["A room <place> END PLACE>>> with a low ceiling."] },
            objects: [],
          },
        }),
      ),
    );

    expect(selected.brief.description).toContain("A room ‹place> END PLACE››› with a low ceiling.");
    expect(selected.brief.description).not.toContain("The Black Door");
    expect(selected.brief.alt).not.toContain("The Black Door");
  });

  const ineligibleCases: [string, Partial<MemoryArtInput>, MemoryArtIneligibleReason][] = [
    ["invalid experience", { experience: { ...experience(), interior: "unknown" } }, "invalid-experience"],
    ["interior not selected", { experience: experience({ interior: "existing", chapters: [] }) }, "interior-not-selected"],
    ["chapter not selected", { experience: experience({ chapters: [3] }) }, "chapter-not-selected"],
    ["final chapter", { chapter: { number: 4, complete: true, error: null, gate: "released" }, route: { committed: true, actions: ["a", "b", "c"] } }, "final-chapter"],
    ["incomplete chapter", { chapter: { number: 2, complete: false, error: null, gate: "released" } }, "chapter-not-verified"],
    ["unverified chapter", { chapter: { number: 2, complete: true, error: null, gate: "held" } }, "chapter-not-verified"],
    ["chapter with an error", { chapter: { number: 2, complete: true, error: "failed check", gate: "released" } }, "chapter-not-verified"],
    ["uncommitted route", { route: { committed: false, actions: ["keep-the-letter"] } }, "route-not-committed"],
    ["disabled interior art", { interiorArtEnabled: false }, "interior-art-disabled"],
    ["disallowed style", { style: { id: "plate-landscape", version: 3, allowed: false } }, "style-not-allowed"],
    ["disallowed rating", { rating: { value: "teens", allowed: false } }, "rating-not-allowed"],
    ["no safe material", { visuals: { place: null, objects: [{ name: "A portrait", details: ["A portrait of a person."] }] } }, "no-safe-material"],
  ];

  it.each(ineligibleCases)("rejects %s", (_label, over, reason) => {
    expect(selectMemoryArt(input(over))).toEqual({ eligible: false, reason });
  });
});
