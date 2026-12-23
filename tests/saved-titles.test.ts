import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eraseAccount } from "@/scripts/delete-account";
import { DEFAULT_DATABASE_URL } from "@/src/db";
import { DIRTY_KEY, MAX_SAVED_VALUE_BYTES, OWNER_KEY, SAVED_PREFIX, byteLength, keyKind, shouldTakeServer } from "@/src/library/keys";
import { createTestDb } from "./test-db";

const session = vi.hoisted(() => ({
  user: null as { id: string; email: string; name: string; role: "reader" | "author" | "superadmin" } | null,
}));
const browserSession = vi.hoisted(() => ({ userId: null as string | null, pending: false }));

vi.mock("@/src/auth/session", () => ({ getSessionUser: async () => session.user }));
vi.mock("@/src/auth/client", () => ({
  authClient: {
    useSession: () => ({
      data: browserSession.userId ? { user: { id: browserSession.userId } } : null,
      isPending: browserSession.pending,
    }),
  },
}));
vi.mock("react", () => ({
  useMemo: (make: () => unknown) => make(),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
}));

import { saveTitle, unsaveTitle, useSaved } from "@/lib/edition";

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let actions: typeof import("@/app/library/actions");
let localStore: Record<string, string>;
const originalDatabaseUrl = process.env.DATABASE_URL;

const keyFor = (planId: string) => `${SAVED_PREFIX}${planId}`;
const titleFor = (planId = randomUUID()) => ({
  planId,
  slug: `the-open-door-${planId.slice(0, 8)}`,
  title: "The Open Door",
  world: { name: "A Kept World" },
});

function signInAs(id: string | null) {
  session.user = id ? { id, email: `${id}@example.test`, name: id, role: "reader" } : null;
  browserSession.userId = id;
}

function stubLocalStorage() {
  const items: Record<string, string> = {};
  const methods = {
    getItem: (key: string) => (Object.hasOwn(items, key) ? items[key] : null),
    setItem: (key: string, value: string) => void (items[key] = String(value)),
    removeItem: (key: string) => void delete items[key],
  };
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(items, name, { value, enumerable: false });
  vi.stubGlobal("window", { localStorage: items, dispatchEvent: () => true });
  return items;
}

beforeAll(async () => {
  process.env.DATABASE_URL = DEFAULT_DATABASE_URL;
  testDb = await createTestDb();
  process.env.DATABASE_URL = testDb.url;
  for (const id of ["user-a", "user-b"]) {
    await testDb.db
      .insertInto("auth_user")
      .values({ id, name: id, email: `${id}@example.test` })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
  }
  actions = await import("@/app/library/actions");
});

afterAll(async () => {
  await (globalThis as unknown as { libraryDb?: { destroy(): Promise<void> } }).libraryDb?.destroy();
  delete (globalThis as unknown as { libraryDb?: { destroy(): Promise<void> } }).libraryDb;
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  await testDb?.drop();
});

beforeEach(async () => {
  await testDb.db.deleteFrom("reader_store").execute();
  localStore = stubLocalStorage();
  signInAs("user-a");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saved titles", () => {
  it("stores under the plan ID, syncs and pulls only for its account, and keeps dirty last-write-wins semantics", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    localStore[OWNER_KEY] = "user-a";

    expect(saveTitle(title)).toBe(true);
    expect(keyKind(key)).toBe("saved");
    const stored = JSON.parse(localStore[key]) as { slug: string; title: string; world: string; savedAt: number };
    expect(stored).toEqual({
      slug: title.slug,
      title: title.title,
      world: title.world.name,
      savedAt: expect.any(Number),
    });
    expect(byteLength(localStore[key])).toBeLessThanOrEqual(MAX_SAVED_VALUE_BYTES);
    expect(JSON.parse(localStore[DIRTY_KEY])).toContain(key);
    expect(useSaved()).toEqual([[title.planId, stored]]);

    expect(shouldTakeServer(key, "local", "server", "local")).toBe(true);
    expect(shouldTakeServer(key, "changed-local", "server", "old-push")).toBe(false);

    expect(await actions.pushLibrary("user-a", [{ key, value: localStore[key] }])).toEqual({ ok: true });
    expect(await actions.pullLibrary("user-a")).toMatchObject({ ok: true, entries: [{ key, value: localStore[key] }] });

    signInAs("user-b");
    expect(useSaved()).toEqual([]);
    expect(await actions.pullLibrary("user-b")).toMatchObject({ ok: true, entries: [] });
  });

  it("stores locally without marking dirty when no account marker exists", () => {
    const title = titleFor();
    expect(saveTitle(title)).toBe(true);
    expect(localStore[keyFor(title.planId)]).toBeDefined();
    expect(localStore[DIRTY_KEY]).toBeUndefined();
  });

  it("refuses malformed and over-1 KB records without accepting any part of the push", async () => {
    const malformed = JSON.stringify({ slug: "open-door", title: "The Open Door", world: "A Kept World", savedAt: "now" });
    const oversized = JSON.stringify({
      slug: "s".repeat(160),
      title: "t".repeat(256),
      world: "界".repeat(256),
      savedAt: Date.now(),
    });
    expect(byteLength(oversized)).toBeGreaterThan(MAX_SAVED_VALUE_BYTES);

    for (const value of [malformed, oversized]) {
      const result = await actions.pushLibrary("user-a", [
        { key: keyFor(randomUUID()), value },
        { key: "eoo:current", value: "a-title" },
      ]);
      expect(result).toMatchObject({ ok: false });
      expect(await actions.pullLibrary("user-a")).toMatchObject({ ok: true, entries: [] });
    }
  });

  it("does not remove a saved title when a later push does not carry it", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    const value = JSON.stringify({ slug: title.slug, title: title.title, world: title.world.name, savedAt: Date.now() });

    expect(await actions.pushLibrary("user-a", [{ key, value }])).toEqual({ ok: true });
    expect(await actions.pushLibrary("user-a", [{ key: "eoo:current", value: "another-title" }])).toEqual({ ok: true });
    expect(await actions.pullLibrary("user-a")).toMatchObject({ ok: true, entries: expect.arrayContaining([{ key, value }]) });
  });

  it("unsaves locally and uses forgetLibraryKey for the account copy", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    localStore[OWNER_KEY] = "user-a";
    expect(saveTitle(title)).toBe(true);
    expect(await actions.pushLibrary("user-a", [{ key, value: localStore[key] }])).toEqual({ ok: true });

    unsaveTitle(title.planId);
    expect(localStore[key]).toBeUndefined();
    expect(JSON.parse(localStore[DIRTY_KEY] ?? "[]")).not.toContain(key);
    await vi.waitFor(async () => {
      expect(await actions.pullLibrary("user-a")).toMatchObject({ ok: true, entries: [] });
    });
  });

  it("removes saved titles through P1-03 account erasure without affecting another account", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    const value = JSON.stringify({ slug: title.slug, title: title.title, world: title.world.name, savedAt: Date.now() });

    expect(await actions.pushLibrary("user-a", [{ key, value }])).toEqual({ ok: true });
    signInAs("user-b");
    expect(await actions.pushLibrary("user-b", [{ key, value }])).toEqual({ ok: true });

    expect(await eraseAccount(testDb.db, "user-a@example.test")).toMatchObject({ status: "deleted" });
    const rows = await testDb.db.selectFrom("reader_store").select(["user_id", "key"]).where("key", "=", key).execute();
    expect(rows).toEqual([{ user_id: "user-b", key }]);
  });
});
