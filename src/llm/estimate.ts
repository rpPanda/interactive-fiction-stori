// What a story costs on a set of models, from list prices, for a reader choosing between them. An estimate: a real
// chapter varies with its length and how much of the prompt is cached.
import type { LanguageModelUsage } from "ai";
import type { Role } from "./catalog";
import { costOf } from "./prices";

const usage = (input: number, output: number): LanguageModelUsage => ({
  inputTokens: input,
  inputTokenDetails: { noCacheTokens: input, cacheReadTokens: 0, cacheWriteTokens: 0 },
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
const PLANNING: readonly [Role, number, number][] = [["strong", 60_000, 12_000]];

function estimate(models: Record<Role, string>, parts: readonly [Role, number, number][]): number | null {
  let total = 0;
  for (const [role, input, output] of parts) {
    const usd = costOf(models[role], usage(input, output));
    if (usd === null) return null;
    total += usd;
  }
  return total;
}

/** What one typical chapter costs, in USD; null when any model it uses has no price. */
export const chapterEstimateUsd = (models: Record<Role, string>) => estimate(models, CHAPTER);

/** What planning one story costs, in USD; null when its model has no price. */
export const planningEstimateUsd = (models: Record<Role, string>) => estimate(models, PLANNING);

/** An amount shown rounded to the cent: "about $0.06", or "under $0.01". */
export const roughUsd = (usd: number) => (usd < 0.005 ? "under $0.01" : `about $${usd.toFixed(2)}`);
