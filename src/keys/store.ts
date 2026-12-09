// A reader's own model key, kept encrypted. Server code only (the `server-only` package is not installed here).
// openReaderKey is the one function that decrypts. Nothing that feeds a page reads key_ciphertext or key_iv,
// and nothing here logs an id or key material.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { decryptKey, encryptKey, keyAad, KeyUnreadable, keysEnabled, maskKey, masterKid, validKeyShape } from "./crypto";

export type KeyProvider = "openai" | "anthropic" | "opencode";
export type KeyRole = "strong" | "prose" | "small";
export type KeyPreset = "best" | "balanced" | "thrifty" | "custom";

export const KEY_PROVIDERS: readonly KeyProvider[] = ["openai", "anthropic", "opencode"];
export const KEY_ROLES: readonly KeyRole[] = ["strong", "prose", "small"];
export const KEY_PRESETS: readonly KeyPreset[] = ["best", "balanced", "thrifty", "custom"];

export type KeyModels = Record<KeyRole, string>;

export interface KeySettings {
  preset: KeyPreset;
  models: KeyModels;
  capUsd: number | null;
}

export interface ReaderKeySettings extends KeySettings {
  provider: KeyProvider;
  hint: string;
  updatedAt: Date;
  /** False when the stored key was sealed under another master key: it has to be entered again. */
  readable: boolean;
}

export interface OpenedReaderKey {
  provider: KeyProvider;
  apiKey: string;
  models: KeyModels;
  capUsd: number | null;
}

const MAX_MODEL_LENGTH = 64;
const MAX_CAP_USD = 999999.99;

function checkModels(preset: KeyPreset, input: KeyModels): { preset: KeyPreset; models: KeyModels } {
  if (!KEY_PRESETS.includes(preset)) throw new Error("Unknown preset.");
  const models = {} as KeyModels;
  for (const role of KEY_ROLES) {
    const model = input?.[role];
    if (typeof model !== "string" || model.length === 0 || model.length > MAX_MODEL_LENGTH) throw new Error(`Choose a model for ${role}.`);
    models[role] = model;
  }
  return { preset, models };
}

function checkCap(cap: number | null): number | null {
  if (cap !== null && (!Number.isFinite(cap) || cap <= 0 || cap > MAX_CAP_USD)) throw new Error("The monthly limit must be more than zero.");
  return cap === null ? null : Math.round(cap * 100) / 100;
}

function checkSettings(settings: KeySettings): KeySettings {
  return { ...checkModels(settings.preset, settings.models), capUsd: checkCap(settings.capUsd) };
}

function parseModels(value: unknown): KeyModels | null {
  if (!value || typeof value !== "object") return null;
  const models = {} as KeyModels;
  for (const role of KEY_ROLES) {
    const model = (value as Record<string, unknown>)[role];
    if (typeof model !== "string" || !model) return null;
    models[role] = model;
  }
  return models;
}

export async function saveReaderKey(
  db: Db,
  readerId: string,
  input: KeySettings & { provider: KeyProvider; apiKey: string },
): Promise<void> {
  if (!KEY_PROVIDERS.includes(input.provider)) throw new Error("Unknown provider.");
  const settings = checkSettings(input);
  const apiKey = validKeyShape(input.provider, input.apiKey);
  if (!apiKey) throw new Error("That does not look like a key.");
  const sealed = await encryptKey(apiKey, keyAad(readerId, input.provider));
  const row = {
    provider: input.provider,
    key_ciphertext: Buffer.from(sealed.ciphertext),
    key_iv: Buffer.from(sealed.iv),
    key_kid: sealed.kid,
    key_hint: maskKey(apiKey),
    preset: settings.preset,
    models: JSON.stringify(settings.models),
    cap_usd: settings.capUsd,
  };
  await db
    .insertInto("reader_key")
    .values({ reader_id: readerId, ...row })
    .onConflict((conflict) => conflict.column("reader_id").doUpdateSet({ ...row, updated_at: sql`now()` }))
    .execute();
}

/**
 * Changes only the preset and models of a saved key, and only while the key is still on `provider` (the one they were
 * checked against): False when the reader has no key, or has since replaced it with another provider's.
 */
export async function updateReaderKeyModels(db: Db, readerId: string, provider: KeyProvider, input: { preset: KeyPreset; models: KeyModels }): Promise<boolean> {
  const { preset, models } = checkModels(input.preset, input.models);
  const result = await db
    .updateTable("reader_key")
    .set({ preset, models: JSON.stringify(models), updated_at: sql`now()` })
    .where("reader_id", "=", readerId)
    .where("provider", "=", provider)
    .executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}

/** Changes only the monthly limit of a saved key (null: none). False when the reader has none. */
export async function updateReaderKeyCap(db: Db, readerId: string, capUsd: number | null): Promise<boolean> {
  const result = await db.updateTable("reader_key").set({ cap_usd: checkCap(capUsd), updated_at: sql`now()` }).where("reader_id", "=", readerId).executeTakeFirst();
  return Number(result.numUpdatedRows) > 0;
}

