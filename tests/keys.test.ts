import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/src/db";
import { decryptKey, encryptKey, keyAad, KeyUnreadable, keysEnabled, maskKey, validKeyShape } from "@/src/keys/crypto";
import {
  deleteReaderKey,
  hasReaderKey,
  moveReaderKeys,
  openReaderKey,
  readerKeySettings,
  saveReaderKey,
  updateReaderKeySettings,
} from "@/src/keys/store";
import { createTestDb } from "./test-db";

const newMasterKey = () => randomBytes(32).toString("base64");
const models = { strong: "model-strong", prose: "model-prose", small: "model-small" };
const settings = { preset: "balanced" as const, models, capUsd: 5 };
const PLAIN = "sk-ant-api03-ABCDEFGHIJKLMNOP-WXYZ";

let db: Db;
let drop: () => Promise<void>;
const originalMaster = process.env.KEY_ENCRYPTION_KEY;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});

afterAll(async () => {
  await drop();
  if (originalMaster === undefined) delete process.env.KEY_ENCRYPTION_KEY;
  else process.env.KEY_ENCRYPTION_KEY = originalMaster;
});

beforeEach(async () => {
  process.env.KEY_ENCRYPTION_KEY = newMasterKey();
  await db.deleteFrom("reader_key").execute();
});

afterEach(() => vi.restoreAllMocks());

describe("sealing", () => {
  it("round-trips a key", async () => {
    const sealed = await encryptKey(PLAIN, keyAad("r1", "anthropic"));
    expect(sealed.iv).toHaveLength(12);
    expect(sealed.kid).toMatch(/^[0-9a-f]{16}$/);
    expect(await decryptKey(sealed, keyAad("r1", "anthropic"))).toBe(PLAIN);
  });

  it("seals the same key differently each time", async () => {
    const aad = keyAad("r1", "anthropic");
    const a = await encryptKey(PLAIN, aad);
    const b = await encryptKey(PLAIN, aad);
    expect(Buffer.from(a.iv).equals(Buffer.from(b.iv))).toBe(false);
    expect(Buffer.from(a.ciphertext).equals(Buffer.from(b.ciphertext))).toBe(false);
  });

  it("does not open for another reader, another provider, or after tampering", async () => {
    const sealed = await encryptKey(PLAIN, keyAad("r1", "anthropic"));
    await expect(decryptKey(sealed, keyAad("r2", "anthropic"))).rejects.toBeInstanceOf(KeyUnreadable);
    await expect(decryptKey(sealed, keyAad("r1", "openai"))).rejects.toBeInstanceOf(KeyUnreadable);
    const tampered = new Uint8Array(sealed.ciphertext);
    tampered[0] ^= 1;
    const failure = await decryptKey({ ...sealed, ciphertext: tampered }, keyAad("r1", "anthropic")).catch((error: Error) => error);
    expect(failure).toBeInstanceOf(KeyUnreadable);
    expect((failure as Error).message).not.toContain(PLAIN);
  });

  it("is off without a usable master key", async () => {
    expect(keysEnabled()).toBe(true);
    for (const value of [undefined, "", "not base64!", randomBytes(16).toString("base64")]) {
      if (value === undefined) delete process.env.KEY_ENCRYPTION_KEY;
      else process.env.KEY_ENCRYPTION_KEY = value;
      expect(keysEnabled()).toBe(false);
    }
    await expect(encryptKey(PLAIN, "a\nb")).rejects.toThrow("keys cannot be saved on this server");
  });
});

