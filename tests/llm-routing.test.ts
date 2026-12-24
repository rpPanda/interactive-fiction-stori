import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { APICallError } from "ai";
import { z } from "zod";
import type { Db } from "@/src/db";
import { BuildBudget, BuildHalt, withBudget } from "@/src/llm/budget";
import { CATALOG, isOfferedModel, PRESETS, PROVIDER_IDS, presetModels, ROLES } from "@/src/llm/catalog";
import { callStructured, providerOptionsFor, type PromptModule } from "@/src/llm/call";
import { embeddingModel, modelsFor, roleChoice, siteProseFallback, siteProseFallbackModelFor } from "@/src/llm/providers";
import { hasPrice } from "@/src/llm/prices";
import { redactSecrets } from "@/src/llm/redact";
import { withKeyScope, type KeyScope } from "@/src/llm/scope";
import { strictSchema } from "@/src/llm/strict-schema";
import { EMBED_MAX_USD, embedTexts } from "@/src/story/memory/embed";
import { streamProse } from "@/src/story/telling/stream";
import { createTestDb } from "./test-db";

const SITE_KEY = "sk-site-0000000000000000";
const READER_KEY = "sk-reader-1111111111111111";

const prompt: PromptModule<{ n: number }, { ok: boolean }> = {
  id: "test.routing",
  version: 1,
  system: "Answer in JSON.",
  schemaName: "answer",
  schema: z.object({ ok: z.boolean() }),
  render: (i) => `n=${i.n}`,
};

interface Seen {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

const TEXT = '{"ok":true}';
const chatCompletion = { id: "c1", object: "chat.completion", created: 1, model: "m", choices: [{ index: 0, message: { role: "assistant", content: TEXT }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } };
const responsesApi = { id: "r1", object: "response", created_at: 1, status: "completed", model: "m", output: [{ type: "message", id: "m1", role: "assistant", status: "completed", content: [{ type: "output_text", text: TEXT, annotations: [] }] }], usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 } };
const messagesApi = { id: "a1", type: "message", role: "assistant", model: "m", content: [{ type: "text", text: TEXT }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } };

/** Stands in for the network: records each request and answers as the endpoint's API would. */
function stubNetwork(answer?: (url: string) => Response) {
  const seen: Seen[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    seen.push({ url, headers, body: JSON.parse(String(init?.body ?? "{}")) });
    if (answer) return answer(url);
    const reply = url.endsWith("/chat/completions") ? chatCompletion : url.endsWith("/responses") ? responsesApi : messagesApi;
    return new Response(JSON.stringify(reply), { status: 200, headers: { "content-type": "application/json" } });
  });
  return seen;
}

const scope = (provider: KeyScope["provider"], models: Partial<KeyScope["models"]> = {}): KeyScope => ({
  owner: "reader-1",
  provider,
  apiKey: READER_KEY,
  models: { ...presetModels(provider, "balanced"), ...models },
});

