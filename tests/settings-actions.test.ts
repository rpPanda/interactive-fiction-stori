import { randomBytes } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/src/db";
import type { Reader } from "@/src/identity/reader";
import { openReaderKey, readerKeySettings } from "@/src/keys/store";
import { createTestDb } from "./test-db";

const held = vi.hoisted(() => ({ db: null as unknown as Db }));
const currentReader = vi.hoisted(() => vi.fn());

vi.mock("@/src/identity/reader", () => ({ currentReader }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/src/story/service", () => ({ storyDb: () => held.db }));

const { deleteKey, saveCap, saveKey, saveModels, testKey } = await import("@/app/settings/actions");

const KEY = "sk-proj-READERKEY0123456789abcdef";
const reader: Reader = { id: "anon_settingsTestReader0000000001", kind: "anonymous", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false };

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
};

const TEXT = '{"ok":true}';
const chatCompletion = {
  id: "c1",
  object: "chat.completion",
  created: 1,
  model: "gpt-6-luna",
  choices: [{ index: 0, message: { role: "assistant", content: TEXT }, finish_reason: "stop" }],
  usage: { prompt_tokens: 100, completion_tokens: 5, total_tokens: 105 },
};

/** The network: the chat endpoint answers as given; the model list names the models the account has. */
function stubProvider(chat: () => Response) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    urls.push(url);
    if (url.endsWith("/chat/completions")) return chat();
    return new Response(JSON.stringify({ data: [{ id: "gpt-6-luna" }, { id: "gpt-6.1-terra" }] }), { status: 200 });
  });
  return urls;
}

const ok = () => new Response(JSON.stringify(chatCompletion), { status: 200, headers: { "content-type": "application/json" } });

let db: Db;
let drop: () => Promise<void>;
const originalMaster = process.env.KEY_ENCRYPTION_KEY;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  held.db = db;
});

afterAll(async () => {
  await drop();
  if (originalMaster === undefined) delete process.env.KEY_ENCRYPTION_KEY;
  else process.env.KEY_ENCRYPTION_KEY = originalMaster;
});

beforeEach(async () => {
  process.env.KEY_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  currentReader.mockReset();
  currentReader.mockResolvedValue(reader);
  await db.deleteFrom("reader_key").execute();
  await db.deleteFrom("model_call").execute();
});

afterEach(() => vi.unstubAllGlobals());

const save = (fields: Record<string, string> = {}) => saveKey(null, form({ provider: "openai", apiKey: KEY, ...fields }));

describe("saveKey", () => {
  it("refuses a provider that is not in the catalog, and a string that cannot be a key", async () => {
    for (const provider of ["openai ", "OpenAI", "https://evil.example", "", "__proto__"]) {
      expect(await save({ provider })).toMatchObject({ ok: false });
    }
    for (const apiKey of ["short", "has a space in it 1234567", "", "k".repeat(300)]) {
      expect(await save({ apiKey })).toMatchObject({ ok: false });
    }
    expect(await db.selectFrom("reader_key").selectAll().execute()).toHaveLength(0);
  });

  it("refuses on a server with no master key", async () => {
    delete process.env.KEY_ENCRYPTION_KEY;
    expect(await save()).toMatchObject({ ok: false, message: "Keys cannot be saved on this server." });
  });

  it("saves it encrypted, with the balanced preset, and never returns the key", async () => {
    const result = await save();
    expect(result).toMatchObject({ ok: true });
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(currentReader).toHaveBeenCalledWith({ create: true });

    const row = await db.selectFrom("reader_key").selectAll().executeTakeFirstOrThrow();
    expect(JSON.stringify(row)).not.toContain(KEY);
    expect(Buffer.from(row.key_ciphertext).includes(Buffer.from(KEY))).toBe(false);
    expect(row.key_hint).toBe("sk-proj-…cdef");
    expect(await readerKeySettings(db, reader.id)).toMatchObject({
      provider: "openai",
      preset: "balanced",
      models: { strong: "gpt-6.1-terra", prose: "gpt-6.1-terra", small: "gpt-6-luna" },
    });
    expect((await openReaderKey(db, reader.id))?.apiKey).toBe(KEY);
  });

  it("keeps the limit when a key is replaced", async () => {
    await save();
    await saveCap(null, form({ cap: "7.5" }));
    await save({ apiKey: "sk-proj-ANOTHERKEY9876543210zzzz" });
    expect(await readerKeySettings(db, reader.id)).toMatchObject({ capUsd: 7.5, hint: "sk-proj-…zzzz" });
  });
});