describe("masking and shape", () => {
  it("shows the known prefix and four trailing characters, nothing more", () => {
    expect(maskKey("sk-ant-api03-ABCDEFGHIJKLMNOP-WXYZ")).toBe("sk-ant-…WXYZ");
    expect(maskKey("sk-proj-abcdefghijklmnopqrstuv1234")).toBe("sk-proj-…1234");
    expect(maskKey("oc_sk_abcdefghijklmnopqrstuvw9876")).toBe("oc_sk_…9876");
    expect(maskKey("sk-abcdefghijklmnopqrstuvwxyz5555")).toBe("sk-…5555");
    expect(maskKey("abcdefghijklmnopqrstuvwxyz0000")).toBe("…0000");
    for (const key of ["sk-ant-api03-ABCDEFGHIJKLMNOP-WXYZ", "sk-abcdefghijklmnopqrstuvwxyz5555", "abcdefghijklmnopqrstuvwxyz0000"]) {
      const hint = maskKey(key);
      expect(hint.length).toBeLessThanOrEqual(8 + 1 + 4);
      expect(key.includes(hint.replace(/^.*…/, "") + "x")).toBe(false);
    }
  });

  it("refuses short keys and keys with whitespace or control characters", () => {
    expect(() => maskKey("sk-short")).toThrow();
    expect(() => maskKey("sk-abcdefgh ijklmnop")).toThrow();
    expect(() => maskKey("sk-abcdefghijk\nlmnop")).toThrow();
    expect(() => maskKey("sk-abcdefghijk\u0007lmnop")).toThrow();
    expect(validKeyShape("openai", "short")).toBeNull();
    expect(validKeyShape("openai", "sk-abcdefgh ijklmnop")).toBeNull();
    expect(validKeyShape("openai", "sk-abcdefghijklmnopé")).toBeNull();
    expect(validKeyShape("openai", "x".repeat(257))).toBeNull();
    expect(validKeyShape("openai", `  ${PLAIN}\n`)).toBe(PLAIN);
    expect(validKeyShape("opencode", "any-prefix-works-123")).toBe("any-prefix-works-123");
  });
});

describe("store", () => {
  it("saves, opens, and never exposes the key in what a page reads", async () => {
    await saveReaderKey(db, "r1", { provider: "anthropic", apiKey: `  ${PLAIN} `, ...settings });

    const shown = await readerKeySettings(db, "r1");
    expect(shown).toMatchObject({ provider: "anthropic", hint: "sk-ant-…WXYZ", preset: "balanced", models, capUsd: 5, readable: true });
    const text = JSON.stringify(shown);
    expect(text).not.toContain(PLAIN);
    expect(text).not.toContain(PLAIN.slice(8));
    expect(Object.keys(shown!).some((name) => /cipher|iv|key$/i.test(name))).toBe(false);

    const stored = await sql<{ key_ciphertext: Buffer; key_iv: Buffer }>`select key_ciphertext, key_iv from reader_key`.execute(db);
    expect(stored.rows[0].key_ciphertext.includes(Buffer.from(PLAIN))).toBe(false);
    expect(stored.rows[0].key_ciphertext.includes(Buffer.from(PLAIN.slice(8)))).toBe(false);

    expect(await openReaderKey(db, "r1")).toEqual({ provider: "anthropic", apiKey: PLAIN, models, capUsd: 5 });
    expect(await hasReaderKey(db, "r1")).toBe(true);
    expect(await openReaderKey(db, "other")).toBeNull();
    expect(await readerKeySettings(db, "other")).toBeNull();
  });

  it("replaces an earlier key, updates settings without touching the key, and deletes", async () => {
    await saveReaderKey(db, "r1", { provider: "anthropic", apiKey: PLAIN, ...settings });
    await saveReaderKey(db, "r1", { provider: "openai", apiKey: "sk-proj-second-key-0000", ...settings, capUsd: null });
    expect(await openReaderKey(db, "r1")).toMatchObject({ provider: "openai", apiKey: "sk-proj-second-key-0000", capUsd: null });

    expect(await updateReaderKeySettings(db, "r1", { preset: "thrifty", models, capUsd: 2.5 })).toBe(true);
    expect(await openReaderKey(db, "r1")).toMatchObject({ apiKey: "sk-proj-second-key-0000", capUsd: 2.5 });
    expect((await readerKeySettings(db, "r1"))?.preset).toBe("thrifty");
    expect(await updateReaderKeySettings(db, "nobody", settings)).toBe(false);

    await deleteReaderKey(db, "r1");
    expect(await hasReaderKey(db, "r1")).toBe(false);
  });

  it("refuses bad keys and settings before anything is stored", async () => {
    await expect(saveReaderKey(db, "r1", { provider: "openai", apiKey: "short", ...settings })).rejects.toThrow();
    await expect(saveReaderKey(db, "r1", { provider: "openai", apiKey: PLAIN, ...settings, models: { ...models, small: "" } })).rejects.toThrow();
    await expect(saveReaderKey(db, "r1", { provider: "openai", apiKey: PLAIN, ...settings, models: { ...models, prose: "m".repeat(65) } })).rejects.toThrow();
    await expect(saveReaderKey(db, "r1", { provider: "openai", apiKey: PLAIN, ...settings, capUsd: 0 })).rejects.toThrow();
    expect(await readerKeySettings(db, "r1")).toBeNull();
  });

  it("reports a key sealed under a changed master key as unreadable, not as a crash", async () => {
    await saveReaderKey(db, "r1", { provider: "anthropic", apiKey: PLAIN, ...settings });
    process.env.KEY_ENCRYPTION_KEY = newMasterKey();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await readerKeySettings(db, "r1"))?.readable).toBe(false);
    expect(await openReaderKey(db, "r1")).toBeNull();
    expect(await hasReaderKey(db, "r1")).toBe(false);
    expect(warn).toHaveBeenCalledWith("reader key unreadable");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(PLAIN);
  });

  it("opens nothing when the server has no master key", async () => {
    await saveReaderKey(db, "r1", { provider: "anthropic", apiKey: PLAIN, ...settings });
    delete process.env.KEY_ENCRYPTION_KEY;
    expect(await openReaderKey(db, "r1")).toBeNull();
    expect(await hasReaderKey(db, "r1")).toBe(false);
    expect((await readerKeySettings(db, "r1"))?.readable).toBe(false);
  });

  it("does not open a row that was tampered with in the database", async () => {
    await saveReaderKey(db, "r1", { provider: "anthropic", apiKey: PLAIN, ...settings });
    await sql`update reader_key set key_ciphertext = set_byte(key_ciphertext, 0, get_byte(key_ciphertext, 0) # 1)`.execute(db);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await openReaderKey(db, "r1")).toBeNull();
  });
});

