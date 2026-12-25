import { describe, expect, it } from "vitest";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import {
  buildCustomExperience,
  effectForGenre,
  READING_RECIPES,
  resolveReadingExperience,
  validateReadingExperience,
  type ReadingExperienceV1,
} from "@/lib/reading-experience";

const worldKit = () => structuredClone(PUBLISHED_KITS.holmes);

const worldExperience = (kit: ReadingExperienceV1["kit"]): ReadingExperienceV1 => ({
  version: 1,
  source: "world",
  recipe: null,
  kit,
  interlude: "memory",
  effect: "still",
  interior: "existing",
  chapters: [],
  allowPronouns: false,
});

describe("reading experience recipes", () => {
  it("validates every recipe base and effective kit against day and night save floors", () => {
    const frequencies = {
      "the-library": "chapter",
      gaslight: "place",
      correspondence: "part",
      "the-expedition": "place",
      midnight: "part",
      "the-chronicle": "chapter",
    };
    for (const recipe of READING_RECIPES) {
      expect(recipe.defaultInterior, recipe.id).not.toBe("selected");
      if (recipe.id in frequencies) {
        expect(recipe.baseKit.pictures.frequency, recipe.id).toBe(frequencies[recipe.id as keyof typeof frequencies]);
      }
      const base = validateReadingExperience({
        ...worldExperience(recipe.baseKit),
        source: "custom",
        recipe: recipe.id,
        interlude: recipe.interlude,
        effect: recipe.effect,
        interior: recipe.defaultInterior,
      });
      expect(base.success, recipe.id).toBe(true);

      for (const kit of Object.values(PUBLISHED_KITS)) {
        const experience = buildCustomExperience(recipe.id, kit);
        const result = validateReadingExperience(experience, { plannedChapters: 8 });
        expect(result.success, `${recipe.id} on ${kit.name}`).toBe(true);
        expect(experience.kit.night).toEqual(kit.night);
        expect(experience.kit.pictures.style).toBe(kit.pictures.style);
      }
    }

    expect(READING_RECIPES.find(({ id }) => id === "the-library")?.baseKit.breaks.scene).toBe("blank");
    expect(READING_RECIPES.find(({ id }) => id === "gaslight")?.baseKit.paper.texture).toBe("fog-grain");
    expect(READING_RECIPES.find(({ id }) => id === "correspondence")?.baseKit.paper.texture).toBe("laid");
    expect(READING_RECIPES.find(({ id }) => id === "midnight")?.baseKit.motion).toMatchObject({
      arrival: "fade",
      reveal: "fade",
      tempo: "slow",
    });
    expect(READING_RECIPES.find(({ id }) => id === "quiet-reading")?.defaultInterior).toBe("off");
  });

  it("resolves a valid world inheritance snapshot without changing its kit", () => {
    const kit = worldKit();
    const stored = worldExperience(kit);
    const resolved = resolveReadingExperience(stored, { worldKit: kit, genre: "mystery" });

    expect(resolved).toEqual({ experience: stored, legacy: false });
    expect(resolved.experience.kit).not.toBe(kit);
    expect(resolved.experience.kit).toEqual(kit);
  });

  it("builds a custom story while preserving world locks, night, style and cover", () => {
    const publishedBefore = structuredClone(PUBLISHED_KITS.holmes);
    const kit = worldKit();
    kit.locks["paper.texture"] = { open: ["none", "laid"] };
    const recipe = READING_RECIPES.find(({ id }) => id === "gaslight")!;
    const recipeBefore = structuredClone(recipe.baseKit);
    const experience = buildCustomExperience(recipe.id, kit);
    const resolved = resolveReadingExperience(experience, { worldKit: kit, genre: "romance" });

    expect(experience).toMatchObject({
      source: "custom",
      recipe: "gaslight",
      interlude: "casebook",
      effect: "lantern",
      interior: "existing",
      chapters: [],
      allowPronouns: false,
    });
    expect(experience.kit.locks).toEqual(kit.locks);
    expect(experience.kit.paper.texture).toBe(kit.paper.texture);
    expect(experience.kit.night).toEqual(kit.night);
    expect(experience.kit.pictures).toMatchObject({
      style: kit.pictures.style,
      cover: kit.pictures.cover,
    });
    expect(resolved.legacy).toBe(false);
    expect(resolved.experience).toEqual(experience);
    expect(PUBLISHED_KITS.holmes).toEqual(publishedBefore);
    expect(recipe.baseKit).toEqual(recipeBefore);
  });
});

describe("reading experience resolution and validation", () => {
  it("uses a safe legacy default for absent and damaged stored data", () => {
    const kit = worldKit();
    for (const stored of [undefined, null, { version: 7 }, { ...worldExperience(kit), interior: "off", chapters: [1] }]) {
      const resolved = resolveReadingExperience(stored, { worldKit: kit, genre: "mystery" });
      expect(resolved.legacy).toBe(true);
      expect(resolved.experience).toMatchObject({
        source: "world",
        recipe: null,
        kit,
        interlude: "memory",
        effect: "lantern",
        interior: "existing",
        chapters: [],
        allowPronouns: false,
      });
    }

    expect(effectForGenre("romance")).toBe("candles");
    expect(effectForGenre("adventure")).toBe("fog");
    expect(effectForGenre("other")).toBe("fog");
  });

  it("rejects unknown ids, duplicate or final chapters, chapters while off, and empty selection", () => {
    const base = buildCustomExperience("quiet-reading", worldKit());
    const badRecipe = validateReadingExperience({ ...base, recipe: "unknown" });
    expect(badRecipe.success).toBe(false);
    if (!badRecipe.success) expect(badRecipe.errors.map(({ field }) => field)).toContain("recipe");

    const duplicate = validateReadingExperience(
      { ...base, interior: "selected", chapters: [1, 1] },
      { plannedChapters: 4 },
    );
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) expect(duplicate.errors.map(({ field }) => field)).toContain("chapters.1");

    const finalChapter = validateReadingExperience(
      { ...base, interior: "selected", chapters: [4] },
      { plannedChapters: 4 },
    );
    expect(finalChapter.success).toBe(false);
    if (!finalChapter.success) expect(finalChapter.errors.map(({ field }) => field)).toContain("chapters.0");

    const chaptersWhileOff = validateReadingExperience({ ...base, chapters: [1] }, { plannedChapters: 4 });
    expect(chaptersWhileOff.success).toBe(false);
    if (!chaptersWhileOff.success) expect(chaptersWhileOff.errors.map(({ field }) => field)).toContain("chapters");

    const emptySelection = validateReadingExperience({ ...base, interior: "selected", chapters: [] });
    expect(emptySelection.success).toBe(false);
    if (!emptySelection.success) expect(emptySelection.errors.map(({ field }) => field)).toContain("chapters");

    const unsupportedQuietEffect = validateReadingExperience({ ...base, interlude: "quiet", effect: "fog" });
    expect(unsupportedQuietEffect.success).toBe(false);
    if (!unsupportedQuietEffect.success) expect(unsupportedQuietEffect.errors.map(({ field }) => field)).toContain("effect");
  });

  it("keeps reduced-motion comfort outside the stored experience", () => {
    const experience = buildCustomExperience("the-library", worldKit());
    const attemptedComfortField = validateReadingExperience({ ...experience, reducedMotion: true });

    expect(attemptedComfortField.success).toBe(false);
    if (!attemptedComfortField.success) {
      expect(attemptedComfortField.errors.map(({ field }) => field)).toContain("reducedMotion");
    }
    expect(experience.kit.motion).toEqual(READING_RECIPES[0].baseKit.motion);
  });
});
