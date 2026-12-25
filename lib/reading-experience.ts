import { z } from "zod";
import { checkKitForSave, KitSchema, type Kit } from "./kit";
import type { Genre } from "./catalogue";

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

export type ReadingRecipeDefinition = {
  id: RecipeId;
  label: string;
  sentence: string;
  interlude: Interlude;
  effect: ReadingEffect;
  defaultInterior: InteriorMode;
};

export const READING_RECIPE_DEFINITIONS: readonly ReadingRecipeDefinition[] = [
  {
    id: "the-library",
    label: "The Library",
    sentence: "A warm, restrained page with quiet breaks keeps attention on the story.",
    interlude: "memory",
    effect: "still",
    defaultInterior: "existing",
  },
  {
    id: "gaslight",
    label: "Gaslight",
    sentence: "Fog-grained paper and ruled documents give each passage a casebook feel.",
    interlude: "casebook",
    effect: "lantern",
    defaultInterior: "existing",
  },
  {
    id: "correspondence",
    label: "Correspondence",
    sentence: "Laid paper and indented paragraphs make every page feel like a letter.",
    interlude: "letters",
    effect: "candles",
    defaultInterior: "existing",
  },
  {
    id: "the-expedition",
    label: "The Expedition",
    sentence: "Open margins and record-like headings keep the journey easy to follow.",
    interlude: "journey",
    effect: "fog",
    defaultInterior: "existing",
  },
  {
    id: "midnight",
    label: "Midnight",
    sentence: "Sparse marks and a slow fade keep the page restrained in either light.",
    interlude: "memory",
    effect: "lantern",
    defaultInterior: "existing",
  },
  {
    id: "the-chronicle",
    label: "The Chronicle",
    sentence: "Roman chapter numbers, a dropped initial, and double rules recall old print.",
    interlude: "collection",
    effect: "still",
    defaultInterior: "existing",
  },
  {
    id: "quiet-reading",
    label: "Quiet Reading",
    sentence: "Simple headings and still pages keep attention on the story.",
    interlude: "quiet",
    effect: "still",
    defaultInterior: "off",
  },
];

const ReadingExperienceSchema = z.strictObject({
  version: z.literal(READING_EXPERIENCE_VERSION),
  source: z.enum(["world", "custom"]),
  recipe: z.enum(RECIPE_IDS).nullable(),
  kit: KitSchema,
  interlude: z.enum(INTERLUDES),
  effect: z.enum(EFFECTS),
  interior: z.enum(INTERIOR_MODES),
  chapters: z.array(z.number().int().positive()).max(30),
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
    if (value.source === "world" && value.recipe !== null) {
      errors.push({ field: "recipe", message: "A world experience cannot name a recipe." });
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
    return { success: true, value: structuredClone({ ...value, kit: kitCheck.kit }) };
  } catch {
    return { success: false, errors: [{ field: "experience", message: "The experience could not be validated." }] };
  }
}

/** The default waiting effect for a genre; unrecognized genres use the adventure treatment. */
export function effectForGenre(genre: Genre): GenreEffect {
  if (genre === "mystery") return "lantern";
  if (genre === "romance") return "candles";
  return "fog";
}

export type ResolveReadingExperienceOptions = {
  worldKit: Kit;
  genre: Genre;
  plannedChapters?: number;
};

export type ResolvedReadingExperience = {
  experience: ReadingExperienceV1;
  /** True when no valid V1 snapshot was stored; callers should preserve legacy edition behavior. */
  legacy: boolean;
  /** True only when a stored snapshot was present but invalid. */
  damaged: boolean;
};

function fallbackExperience(worldKit: Kit, genre: Genre, damaged: boolean): ResolvedReadingExperience {
  return {
    experience: {
      version: READING_EXPERIENCE_VERSION,
      source: "world",
      recipe: null,
      kit: structuredClone(worldKit),
      interlude: "memory",
      effect: effectForGenre(genre),
      interior: damaged ? "off" : "existing",
      chapters: [],
      allowPronouns: false,
    },
    legacy: true,
    damaged,
  };
}

/** Resolve stored data, using a safe world-derived legacy experience when it is absent or damaged. */
export function resolveReadingExperience(
  stored: unknown | null | undefined,
  { worldKit, genre, plannedChapters }: ResolveReadingExperienceOptions,
): ResolvedReadingExperience {
  if (stored === null || stored === undefined) return fallbackExperience(worldKit, genre, false);

  const validation = validateReadingExperience(stored, { plannedChapters });
  if (validation.success) return { experience: structuredClone(validation.value), legacy: false, damaged: false };
  return fallbackExperience(worldKit, genre, true);
}
