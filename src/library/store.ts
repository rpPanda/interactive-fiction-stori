// Server code only. A signed-in reader's library rows. The user id is always the caller's own, from the session; nothing
// here takes a user from a request. Entries arrive already checked (src/library/schema.ts).
import { sql, type SqlBool } from "kysely";
import type { Edition } from "@/lib/edition";
import type { Db } from "@/src/db";
import { byteLength, EDITION_PREFIX, isSyncedKey, MAX_BYTES_PER_USER, MAX_KEYS_PER_USER, type KeyKind } from "./keys";
import type { CheckedEntry, Entry } from "./schema";

export const OVER_CAP_MESSAGE = "Your library on the server is full. Remove some books and try again.";

// The one rule per kind for a key that is already stored; a key not stored yet is simply inserted.
const NEWER_WINS = sql<SqlBool>`coalesce(excluded.read_at, 0) > coalesce(reader_store.read_at, 0)`;
const GREATER_WINS = sql<SqlBool>`excluded.value::integer > reader_store.value::integer`;

/** A stored row that does not read as a record names no story: it is replaced as before, and never refuses the push. */
const recordOf = (value: string): { storyId?: string; begunAt?: number } => {
  try {
    return (JSON.parse(value) ?? {}) as { storyId?: string; begunAt?: number };
  } catch {
    return {};
  }
};

/**
 * Only the newer record of an edition key is kept, so an older one naming another story would drop that book from Your
 * books. Unless another record of the title already holds that story, it is added as an earlier edition (lib/edition.ts
 * copyKey), under the time it was begun: an edition number could be taken again by the next new edition.
 */
async function withKeptStories(trx: Db, userId: string, entries: CheckedEntry[]): Promise<CheckedEntry[]> {
  const editions = entries.filter((entry) => entry.kind === "edition");
  if (editions.length === 0) return entries;
  const stored = await trx.selectFrom("reader_store").select(["key", "value", "read_at"]).where("user_id", "=", userId).where("key", "like", "eoo:edition:%").execute();
  const kept: CheckedEntry[] = [];
  for (const entry of editions) {
    const old = stored.find((row) => row.key === entry.key);
    if (!old) continue;
    const newer = (entry.readAt ?? 0) > Number(old.read_at ?? 0);
    const [winner, loser] = newer ? [entry, old] : [old, entry];
    const { storyId, begunAt } = recordOf(loser.value);
    if (!storyId || storyId === recordOf(winner.value).storyId) continue;
    const readAt = newer ? Number(old.read_at ?? 0) : (entry.readAt ?? 0);
    const title = entry.key.split("#")[0];
    const all = [...stored, ...editions, ...kept];
    if (all.some((row) => row.key !== entry.key && row.key.split("#")[0] === title && recordOf(row.value).storyId === storyId)) continue;
    let slot = begunAt ?? readAt;
    while (all.some((row) => row.key === `${title}#${slot}`)) slot++;
    kept.push({ key: `${title}#${slot}`, kind: "edition", value: loser.value, readAt });
  }
  return [...entries, ...kept];
}

/** Merges a push into the user's rows in one transaction; over a cap, writes nothing. */
export async function pushEntries(db: Db, userId: string, pushed: CheckedEntry[]): Promise<{ ok: true } | { ok: false; error: string }> {
  if (pushed.length === 0) return { ok: true };
  return db.transaction().execute(async (trx) => {
    // Serializes this user's pushes so the caps below cannot be passed by two at once.
    const owner = await trx.selectFrom("auth_user").select("id").where("id", "=", userId).forNoKeyUpdate().executeTakeFirst();
    if (!owner) return { ok: false as const, error: "Sign in to keep a library." };

    const entries = await withKeptStories(trx, userId, pushed);
    const keys = entries.map((entry) => entry.key);
    const other = await trx
      .selectFrom("reader_store")
      .select([sql<string>`count(*)`.as("keys"), sql<string>`coalesce(sum(octet_length(value)), 0)`.as("bytes")])
      .where("user_id", "=", userId)
      .where("key", "not in", keys)
      .executeTakeFirstOrThrow();
    const keysAfter = Number(other.keys) + entries.length;
    const bytesAfter = Number(other.bytes) + entries.reduce((sum, entry) => sum + byteLength(entry.value), 0);
    if (keysAfter > MAX_KEYS_PER_USER || bytesAfter > MAX_BYTES_PER_USER) return { ok: false as const, error: OVER_CAP_MESSAGE };

    for (const kind of ["edition", "place", "counter", "current", "wholeChapter", "comfort"] as const satisfies KeyKind[]) {
      const rows = entries.filter((entry) => entry.kind === kind).map((entry) => ({ user_id: userId, key: entry.key, value: entry.value, read_at: entry.readAt }));
      if (rows.length === 0) continue;
      await trx
        .insertInto("reader_store")
        .values(rows)
        .onConflict((conflict) => {
          const update = conflict.columns(["user_id", "key"]).doUpdateSet((eb) => ({
            value: eb.ref("excluded.value"),
            read_at: eb.ref("excluded.read_at"),
            updated_at: sql`now()`,
          }));
          if (kind === "edition" || kind === "place") return update.where(NEWER_WINS);
          if (kind === "counter") return update.where(GREATER_WINS);
          return update;
        })
        .execute();
    }
    return { ok: true as const };
  });
}

export async function pullEntries(db: Db, userId: string): Promise<Entry[]> {
  return (await db.selectFrom("reader_store").select(["key", "value"]).where("user_id", "=", userId).orderBy("key").execute()).filter(({ key }) => isSyncedKey(key));
}

/**
 * The titles this reader has opened, by slug, and the unfinished one they read last. What the front page needs before the browser
 * has said anything, so it offers a book they have not begun and nothing moves when the browser's own records arrive.
 */
export async function openedBooks(db: Db, userId: string): Promise<{ slugs: Set<string>; reading: { title: string; href: string; chapter: number } | null }> {
  const rows = await db.selectFrom("reader_store").select(["key", "value"]).where("user_id", "=", userId).where("key", "like", `${EDITION_PREFIX}%`).execute();
  const books = rows.flatMap(({ key, value }) => {
    try {
      const [slug, copy] = key.slice(EDITION_PREFIX.length).split("#");
      const edition = JSON.parse(value) as Edition;
      return edition.storyId ? [{ slug, copy, edition }] : [];
    } catch {
      return [];
    }
  });
  const last = books.filter((b) => !b.edition.ended && b.edition.title).sort((a, b) => (b.edition.readAt ?? 0) - (a.edition.readAt ?? 0))[0];
  return {
    slugs: new Set(books.map((b) => b.slug)),
    reading: last ? { title: last.edition.title!, href: `/t/${last.slug}/read${last.copy ? `?copy=${last.copy}` : ""}`, chapter: last.edition.chapter ?? 1 } : null,
  };
}

export async function forgetEntry(db: Db, userId: string, key: string): Promise<void> {
  await db.deleteFrom("reader_store").where("user_id", "=", userId).where("key", "=", key).execute();
}
