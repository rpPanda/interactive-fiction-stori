import type { LanguageModelUsage } from "ai";

interface Price {
  /** USD per million tokens. */
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
  /** Above this many input tokens the whole request is billed at the long-context rates. */
  longContextFrom?: number;
  long?: Omit<Price, "longContextFrom" | "long">;
}

/** Entered by hand from the providers' pricing pages, Standard tier: OpenAI checked 8 December 2026, Anthropic 9 December 2026; gpt-6.2-astra, gpt-6.2-sol, claude-fable-5-2 and claude-opus-5-5 checked 9 December 2026. */
const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": {
    input: 0.1,
    cachedInput: 0.01,
    cacheWrite: 0.125,
    output: 0.5,
    longContextFrom: 100_000,
    long: { input: 0.5, cachedInput: 0.05, cacheWrite: 0.625, output: 2.5 },
  },
  "claude-sonnet-5-5": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  "claude-fable-5-2": { input: 8, cachedInput: 0.2, cacheWrite: 10, output: 40 },
  "claude-opus-5-5": { input: 4, cachedInput: 0.2, cacheWrite: 5, output: 20 },
  "gpt-6.2-astra": {
    input: 8,
    cachedInput: 0.4,
    cacheWrite: 10,
    output: 40,
    longContextFrom: 272_000,
    long: { input: 16, cachedInput: 0.8, cacheWrite: 20, output: 60 },
  },
  "gpt-6.2-sol": {
    input: 2,
    cachedInput: 0.1,
    cacheWrite: 2.5,
    output: 10,
    longContextFrom: 272_000,
    long: { input: 4, cachedInput: 0.2, cacheWrite: 5, output: 15 },
  },
  "gpt-6.1-terra": {
    input: 1,
    cachedInput: 0.05,
    cacheWrite: 1.25,
    output: 5,
    longContextFrom: 272_000,
    long: { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 7.5 },
  },
  "text-embedding-3-small": { input: 0.02, cachedInput: 0.02, cacheWrite: 0.02, output: 0 },
  "gpt-6-luna": {
    input: 0.1,
    cachedInput: 0.01,
    cacheWrite: 0.125,
    output: 0.5,
    longContextFrom: 272_000,
    long: { input: 0.2, cachedInput: 0.02, cacheWrite: 0.25, output: 0.75 },
  },
};

/** Image models, USD per million tokens (OpenAI pricing, Standard tier, checked 9 December 2026). */
const IMAGE_PRICES: Record<string, { textInput: number; imageInput: number; imageOutput: number }> = {
  "gpt-image-2.5-flare": { textInput: 5, imageInput: 8, imageOutput: 30 },
};

/**
 * The most one request can cost, in USD, by image model, size and quality, reserved before the request is sent: only
 * a request listed here may be drawn, so every one has a ceiling. The bill is the prompt as input text plus the image
 * tokens returned. The prompt is refused above 4,000 bytes (PROMPT_MAX_BYTES in src/plates/draw.ts), so it is at most
 * 4,200 tokens (a token is never under a byte, plus framing): $0.021 at $5 per million. OpenAI's calculator gave 439
 * output tokens for 1024x1024 at medium quality; 1536x1024 has half as many pixels again, so about 660 (an estimate, not
 * yet measured: the first drawn picture records the real count). Allowing 1,000, half as much again, is $0.030 at $30
 * per million. Together $0.051, rounded up.
 */
const IMAGE_CEILINGS: Record<string, Record<string, number>> = {
  "gpt-image-2.5-flare": {
    "1536x1024/medium": 0.06,
    // The pieces of G4 (src/packs/image.ts, PIECE_SHAPES). A portrait has as many pixels as a landscape, so the same
    // ceiling. A picture at low quality has fewer image tokens than at medium: allowing it 500 output tokens, $0.015
    // at $30 per million, with the same prompt bound of $0.021, makes $0.036, rounded up. Estimates, not yet
    // measured: the first piece drawn records the real count.
    "1024x1536/medium": 0.06,
    "1536x1024/low": 0.04,
    "1024x1024/low": 0.04,
  },
};

/** The reserved ceiling of one request of this image model, size and quality, or null when it is not one that may be drawn. */
export const imageCeilingUsd = (model: string, size: string, quality: string): number | null => IMAGE_CEILINGS[model]?.[`${size}/${quality}`] ?? null;

/** Whether the image model has a price entry. */
export const hasImagePrice = (model: string): boolean => Object.hasOwn(IMAGE_PRICES, model);

export interface ImageUsage {
  textInputTokens: number;
  imageInputTokens: number;
  outputTokens: number;
}

/** Cost in USD of one image request from the usage the Images API reports, or null for a model with no price entry. */
export function imageCostOf(model: string, usage: ImageUsage): number | null {
  const price = IMAGE_PRICES[model];
  if (!price) return null;
  return (usage.textInputTokens * price.textInput + usage.imageInputTokens * price.imageInput + usage.outputTokens * price.imageOutput) / 1_000_000;
}

/**
 * The most one request of this model can cost at its caps, in USD, for a reservation made before the request is sent: every input token
 * at the full input rate and every output token at the output rate (the long-context rates when the input is past where they begin).
 * Null for a model with no price entry.
 */
export function requestCeilingUsd(model: string, inputTokens: number, outputTokens: number): number | null {
  const price = PRICES[model];
  if (!price) return null;
  const rate = price.long && price.longContextFrom && inputTokens > price.longContextFrom ? price.long : price;
  return (inputTokens * Math.max(rate.input, rate.cacheWrite) + outputTokens * rate.output) / 1_000_000;
}

/** Whether the model has a price entry, so a call's cost can be known and held to a cap. */
export const hasPrice = (model: string): boolean => Object.hasOwn(PRICES, model);

/** Cost in USD, or null when the model has no price entry or the usage lacks token counts. */
export function costOf(model: string, usage: LanguageModelUsage): number | null {
  const price = PRICES[model];
  if (!price) return null;
  // A usage report without token counts is not a price of zero: the cost is unknown.
  if (usage.inputTokens == null || usage.outputTokens == null) return null;
  const inputTokens = usage.inputTokens ?? 0;
  const rate = price.long && price.longContextFrom && inputTokens > price.longContextFrom ? price.long : price;
  const cached = usage.inputTokenDetails.cacheReadTokens ?? 0;
  const written = usage.inputTokenDetails.cacheWriteTokens ?? 0;
  const uncached = usage.inputTokenDetails.noCacheTokens ?? Math.max(inputTokens - cached - written, 0);
  const output = usage.outputTokens ?? 0;
  return (
    (uncached * rate.input + cached * rate.cachedInput + written * rate.cacheWrite + output * rate.output) /
    1_000_000
  );
}
