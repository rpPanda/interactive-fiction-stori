// npm run auth:grant: roles and site keys are set on an existing account by script, and read back per request.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestDb } from "./test-db";
import { signIn, signUp } from "./auth-helpers";

const request = vi.hoisted(() => ({ jar: new Map<string, string>() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (request.jar.has(name) ? { name, value: request.jar.get(name) } : undefined),
    set: (name: string, value: string) => void request.jar.set(name, value),
    delete: (name: string) => void request.jar.delete(name),
  }),
  headers: async () => new Headers({ cookie: [...request.jar].map(([name, value]) => `${name}=${value}`).join("; ") }),
}));

const PASSWORD = "a long enough password";
const saved = { DATABASE_URL: process.env.DATABASE_URL, BETTER_AUTH_URL: process.env.BETTER_AUTH_URL };

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let grant: typeof import("@/src/auth/grant").grant;
let currentReader: typeof import("@/src/identity/reader").currentReader;
let getAuth: typeof import("@/src/auth/server").getAuth;

const rights = (email: string) => testDb.db.selectFrom("auth_user").select(["role", "site_keys"]).where("email", "=", email).executeTakeFirstOrThrow();
const owners = async () => ({
  worlds: await testDb.db.selectFrom("world").select(["id", "owner_id"]).execute(),
  works: await testDb.db.selectFrom("work").select(["id", "owner_id"]).execute(),
});
const STORIES = { nobody: randomUUID(), anon: randomUUID(), other: randomUUID() };
const ANON = "anon_abcdefabcdefabcdefabcd";
const storyReaders = async () => {
  const rows = await testDb.db.selectFrom("story").select(["id", "reader_id"]).orderBy("id").execute();
  return Object.fromEntries(rows.map((r) => [r.id, r.reader_id]));
};
const userId = async (email: string) => (await testDb.db.selectFrom("auth_user").select("id").where("email", "=", email).executeTakeFirstOrThrow()).id;

/** What the site would make of this person on their next request. */
async function readerOf(email: string) {
  request.jar.clear();
  const inn = await signIn(getAuth(), email, PASSWORD);
  for (const pair of inn.cookie.split("; ")) request.jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
  return currentReader();
}

beforeAll(async () => {
  testDb = await createTestDb();
  process.env.DATABASE_URL = testDb.url;
  process.env.BETTER_AUTH_URL = "http://localhost:3000";
  ({ grant } = await import("@/src/auth/grant"));
  ({ currentReader } = await import("@/src/identity/reader"));
  ({ getAuth } = await import("@/src/auth/server"));
  for (const email of ["owner@example.com", "other@example.com"]) {
    expect((await signUp(getAuth(), { email, password: PASSWORD, name: email })).status).toBe(200);
  }
  const { ingestBook } = await import("@/src/corpus/store");
  const mine = await ingestBook(testDb.db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), slug: "mine", rightsBasis: "uploader_confirmed" });
  const world = randomUUID();
  await testDb.db.insertInto("world").values({ id: world, name: "Mine" }).execute();
  await testDb.db.insertInto("world_source").values({ world_id: world, work_id: mine.workId, publication_order: 1, in_world_order: 1 }).execute();
  await testDb.db.insertInto("story").values([
    { id: STORIES.nobody, world_id: world, reader_id: null },
    { id: STORIES.anon, world_id: world, reader_id: ANON },
    { id: STORIES.other, world_id: world, reader_id: await userId("other@example.com") },
  ]).execute();
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});

beforeEach(() => request.jar.clear());

