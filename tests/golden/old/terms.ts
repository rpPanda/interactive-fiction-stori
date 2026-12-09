// FROZEN with the engine beside it (tests/golden/old): the constants the old engine read from src/story/terms.ts and
// src/world/operations.ts at a08986a, so a later change to either cannot move this baseline.
export const LENGTHS = ["short", "medium", "novel"] as const;
export const LENGTH_CHAPTERS: Record<(typeof LENGTHS)[number], { min: number; max: number; target: number }> = {
  short: { min: 3, max: 3, target: 3 },
  medium: { min: 9, max: 11, target: 10 },
  novel: { min: 18, max: 22, target: 20 },
};
export const CANONS = ["keep", "depart", "after"] as const;
export const PRINTED_FOR_MAX = 80;
export const AXES = ["trust", "affection", "respect", "fear"] as const;
