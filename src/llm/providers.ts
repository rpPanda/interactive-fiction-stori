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
  /** The same model on the transport that takes function tools together with a reasoning effort, where this one does not (see forTools). */
  withTools?: () => ModelChoice;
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
  const choice: ModelChoice = {
    provider: config.name,
    model: config.models[tier],
    reasoningEffort: config.reasoningEffort[tier],
    transport: "openai-compatible",
    keyOwner: null,
    languageModel: provider.chatModel(config.models[tier]),
  };
  return config.name === "openai" ? { ...choice, withTools: () => onResponses(choice, config.baseURL, config.apiKey) } : choice;
}

/**
 * OpenAI's newer models refuse function tools with a reasoning effort on chat completions ("use /v1/responses or set
 * reasoning_effort to 'none'"), and the Responses API takes both. So a choice that is sent as chat completions to OpenAI
 * is sent as Responses when the call has tools (forTools). The row it records says so (settings.transport), and a stored
 * step of an agent run made as chat completions is not replayed by one made as Responses: its resume key does not match.
 */
function onResponses(choice: ModelChoice, baseURL: string, apiKey: string): ModelChoice {
  return { ...choice, transport: "openai-responses", languageModel: createOpenAI({ baseURL, apiKey }).responses(choice.model), withTools: undefined };
}

/** The choice to run a tool loop on: the same model, on the transport that takes its tools with its reasoning. Any other transport is already that one. */
export const forTools = (choice: ModelChoice): ModelChoice => choice.withTools?.() ?? choice;

/** A named model on one of the default providers, for comparing models side by side. */
export function namedChoice(provider: "openai" | "anthropic", model: string, reasoningEffort: string | null): ModelChoice {
  const defaults = Object.values(DEFAULTS).find((d) => d.name === provider)!;
  const apiKey = process.env[defaults.keyEnv];
  if (!apiKey) throw new Error(`No key for ${provider}: set ${defaults.keyEnv}`);
  const transport = pinnedModel(provider, model)?.transport ?? "openai-compatible";
  const languageModel =
    transport === "anthropic"
      ? createAnthropic({ baseURL: defaults.baseURL, apiKey })(model)
      : createOpenAICompatible({ name: provider, baseURL: defaults.baseURL, apiKey, supportsStructuredOutputs: true, includeUsage: true }).chatModel(model);
  const choice: ModelChoice = { provider, model, reasoningEffort, transport, keyOwner: null, languageModel };
  return provider === "openai" && transport === "openai-compatible"
    ? { ...choice, withTools: () => onResponses(choice, defaults.baseURL, apiKey) }
    : choice;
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
  const choice: ModelChoice = { provider: scope.provider, model, reasoningEffort, transport: pinned.transport, keyOwner: scope.owner, languageModel };
  return scope.provider === "openai" && pinned.transport === "openai-compatible" ? { ...choice, withTools: () => onResponses(choice, baseURL, apiKey) } : choice;
}

/**
 * What each role runs on when no reader key is in scope (owner's decision, 10 December 2026): gpt-6-luna for everything but
 * the director, and the director (the planners and the act-break showrunner, the strong role) on gpt-6.1-terra. The prose
 * is not the director's job, so a key chapter's too is the prose role's.
 */
const SITE_PROVIDERS: Record<Role, "openai" | "anthropic"> = { strong: "openai", prose: "anthropic", small: "openai" };
const SITE_MODELS: Record<Role, string> = { strong: "gpt-6.1-terra", prose: "claude-haiku-5-5", small: "gpt-6-luna" };
/** The reasoning setting the site's keys send for each role, regardless of a call site's requested effort. */
export const SITE_EFFORTS: Record<Role, string> = { strong: "high", prose: "medium", small: "xhigh" };

/** The model the site's keys run a role on, by name: for a reservation made before any key is read. A reader's own key may name another, and pays for itself. */
export const siteModelFor = (role: Role): string => SITE_MODELS[role];

/**
 * The model for a role: the site's own choice with no reader key in scope, else the reader's model for that role.
 * A model that is not pinned and priced is refused, so a stored setting can never send a call that cannot be costed.
 */
export function roleChoice(role: Role, reasoningEffort: string | null): ModelChoice {
  const scope = currentKeyScope();
  return scope ? scopedChoice(scope, scope.models[role], scope.efforts?.[role] ?? reasoningEffort) : namedChoice(SITE_PROVIDERS[role], SITE_MODELS[role], SITE_EFFORTS[role]);
}

/**
 * A role's choice at a stated effort in place of the site's own or a scope's: for one call that must run lower than its
 * role (the memory recorder). The model, key and billing owner are the role's, as roleChoice gives them.
 */
export function roleChoiceAt(role: Role, reasoningEffort: string): ModelChoice {
  const scope = currentKeyScope();
  return scope ? scopedChoice(scope, scope.models[role], reasoningEffort) : namedChoice(SITE_PROVIDERS[role], SITE_MODELS[role], reasoningEffort);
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

/**
 * The prose role is Anthropic Haiku. If the configured fallback is that same model, use the site's Luna route instead:
 * a fallback must be a distinct provider/model, not a second attempt at the primary.
 */
export function siteProseFallback(): ModelChoice | null {
  if (currentKeyScope()) return null;
  const fallback = readProvider("LLM_FALLBACK");
  if (!fallback) return null;
  if (fallback.name === SITE_PROVIDERS.prose && fallback.models.strong === SITE_MODELS.prose) {
    return process.env.OPENAI_API_KEY ? namedChoice(SITE_PROVIDERS.small, SITE_MODELS.small, SITE_EFFORTS.small) : null;
  }
  return toChoice(fallback, "strong");
}

/** The model the prose fallback will use, matching siteProseFallback without needing to construct a provider client. */
export function siteProseFallbackModelFor(): string | null {
  const fallback = readProvider("LLM_FALLBACK");
  if (!fallback) return null;
  if (fallback.name === SITE_PROVIDERS.prose && fallback.models.strong === SITE_MODELS.prose) {
    return process.env.OPENAI_API_KEY ? SITE_MODELS.small : null;
  }
  return fallback.models.strong;
}

/** The configured fallback for a site choice, with the prose route kept distinct from its primary. */
export function siteFallbackFor(primary: ModelChoice, tier: Tier): ModelChoice | null {
  if (currentKeyScope()) return null;
  return primary.provider === SITE_PROVIDERS.prose && primary.model === SITE_MODELS.prose ? siteProseFallback() : siteFallback(tier);
}

/** The primary model for a tier, then the fallback if one is configured. A reader's key in scope replaces both. */
export function modelsFor(tier: Tier): { primary: ModelChoice; fallback: ModelChoice | null } {
  if (currentKeyScope()) return { primary: roleChoice(tier === "strong" ? "strong" : "small", reasoningFor("LLM_PRIMARY", tier)), fallback: null };
  const primary = readProvider("LLM_PRIMARY");
  if (!primary) throw new Error("No model provider configured: set OPENAI_API_KEY or LLM_PRIMARY_API_KEY");
  return { primary: toChoice(primary, tier), fallback: siteFallback(tier) };
}