describe("granting rights to an existing account", () => {
  it("needs the account to exist, and finds it by any capitalisation", async () => {
    await expect(grant(testDb.db, "nobody@example.com", "superadmin")).rejects.toThrow("Sign up in the browser first");
    await grant(testDb.db, "other@example.com", "author");
    expect((await grant(testDb.db, " Other@Example.COM ", "site-keys")).changes).toEqual(["may build on the site's keys"]);
    await grant(testDb.db, "other@example.com", "revoke-site-keys");
    await grant(testDb.db, "other@example.com", "revoke-author");
  });

  it("makes someone the superadmin and hands them the worlds, books and stories nobody owns, once", async () => {
    expect(await readerOf("owner@example.com")).toMatchObject({ isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false });

    const first = await grant(testDb.db, "owner@example.com", "superadmin");
    expect(first.changes).toEqual(["made superadmin", "took 1 worlds, 1 books and 1 stories that had no owner"]);
    expect(first.assigned).toEqual({ worlds: 1, works: 1, stories: 1 });
    expect(await rights("owner@example.com")).toEqual({ role: "superadmin", site_keys: false });
    const { worlds, works } = await owners();
    const ownerId = await userId("owner@example.com");
    const otherId = await userId("other@example.com");
    expect(await storyReaders()).toEqual({ [STORIES.nobody]: ownerId, [STORIES.anon]: ANON, [STORIES.other]: otherId });
    expect([...worlds, ...works].map((r) => r.owner_id)).toEqual([ownerId, ownerId]);
    expect(await readerOf("owner@example.com")).toMatchObject({ isSuperadmin: true, isAuthor: true, canBuildOnSiteKeys: true });

    expect((await grant(testDb.db, "owner@example.com", "superadmin")).changes).toEqual([]);
    expect(await owners()).toEqual({ worlds, works });
    expect(await storyReaders()).toEqual({ [STORIES.nobody]: ownerId, [STORIES.anon]: ANON, [STORIES.other]: otherId });
  });

  it("never takes a world or story someone else owns", async () => {
    const { worlds } = await owners();
    const stories = await storyReaders();
    const second = await grant(testDb.db, "other@example.com", "superadmin");
    expect(second.assigned).toEqual({ worlds: 0, works: 0, stories: 0 });
    expect((await owners()).worlds).toEqual(worlds);
    expect(await storyReaders()).toEqual(stories);
    await grant(testDb.db, "other@example.com", "revoke-superadmin");
  });

  it("makes an author and a reader again, which the account sees on the next request; site keys go with the role", async () => {
    expect(await readerOf("other@example.com")).toMatchObject({ isAuthor: false, canBuildOnSiteKeys: false });
    expect((await grant(testDb.db, "other@example.com", "author")).changes).toEqual(["made author"]);
    expect(await readerOf("other@example.com")).toMatchObject({ isSuperadmin: false, isAuthor: true, canBuildOnSiteKeys: false });
    expect((await grant(testDb.db, "other@example.com", "author")).changes).toEqual([]);

    expect((await grant(testDb.db, "other@example.com", "site-keys")).changes).toHaveLength(1);
    expect(await readerOf("other@example.com")).toMatchObject({ isAuthor: true, canBuildOnSiteKeys: true });
    expect((await grant(testDb.db, "other@example.com", "site-keys")).changes).toEqual([]);
    await grant(testDb.db, "other@example.com", "revoke-site-keys");
    expect(await readerOf("other@example.com")).toMatchObject({ canBuildOnSiteKeys: false });
    expect((await grant(testDb.db, "other@example.com", "revoke-site-keys")).changes).toEqual([]);

    await grant(testDb.db, "other@example.com", "site-keys");
    expect((await grant(testDb.db, "other@example.com", "revoke-author")).changes).toEqual(["no longer an author"]);
    expect(await rights("other@example.com")).toEqual({ role: "reader", site_keys: false });
    expect(await readerOf("other@example.com")).toMatchObject({ isAuthor: false, canBuildOnSiteKeys: false });
    expect((await grant(testDb.db, "other@example.com", "revoke-author")).changes).toEqual([]);
  });

  it("gives site keys only to an author, and a stray flag on a reader opens nothing", async () => {
    await expect(grant(testDb.db, "other@example.com", "site-keys")).rejects.toThrow("make them an author first");
    await testDb.db.updateTable("auth_user").set({ site_keys: true }).where("email", "=", "other@example.com").execute();
    expect(await readerOf("other@example.com")).toMatchObject({ isAuthor: false, canBuildOnSiteKeys: false });
    await grant(testDb.db, "other@example.com", "revoke-site-keys");
  });

  it("will not demote the last superadmin, but will once there is another", async () => {
    await expect(grant(testDb.db, "owner@example.com", "revoke-superadmin")).rejects.toThrow("last superadmin");
    expect((await rights("owner@example.com")).role).toBe("superadmin");
    await expect(grant(testDb.db, "owner@example.com", "revoke-author")).rejects.toThrow("revoke that first");

    await grant(testDb.db, "other@example.com", "superadmin");
    expect((await grant(testDb.db, "owner@example.com", "revoke-superadmin")).changes).toEqual(["no longer superadmin"]);
    expect((await rights("owner@example.com")).role).toBe("reader");
    await expect(grant(testDb.db, "other@example.com", "revoke-superadmin")).rejects.toThrow("last superadmin");
    // Revoking from someone who is not a superadmin is not a demotion of anyone.
    expect((await grant(testDb.db, "owner@example.com", "revoke-superadmin")).changes).toEqual([]);
  });
});
