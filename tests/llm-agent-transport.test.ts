import { tool } from "ai";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runAgent } from "@/src/agents";
import type { Db } from "@/src/db";
import { callStructured, type PromptModule } from "@/src/llm/call";
import { withKeyScope } from "@/src/llm/scope";
import { createTestDb } from "./test-db";

// OpenAI's newer models refuse function tools with a reasoning effort on chat completions ("Function tools with
// reasoning_effort are not supported for gpt-6-luna in /v1/chat/completions"), found by a paid run of the casting agent.
// So an agent's tool loop on OpenAI goes to the Responses API, and a call with no tools stays on chat completions. The
// fetch the providers use is the boundary mocked here: what is checked is the request the provider would send.

let db: Db;
let drop: () => Promise<void>;
const keys = { openai: process.env.OPENAI_API_KEY };
beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  process.env.OPENAI_API_KEY = "sk-test-site";
});
afterAll(async () => {
  if (keys.openai === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = keys.openai;
  await drop();
});
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const answer = JSON.stringify({ verdict: "guilty" });
const responsesReply = { id: "resp_1", object: "response", created_at: 1, status: "completed", model: "gpt-6-luna", output: [{ type: "message", id: "msg_1", role: "assistant", status: "completed", content: [{ type: "output_text", text: answer, annotations: [] }] }], usage: { input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } };
const chatReply = { id: "chat_1", object: "chat.completion", created: 1, model: "gpt-6-luna", choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 } };

/** A fetch that answers whichever OpenAI endpoint it is sent to, and keeps what it was sent. */
function mockOpenAI() {
  const sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    sent.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify(url.endsWith("/responses") ? responsesReply : chatReply), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return sent;
}

const Verdict = z.object({ verdict: z.string(), note: z.string().optional() });
const lookup = tool({ description: "Look a thing up.", inputSchema: z.object({ q: z.string() }), execute: async ({ q }) => `found ${q}` });
const run = (extra: object = {}) => runAgent({ db, role: "small", effort: "low", prompt: "Decide.", instructions: "You decide.", tools: { lookup }, output: Verdict, maxSteps: 3, stage: "agent-transport", unit: "u", ...extra });

describe("an OpenAI agent's tool loop", () => {
  it("goes to the Responses API with the reasoning effort the site sends for its role", async () => {
    const sent = mockOpenAI();
    const result = await run();
    expect(result).toMatchObject({ ok: true, output: { verdict: "guilty" } });
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("https://api.openai.com/v1/responses");
    expect(sent[0].headers.authorization).toBe("Bearer sk-test-site");
    expect(sent[0].body).toMatchObject({ model: "gpt-6-luna", reasoning: { effort: "xhigh" } });
    expect(sent[0].body.tools).toEqual([expect.objectContaining({ type: "function", name: "lookup" })]);
    // The answer's own schema is the strict one: every property required, the optional one nullable.
    const format = (sent[0].body.text as { format: { strict: boolean; schema: { required: string[] } } }).format;
    expect(format).toMatchObject({ strict: true, schema: { required: ["verdict", "note"] } });
    const [row] = await db.selectFrom("model_call").selectAll().where("stage", "=", "agent-transport").execute();
    expect(row).toMatchObject({ model: "gpt-6-luna", provider: "openai", settings: { transport: "openai-responses", reasoningEffort: "xhigh" } });
  });

  it("goes there on a reader's OpenAI key too, with the effort the call asked for", async () => {
    const sent = mockOpenAI();
    const scope = { owner: "reader-1", provider: "openai" as const, apiKey: "sk-test-reader", models: { strong: "gpt-6-luna", prose: "gpt-6-luna", small: "gpt-6-luna" } };
    await withKeyScope(scope, () => run({ unit: "u2" }));
    expect(sent[0].url).toBe("https://api.openai.com/v1/responses");
    expect(sent[0].headers.authorization).toBe("Bearer sk-test-reader");
    expect(sent[0].body).toMatchObject({ reasoning: { effort: "low" } });
  });

  it("is chat completions where no tool is used, with the strict schema as its response format", async () => {
    const sent = mockOpenAI();
    const prompt: PromptModule<null, { verdict: string; note?: string }> = { id: "test.verdict", version: 1, system: "Decide.", schemaName: "verdict", schema: Verdict, render: () => "Decide." };
    const result = await callStructured({ db, stage: "story-plan", tier: "small", choice: (await import("@/src/llm/providers")).roleChoice("small", "low"), noRetry: true }, prompt, null);
    expect(result).toMatchObject({ ok: true, output: { verdict: "guilty" } });
    expect(sent[0].url).toBe("https://api.openai.com/v1/chat/completions");
    expect(sent[0].body).toMatchObject({ reasoning_effort: "xhigh", response_format: { type: "json_schema", json_schema: { strict: true, schema: { required: ["verdict", "note"], additionalProperties: false } } } });
  });
});