let db: Db;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});
afterAll(async () => {
  await drop();
});
beforeEach(() => {
  vi.stubEnv("OPENAI_API_KEY", SITE_KEY);
  vi.stubEnv("ANTHROPIC_API_KEY", undefined);
  vi.stubEnv("LLM_PRIMARY_API_KEY", undefined);
  vi.stubEnv("LLM_FALLBACK_API_KEY", undefined);
  vi.stubEnv("SPEND_SITE", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lastRow = () => db.selectFrom("model_call").selectAll().orderBy("created_at", "desc").limit(1).executeTakeFirstOrThrow();

describe("with no reader key in scope", () => {
  it("routes the site's roles to their configured provider, transport, model and effort regardless of a call site's request", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", SITE_KEY);
    for (const [role, provider, model, effort, transport] of [
      ["strong", "openai", "gpt-6.1-terra", "high", "openai-compatible"],
      ["prose", "openai", "gpt-6.1-terra", "high", "openai-compatible"],
      ["small", "openai", "gpt-6-luna", "xhigh", "openai-compatible"],
    ] as const) {
      for (const asked of ["low", "high", null]) {
        expect(roleChoice(role, asked)).toMatchObject({ provider, model, reasoningEffort: effort, transport, keyOwner: null });
      }
    }
    const seen = stubNetwork();
    const result = await callStructured({ db, stage: "t", tier: "strong", choice: roleChoice("strong", "high"), noRetry: true, maxOutputTokens: 500 }, prompt, { n: 1 });
    expect(result.ok).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(seen[0].headers.authorization).toBe(`Bearer ${SITE_KEY}`);
    expect(seen[0].body).toMatchObject({ model: "gpt-6.1-terra", reasoning_effort: "high", max_completion_tokens: 500 });
    expect(seen[0].body).not.toHaveProperty("max_tokens");
    const row = await lastRow();
    expect(row).toMatchObject({ provider: "openai", model: "gpt-6.1-terra", key_owner: null, site: null });
  });

  it("sends site prose to Terra with high effort and the OpenAI output cap", async () => {
    const choice = roleChoice("prose", "high");
    expect(choice).toMatchObject({ provider: "openai", model: "gpt-6.1-terra", reasoningEffort: "high", transport: "openai-compatible", keyOwner: null });
    expect(providerOptionsFor(choice)).toEqual({ openai: { reasoningEffort: "high" } });

    const seen = stubNetwork();
    const result = await callStructured({ db, stage: "story-polish", tier: "small", choice, noRetry: true, maxOutputTokens: 700 }, prompt, { n: 1 });
    expect(result.ok).toBe(true);
    expect(seen[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(seen[0].headers.authorization).toBe(`Bearer ${SITE_KEY}`);
    expect(seen[0].body).toMatchObject({ model: "gpt-6.1-terra", max_completion_tokens: 700, reasoning_effort: "high" });
    expect(await lastRow()).toMatchObject({ provider: "openai", model: "gpt-6.1-terra", key_owner: null });
  });

  it("keeps an Anthropic-only reader key working for prose", async () => {
    vi.stubEnv("OPENAI_API_KEY", undefined);
    vi.stubEnv("ANTHROPIC_API_KEY", SITE_KEY);
    const seen = stubNetwork();
    const result = await withKeyScope(scope("anthropic", { prose: "claude-haiku-5-5" }), () =>
      callStructured({ db, stage: "story-chapter", tier: "strong", choice: roleChoice("prose", "high"), noRetry: true, maxOutputTokens: 700 }, prompt, { n: 1 }),
    );
    expect(result.ok).toBe(true);
    expect(seen[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(seen[0].headers["x-api-key"]).toBe(READER_KEY);
    expect(seen[0].body).toMatchObject({ model: "claude-haiku-5-5", max_tokens: 700 });
    expect(await lastRow()).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", key_owner: "reader-1" });
  });

  it("uses the configured Haiku fallback because it is distinct from Terra prose", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", SITE_KEY);
    expect(siteProseFallbackModelFor()).toBe("claude-haiku-5-5");
    expect(siteProseFallback()).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", transport: "openai-compatible" });
  });

  it("modelsFor is the configured provider, effort per tier, and the fallback when one is set", async () => {
    const { primary, fallback } = modelsFor("small");
    expect(primary).toMatchObject({ provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null });
    expect(fallback).toBeNull();
    expect(modelsFor("strong").primary.reasoningEffort).toBe("high");
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-site-000000000");
    expect(modelsFor("strong").fallback).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", transport: "openai-compatible" });
  });

  it("embeds on the site key", () => {
    expect(embeddingModel()).toMatchObject({ provider: "openai", keyOwner: null });
  });

  it("records the site that made the call, read at call time", async () => {
    stubNetwork();
    vi.stubEnv("SPEND_SITE", "cloudflare");
    await callStructured({ db, stage: "t", tier: "small", noRetry: true }, prompt, { n: 2 });
    expect(await lastRow()).toMatchObject({ key_owner: null, site: "cloudflare" });
  });
});

describe("the fallback provider", () => {
  const down = (url: string) =>
    url.startsWith("https://api.openai.com")
      ? new Response(JSON.stringify({ error: { message: "overloaded" } }), { status: 503, headers: { "content-type": "application/json" } })
      : new Response(JSON.stringify(chatCompletion), { status: 200, headers: { "content-type": "application/json" } });

  it("a story call on the site's key that names its model falls back after two failed attempts, other stages do not", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-site-000000000");
    const seen = stubNetwork(down);
    const story = await callStructured({ db, stage: "story-choices", tier: "small", choice: roleChoice("small", "low"), maxOutputTokens: 300 }, prompt, { n: 8 });
    expect(story.ok).toBe(true);
    expect(seen.map((r) => new URL(r.url).host)).toEqual(["api.openai.com", "api.openai.com", "api.anthropic.com"]);
    expect(await lastRow()).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", fallback_used: true, attempt: 3, key_owner: null });
    // The fallback is sent the same strict schema as OpenAI: the wire that src/llm/strict-schema.ts makes for the prompt.
    const sent = { type: "json_schema", json_schema: expect.objectContaining({ strict: true, schema: strictSchema(prompt.schema).wire }) };
    expect(seen.map((r) => r.body.response_format)).toEqual([sent, sent, sent]);

    seen.length = 0;
    const other = await callStructured({ db, stage: "t", tier: "small", choice: roleChoice("small", "low"), maxOutputTokens: 300 }, prompt, { n: 9 });
    expect(other.ok).toBe(false);
    expect(seen.map((r) => new URL(r.url).host)).toEqual(["api.openai.com", "api.openai.com"]);
  });

  it("streamed site prose falls back to Haiku after two failed Terra attempts, while a reader's key has no fallback", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-site-000000000");
    const chunk = (delta: object, finish: string | null, extra: object = {}) =>
      `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }], ...extra })}\n\n`;
    const stream = [chunk({ role: "assistant", content: "Once." }, null), chunk({}, "stop", { usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 } }), "data: [DONE]\n\n"].join("");
    const terraDown = (url: string) =>
      url.startsWith("https://api.openai.com")
        ? new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "overloaded" } }), { status: 503, headers: { "content-type": "application/json" } })
        : new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
    const promptText = { id: "test.prose", version: 1, system: "Write.", prompt: "A page." };
    const seen = stubNetwork(terraDown);
    const done = await streamProse(db, roleChoice("prose", "high"), promptText, { stage: "story-chapter", unit: "u", maxOutputTokens: 1_000 });
    expect(done).toMatchObject({ error: null, text: "Once.", attempts: 3 });
    expect(seen.map((r) => r.url)).toEqual([
      "https://api.openai.com/v1/chat/completions",
      "https://api.openai.com/v1/chat/completions",
      "https://api.anthropic.com/v1/chat/completions",
    ]);
    expect(seen[2].body).toMatchObject({ model: "claude-haiku-5-5", max_tokens: 1_000 });
    expect(await lastRow()).toMatchObject({ provider: "anthropic", model: "claude-haiku-5-5", fallback_used: true, attempt: 3 });

    const readerSeen = stubNetwork(down);
    const reader = await withKeyScope(scope("openai"), () => streamProse(db, roleChoice("prose", "high"), promptText, { stage: "story-chapter", unit: "u", maxOutputTokens: 1_000 }));
    expect(reader.error).not.toBeNull();
    expect(readerSeen.map((r) => new URL(r.url).host)).toEqual(["api.openai.com", "api.openai.com"]);
  });

  it("a story call on a reader's key has none, and a plan call that makes one attempt still makes one", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-site-000000000");
    const seen = stubNetwork(down);
    const reader = await withKeyScope(scope("openai"), () =>
      callStructured({ db, stage: "story-choices", tier: "small", choice: roleChoice("small", "low"), maxOutputTokens: 300 }, prompt, { n: 10 }),
    );
    expect(reader.ok).toBe(false);
    expect(seen.map((r) => new URL(r.url).host)).toEqual(["api.openai.com", "api.openai.com"]);

    seen.length = 0;
    const once = await callStructured({ db, stage: "story-plan", tier: "strong", choice: roleChoice("strong", "high"), noRetry: true, maxOutputTokens: 300 }, prompt, { n: 11 });
    expect(once.ok).toBe(false);
    expect(seen).toHaveLength(1);
  });
});

