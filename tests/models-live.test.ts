import { afterEach, describe, expect, it, vi } from "vitest";
import { liveModels, modelAvailable } from "@/src/llm/models-live";

interface Seen {
  url: string;
  headers: Record<string, string>;
  signal?: AbortSignal | null;
}

function stubFetch(answer: () => Response | Promise<Response>) {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(input), headers: Object.fromEntries(new Headers(init?.headers).entries()), signal: init?.signal });
    return answer();
  });
  return seen;
}

const list = (...ids: (string | Record<string, unknown>)[]) =>
  new Response(JSON.stringify({ data: ids.map((id) => (typeof id === "string" ? { id } : id)) }), { status: 200, headers: { "content-type": "application/json" } });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("liveModels", () => {
  it("asks each provider at its fixed URL with its own headers", async () => {
    const seen = stubFetch(() => list("gpt-6-luna"));
    expect(await liveModels("openai", "sk-live-openai-aaaaaaaa")).toEqual(new Set(["gpt-6-luna"]));
    const anthropic = stubFetch(() => list("claude-haiku-5-5"));
    await liveModels("anthropic", "sk-ant-live-aaaaaaaa");
    const opencode = stubFetch(() => list("gpt-6.2-sol"));
    await liveModels("opencode", "sk-should-not-be-sent-aaaa");

    expect(seen[0].url).toBe("https://api.openai.com/v1/models");
    expect(seen[0].headers.authorization).toBe("Bearer sk-live-openai-aaaaaaaa");
    expect(anthropic[0].url).toBe("https://api.anthropic.com/v1/models?limit=100");
    expect(anthropic[0].headers).toMatchObject({ "x-api-key": "sk-ant-live-aaaaaaaa", "anthropic-version": "2023-06-01" });
    expect(opencode[0].url).toBe("https://opencode.ai/inference/v1/models");
    expect(opencode[0].headers.authorization).toBeUndefined();
    expect(JSON.stringify(opencode[0].headers)).not.toContain("sk-should-not-be-sent");
    expect(seen[0].signal).toBeInstanceOf(AbortSignal);
  });

  it("drops models past their shutdown date and keeps the rest", async () => {
    stubFetch(() =>
      list(
        { id: "gpt-6.2-sol" },
        { id: "gpt-6-luna", shutdown_date: "2999-01-01" },
        { id: "gpt-6.2-astra", shutdown_date: "2001-01-01" },
        { id: "gpt-6.1-terra", retires_at: "2002-03-04T00:00:00Z" },
      ),
    );
    expect(await liveModels("openai", "sk-live-retired-aaaaaaa")).toEqual(new Set(["gpt-6.2-sol", "gpt-6-luna"]));
  });

  it("caches for ten minutes, per key, and never keeps the key itself", async () => {
    const key = "sk-live-cache-aaaaaaaaaaaa";
    const keysSet: unknown[] = [];
    const set = Map.prototype.set;
    vi.spyOn(Map.prototype, "set").mockImplementation(function (this: Map<unknown, unknown>, k, v) {
      keysSet.push(k);
      return set.call(this, k, v);
    });
    const seen = stubFetch(() => list("gpt-6-luna"));
    await liveModels("openai", key);
    await liveModels("openai", key);
    expect(seen).toHaveLength(1);
    await liveModels("openai", "sk-live-cache-bbbbbbbbbbbb");
    expect(seen).toHaveLength(2);
    expect(JSON.stringify(keysSet)).not.toContain(key);
    expect(JSON.stringify(keysSet)).not.toContain("sk-live-cache-bbbbbbbbbbbb");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
    await liveModels("openai", key);
    vi.useRealTimers();
    expect(seen).toHaveLength(3);
  });

  it("is null when the list cannot be had: a timeout, an error status, a body that is not a list, no key", async () => {
    stubFetch(() => Promise.reject(new DOMException("timed out", "TimeoutError")));
    expect(await liveModels("openai", "sk-live-timeout-aaaaaaa")).toBeNull();
    stubFetch(() => new Response("nope", { status: 401 }));
    expect(await liveModels("openai", "sk-live-denied-aaaaaaaa")).toBeNull();
    stubFetch(() => new Response(JSON.stringify({ models: [] }), { status: 200 }));
    expect(await liveModels("anthropic", "sk-ant-live-shape-aaaaaa")).toBeNull();
    const seen = stubFetch(() => list("x"));
    expect(await liveModels("anthropic", null)).toBeNull();
    expect(seen).toHaveLength(0);
  });
});

describe("modelAvailable", () => {
  it("offers everything pinned without a list, and hides what a list leaves out", () => {
    expect(modelAvailable(null, "gpt-6-luna")).toBe(true);
    expect(modelAvailable(new Set(["gpt-6.2-sol"]), "gpt-6-luna")).toBe(false);
    expect(modelAvailable(new Set(["gpt-6-luna"]), "gpt-6-luna")).toBe(true);
  });

  it("matches a pinned id to its dated form, but not to a longer name", () => {
    expect(modelAvailable(new Set(["claude-haiku-5-5-20261101"]), "claude-haiku-5-5")).toBe(true);
    expect(modelAvailable(new Set(["claude-haiku-5-5-mini"]), "claude-haiku-5-5")).toBe(false);
  });
});