describe("saveModels", () => {
  beforeEach(async () => {
    await save({ provider: "opencode", apiKey: "oc_sk_READERKEY0123456789abcdef" });
  });

  it("takes a preset", async () => {
    expect(await saveModels(null, form({ preset: "thrifty" }))).toMatchObject({ ok: true });
    expect(await readerKeySettings(db, reader.id)).toMatchObject({ preset: "thrifty", models: { strong: "gpt-6-luna", prose: "gpt-6-luna", small: "gpt-6-luna" } });
  });

  it("refuses a model that is not pinned for the provider, or has no price, or is missing", async () => {
    const custom = { preset: "custom", strong: "gpt-6.2-sol", prose: "gpt-6.2-sol", small: "gpt-6-luna" };
    // terra is priced but OpenCode does not serve it; the embedding model is priced but not a chat model; the last is made up.
    for (const bad of ["gpt-6.1-terra", "text-embedding-3-small", "gpt-9-imaginary", "../../etc", ""]) {
      expect(await saveModels(null, form({ ...custom, prose: bad }))).toMatchObject({ ok: false });
    }
    expect(await saveModels(null, form({ preset: "custom", strong: "gpt-6.2-sol", prose: "gpt-6.2-sol" }))).toMatchObject({ ok: false });
    expect(await saveModels(null, form({ preset: "luxury" }))).toMatchObject({ ok: false });
    expect(await readerKeySettings(db, reader.id)).toMatchObject({ preset: "balanced" });

    expect(await saveModels(null, form({ ...custom, prose: "claude-opus-5-5" }))).toMatchObject({ ok: true });
    expect(await readerKeySettings(db, reader.id)).toMatchObject({ preset: "custom", models: { prose: "claude-opus-5-5" } });
  });

  it("is not undone by a limit saved after it, and the limit is not undone by it", async () => {
    await saveModels(null, form({ preset: "thrifty" }));
    await saveCap(null, form({ cap: "4" }));
    expect(await readerKeySettings(db, reader.id)).toMatchObject({ preset: "thrifty", capUsd: 4, models: { strong: "gpt-6-luna" } });
    await saveModels(null, form({ preset: "best" }));
    expect(await readerKeySettings(db, reader.id)).toMatchObject({ preset: "best", capUsd: 4 });
  });

  it("refuses when the reader has no key", async () => {
    await deleteKey();
    expect(await saveModels(null, form({ preset: "best" }))).toMatchObject({ ok: false });
  });
});

describe("saveCap", () => {
  it("sets, clears and bounds the limit", async () => {
    await save();
    expect(await saveCap(null, form({ cap: "$12.345" }))).toMatchObject({ ok: false });
    expect(await saveCap(null, form({ cap: "0.25" }))).toMatchObject({ ok: false });
    expect(await saveCap(null, form({ cap: "1000.01" }))).toMatchObject({ ok: false });
    expect(await saveCap(null, form({ cap: "ten" }))).toMatchObject({ ok: false });
    expect(await saveCap(null, form({ cap: "$12.50" }))).toMatchObject({ ok: true });
    expect((await readerKeySettings(db, reader.id))?.capUsd).toBe(12.5);
    expect(await saveCap(null, form({ cap: "" }))).toMatchObject({ ok: true });
    expect((await readerKeySettings(db, reader.id))?.capUsd).toBeNull();
  });
});

describe("testKey", () => {
  it("makes one call on the reader's key, recorded as theirs, and says it works", async () => {
    await save();
    const urls = stubProvider(ok);
    currentReader.mockClear();
    const result = await testKey();
    expect(result).toMatchObject({ ok: true });
    expect(result?.message).toContain("This key works.");
    expect(JSON.stringify(result)).not.toContain(KEY);
    expect(urls).toContain("https://api.openai.com/v1/chat/completions");
    expect(currentReader).not.toHaveBeenCalledWith({ create: true });

    const rows = await db.selectFrom("model_call").selectAll().execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stage: "key-test", prompt_id: "settings.key-test", model: "gpt-6-luna", provider: "openai", key_owner: reader.id });
    expect(Number(rows[0].cost_usd)).toBeGreaterThan(0);
  });

  it("says a 401 in plain words, with the code and nothing the provider wrote", async () => {
    await save();
    stubProvider(
      () => new Response(JSON.stringify({ error: { message: `Incorrect API key provided: ${KEY}. Find yours at platform.example.` } }), { status: 401 }),
    );
    const result = await testKey();
    expect(result).toEqual({ ok: false, message: "The provider refused this key (401)." });

    const row = await db.selectFrom("model_call").selectAll().executeTakeFirstOrThrow();
    expect(row).toMatchObject({ stage: "key-test", key_owner: reader.id });
    expect(JSON.stringify(row)).not.toContain(KEY);
  });

  it("refuses with no reader or no key, without calling anyone", async () => {
    const urls = stubProvider(ok);
    expect(await testKey()).toMatchObject({ ok: false });
    currentReader.mockResolvedValue(null);
    expect(await testKey()).toMatchObject({ ok: false });
    expect(urls).toHaveLength(0);
  });
});

describe("deleteKey", () => {
  it("removes the row, and refuses when there is no reader", async () => {
    await save();
    expect(await deleteKey()).toMatchObject({ ok: true });
    expect(await db.selectFrom("reader_key").selectAll().execute()).toHaveLength(0);
    currentReader.mockResolvedValue(null);
    expect(await deleteKey()).toMatchObject({ ok: false });
  });
});