describe("with a reader key in scope", () => {
  it("OpenAI: the site's transport and URL on the reader's key, recorded against the reader", async () => {
    const seen = stubNetwork();
    const result = await withKeyScope(scope("openai", { small: "gpt-6.2-sol" }), () =>
      callStructured({ db, stage: "t", tier: "small", noRetry: true, maxOutputTokens: 300, choice: roleChoice("small", "low") }, prompt, { n: 3 }),
    );
    expect(result.ok).toBe(true);
    expect(seen[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(seen[0].headers.authorization).toBe(`Bearer ${READER_KEY}`);
    expect(seen[0].body).toMatchObject({ model: "gpt-6.2-sol", reasoning_effort: "low", max_completion_tokens: 300 });
    expect(seen[0].body).not.toHaveProperty("max_tokens");
    expect(await lastRow()).toMatchObject({ provider: "openai", model: "gpt-6.2-sol", key_owner: "reader-1" });
  });

  it("Anthropic: the native API with effort and adaptive thinking, and the native output cap", async () => {
    const seen = stubNetwork();
    const choice = withKeyScope(scope("anthropic"), async () => roleChoice("strong", "high"));
    expect(await choice).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5", transport: "anthropic", keyOwner: "reader-1" });
    expect(providerOptionsFor(await choice)).toEqual({ anthropic: { effort: "high", thinking: { type: "adaptive" } } });
    const result = await withKeyScope(scope("anthropic"), () =>
      callStructured({ db, stage: "t", tier: "strong", noRetry: true, maxOutputTokens: 700 }, prompt, { n: 4 }),
    );
    expect(result.ok).toBe(true);
    expect(seen[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(seen[0].headers["x-api-key"]).toBe(READER_KEY);
    expect(seen[0].body).toMatchObject({ model: "claude-sonnet-5-5", max_tokens: 700, thinking: { type: "adaptive" } });
    expect(JSON.stringify(seen[0].body)).toContain('"effort":"high"');
    expect(await lastRow()).toMatchObject({ provider: "anthropic", model: "claude-sonnet-5-5", key_owner: "reader-1" });
  });

  it("OpenCode GPT models: Responses at the OpenCode URL, recorded as opencode", async () => {
    const seen = stubNetwork();
    const result = await withKeyScope(scope("opencode"), () =>
      callStructured({ db, stage: "t", tier: "small", noRetry: true, maxOutputTokens: 400 }, prompt, { n: 5 }),
    );
    expect(result.ok).toBe(true);
    expect(seen[0].url).toBe("https://opencode.ai/inference/openai/v1/responses");
    expect(seen[0].headers.authorization).toBe(`Bearer ${READER_KEY}`);
    expect(seen[0].body).toMatchObject({ model: "gpt-6-luna", max_output_tokens: 400, reasoning: { effort: "low" } });
    expect(await lastRow()).toMatchObject({ provider: "opencode", model: "gpt-6-luna", key_owner: "reader-1" });
  });

  it("OpenCode Claude models: Messages at the OpenCode URL with a bearer token, recorded as opencode", async () => {
    const seen = stubNetwork();
    const result = await withKeyScope(scope("opencode", { prose: "claude-opus-5-5" }), async () => {
      const choice = roleChoice("prose", "high");
      expect(choice).toMatchObject({ provider: "opencode", model: "claude-opus-5-5", transport: "anthropic" });
      return callStructured({ db, stage: "t", tier: "strong", noRetry: true, choice, maxOutputTokens: 600 }, prompt, { n: 6 });
    });
    expect(result.ok).toBe(true);
    expect(seen[0].url).toBe("https://opencode.ai/inference/anthropic/v1/messages");
    expect(seen[0].headers.authorization).toBe(`Bearer ${READER_KEY}`);
    expect(seen[0].headers).not.toHaveProperty("x-api-key");
    expect(seen[0].body).toMatchObject({ model: "claude-opus-5-5", max_tokens: 600 });
    expect(await lastRow()).toMatchObject({ provider: "opencode", model: "claude-opus-5-5", key_owner: "reader-1" });
  });

  it("never sends a reader's key anywhere but the catalog's URL, whatever base URLs the environment sets", async () => {
    vi.stubEnv("ANTHROPIC_BASE_URL", "https://evil.example/anthropic");
    vi.stubEnv("OPENAI_BASE_URL", "https://evil.example/openai");
    const seen = stubNetwork();
    const run = (provider: KeyScope["provider"], role: "small" | "prose", models: Partial<KeyScope["models"]> = {}) =>
      withKeyScope(scope(provider, models), () => callStructured({ db, stage: "t", tier: "small", noRetry: true, choice: roleChoice(role, "low"), maxOutputTokens: 300 }, prompt, { n: 7 }));
    for (const [provider, role, models] of [["openai", "small", {}], ["anthropic", "small", {}], ["opencode", "small", {}], ["opencode", "prose", { prose: "claude-opus-5-5" }]] as const) {
      expect((await run(provider, role, models)).ok).toBe(true);
    }
    expect(seen.map((r) => r.url)).toEqual([
      "https://api.openai.com/v1/chat/completions",
      "https://api.anthropic.com/v1/messages",
      "https://opencode.ai/inference/openai/v1/responses",
      "https://opencode.ai/inference/anthropic/v1/messages",
    ]);
  });

  it("modelsFor: strong and small tiers map to the strong and small roles, effort from the env as today", async () => {
    vi.stubEnv("LLM_PRIMARY_REASONING_SMALL", "medium");
    await withKeyScope(scope("openai", { strong: "gpt-6.2-astra" }), async () => {
      const strong = modelsFor("strong");
      expect(strong.primary).toMatchObject({ model: "gpt-6.2-astra", reasoningEffort: "high", keyOwner: "reader-1" });
      expect(strong.fallback).toBeNull();
      expect(modelsFor("small").primary).toMatchObject({ model: "gpt-6-luna", reasoningEffort: "medium" });
    });
  });

  it("embeds on the reader's key only when it is an OpenAI key", async () => {
    await withKeyScope(scope("openai"), async () => expect(embeddingModel()).toMatchObject({ provider: "openai", keyOwner: "reader-1" }));
    await withKeyScope(scope("anthropic"), async () => expect(embeddingModel()).toMatchObject({ provider: "openai", keyOwner: null }));
    await withKeyScope(scope("opencode"), async () => expect(embeddingModel()).toMatchObject({ keyOwner: null }));
  });

  it("refuses a model that is not pinned for the provider, or has no price", async () => {
    await withKeyScope(scope("openai", { small: "gpt-9" }), async () => expect(() => roleChoice("small", "low")).toThrow(/not offered/));
    // OpenCode does not serve terra; Anthropic's list has no GPT models.
    await withKeyScope(scope("opencode", { strong: "gpt-6.1-terra" }), async () => expect(() => roleChoice("strong", "high")).toThrow(/not offered/));
    await withKeyScope(scope("anthropic", { prose: "gpt-6-luna" }), async () => expect(() => roleChoice("prose", "high")).toThrow(/not offered/));

    vi.resetModules();
    vi.doMock("@/src/llm/prices", async (original) => ({ ...(await original<typeof import("@/src/llm/prices")>()), hasPrice: () => false }));
    const unpriced = await import("@/src/llm/catalog");
    expect(unpriced.isOfferedModel("openai", "gpt-6-luna")).toBe(false);
    vi.doUnmock("@/src/llm/prices");
    vi.resetModules();
  });
});

describe("the catalog", () => {
  it("offers only pinned, priced models, and every preset names one", () => {
    for (const provider of PROVIDER_IDS) {
      for (const m of CATALOG[provider].models) expect(isOfferedModel(provider, m.id), `${provider} ${m.id}`).toBe(true);
      for (const preset of PRESETS) for (const role of ROLES) expect(isOfferedModel(provider, presetModels(provider, preset)[role]), `${provider} ${preset} ${role}`).toBe(true);
    }
    expect(isOfferedModel("opencode", "gpt-6.1-terra")).toBe(false);
    expect(hasPrice("gpt-6.1-terra")).toBe(true);
  });

  it("the balanced OpenAI preset is today's site default", () => {
    expect(presetModels("openai", "balanced")).toEqual({ strong: "gpt-6.1-terra", prose: "gpt-6.1-terra", small: "gpt-6-luna" });
  });
});

describe("secrets in errors", () => {
  it("removes the exact key and anything shaped like a provider key", () => {
    expect(redactSecrets(`bad key ${READER_KEY} here`, READER_KEY)).not.toContain(READER_KEY);
    const text = "sk-proj-abcdEFGH1234, sk-ant-api03-zzzzzzzz, oc_sk_abcdef123456, Bearer abcdef.123456_xyz, sk-proj-********abcd";
    const out = redactSecrets(text);
    for (const secret of ["sk-proj-abcd", "sk-ant-api03", "oc_sk_abcdef", "abcdef.123456", "sk-proj-***"]) expect(out).not.toContain(secret);
    expect(redactSecrets("rate limited, retry in 20s")).toBe("rate limited, retry in 20s");
  });

  it("a provider error that echoes the key is stored and returned without it", async () => {
    const odd = "a-key-with-no-known-prefix-12345";
    stubNetwork(() => new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${odd}` } }), { status: 401, headers: { "content-type": "application/json" } }));
    const result = await withKeyScope({ ...scope("openai"), apiKey: odd }, () => callStructured({ db, stage: "t", tier: "small", noRetry: true }, prompt, { n: 7 }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain("Incorrect API key");
    expect(result.error).not.toContain(odd);
    const row = await db.selectFrom("model_call").select("error").where("id", "=", result.callId).executeTakeFirstOrThrow();
    expect(row.error).not.toContain(odd);
  });
});

describe("prose under a reader's cap", () => {
  const promptText = { id: "test.prose", version: 1, system: "Write.", prompt: "A page." };

  it("a stream error that carries the key reaches no log and no stored row", async () => {
    const odd = "a-key-with-no-known-prefix-12345";
    stubNetwork(() => new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${odd}` } }), { status: 401, headers: { "content-type": "application/json" } }));
    const logged = [vi.spyOn(console, "error"), vi.spyOn(console, "warn"), vi.spyOn(console, "log")];
    try {
      const done = await withKeyScope({ ...scope("openai"), apiKey: odd }, () => streamProse(db, roleChoice("prose", "high"), promptText, { stage: "t", unit: "u", maxOutputTokens: 1_000, noRetry: true }));
      expect(done.error).toContain("Incorrect API key");
      expect(done.error).not.toContain(odd);
      for (const spy of logged) expect(JSON.stringify(spy.mock.calls)).not.toContain(odd);
    } finally {
      for (const spy of logged) spy.mockRestore();
    }
  });

  it("is admitted against the budget before any request, and refused over the cap", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", SITE_KEY);
    const seen = stubNetwork();
    const budget = new BuildBudget({ check: async () => ({ spentUsd: 0, capUsd: 0, stopped: false }) });
    await expect(
      withBudget(budget, () => streamProse(db, roleChoice("prose", "high"), promptText, { stage: "t", unit: "u", maxOutputTokens: 1_000, noRetry: true })),
    ).rejects.toBeInstanceOf(BuildHalt);
    expect(seen).toHaveLength(0);
  });
});

