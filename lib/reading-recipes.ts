import { checkKitForSave, type Kit } from "./kit";
import { READING_RECIPE_DEFINITIONS, type ReadingExperienceV1, type ReadingRecipeDefinition, type RecipeId } from "./reading-experience";
import type { Groups } from "./kit-vocab";
import { houseKits } from "./published-looks";

export type ReadingRecipe = ReadingRecipeDefinition & { baseKit: Kit };

type RecipeGroupOverrides = { [K in keyof Groups]?: Partial<Groups[K]> };
type RecipeBase = {
  houseKit: string;
  pictureFrequency: Groups["pictures"]["frequency"] | null;
  overrides: RecipeGroupOverrides;
};

const RECIPE_BASES: Record<RecipeId, RecipeBase> = {
  "the-library": {
    houseKit: "Commonplace",
    pictureFrequency: "chapter",
    overrides: { breaks: { scene: "blank", close: "base" } },
  },
  gaslight: {
    houseKit: "Field notes",
    pictureFrequency: "place",
    overrides: { paper: { texture: "fog-grain" }, documents: { rule: "double", caseFile: "boxed" } },
  },
  correspondence: {
    houseKit: "Commonplace",
    pictureFrequency: "part",
    overrides: { paper: { texture: "laid" }, documents: { letter: "set" } },
  },
  "the-expedition": {
    houseKit: "Field notes",
    pictureFrequency: "place",
    overrides: { paper: { margin: 1.15 }, openings: { number: "arabic" }, words: { runningHead: "chapter" } },
  },
  midnight: {
    houseKit: "Plain proof",
    pictureFrequency: "part",
    overrides: { motion: { arrival: "fade", reveal: "fade", tempo: "slow" } },
  },
  "the-chronicle": {
    houseKit: "Woodcut",
    pictureFrequency: "chapter",
    overrides: {},
  },
  "quiet-reading": {
    houseKit: "Plain proof",
    pictureFrequency: null,
    overrides: { motion: { arrival: "none", reveal: "fade" } },
  },
};

const RECIPE_GROUPS = [
  "paper",
  "type",
  "openings",
  "breaks",
  "choices",
  "documents",
  "motion",
  "pictures",
  "words",
  "marginalia",
] as const satisfies readonly (keyof Groups)[];

let cachedRecipes: readonly ReadingRecipe[] | undefined;

function recipeCache(): readonly ReadingRecipe[] {
  if (cachedRecipes) return cachedRecipes;

  const houses = new Map(houseKits().map(({ kit }) => [kit.name, kit]));
  cachedRecipes = READING_RECIPE_DEFINITIONS.map((definition) => {
    const recipeBase = RECIPE_BASES[definition.id];
    const house = houses.get(recipeBase.houseKit);
    if (!house) throw new Error(`The ${definition.label} recipe needs the existing ${recipeBase.houseKit} house kit.`);

    const baseKit = structuredClone(house);
    if (recipeBase.pictureFrequency) baseKit.pictures.frequency = recipeBase.pictureFrequency;
    for (const [group, values] of Object.entries(recipeBase.overrides) as [keyof Groups, Record<string, unknown>][]) {
      Object.assign(baseKit[group] as unknown as Record<string, unknown>, values);
    }

    const checked = checkKitForSave(baseKit);
    if (!checked.kit || checked.problems.length) {
      throw new Error(`The ${definition.label} recipe base kit does not pass the save checks.`);
    }
    return { ...definition, baseKit: structuredClone(checked.kit) };
  });

  return cachedRecipes;
}

/** Resolve the house-kit-backed recipes on first use and return detached kit snapshots. */
export function readingRecipes(): ReadingRecipe[] {
  return recipeCache().map((recipe) => ({ ...recipe, baseKit: structuredClone(recipe.baseKit) }));
}

/** Build a custom story from a recipe while keeping the world's plate identity and art selections. */
export function buildCustomExperience(recipeId: RecipeId, worldKit: Kit): ReadingExperienceV1 {
  const recipe = recipeCache().find(({ id }) => id === recipeId);
  if (!recipe) throw new Error(`Unknown reading recipe: ${String(recipeId)}.`);

  const base = recipe.baseKit;
  const kit = structuredClone(worldKit);
  Object.assign(kit, {
    colors: structuredClone(base.colors),
    heading: structuredClone(base.heading),
    body: structuredClone(base.body),
    marks: structuredClone(base.marks),
    ...Object.fromEntries(RECIPE_GROUPS.map((group) => [group, structuredClone(base[group])])),
  });

  kit.name = worldKit.name;
  kit.plate = structuredClone(worldKit.plate);
  kit.pictures.style = worldKit.pictures.style;
  kit.pictures.cover = worldKit.pictures.cover;
  const night = base.night ?? worldKit.night;
  if (night) kit.night = structuredClone(night);
  else delete kit.night;
  // Locks restrict the story director, not the author's recipe choice; keep the declarations unchanged.

  const checkedKit = checkKitForSave(kit);
  if (!checkedKit.kit || checkedKit.problems.length) {
    throw new Error(`The ${recipe.label} experience does not pass the save checks.`);
  }

  return {
    version: 1,
    source: "custom",
    recipe: recipe.id,
    kit: structuredClone(checkedKit.kit),
    interlude: recipe.interlude,
    effect: recipe.effect,
    interior: recipe.defaultInterior,
    chapters: [],
    allowPronouns: false,
  };
}
