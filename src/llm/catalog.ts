// The providers a reader may bring a key for, and the models offered on each. Both are fixed here: a base URL never comes
// from input, and a model is offered only if it is pinned below and has a price in prices.ts (so its cost can be shown
// and held to a cap). A provider's live model list may hide a pinned model; it never adds one.
import { hasImagePrice, hasPrice } from "./prices";

export type ProviderId = "openai" | "anthropic" | "opencode";
/** What a model does for the app: the story planner, the chapter writer, and everything small. */
export type Role = "strong" | "prose" | "small";
export type Preset = "best" | "balanced" | "thrifty";

export const PROVIDER_IDS: readonly ProviderId[] = ["openai", "anthropic", "opencode"];
export const ROLES: readonly Role[] = ["strong", "prose", "small"];
export const PRESETS: readonly Preset[] = ["best", "balanced", "thrifty"];

/** How a request is sent: which package builds the model, and so which provider options and output cap it takes. */
export type Transport = "openai-compatible" | "openai-responses" | "anthropic";

export const OPENAI_BASE_URL = "https://api.openai.com/v1";
export const ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1";
export const OPENCODE_OPENAI_BASE_URL = "https://opencode.ai/inference/openai/v1";
export const OPENCODE_ANTHROPIC_BASE_URL = "https://opencode.ai/inference/anthropic/v1";
const OPENCODE_MODELS_URL = "https://opencode.ai/inference/v1/models";
const ANTHROPIC_VERSION = "2023-06-01";

export interface PinnedModel {
  id: string;
  label: string;
  transport: Transport;
}

interface ProviderEntry {
  label: string;
  models: PinnedModel[];
  presets: Record<Preset, Record<Role, string>>;
}

const pin = (id: string, label: string, transport: Transport): PinnedModel => ({ id, label, transport });

export const CATALOG: Record<ProviderId, ProviderEntry> = {
  openai: {
    label: "OpenAI",
    models: [
      pin("gpt-6.2-astra", "GPT-6.2 Astra", "openai-compatible"),
      pin("gpt-6.2-sol", "GPT-6.2 Sol", "openai-compatible"),
      pin("gpt-6.1-terra", "GPT-6.1 Terra", "openai-compatible"),
      pin("gpt-6-luna", "GPT-6 Luna", "openai-compatible"),
    ],
    presets: {
      best: { strong: "gpt-6.2-astra", prose: "gpt-6.2-sol", small: "gpt-6-luna" },
      balanced: { strong: "gpt-6.1-terra", prose: "gpt-6.1-terra", small: "gpt-6-luna" },
      thrifty: { strong: "gpt-6.1-terra", prose: "gpt-6-luna", small: "gpt-6-luna" },
    },
  },
  anthropic: {
    label: "Anthropic",
    models: [
      pin("claude-fable-5-2", "Claude Fable 5.2", "anthropic"),
      pin("claude-opus-5-5", "Claude Opus 5.5", "anthropic"),
      pin("claude-sonnet-5-5", "Claude Sonnet 5.5", "anthropic"),
      pin("claude-haiku-5-5", "Claude Haiku 5.5", "anthropic"),
    ],
    presets: {
      best: { strong: "claude-opus-5-5", prose: "claude-opus-5-5", small: "claude-haiku-5-5" },
      balanced: { strong: "claude-sonnet-5-5", prose: "claude-sonnet-5-5", small: "claude-haiku-5-5" },
      thrifty: { strong: "claude-haiku-5-5", prose: "claude-haiku-5-5", small: "claude-haiku-5-5" },
    },
  },
  opencode: {
    label: "OpenCode",
    models: [
      pin("gpt-6.2-astra", "GPT-6.2 Astra", "openai-responses"),
      pin("gpt-6.2-sol", "GPT-6.2 Sol", "openai-responses"),
      pin("gpt-6-luna", "GPT-6 Luna", "openai-responses"),
      pin("claude-fable-5-2", "Claude Fable 5.2", "anthropic"),
      pin("claude-opus-5-5", "Claude Opus 5.5", "anthropic"),
      pin("claude-sonnet-5-5", "Claude Sonnet 5.5", "anthropic"),
      pin("claude-haiku-5-5", "Claude Haiku 5.5", "anthropic"),
    ],
    presets: {
      best: { strong: "gpt-6.2-astra", prose: "claude-opus-5-5", small: "gpt-6-luna" },
      balanced: { strong: "gpt-6.2-sol", prose: "gpt-6.2-sol", small: "gpt-6-luna" },
      thrifty: { strong: "gpt-6-luna", prose: "gpt-6-luna", small: "gpt-6-luna" },
    },
  },
};

export const isProviderId = (value: unknown): value is ProviderId => typeof value === "string" && Object.hasOwn(CATALOG, value);

/** The base URL a transport uses on a provider: constants only. */
export function baseUrlFor(provider: ProviderId, transport: Transport): string {
  if (provider === "openai") return OPENAI_BASE_URL;
  if (provider === "anthropic") return ANTHROPIC_BASE_URL;
  return transport === "anthropic" ? OPENCODE_ANTHROPIC_BASE_URL : OPENCODE_OPENAI_BASE_URL;
}

export const pinnedModel = (provider: ProviderId, model: string): PinnedModel | undefined =>
  CATALOG[provider].models.find((m) => m.id === model);

/** True only for a model that is pinned for the provider and has a price. */
export const isOfferedModel = (provider: ProviderId, model: string): boolean => !!pinnedModel(provider, model) && hasPrice(model);

/** The pinned models a reader can pick from on a provider. */
export const offeredModels = (provider: ProviderId): PinnedModel[] => CATALOG[provider].models.filter((m) => hasPrice(m.id));

export const presetModels = (provider: ProviderId, preset: Preset): Record<Role, string> => ({ ...CATALOG[provider].presets[preset] });

/** The provider's own list of models, to hide pinned models an account cannot use. */
export function modelListUrl(provider: ProviderId): string {
  if (provider === "openai") return `${OPENAI_BASE_URL}/models`;
  if (provider === "anthropic") return `${ANTHROPIC_BASE_URL}/models?limit=100`;
  return OPENCODE_MODELS_URL;
}

/** Headers for the model list request. OpenCode's list is public, so its key is not sent. */
export function modelListHeaders(provider: ProviderId, apiKey: string): Record<string, string> {
  if (provider === "openai") return { Authorization: `Bearer ${apiKey}` };
  if (provider === "anthropic") return { "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION };
  return {};
}

/** The image models a world's pictures may be drawn with, by provider. Pinned here, priced and given a ceiling in prices.ts. */
export const IMAGE_MODELS: Partial<Record<ProviderId, readonly string[]>> = {
  openai: ["gpt-image-2.5-flare"],
};

/** True only for an image model that is pinned for the provider and has a price. */
export const isOfferedImageModel = (provider: ProviderId, model: string): boolean => !!IMAGE_MODELS[provider]?.includes(model) && hasImagePrice(model);