describe("embeddings under a reader's scope", () => {
  const embedding = { object: "list", data: [{ object: "embedding", index: 0, embedding: [0.1, 0.2] }], model: "text-embedding-3-small", usage: { prompt_tokens: 3, total_tokens: 3 } };
  const answerEmbedding = () => new Response(JSON.stringify(embedding), { status: 200, headers: { "content-type": "application/json" } });

  it("is not made on the site's key for an Anthropic reader once the site's month has too little room, and is when it has room", async () => {
    const seen = stubNetwork(answerEmbedding);
    vi.stubEnv("STORY_MONTHLY_USD", String(EMBED_MAX_USD / 2));
    expect(await withKeyScope(scope("anthropic"), () => embedTexts(db, ["a line"], "u"))).toBeNull();
    expect(seen).toHaveLength(0);

    vi.stubEnv("STORY_MONTHLY_USD", "10");
    expect(await withKeyScope(scope("anthropic"), () => embedTexts(db, ["a line"], "u"))).toEqual([[0.1, 0.2]]);
    expect(seen.map((r) => r.headers.authorization)).toEqual([`Bearer ${SITE_KEY}`]);

    // No monthly limit set, and no key scope at all (the site's own work, reserved by the service): unchanged.
    vi.stubEnv("STORY_MONTHLY_USD", "");
    expect(await withKeyScope(scope("opencode"), () => embedTexts(db, ["a line"], "u"))).toEqual([[0.1, 0.2]]);
    vi.stubEnv("STORY_MONTHLY_USD", "0");
    expect(await embedTexts(db, ["a line"], "u")).toEqual([[0.1, 0.2]]);
  });

  it("is admitted attempt by attempt against the reader's budget on their own OpenAI key, and not sent past the cap", async () => {
    const seen = stubNetwork(answerEmbedding);
    const roomFor = (usd: number) => new BuildBudget({ check: async () => ({ spentUsd: 0, capUsd: usd, stopped: false }) });
    await expect(withKeyScope(scope("openai"), () => withBudget(roomFor(EMBED_MAX_USD / 2 - 0.0001), () => embedTexts(db, ["a line"], "u")))).rejects.toBeInstanceOf(BuildHalt);
    expect(seen).toHaveLength(0);
    expect(await withKeyScope(scope("openai"), () => withBudget(roomFor(EMBED_MAX_USD / 2), () => embedTexts(db, ["a line"], "u")))).toEqual([[0.1, 0.2]]);
    expect(seen.map((r) => r.headers.authorization)).toEqual([`Bearer ${READER_KEY}`]);
  });
});

