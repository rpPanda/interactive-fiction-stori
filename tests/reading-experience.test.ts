import { describe, expect, it } from "vitest";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { buildCustomExperience, readingRecipes } from "@/lib/reading-recipes";
import { lookKeyOf } from "@/src/plates/kinds";
import {
  effectForGenre,
  READING_RECIPE_DEFINITIONS,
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
    const recipes = readingRecipes();
    expect(READING_RECIPE_DEFINITIONS.map(({ id }) => id)).toEqual(recipes.map(({ id }) => id));
    const frequencies = {
      "the-library": "chapter",
      gaslight: "place",
      correspondence: "part",
      "the-expedition": "place",
      midnight: "part",
      "the-chronicle": "chapter",
    };
    for (const recipe of recipes) {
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
        expect(experience.kit.night).toEqual(recipe.baseKit.night ?? kit.night);
        expect(experience.kit.pictures.style).toBe(kit.pictures.style);
        expect(experience.kit.name).toBe(kit.name);
        expect(experience.kit.plate).toEqual(kit.plate);
        expect(experience.kit.words).toEqual(kit.words);
        expect(lookKeyOf(experience.kit)).toBe(lookKeyOf(kit));
      }
    }

    expect(recipes.find(({ id }) => id === "the-library")?.baseKit.breaks.scene).toBe("blank");
    expect(recipes.find(({ id }) => id === "gaslight")?.baseKit.paper.texture).toBe("fog-grain");
    expect(recipes.find(({ id }) => id === "correspondence")?.baseKit.paper.texture).toBe("laid");
    expect(recipes.find(({ id }) => id === "midnight")?.baseKit.motion).toMatchObject({
      arrival: "fade",
      reveal: "fade",
      tempo: "slow",
    });
    expect(recipes.find(({ id }) => id === "quiet-reading")?.defaultInterior).toBe("off");
  });

  it("resolves a valid world inheritance snapshot without changing its kit", () => {
    const kit = worldKit();
    const stored = worldExperience(kit);
    const resolved = resolveReadingExperience(stored, { worldKit: kit, genre: "mystery", plannedChapters: 8 });

    expect(resolved).toEqual({ experience: stored, legacy: false, damaged: false });
    expect(resolved.experience.kit).not.toBe(kit);
    expect(resolved.experience.kit).toEqual(kit);
  });

  it("drops only incompatible locks while preserving identity, voice and other locks", () => {
    const publishedBefore = structuredClone(PUBLISHED_KITS.holmes);
    const kit = worldKit();
    kit.locks["paper.texture"] = { open: ["none", "laid"] };
    kit.locks["type.paragraph"] = { open: ["spaced", "indented"] };
    const recipe = readingRecipes().find(({ id }) => id === "gaslight")!;
    const recipeBefore = structuredClone(recipe.baseKit);
    const experience = buildCustomExperience(recipe.id, kit);
    const resolved = resolveReadingExperience(experience, { worldKit: kit, genre: "romance", plannedChapters: 8 });

    expect(experience).toMatchObject({
      source: "custom",
      recipe: "gaslight",
      interlude: "casebook",
      effect: "lantern",
      interior: "existing",
      chapters: [],
      allowPronouns: false,
    });
    expect(experience.kit.locks).toEqual({ "type.paragraph": kit.locks["type.paragraph"] });
    expect(experience.kit.paper.texture).toBe("fog-grain");
    expect(experience.kit.night).toEqual(recipe.baseKit.night ?? kit.night);
    expect(experience.kit.words).toEqual(kit.words);
    expect(experience.kit.name).toBe(kit.name);
    expect(experience.kit.plate).toEqual(kit.plate);
    expect(experience.kit.pictures).toMatchObject({
      style: kit.pictures.style,
      cover: kit.pictures.cover,
    });
    expect(lookKeyOf(experience.kit)).toBe(lookKeyOf(kit));
    expect(resolved.legacy).toBe(false);
    expect(resolved.damaged).toBe(false);
    expect(resolved.experience).toEqual(experience);
    expect(PUBLISHED_KITS.holmes).toEqual(publishedBefore);
    expect(recipe.baseKit).toEqual(recipeBefore);

    const secondCopy = readingRecipes().find(({ id }) => id === recipe.id)!;
    recipe.baseKit.paper.texture = "none";
    expect(secondCopy.baseKit.paper.texture).toBe("fog-grain");
  });

  it("keeps two recipe effects distinct for the same genre", () => {
    const world = worldKit();
    const gaslight = buildCustomExperience("gaslight", world);
    const expedition = buildCustomExperience("the-expedition", world);
    const gaslightResolved = resolveReadingExperience(gaslight, { worldKit: world, genre: "adventure", plannedChapters: 8 });
    const expeditionResolved = resolveReadingExperience(expedition, { worldKit: world, genre: "adventure", plannedChapters: 8 });

    expect(gaslightResolved.experience).toMatchObject({ interlude: "casebook", effect: "lantern" });
    expect(expeditionResolved.experience).toMatchObject({ interlude: "journey", effect: "fog" });
    expect(effectForGenre("adventure")).toBe("fog");
  });
});

describe("reading experience resolution and validation", () => {
  it("uses a safe legacy default for absent and damaged stored data", () => {
    const kit = worldKit();
    for (const missing of [undefined, null]) {
      const absent = resolveReadingExperience(missing, { worldKit: kit, genre: "mystery", plannedChapters: 8 });
      expect(absent).toMatchObject({
        legacy: true,
        damaged: false,
        experience: { source: "world", recipe: null, kit, interlude: "memory", effect: "lantern", interior: "existing", chapters: [], allowPronouns: false },
      });
    }

    const badVersion = resolveReadingExperience({ version: 7 }, { worldKit: kit, genre: "mystery", plannedChapters: 4 });
    const outOfRange = resolveReadingExperience(
      { ...worldExperience(kit), interior: "selected", chapters: [4] },
      { worldKit: kit, genre: "mystery", plannedChapters: 4 },
    );
    for (const damaged of [badVersion, outOfRange]) {
      expect(damaged).toMatchObject({
        legacy: true,
        damaged: true,
        experience: { source: "world", interior: "off", chapters: [], effect: "lantern" },
      });
    }

    expect(effectForGenre("romance")).toBe("candles");
    expect(effectForGenre("adventure")).toBe("fog");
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

    const worldWithRecipe = validateReadingExperience({ ...base, source: "world", recipe: "gaslight" });
    expect(worldWithRecipe.success).toBe(false);
    if (!worldWithRecipe.success) expect(worldWithRecipe.errors.map(({ field }) => field)).toContain("recipe");

    const tooManyChapters = validateReadingExperience({
      ...base,
      interior: "selected",
      chapters: Array.from({ length: 31 }, (_, index) => index + 1),
    });
    expect(tooManyChapters.success).toBe(false);
    if (!tooManyChapters.success) expect(tooManyChapters.errors.map(({ field }) => field)).toContain("chapters");
  });

  it("keeps reduced-motion comfort outside the stored experience", () => {
    const experience = buildCustomExperience("the-library", worldKit());
    const attemptedComfortField = validateReadingExperience({ ...experience, reducedMotion: true });

    expect(attemptedComfortField.success).toBe(false);
    if (!attemptedComfortField.success) {
      expect(attemptedComfortField.errors.map(({ field }) => field)).toContain("reducedMotion");
    }
    expect(experience.kit.motion).toEqual(readingRecipes()[0].baseKit.motion);
  });
});
