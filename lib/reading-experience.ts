import { z } from "zod";
import { checkKitForSave, KitSchema, type Kit } from "./kit";
import type { Genre } from "./catalogue";
import { houseKits } from "./published-looks";
import type { Groups } from "./kit-vocab";

export const READING_EXPERIENCE_VERSION = 1 as const;

export const RECIPE_IDS = [
  "the-library",
  "gaslight",
  "correspondence",
  "the-expedition",
  "midnight",
  "the-chronicle",
  "quiet-reading",
] as const;

export const INTERLUDES = ["quiet", "memory", "casebook", "letters", "journey", "collection"] as const;
export const EFFECTS = ["still", "lantern", "candles", "fog"] as const;
export const INTERIOR_MODES = ["off", "existing", "selected"] as const;

export type RecipeId = (typeof RECIPE_IDS)[number];
export type Interlude = (typeof INTERLUDES)[number];
export type ReadingEffect = (typeof EFFECTS)[number];
export type GenreEffect = Exclude<ReadingEffect, "still">;
export type InteriorMode = (typeof INTERIOR_MODES)[number];

export type ReadingExperienceV1 = {
  version: typeof READING_EXPERIENCE_VERSION;
  source: "world" | "custom";
  recipe: RecipeId | null;
  kit: Kit;
  interlude: Interlude;
  effect: ReadingEffect;
  interior: InteriorMode;
  chapters: number[];
  allowPronouns: boolean;
};

export type ReadingRecipe = {
  id: RecipeId;
  label: string;
  sentence: string;
  baseKit: Kit;
  interlude: Interlude;
  effect: ReadingEffect;
  defaultInterior: InteriorMode;
};

const houseKitsByName = new Map(houseKits().map(({ kit }) => [kit.name, kit]));

type RecipeGroupOverrides = { [K in keyof Groups]?: Partial<Groups[K]> };

const recipeSpecs: {
  id: RecipeId;
  label: string;
  sentence: string;
  houseKit: string;
  pictureFrequency: Groups["pictures"]["frequency"] | null;
  overrides: RecipeGroupOverrides;
  interlude: Interlude;
  effect: ReadingEffect;
  defaultInterior: InteriorMode;
}[] = [
  {
    id: "the-library",
    label: "The Library",
    sentence: "A warm, restrained page with quiet breaks keeps attention on the story.",
    houseKit: "Commonplace",
    pictureFrequency: "chapter",
    overrides: { breaks: { scene: "blank", close: "base" } },
    interlude: "memory",
    effect: "still",
    defaultInterior: "existing",
  },
  {
    id: "gaslight",
    label: "Gaslight",
    sentence: "Fog-grained paper and ruled documents give each passage a casebook feel.",
    houseKit: "Field notes",
    pictureFrequency: "place",
    overrides: { paper: { texture: "fog-grain" }, documents: { rule: "double", caseFile: "boxed" } },
    interlude: "casebook",
    effect: "lantern",
    defaultInterior: "existing",
  },
  {
    id: "correspondence",
    label: "Correspondence",
    sentence: "Laid paper and indented paragraphs make every page feel like a letter.",
    houseKit: "Commonplace",
    pictureFrequency: "part",
    overrides: { paper: { texture: "laid" }, documents: { letter: "set" } },
    interlude: "letters",
    effect: "candles",
    defaultInterior: "existing",
  },
  {
    id: "the-expedition",
    label: "The Expedition",
    sentence: "Open margins and record-like headings keep the journey easy to follow.",
    houseKit: "Field notes",
    pictureFrequency: "place",
    overrides: { paper: { margin: 1.15 }, openings: { number: "arabic" }, words: { runningHead: "chapter" } },
    interlude: "journey",
    effect: "fog",
    defaultInterior: "existing",
  },
  {
    id: "midnight",
    label: "Midnight",
    sentence: "Sparse marks and a slow fade keep the page restrained in either light.",
    houseKit: "Plain proof",
    pictureFrequency: "part",
    overrides: { motion: { arrival: "fade", reveal: "fade", tempo: "slow" } },
    interlude: "memory",
    effect: "lantern",
    defaultInterior: "existing",
  },
  {
    id: "the-chronicle",
    label: "The Chronicle",
    sentence: "Roman chapter numbers, a dropped initial, and double rules recall old print.",
    houseKit: "Woodcut",
    pictureFrequency: "chapter",
    overrides: {},
    interlude: "collection",
    effect: "still",
    defaultInterior: "existing",
  },
  {
    id: "quiet-reading",
    label: "Quiet Reading",
    sentence: "Simple headings and still pages keep attention on the story.",
    houseKit: "Plain proof",
    pictureFrequency: null,
    overrides: { motion: { arrival: "none", reveal: "fade" } },
    interlude: "quiet",
    effect: "still",
    defaultInterior: "off",
  },
];