describe("what a call records as its cost", () => {
  const answer = (body: object, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const unreachable = Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }) });
  const cut = { ...chatCompletion, choices: [{ index: 0, message: { role: "assistant", content: '{"ok":' }, finish_reason: "length" }], usage: undefined };

  it("is the provider's usage at the price table when the provider reports it", async () => {
    stubNetwork(answer({ ...chatCompletion, usage: { prompt_tokens: 100_000, completion_tokens: 50_000, total_tokens: 150_000 } }));
    expect(await callStructured({ db, stage: "t", tier: "small", noRetry: true }, prompt, { n: 12 })).toMatchObject({ ok: true });
    expect(await lastRow()).toMatchObject({ model: "gpt-6-luna", input_tokens: 100_000, cost_usd: "0.035000" });
  });

  it("is zero when the provider turned the request away or it never connected, with or without a budget", async () => {
    stubNetwork(answer({ error: { message: "Unsupported parameter: 'max_tokens'" } }, 400));
    await callStructured({ db, stage: "t", tier: "small", noRetry: true }, prompt, { n: 13 });
    expect(await lastRow()).toMatchObject({ input_tokens: null, cost_usd: "0.000000" });

    stubNetwork(() => {
      throw unreachable;
    });
    const budget = new BuildBudget({ check: async () => ({ spentUsd: 0, capUsd: 10, stopped: false }) });
    await withBudget(budget, () => callStructured({ db, stage: "t", tier: "small", noRetry: true }, prompt, { n: 14 }));
    expect(await lastRow()).toMatchObject({ error: expect.stringContaining("Connect Timeout"), cost_usd: "0.000000" });
  });

  it("is the request's ceiling, to the cent, when output came back without usage", async () => {
    stubNetwork(answer(cut));
    const result = await callStructured({ db, stage: "t", tier: "small", noRetry: true, maxOutputTokens: 300 }, prompt, { n: 15 });
    expect(result.ok).toBe(false);
    expect(await lastRow()).toMatchObject({ finish_reason: "length", input_tokens: null, cost_usd: "0.010000" });
  });

  it("is the ceiling, not zero, when text came back before the stream failed", async () => {
    const url = "https://api.openai.com/v1/chat/completions";
    const piece = `data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta: { role: "assistant", content: "Once" }, finish_reason: null }] })}\n\n`;
    const failures = [
      new APICallError({ message: "HTTP 500: the stream failed", url, requestBodyValues: {}, statusCode: 500 }),
      new APICallError({ message: "Cannot connect to API: Connect Timeout Error", url, requestBodyValues: {}, cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }), isRetryable: true }),
    ];
    for (const failure of failures) {
      let pulls = 0;
      const body = new ReadableStream({
        pull(controller) {
          pulls += 1;
          if (pulls === 1) controller.enqueue(new TextEncoder().encode(piece));
          else setTimeout(() => controller.error(failure), 0);
        },
      });
      stubNetwork(() => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } }));
      const done = await withKeyScope(scope("openai"), () =>
        streamProse(db, roleChoice("prose", "high"), { id: "test.prose", version: 1, system: "Write.", prompt: "A page." }, { stage: "t", unit: "u", maxOutputTokens: 1_000, noRetry: true }),
      );
      expect(done.error).not.toBeNull();
      expect(await lastRow()).toMatchObject({ raw_output: "Once", input_tokens: null, cost_usd: "0.010000" });
    }
  });

  it("refuses a model with no price before anything is sent", async () => {
    const seen = stubNetwork();
    const unpriced = { ...roleChoice("small", "low"), model: "a-model-with-no-price" };
    await expect(callStructured({ db, stage: "t", tier: "small", choice: unpriced, noRetry: true }, prompt, { n: 16 })).rejects.toThrow(/no price is known for a-model-with-no-price/i);
    expect(seen).toHaveLength(0);
  });
});
