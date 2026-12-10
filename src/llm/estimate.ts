// What a story or a world costs on a set of models, from list prices. The story and world totals are for the
// superadmin page only. A chapter and a plan are also shown to a reader comparing presets. An estimate: a real
// chapter varies with its length and how much of the prompt is cached, and a world with the book's length.
import { estimateBuild } from "@/src/builder/job/estimate";
import type { LanguageModelUsage } from "ai";
import type { Role } from "./catalog";
import { costOf } from "./prices";
import { siteModelFor } from "./providers";

const usage = (input: number, output: number): LanguageModelUsage => ({
  inputTokens: input,
  inputTokenDetails: {
    noCacheTokens: input,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
  },
  outputTokens: output,
  outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
  totalTokens: undefined,
});

/** A typical chapter: the prose model writes it, the small model does the checks, choices, title and memory around it. */
const CHAPTER: readonly [Role, number, number][] = [
  ["prose", 30_000, 5_000],
  ["small", 20_000, 4_000],
];

/** Planning a story, once: the strong model. */
const PLANNING: readonly [Role, number, number][] = [
  ["strong", 60_000, 12_000],
];

function estimate(
  models: Record<Role, string>,
  parts: readonly [Role, number, number][],
): number | null {
  let total = 0;
  for (const [role, input, output] of parts) {
    const usd = costOf(models[role], usage(input, output));
    if (usd === null) return null;
    total += usd;
  }
  return total;
}

/** What one typical chapter costs, in USD; null when any model it uses has no price. */
export const chapterEstimateUsd = (models: Record<Role, string>) =>
  estimate(models, CHAPTER);

/** What planning one story costs, in USD; null when its model has no price. */
export const planningEstimateUsd = (models: Record<Role, string>) =>
  estimate(models, PLANNING);

/**
 * Chapter writes in one new short story. A reader of four chapters reads one route; the chapters behind the other
 * choices are written too. The three-chapter stories measured for this wrote eight chapters (one, then three, then
 * four: docs/ARCHITECTURE.md). The same ratio on four chapters is eleven writes. Each write is one typical chapter.
 */
const STORY_WRITES = 11;

/**
 * The novel the world builder's rates were measured on, and the model that build ran on: gpt-6-luna for every stage
 * (`src/builder/job/estimate.ts`). A reader's key runs those stages on their strong model. The judges run on the small
 * model and are left in that measured dollar, so the whole figure is repriced at the strong model.
 */
const CALIBRATED_NOVEL_WORDS = 121_571;
const CALIBRATED_MODEL = "gpt-6-luna";

/** The models the site's own keys run, one per role. A reader's key may name others. */
export const siteDefaultModels = (): Record<Role, string> => ({
  strong: siteModelFor("strong"),
  prose: siteModelFor("prose"),
  small: siteModelFor("small"),
});

/**
 * How many times the measured world build this model costs, at list price. The sample stays under every model's
 * long-context line (the shortest of them begins at 100,000 tokens), which is where a builder call sits: it reads a
 * window of the book, not the whole of it. At those rates every priced model bills output at five times input, so the
 * ratio does not depend on how the build split tokens. Null when the model has no price.
 */
function priceRatio(model: string): number | null {
  const sample = usage(10_000, 2_000);
  const base = costOf(CALIBRATED_MODEL, sample);
  const next = costOf(model, sample);
  if (base === null || next === null || base === 0) return null;
  return next / base;
}

/** Planning once, plus this many typical chapters. Null when any model it uses has no price. */
const storyOf = (
  models: Record<Role, string>,
  writes: number,
): number | null => {
  const planning = planningEstimateUsd(models);
  const chapter = chapterEstimateUsd(models);
  if (planning === null || chapter === null) return null;
  return planning + writes * chapter;
};

/** What one new short story costs, in USD: planning it once, and the chapters written for one reading. */
export const storyEstimateUsd = (models: Record<Role, string>) =>
  storyOf(models, STORY_WRITES);

/** What it costs to have a new story ready to begin, in USD: planning it, and writing its first chapter. */
export const openingEstimateUsd = (models: Record<Role, string>) =>
  storyOf(models, 1);

/** What reading the calibration novel into a world costs on these models, in USD. Null when the strong model has no price. */
export const worldEstimateUsd = (
  models: Record<Role, string>,
): number | null => {
  const ratio = priceRatio(models.strong);
  if (ratio === null) return null;
  return estimateBuild(CALIBRATED_NOVEL_WORDS).usd * ratio;
};

/** What the site pays to read the calibration novel into a world. A world build runs on Luna, not the story planner's model. */
export const siteWorldEstimateUsd = (): number | null =>
  worldEstimateUsd({
    strong: CALIBRATED_MODEL,
    prose: CALIBRATED_MODEL,
    small: CALIBRATED_MODEL,
  });

/** An amount shown rounded to the cent: "about $0.06", or "under $0.01". */
export const roughUsd = (usd: number) =>
  usd < 0.005 ? "under $0.01" : `about $${usd.toFixed(2)}`;