function configuredBaseKit(base: Kit, frequency: Groups["pictures"]["frequency"] | null, overrides: RecipeGroupOverrides): Kit {
  const kit = structuredClone(base);
  if (frequency) kit.pictures.frequency = frequency;
  for (const [group, values] of Object.entries(overrides) as [keyof Groups, Record<string, unknown>][]) {
    Object.assign(kit[group] as unknown as Record<string, unknown>, values);
  }
  return kit;
}

export const READING_RECIPES: readonly ReadingRecipe[] = Object.freeze(
  recipeSpecs.map(({ houseKit, pictureFrequency, overrides, ...recipe }) => {
    const baseKit = houseKitsByName.get(houseKit);
    if (!baseKit) throw new Error(`The ${recipe.label} recipe needs the existing ${houseKit} house kit.`);

    const checked = checkKitForSave(configuredBaseKit(baseKit, pictureFrequency, overrides));
    if (!checked.kit || checked.problems.length) {
      throw new Error(`The ${recipe.label} recipe base kit does not pass the save checks.`);
    }

    return { ...recipe, baseKit: structuredClone(checked.kit) };
  }),
);

const ReadingExperienceSchema = z.strictObject({
  version: z.literal(READING_EXPERIENCE_VERSION),
  source: z.enum(["world", "custom"]),
  recipe: z.enum(RECIPE_IDS).nullable(),
  kit: KitSchema,
  interlude: z.enum(INTERLUDES),
  effect: z.enum(EFFECTS),
  interior: z.enum(INTERIOR_MODES),
  chapters: z.array(z.number().int().positive()),
  allowPronouns: z.boolean(),
});

export type ReadingExperienceIssue = { field: string; message: string };
export type ReadingExperienceValidation =
  | { success: true; value: ReadingExperienceV1 }
  | { success: false; errors: ReadingExperienceIssue[] };

export type ReadingExperienceValidationOptions = {
  plannedChapters?: number;
};

/** Validate an untrusted V1 value and return normalized kit data or field-addressed errors. */
export function validateReadingExperience(
  input: unknown,
  options: ReadingExperienceValidationOptions = {},
): ReadingExperienceValidation {
  try {
    const parsed = ReadingExperienceSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        errors: parsed.error.issues.flatMap((issue) => {
          const path = issue.path.map(String);
          if (issue.code === "unrecognized_keys") {
            return issue.keys.map((key) => ({
              field: [...path, key].join(".") || "experience",
              message: issue.message,
            }));
          }
          return [{ field: path.join(".") || "experience", message: issue.message }];
        }),
      };
    }

    const value = parsed.data;
    const errors: ReadingExperienceIssue[] = [];
    if (options.plannedChapters !== undefined && (!Number.isInteger(options.plannedChapters) || options.plannedChapters < 1)) {
      errors.push({ field: "plannedChapters", message: "The chapter plan must contain at least one whole chapter." });
    }

    if (value.interlude === "quiet" && value.effect !== "still") {
      errors.push({ field: "effect", message: "A quiet interlude must use the still effect." });
    }

    const seen = new Set<number>();
    value.chapters.forEach((chapter, index) => {
      if (seen.has(chapter)) errors.push({ field: `chapters.${index}`, message: "Selected chapters must be distinct." });
      seen.add(chapter);

      const planned = options.plannedChapters;
      if (planned !== undefined && Number.isInteger(planned) && planned >= 1 && chapter > planned - 1) {
        errors.push({
          field: `chapters.${index}`,
          message: `Selected chapters must be between 1 and ${planned - 1}; the final chapter cannot be illustrated.`,
        });
      }
    });

    if (value.interior === "selected") {
      if (value.chapters.length === 0) {
        errors.push({ field: "chapters", message: "Choose at least one nonfinal chapter for selected illustrations." });
      }
    } else if (value.chapters.length > 0) {
      errors.push({ field: "chapters", message: "Chapter selections are only allowed when interior mode is selected." });
    }

    const kitCheck = checkKitForSave(value.kit);
    errors.push(...kitCheck.problems.map(({ field, message }) => ({ field: field ? `kit.${field}` : "kit", message })));
    if (!kitCheck.kit && kitCheck.problems.length === 0) {
      errors.push({ field: "kit", message: "The kit could not be validated." });
    }

    if (errors.length || !kitCheck.kit) return { success: false, errors };
    return { success: true, value: { ...value, kit: kitCheck.kit } };
  } catch {
    return { success: false, errors: [{ field: "experience", message: "The experience could not be validated." }] };
  }
}

