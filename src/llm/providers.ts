import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { baseUrlFor, isOfferedModel, pinnedModel, type Role, type Transport } from "./catalog";
import { currentKeyScope, type KeyScope } from "./scope";

export type Tier = "strong" | "small";

export interface ModelChoice {
  /** The provider recorded in model_call (for OpenCode this is "opencode", whichever package sends the request). */
  provider: string;
  model: string;
  reasoningEffort: string | null;
  languageModel: LanguageModel;
  /** How the request is sent; absent means chat completions through the OpenAI-compatible package, as the site does. */
  transport?: Transport;
  /** The reader id whose own key pays; null or absent means the site's keys. */
  keyOwner?: string | null;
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

/** The reasoning effort a tier is configured with: the env override, else the default. */
const reasoningFor = (prefix: string, tier: Tier): string => process.env[`${prefix}_REASONING_${tier.toUpperCase()}`] ?? (tier === "strong" ? "high" : "low");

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
    reasoningEffort: { strong: reasoningFor(prefix, "strong"), small: reasoningFor(prefix, "small") },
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
    transport: "openai-compatible",
    keyOwner: null,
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

/** The model a reader's scope names for a role, sent on the scope provider's own transport with the reader's key. */
function scopedChoice(scope: KeyScope, model: string, reasoningEffort: string | null): ModelChoice {
  const pinned = pinnedModel(scope.provider, model);
  if (!pinned || !isOfferedModel(scope.provider, model)) throw new Error(`${model} is not offered on ${scope.provider}`);
  const baseURL = baseUrlFor(scope.provider, pinned.transport);
  const apiKey = scope.apiKey;
  const languageModel =
    pinned.transport === "openai-compatible"
      ? createOpenAICompatible({ name: "openai", baseURL, apiKey, supportsStructuredOutputs: true, includeUsage: true }).chatModel(model)
      : pinned.transport === "openai-responses"
        ? createOpenAI({ baseURL, apiKey }).responses(model)
        : scope.provider === "opencode"
          ? createAnthropic({ baseURL, authToken: apiKey })(model)
          : createAnthropic({ baseURL, apiKey })(model);
  return { provider: scope.provider, model, reasoningEffort, transport: pinned.transport, keyOwner: scope.owner, languageModel };
}

/** What each role runs on when no reader key is in scope: today's site choices. */
const SITE_MODELS: Record<Role, string> = { strong: "gpt-6.1-terra", prose: "gpt-6.1-terra", small: "gpt-6-luna" };

/** The model the site's keys run a role on, by name: for a reservation made before any key is read. A reader's own key may name another, and pays for itself. */
export const siteModelFor = (role: Role): string => SITE_MODELS[role];

/**
 * The model for a role: the site's own choice with no reader key in scope, else the reader's model for that role.
 * A model that is not pinned and priced is refused, so a stored setting can never send a call that cannot be costed.
 */
export function roleChoice(role: Role, reasoningEffort: string | null): ModelChoice {
  const scope = currentKeyScope();
  return scope ? scopedChoice(scope, scope.models[role], reasoningEffort) : namedChoice("openai", SITE_MODELS[role], reasoningEffort);
}

/** OpenAI's small embedding model, for ranking story memories by relevance. */
export const EMBEDDING_MODEL = "text-embedding-3-small";
/** The embedding model and who pays: a reader's OpenAI key when one is in scope, else the site's key. */
export function embeddingModel() {
  const scope = currentKeyScope();
  const useReader = scope?.provider === "openai";
  const apiKey = useReader ? scope.apiKey : process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("No key for openai: set OPENAI_API_KEY");
  return {
    model: createOpenAICompatible({ name: "openai", baseURL: DEFAULTS.LLM_PRIMARY.baseURL, apiKey }).embeddingModel(EMBEDDING_MODEL),
    provider: "openai",
    keyOwner: useReader ? scope.owner : null,
  };
}

/** The model the site's fallback provider runs a tier on, by name, or null when it has none: for a reservation made before any key is read. It may cost more than the site's own. */
export const siteFallbackModelFor = (tier: Tier): string | null => readProvider("LLM_FALLBACK")?.models[tier] ?? null;

/** The site's fallback model for a tier, when one is configured. A reader's key has none: it pays for its own provider only. */
export function siteFallback(tier: Tier): ModelChoice | null {
  if (currentKeyScope()) return null;
  const fallback = readProvider("LLM_FALLBACK");
  return fallback ? toChoice(fallback, tier) : null;
}

/** The primary model for a tier, then the fallback if one is configured. A reader's key in scope replaces both. */
export function modelsFor(tier: Tier): { primary: ModelChoice; fallback: ModelChoice | null } {
  if (currentKeyScope()) return { primary: roleChoice(tier === "strong" ? "strong" : "small", reasoningFor("LLM_PRIMARY", tier)), fallback: null };
  const primary = readProvider("LLM_PRIMARY");
  if (!primary) throw new Error("No model provider configured: set OPENAI_API_KEY or LLM_PRIMARY_API_KEY");
  return { primary: toChoice(primary, tier), fallback: siteFallback(tier) };
}
