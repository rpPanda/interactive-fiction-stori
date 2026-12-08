import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";

export type Tier = "strong" | "small";

export interface ModelChoice {
  provider: string;
  model: string;
  reasoningEffort: string | null;
  languageModel: LanguageModel;
}

interface ProviderConfig {
  name: string;
  baseURL: string;
  apiKey: string;
  models: Record<Tier, string>;
  reasoningEffort: Record<Tier, string | null>;
}

/** Defaults when only the providers' own keys are set: OpenAI first, Anthropic's OpenAI-compatible endpoint as fallback. */
const DEFAULTS = {
  LLM_PRIMARY: { name: "openai", baseURL: "https://api.openai.com/v1", keyEnv: "OPENAI_API_KEY", model: "gpt-6-luna" },
  LLM_FALLBACK: { name: "anthropic", baseURL: "https://api.anthropic.com/v1", keyEnv: "ANTHROPIC_API_KEY", model: "claude-haiku-5-5" },
} as const;

function readProvider(prefix: keyof typeof DEFAULTS): ProviderConfig | null {
  const env = process.env;
  const defaults = DEFAULTS[prefix];
  const apiKey = env[`${prefix}_API_KEY`] ?? env[defaults.keyEnv];
  if (!apiKey) return null;
  const strong = env[`${prefix}_MODEL_STRONG`] ?? defaults.model;
  return {
    name: env[`${prefix}_NAME`] ?? defaults.name,
    baseURL: env[`${prefix}_BASE_URL`] ?? defaults.baseURL,
    apiKey,
    models: { strong, small: env[`${prefix}_MODEL_SMALL`] ?? strong },
    reasoningEffort: {
      strong: env[`${prefix}_REASONING_STRONG`] ?? "high",
      small: env[`${prefix}_REASONING_SMALL`] ?? "low",
    },
  };
}

function toChoice(config: ProviderConfig, tier: Tier): ModelChoice {
  const provider = createOpenAICompatible({
    name: config.name,
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    supportsStructuredOutputs: true,
    includeUsage: true,
  });
  return {
    provider: config.name,
    model: config.models[tier],
    reasoningEffort: config.reasoningEffort[tier],
    languageModel: provider.chatModel(config.models[tier]),
  };
}

/** A named model on one of the default providers, for comparing models side by side. */
export function namedChoice(provider: "openai" | "anthropic", model: string, reasoningEffort: string | null): ModelChoice {
  const defaults = Object.values(DEFAULTS).find((d) => d.name === provider)!;
  const apiKey = process.env[defaults.keyEnv];
  if (!apiKey) throw new Error(`No key for ${provider}: set ${defaults.keyEnv}`);
  const config: ProviderConfig = {
    name: provider,
    baseURL: defaults.baseURL,
    apiKey,
    models: { strong: model, small: model },
    reasoningEffort: { strong: reasoningEffort, small: reasoningEffort },
  };
  return toChoice(config, "strong");
}

/** OpenAI's small embedding model, for ranking story memories by relevance. */
export const EMBEDDING_MODEL = "text-embedding-3-small";
export function embeddingModel() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("No key for openai: set OPENAI_API_KEY");
  return createOpenAICompatible({ name: "openai", baseURL: DEFAULTS.LLM_PRIMARY.baseURL, apiKey }).embeddingModel(EMBEDDING_MODEL);
}

/** The primary model for a tier, then the fallback if one is configured. */
export function modelsFor(tier: Tier): { primary: ModelChoice; fallback: ModelChoice | null } {
  const primary = readProvider("LLM_PRIMARY");
  if (!primary) throw new Error("No model provider configured: set OPENAI_API_KEY or LLM_PRIMARY_API_KEY");
  const fallback = readProvider("LLM_FALLBACK");
  return { primary: toChoice(primary, tier), fallback: fallback ? toChoice(fallback, tier) : null };
}
