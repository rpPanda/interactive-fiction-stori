import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Shelf } from "@/components/Shelf";
import { begunSavedPlanIds, SavedForLaterSection } from "@/app/books/Books";
import { eraseAccount } from "@/scripts/delete-account";
import { DIRTY_KEY, MAX_SAVED_VALUE_BYTES, OWNER_KEY, SAVED_PREFIX, byteLength, isSyncedKey, keyKind } from "@/src/library/keys";
import type { Edition, SavedTitle } from "@/lib/edition";
import { createTestDb } from "./test-db";

const session = vi.hoisted(() => ({
  user: null as { id: string; email: string; name: string; role: "reader" | "author" | "superadmin" } | null,
}));
const browserSession = vi.hoisted(() => ({ userId: null as string | null, pending: false }));
const viewer = vi.hoisted(() => ({ readerId: null as string | null, isAdmin: false, linkKeys: [] as string[] }));
const titleLookup = vi.hoisted(() => ({
  title: null as null | {
    slug: string;
    title: string;
    world: {
      name: string;
      gate: { owner_id: string | null; visibility: "private" | "unlisted" | "public"; share_key: string | null; removed_at: Date | null };
    };
  },
  calls: [] as string[],
}));

vi.mock("@/src/auth/session", () => ({ getSessionUser: async () => session.user }));
vi.mock("@/src/auth/access", async (original) => ({
  ...(await original<typeof import("@/src/auth/access")>()),
  currentViewer: async () => viewer,
}));
vi.mock("@/src/story/titles", () => ({
  titleByPlanId: async (_db: unknown, planId: string) => {
    titleLookup.calls.push(planId);
    return titleLookup.title;
  },
}));
vi.mock("@/src/auth/client", () => ({
  authClient: {
    useSession: () => ({
      data: browserSession.userId ? { user: { id: browserSession.userId } } : null,
      isPending: browserSession.pending,
    }),
    signOut: async () => ({ error: null }),
  },
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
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
  vi.stubGlobal("window", {
    localStorage: items,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
  return items;
}

beforeAll(async () => {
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
  titleLookup.title = null;
  titleLookup.calls = [];
  viewer.readerId = "user-a";
  viewer.isAdmin = false;
  viewer.linkKeys = [];
  signInAs("user-a");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("saved titles", () => {
  it("offers Save only on the signed-in Tonight shelf, not on a sample shelf", () => {
    const title = titleFor();
    const card = {
      ...title,
      hook: "A ledger goes missing.",
      question: "Who took it?",
      genre: "mystery" as const,
      cover: { src: null, alt: "A blank cover" },
      href: `/t/${title.slug}`,
      kind: "Mystery · A Kept World",
      note: null,
    };
    const shelf = (save: boolean) => renderToStaticMarkup(
      createElement(Shelf, { titles: [card], label: "Tonight’s titles", save }),
    );
    localStore[OWNER_KEY] = "user-a";

    expect(shelf(true)).toContain(`aria-label="Save for later: ${title.title}"`);
    expect(shelf(false)).not.toContain("Save for later");

    signInAs(null);
    expect(shelf(true)).not.toContain("Save for later");
  });

  it("lists an available saved title with Open, and an unavailable one with Remove only", () => {
    const availableId = randomUUID();
    const unavailableId = randomUUID();
    const saved: [string, SavedTitle][] = [
      [availableId, { slug: "old-open-door", title: "The Open Door", world: "A Kept World", savedAt: 1 }],
      [unavailableId, { slug: "gone-door", title: "The Gone Door", world: "A Kept World", savedAt: 2 }],
    ];
    const html = renderToStaticMarkup(createElement(SavedForLaterSection, {
      saved,
      statusByPlanId: {
        [availableId]: { ok: true, title: { slug: "current-open-door", title: "The Open Door", world: "A Kept World" } },
        [unavailableId]: { ok: true, title: null },
      },
    }));

    expect(html).toContain("Saved titles stay in this browser and are cleared when you sign out or switch accounts.");
    expect(html).toContain('href="/t/current-open-door">Open</a>');
    expect(html).not.toContain('href="/t/gone-door"');
    expect(html).toContain("No longer on the shelf");
    expect(html.match(/>Remove<\/button>/g)).toHaveLength(2);
  });

  it("checks a saved title's current access, and refuses another account's status request", async () => {
    const planId = randomUUID();
    titleLookup.title = {
      slug: `the-open-door-${planId.slice(0, 8)}`,
      title: "The Open Door",
      world: {
        name: "A Kept World",
        gate: { owner_id: "user-b", visibility: "public", share_key: null, removed_at: null },
      },
    };
    expect(await actions.savedTitleStatus("user-a", planId)).toEqual({
      ok: true,
      title: { slug: titleLookup.title.slug, title: "The Open Door", world: "A Kept World" },
    });

    titleLookup.title.world.gate.visibility = "private";
    expect(await actions.savedTitleStatus("user-a", planId)).toEqual({ ok: true, title: null });
    expect(await actions.savedTitleStatus("user-b", planId)).toMatchObject({ ok: false, reason: "wrong-user" });
    expect(titleLookup.calls).toEqual([planId, planId]);
  });

  it("does not check a saved title after sign-out", async () => {
    signInAs(null);

    expect(await actions.savedTitleStatus("user-a", randomUUID())).toMatchObject({ ok: false });
    expect(titleLookup.calls).toEqual([]);
  });

  it("keeps saved titles in this browser outside account sync", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    localStore[OWNER_KEY] = "user-a";

    expect(saveTitle(title)).toBe(true);
    expect(keyKind(key)).toBe("saved");
    expect(isSyncedKey(key)).toBe(false);
    const stored = JSON.parse(localStore[key]) as { slug: string; title: string; world: string; savedAt: number };
    expect(stored).toEqual({
      slug: title.slug,
      title: title.title,
      world: title.world.name,
      savedAt: expect.any(Number),
    });
    expect(byteLength(localStore[key])).toBeLessThanOrEqual(MAX_SAVED_VALUE_BYTES);
    expect(localStore[DIRTY_KEY]).toBeUndefined();
    expect(useSaved()).toEqual([[title.planId, stored]]);

    expect(await actions.pushLibrary("user-a", [{ key, value: localStore[key] }])).toMatchObject({ ok: false });
    expect(await actions.pullLibrary("user-a")).toMatchObject({ ok: true, entries: [] });

    signInAs("user-b");
    expect(useSaved()).toEqual([]);
    expect(await actions.pullLibrary("user-b")).toMatchObject({ ok: true, entries: [] });
  });

  it("clears local saves when a different account signs in", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    localStore[OWNER_KEY] = "user-a";
    expect(saveTitle(title)).toBe(true);
    signInAs("user-b");

    const { startLibrarySync } = await import("@/lib/library-sync");
    const stop = startLibrarySync("user-b");
    try {
      await vi.waitFor(() => expect(localStore[OWNER_KEY]).toBe("user-b"));
      expect(localStore[key]).toBeUndefined();
      expect(useSaved()).toEqual([]);
    } finally {
      stop();
    }
  });

  it("stores locally without marking dirty when no account marker exists", () => {
    const title = titleFor();
    expect(saveTitle(title)).toBe(true);
    expect(localStore[keyFor(title.planId)]).toBeDefined();
    expect(localStore[DIRTY_KEY]).toBeUndefined();
  });

  it("refuses local records that exceed the saved-title limits", () => {
    const title = titleFor();
    expect(saveTitle({ ...title, title: "t".repeat(257) })).toBe(false);
    const oversized = { ...title, slug: "s".repeat(160), title: "t".repeat(256), world: { name: "界".repeat(256) } };
    expect(byteLength(JSON.stringify({ slug: oversized.slug, title: oversized.title, world: oversized.world.name, savedAt: Date.now() }))).toBeGreaterThan(MAX_SAVED_VALUE_BYTES);
    expect(saveTitle(oversized)).toBe(false);
  });

  it("does not surface or modify a legacy server save row", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    const value = JSON.stringify({ slug: title.slug, title: title.title, world: title.world.name, savedAt: Date.now() });

    await testDb.db.insertInto("reader_store").values({ user_id: "user-a", key, value, read_at: null }).execute();
    expect(await actions.pullLibrary("user-a")).toMatchObject({ ok: true, entries: [] });
    expect(await actions.pushLibrary("user-a", [{ key: "eoo:current", value: "another-title" }])).toEqual({ ok: true });
    expect(await actions.forgetLibraryKey("user-a", key)).toMatchObject({ ok: false });
    expect(await testDb.db.selectFrom("reader_store").select(["key", "value"]).where("user_id", "=", "user-a").where("key", "=", key).execute()).toEqual([{ key, value }]);
  });

  it("unsaves locally without deleting a legacy server row", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    localStore[OWNER_KEY] = "user-a";
    expect(saveTitle(title)).toBe(true);
    const value = JSON.stringify({ slug: title.slug, title: title.title, world: title.world.name, savedAt: Date.now() });
    await testDb.db.insertInto("reader_store").values({ user_id: "user-a", key, value, read_at: null }).execute();

    unsaveTitle(title.planId);
    expect(localStore[key]).toBeUndefined();
    expect(localStore[DIRTY_KEY]).toBeUndefined();
    expect(await testDb.db.selectFrom("reader_store").select("key").where("user_id", "=", "user-a").where("key", "=", key).execute()).toEqual([{ key }]);
  });

  it("clears local saves on sign-out without forgetting legacy server rows", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    localStore[OWNER_KEY] = "user-a";
    expect(saveTitle(title)).toBe(true);
    await testDb.db.insertInto("reader_store").values({
      user_id: "user-a",
      key,
      value: JSON.stringify({ slug: title.slug, title: title.title, world: title.world.name, savedAt: Date.now() }),
      read_at: null,
    }).execute();

    const { signOutClearing } = await import("@/lib/library-sync");
    await signOutClearing();
    expect(localStore[key]).toBeUndefined();
    expect(await testDb.db.selectFrom("reader_store").select("key").where("user_id", "=", "user-a").where("key", "=", key).execute()).toEqual([{ key }]);
  });

  it("removes a begun title from the saved list and keeps one without an edition", () => {
    const begun = titleFor();
    const notBegun = titleFor();
    const saved: [string, SavedTitle][] = [
      [begun.planId, { slug: begun.slug, title: begun.title, world: begun.world.name, savedAt: 1 }],
      [notBegun.planId, { slug: notBegun.slug, title: notBegun.title, world: notBegun.world.name, savedAt: 2 }],
    ];
    const records: [string, Edition][] = [[`${begun.slug}#1`, {}]];

    expect(begunSavedPlanIds(saved, records)).toEqual([begun.planId]);
  });

  it("account erasure removes legacy server saves, not a browser's local save", async () => {
    const title = titleFor();
    const key = keyFor(title.planId);
    const value = JSON.stringify({ slug: title.slug, title: title.title, world: title.world.name, savedAt: Date.now() });

    localStore[OWNER_KEY] = "user-a";
    expect(saveTitle(title)).toBe(true);
    await testDb.db.insertInto("reader_store").values([
      { user_id: "user-a", key, value, read_at: null },
      { user_id: "user-b", key, value, read_at: null },
    ]).execute();

    expect(await eraseAccount(testDb.db, "user-a@example.test")).toMatchObject({ status: "deleted" });
    const rows = await testDb.db.selectFrom("reader_store").select(["user_id", "key"]).where("key", "=", key).execute();
    expect(rows).toEqual([{ user_id: "user-b", key }]);
    expect(localStore[key]).toBeDefined();
  });
});