/** What a page may show about a reader's key. Selects named columns only: never the ciphertext or IV. */
export async function readerKeySettings(db: Db, readerId: string): Promise<ReaderKeySettings | null> {
  const row = await db
    .selectFrom("reader_key")
    .select(["provider", "key_hint", "key_kid", "preset", "models", "cap_usd", "updated_at"])
    .where("reader_id", "=", readerId)
    .executeTakeFirst();
  if (!row) return null;
  const models = parseModels(row.models);
  if (!models) return null;
  return {
    provider: row.provider as KeyProvider,
    hint: row.key_hint,
    preset: row.preset as KeyPreset,
    models,
    capUsd: row.cap_usd === null ? null : Number(row.cap_usd),
    updatedAt: row.updated_at,
    readable: row.key_kid === (await masterKid()),
  };
}

/** The reader's key, decrypted, for a model call. Null when there is none or it cannot be read; the only place a key is opened. */
export async function openReaderKey(db: Db, readerId: string): Promise<OpenedReaderKey | null> {
  if (!keysEnabled()) return null;
  const row = await db
    .selectFrom("reader_key")
    .select(["provider", "key_ciphertext", "key_iv", "key_kid", "models", "cap_usd"])
    .where("reader_id", "=", readerId)
    .executeTakeFirst();
  if (!row) return null;
  const models = parseModels(row.models);
  if (!models) return null;
  const provider = row.provider as KeyProvider;
  try {
    const apiKey = await decryptKey(
      { ciphertext: new Uint8Array(row.key_ciphertext), iv: new Uint8Array(row.key_iv), kid: row.key_kid },
      keyAad(readerId, provider),
    );
    return { provider, apiKey, models, capUsd: row.cap_usd === null ? null : Number(row.cap_usd) };
  } catch (error) {
    if (!(error instanceof KeyUnreadable)) throw error;
    console.warn("reader key unreadable");
    return null;
  }
}

export async function deleteReaderKey(db: Db, readerId: string): Promise<void> {
  await db.deleteFrom("reader_key").where("reader_id", "=", readerId).execute();
}

/** Whether the reader has a key this server can open (it exists and was sealed under the current master key). */
export async function hasReaderKey(db: Db, readerId: string): Promise<boolean> {
  const row = await db.selectFrom("reader_key").select("key_kid").where("reader_id", "=", readerId).executeTakeFirst();
  return !!row && row.key_kid === (await masterKid());
}

// Tables whose key_owner says whose key paid for a row, and whose reader_id says which reader caused it.
const KEY_OWNER_TABLES = ["story", "story_plan_pool", "build_job", "model_call"] as const;

/**
 * Sign-in merge: the anonymous reader's key and the rows it paid for become the account's. The account's own key wins:
 * the anonymous one is then deleted. A key that cannot be read now is deleted too, since it could not be used again.
 * The destination is locked first (a lock on its id, held to the end of the transaction, since it may have no row yet to
 * lock), then both key rows in id order, so two sign-ins into one account take turns; a second call with the same ids does nothing.
 */
export async function moveReaderKeys(trx: Db, fromReaderId: string, toReaderId: string): Promise<void> {
  if (fromReaderId === toReaderId) return;

  await sql`select pg_advisory_xact_lock(hashtext(${`reader-key:${toReaderId}`}))`.execute(trx);
  const rows = await trx
    .selectFrom("reader_key")
    .selectAll()
    .where("reader_id", "in", [fromReaderId, toReaderId])
    .orderBy("reader_id")
    .forUpdate()
    .execute();
  const from = rows.find((row) => row.reader_id === fromReaderId);
  if (from) {
    const provider = from.provider as KeyProvider;
    let apiKey: string | null = null;
    if (!rows.some((row) => row.reader_id === toReaderId)) {
      try {
        apiKey = await decryptKey(
          { ciphertext: new Uint8Array(from.key_ciphertext), iv: new Uint8Array(from.key_iv), kid: from.key_kid },
          keyAad(fromReaderId, provider),
        );
      } catch (error) {
        if (!(error instanceof KeyUnreadable)) throw error;
        console.warn("reader key unreadable");
      }
    }
    // The row is deleted before the account's is made, so the primary key is never held by two rows of one reader.
    await trx.deleteFrom("reader_key").where("reader_id", "=", fromReaderId).execute();
    if (apiKey !== null) {
      const sealed = await encryptKey(apiKey, keyAad(toReaderId, provider));
      await trx
        .insertInto("reader_key")
        .values({
          reader_id: toReaderId,
          provider,
          key_ciphertext: Buffer.from(sealed.ciphertext),
          key_iv: Buffer.from(sealed.iv),
          key_kid: sealed.kid,
          key_hint: from.key_hint,
          preset: from.preset,
          models: JSON.stringify(from.models),
          cap_usd: from.cap_usd,
        })
        .execute();
    }
  }

  for (const table of KEY_OWNER_TABLES) {
    await trx.updateTable(table).set({ key_owner: toReaderId }).where("key_owner", "=", fromReaderId).execute();
    await trx.updateTable(table).set({ reader_id: toReaderId }).where("reader_id", "=", fromReaderId).execute();
  }
}
