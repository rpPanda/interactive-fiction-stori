import { checkKitForSave, directorMay, type Kit } from "./kit";
import { READING_RECIPE_DEFINITIONS, type ReadingExperienceV1, type ReadingRecipeDefinition, type RecipeId } from "./reading-experience";
import { GROUP_SHAPES, type Groups } from "./kit-vocab";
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

const RECIPE_GROUPS = (Object.keys(GROUP_SHAPES) as (keyof Groups)[]).filter((group) => group !== "words");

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

  const kit = composeCustomKit(recipe.baseKit, worldKit);
  if (!kit) throw new Error(`The ${recipe.label} experience does not pass the save checks.`);

  return {
    version: 1,
    source: "custom",
    recipe: recipe.id,
    kit,
    interlude: recipe.interlude,
    effect: recipe.effect,
    interior: recipe.defaultInterior,
    chapters: [],
    allowPronouns: false,
  };
}

/** A house kit's look set into a world: its colours, type and every group but words come from the house; the world keeps its name, plate, picture style, cover and words, and the locks its restyled values still satisfy. Null when the result fails the save checks. */
export function composeCustomKit(house: Kit, worldKit: Kit): Kit | null {
  const kit = structuredClone(worldKit);
  Object.assign(kit, {
    colors: structuredClone(house.colors),
    heading: structuredClone(house.heading),
    body: structuredClone(house.body),
    marks: structuredClone(house.marks),
    ...Object.fromEntries(RECIPE_GROUPS.map((group) => [group, structuredClone(house[group])])),
  });

  kit.name = worldKit.name;
  kit.plate = structuredClone(worldKit.plate);
  kit.pictures.style = worldKit.pictures.style;
  kit.pictures.cover = worldKit.pictures.cover;
  const night = house.night ?? worldKit.night;
  if (night) kit.night = structuredClone(night);
  else delete kit.night;
  // Locks constrain the director, not the author; drop only entries their restyled value no longer satisfies.
  for (const [path, lock] of Object.entries(kit.locks)) {
    if (lock !== "fixed" && !directorMay(worldKit, path, kitValueAt(kit, path))) delete kit.locks[path];
  }

  const checked = checkKitForSave(kit);
  return checked.kit && checked.problems.length === 0 ? structuredClone(checked.kit) : null;
}

function kitValueAt(kit: Kit, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], kit);
}
