import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  CandidateReadingExperience,
  draftRevisionIsStale,
  readingExperiencePublishBlockReason,
} from "@/app/worlds/[worldId]/stories/[candidateId]/CandidateReadingExperience";
import type { ReadingExperienceDraftStatus } from "@/app/worlds/[worldId]/stories/[candidateId]/ReadingExperienceForm";
import { houseKits, PUBLISHED_KITS } from "@/lib/published-looks";
import { buildCustomExperience, composeCustomKit, readingRecipes } from "@/lib/reading-recipes";
import type { RecipeId } from "@/lib/reading-experience";
import type { CandidateReadingExperienceProps } from "@/app/worlds/[worldId]/stories/[candidateId]/CandidateReadingExperience";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const worldKit = structuredClone(PUBLISHED_KITS.holmes);
const recipes = readingRecipes();
const customExperiences = Object.fromEntries(recipes.map((recipe) => [recipe.id, buildCustomExperience(recipe.id, worldKit)])) as Partial<
  Record<RecipeId, ReturnType<typeof buildCustomExperience>>
>;
const bases = houseKits().flatMap(({ kit }) => {
  const composed = composeCustomKit(kit, worldKit);
  return composed ? [{ name: kit.name, kit: composed }] : [];
});

const props: CandidateReadingExperienceProps = {
  worldId: "e1b96b62-5c8e-4d3e-83d0-f97a66a53f12",
  storyId: "ed66f80e-c0b6-45dd-b8c0-6ebcb7f1fa11",
  storyTitle: "The Lamp on Brook Street",
  genre: "mystery",
  plannedChapters: 4,
  selectedIllustrationChapters: [],
  worldKit,
  recipes,
  customExperiences,
  bases,
  worldDrafts: [],
  saved: { experience: null, revision: 0, damaged: false, unavailable: false },
  readOnlyReason: null,
  openingText: ["The lamp was lit before the rain began."],
  hasCover: false,
  published: false,
};

const status = (patch: Partial<ReadingExperienceDraftStatus> = {}): ReadingExperienceDraftStatus => ({
  dirty: false,
  valid: true,
  errors: [],
  ...patch,
});

describe("candidate reading experience and publication", () => {
  it("keeps inherited defaults publishable without a save step and sends their revision", () => {
    const html = renderToStaticMarkup(createElement(CandidateReadingExperience, props));

    expect(html).toContain("Using the world’s design. Nothing is saved for this story yet.");
    expect(html).toContain('name="experienceRevision" value="0"');
    expect(html).toMatch(/<button[^>]*>Publish to shelf<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save experience<\/button>/);
    expect((html.match(/<form\b/g) ?? []).length).toBe(1);
  });

  it("blocks dirty and invalid drafts, while preserving publication for a failing inherited default", () => {
    expect(readingExperiencePublishBlockReason(status({ dirty: true }), props.saved)).toContain("Save this story’s");
    expect(
      readingExperiencePublishBlockReason(status({ valid: false, errors: [{ field: "effect", message: "Choose a supported effect." }] }), {
        experience: null,
        revision: 1,
        damaged: false,
        unavailable: false,
      }),
    ).toContain("Fix the marked");
    expect(readingExperiencePublishBlockReason(status({ valid: false }), props.saved)).toBeNull();
    expect(readingExperiencePublishBlockReason(status(), { experience: null, revision: 2, damaged: true, unavailable: false })).toContain("replacement");
    expect(readingExperiencePublishBlockReason(status(), { experience: null, revision: 2, damaged: false, unavailable: true })).toContain("unavailable");
    expect(readingExperiencePublishBlockReason(status({ dirty: true }), props.saved, true)).toBe("This story changed. Reload the saved version before publishing.");
  });

  it("keeps publishing blocked after a stale save is refused, even when the draft is clean again", () => {
    expect(readingExperiencePublishBlockReason(status(), props.saved, false, true)).toBe(
      "This story changed. Reload the saved version before publishing.",
    );
  });

  it("marks a reverted local draft stale when a newer saved revision arrives", () => {
    expect(draftRevisionIsStale(3, 4, true)).toBe(true);
    expect(draftRevisionIsStale(3, 4, false)).toBe(false);
    expect(draftRevisionIsStale(3, 4, false, true)).toBe(true);
  });

  it("blocks publishing with the real unavailable reason and reserves the fixed summary for published stories", () => {
    const reason = "This world is not open to new stories. Its reading experience remains visible, but cannot be changed or published.";
    const blocked = renderToStaticMarkup(createElement(CandidateReadingExperience, { ...props, readOnlyReason: reason }));
    expect(blocked).toContain(reason);
    expect(blocked).toMatch(/<button type="submit"[^>]*disabled=""[^>]*>Publish to shelf<\/button>/);
    expect(blocked).not.toContain("Published. The reading experience is fixed for this story.");

    const published = renderToStaticMarkup(createElement(CandidateReadingExperience, { ...props, published: true }));
    expect(published).toContain("Published. The reading experience is fixed for this story.");
    expect(published).not.toContain("Publish to shelf");
  });
});