describe("moveReaderKeys", () => {
  it("moves a key to the account, re-sealed for it", async () => {
    await saveReaderKey(db, "anon_1", { provider: "anthropic", apiKey: PLAIN, ...settings });
    await db.transaction().execute((trx) => moveReaderKeys(trx, "anon_1", "user_1"));
    expect(await readerKeySettings(db, "anon_1")).toBeNull();
    expect(await openReaderKey(db, "user_1")).toEqual({ provider: "anthropic", apiKey: PLAIN, models, capUsd: 5 });
    expect((await readerKeySettings(db, "user_1"))?.hint).toBe("sk-ant-…WXYZ");
  });

  it("keeps the account's key and deletes the anonymous one", async () => {
    await saveReaderKey(db, "anon_1", { provider: "anthropic", apiKey: PLAIN, ...settings });
    await saveReaderKey(db, "user_1", { provider: "openai", apiKey: "sk-proj-account-key-0000", ...settings });
    await db.transaction().execute((trx) => moveReaderKeys(trx, "anon_1", "user_1"));
    expect(await readerKeySettings(db, "anon_1")).toBeNull();
    expect(await openReaderKey(db, "user_1")).toMatchObject({ provider: "openai", apiKey: "sk-proj-account-key-0000" });
  });

  it("does nothing when the anonymous reader has no key", async () => {
    await db.transaction().execute((trx) => moveReaderKeys(trx, "anon_1", "user_1"));
    expect(await readerKeySettings(db, "user_1")).toBeNull();
  });

  it("also rewrites key_owner where that column exists", async () => {
    await sql`alter table model_call add column key_owner text`.execute(db);
    const id = randomUUID();
    await sql`insert into model_call (id, attempt, fallback_used, latency_ms, model, prompt_id, prompt_version, provider, request, request_sha256, settings, stage, key_owner)
      values (${id}, 1, false, 1, 'm', 'p', 1, 'openai', '{}', 'x', '{}', 's', 'anon_1')`.execute(db);
    await db.transaction().execute((trx) => moveReaderKeys(trx, "anon_1", "user_1"));
    const owner = await sql<{ key_owner: string }>`select key_owner from model_call where id = ${id}`.execute(db);
    expect(owner.rows[0].key_owner).toBe("user_1");
  });
});