/** The default waiting effect for a genre; unrecognized genres use the adventure treatment. */
export function effectForGenre(genre: Genre | string): GenreEffect {
  if (genre === "mystery") return "lantern";
  if (genre === "romance") return "candles";
  return "fog";
}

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

function valueAt(kit: Kit, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => (value as Record<string, unknown>)[key], kit);
}

function setValueAt(kit: Kit, path: string, value: unknown): void {
  const keys = path.split(".");
  const field = keys.pop();
  if (!field) return;
  let target = kit as unknown as Record<string, unknown>;
  for (const key of keys) target = target[key] as Record<string, unknown>;
  target[field] = structuredClone(value);
}

/** Build a custom story snapshot from one recipe without changing either shared input kit. */
export function buildCustomExperience(recipeId: RecipeId, worldKit: Kit): ReadingExperienceV1 {
  const recipe = READING_RECIPES.find(({ id }) => id === recipeId);
  if (!recipe) throw new Error(`Unknown reading recipe: ${String(recipeId)}.`);

  const checkedWorld = checkKitForSave(worldKit);
  if (!checkedWorld.kit || checkedWorld.problems.length) {
    throw new Error("The world kit must pass the save checks before a recipe can be applied.");
  }
  const world = checkedWorld.kit;
  const base = recipe.baseKit;
  const kit = structuredClone(world);

  Object.assign(kit, {
    name: base.name,
    colors: structuredClone(base.colors),
    heading: structuredClone(base.heading),
    body: structuredClone(base.body),
    marks: structuredClone(base.marks),
    plate: structuredClone(base.plate),
    ...Object.fromEntries(RECIPE_GROUPS.map((group) => [group, structuredClone(base[group])])),
  });

  kit.night = world.night ? structuredClone(world.night) : undefined;
  if (!world.night) delete kit.night;
  kit.locks = structuredClone(world.locks);
  kit.pictures.style = world.pictures.style;
  kit.pictures.cover = world.pictures.cover;

  for (const [path, lock] of Object.entries(world.locks)) {
    if (lock !== "fixed") setValueAt(kit, path, valueAt(world, path));
  }

  const checkedKit = checkKitForSave(kit);
  if (!checkedKit.kit || checkedKit.problems.length) {
    throw new Error(`The ${recipe.label} experience does not pass the save checks.`);
  }

  return {
    version: READING_EXPERIENCE_VERSION,
    source: "custom",
    recipe: recipe.id,
    kit: checkedKit.kit,
    interlude: recipe.interlude,
    effect: recipe.effect,
    interior: recipe.defaultInterior,
    chapters: [],
    allowPronouns: false,
  };
}

export type ResolveReadingExperienceOptions = {
  worldKit: Kit;
  genre: Genre | string;
};

export type ResolvedReadingExperience = {
  experience: ReadingExperienceV1;
  /** True when no valid V1 snapshot was stored; callers should preserve legacy edition behavior. */
  legacy: boolean;
};

function legacyExperience(worldKit: Kit, genre: Genre | string): ReadingExperienceV1 {
  return {
    version: READING_EXPERIENCE_VERSION,
    source: "world",
    recipe: null,
    kit: structuredClone(worldKit),
    interlude: "memory",
    effect: effectForGenre(genre),
    interior: "existing",
    chapters: [],
    allowPronouns: false,
  };
}

/** Resolve stored data, using a safe world-derived legacy experience when it is absent or damaged. */
export function resolveReadingExperience(
  stored: unknown | null | undefined,
  { worldKit, genre }: ResolveReadingExperienceOptions,
): ResolvedReadingExperience {
  if (stored !== null && stored !== undefined) {
    try {
      const validation = validateReadingExperience(stored);
      if (validation.success) return { experience: validation.value, legacy: false };
    } catch {
      // A damaged stored value must not prevent the pinned world from being read.
    }
  }

  return { experience: legacyExperience(worldKit, genre), legacy: true };
}
