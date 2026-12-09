// A provider's own list of the models an account can use, to hide pinned models it cannot. It never adds a model: what
// is offered is pinned in catalog.ts. The URL and headers come from the catalog only; the key goes into a header and
// nowhere else, and the cache is keyed by a hash of it, never the key.
import { createHash } from "node:crypto";
import { modelListHeaders, modelListUrl, type ProviderId } from "./catalog";

const TIMEOUT_MS = 5_000;
const CACHE_MS = 10 * 60 * 1000;
const CACHE_LIMIT = 200;

const cache = new Map<string, { at: number; models: Set<string> }>();

const cacheKey = (provider: ProviderId, apiKey: string | null) =>
  `${provider}:${apiKey === null ? "-" : createHash("sha256").update(apiKey).digest("hex")}`;

const retired = (entry: Record<string, unknown>, now: number) =>
  ["shutdown_date", "retires_at"].some((field) => {
    const value = entry[field];
    if (typeof value !== "string") return false;
    const at = Date.parse(value);
    return Number.isFinite(at) && at <= now;
  });

function idsOf(body: unknown, now: number): Set<string> | null {
  const list = Array.isArray(body) ? body : (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(list)) return null;
  const ids = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const { id } = entry as { id?: unknown };
    if (typeof id === "string" && id && !retired(entry as Record<string, unknown>, now)) ids.add(id);
  }
  return ids;
}

/**
 * The model ids the provider lists for this account, or null when the list could not be had (no answer in 5 seconds, an
 * error status, an unreadable body). The OpenCode list is public, so its key is never sent. Cached for 10 minutes.
 */
export async function liveModels(provider: ProviderId, apiKey: string | null): Promise<Set<string> | null> {
  const key = provider === "opencode" ? null : apiKey;
  if (provider !== "opencode" && !key) return null;
  const id = cacheKey(provider, key);
  const now = Date.now();
  const hit = cache.get(id);
  if (hit && now - hit.at < CACHE_MS) return new Set(hit.models);
  try {
    const response = await fetch(modelListUrl(provider), {
      method: "GET",
      headers: modelListHeaders(provider, key ?? ""),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
    if (!response.ok) return null;
    const models = idsOf(await response.json(), now);
    if (!models) return null;
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
    cache.set(id, { at: now, models });
    return new Set(models);
  } catch {
    return null;
  }
}

/**
 * Whether a pinned model is usable by the account, given its live list. Without a list everything pinned is offered.
 * Anthropic lists dated ids (claude-haiku-5-5-20261101), so a pinned id also matches its own dated form.
 */
export function modelAvailable(live: Set<string> | null, model: string): boolean {
  if (!live) return true;
  if (live.has(model)) return true;
  for (const id of live) if (id.startsWith(`${model}-`) && /^\d{6,8}$/.test(id.slice(model.length + 1))) return true;
  return false;
}
