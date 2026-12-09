import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "kysely";
import { keyKind, markerCase, planSync, shouldTakeServer, syncedEntries } from "@/src/library/keys";
import { createTestDb } from "./test-db";

const session = vi.hoisted(() => ({ user: null as { id: string; email: string; name: string; role: "user" | "admin" } | null }));
vi.mock("@/src/auth/session", () => ({ getSessionUser: async () => session.user }));

const saved = { DATABASE_URL: process.env.DATABASE_URL };
let testDb: Awaited<ReturnType<typeof createTestDb>>;
let actions: typeof import("@/app/library/actions");

const edition = (readAt: number, extra: Record<string, unknown> = {}) => JSON.stringify({ title: "A title", number: 413, readAt, ...extra });
const signInAs = (id: string) => void (session.user = { id, email: `${id}@example.com`, name: id, role: "user" });
const stored = async (userId: string) => Object.fromEntries((await testDb.db.selectFrom("reader_store").select(["key", "value"]).where("user_id", "=", userId).execute()).map((r) => [r.key, r.value]));
const rowCount = async (userId?: string) => {
  let query = testDb.db.selectFrom("reader_store").select(sql<string>`count(*)`.as("n"));
  if (userId) query = query.where("user_id", "=", userId);
  return Number((await query.executeTakeFirstOrThrow()).n);
};

beforeAll(async () => {
  testDb = await createTestDb();
  process.env.DATABASE_URL = testDb.url;
  for (const id of ["user-a", "user-b"]) await testDb.db.insertInto("auth_user").values({ id, name: id, email: `${id}@example.com` }).execute();
  actions = await import("@/app/library/actions");
});

afterAll(async () => {
  await (globalThis as unknown as { libraryDb?: { destroy(): Promise<void> } }).libraryDb?.destroy();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});

beforeEach(async () => {
  await testDb.db.deleteFrom("reader_store").execute();
  signInAs("user-a");
});

describe("which keys are the library", () => {
  it("accepts exactly the four kinds and nothing else", () => {
    expect(keyKind("eoo:current")).toBe("current");
    expect(keyKind("eoo:next-number")).toBe("counter");
    expect(keyKind("eoo:whole-chapter")).toBe("wholeChapter");
    expect(keyKind("eoo:edition:the-fall#413")).toBe("edition");
    for (const bad of ["eoo:edition:ask:k", "eoo:look-draft:x", "__proto__", "eoo:owner", "eoo:edition:", `eoo:edition:${"a".repeat(161)}`, "eoo:edition:a b", "eoo:arrive"]) {
      expect(keyKind(bad)).toBeNull();
    }
  });

  it("lists a browser's synced entries only, leaving out what the server would refuse for size", () => {
    const listing: [string, string][] = [
      ["eoo:owner", "u"],
      ["eoo:edition:b", "{}"],
      ["eoo:edition:ask:k", "{}"],
      ["eoo:edition:big", "x".repeat(16 * 1024 + 1)],
      ["eoo:current", "b"],
    ];
    expect(syncedEntries(listing)).toEqual([
      { key: "eoo:current", value: "b" },
      { key: "eoo:edition:b", value: "{}" },
    ]);
  });
});

describe("the marker cases at sign-in", () => {
  it("tells this account's browser, another account's leftovers, and an anonymous library apart", () => {
    expect(markerCase("user-a", "user-a")).toBe("same-account");
    expect(markerCase("user-a", "user-b")).toBe("other-account");
    expect(markerCase(null, "user-b")).toBe("anonymous-library");
    expect(markerCase("", "user-b")).toBe("anonymous-library");
  });

  it("pushes for the same account and an anonymous library, and for another account deletes first and never pushes", () => {
    expect(planSync("user-a", "user-a")).toEqual({ deleteLocalFirst: false, push: true });
    expect(planSync(null, "user-a")).toEqual({ deleteLocalFirst: false, push: true });
    expect(planSync("user-a", "user-b")).toEqual({ deleteLocalFirst: true, push: false });
  });
});

describe("what the browser takes from the server after a push", () => {
  const rows: [string, string, string | null, string, string | null, boolean][] = [
    ["newer server edition", "eoo:edition:x", edition(100), edition(200), null, true],
    ["older server edition", "eoo:edition:x", edition(300), edition(200), null, false],
    ["tied edition keeps the server's", "eoo:edition:x", edition(200, { beat: 1 }), edition(200, { beat: 2 }), null, true],
    ["a key the browser lacks", "eoo:edition:x", null, edition(200), null, true],
    ["the same value", "eoo:current", "a", "a", "a", false],
    ["a greater server counter", "eoo:next-number", "414", "420", null, true],
    ["a lesser server counter", "eoo:next-number", "420", "414", null, false],
    ["current, unchanged here since the push", "eoo:current", "a", "b", "a", true],
    ["current, changed here since the push", "eoo:current", "c", "b", "a", false],
    ["whole-chapter, changed here since the push", "eoo:whole-chapter", "1", "", "", false],
  ];
  it.each(rows)("%s", (_name, key, local, server, pushed, take) => {
    expect(shouldTakeServer(key, local, server, pushed)).toBe(take);
  });
});

describe("pushing a library", () => {
  it("refuses an anonymous caller and writes nothing", async () => {
    session.user = null;
    expect(await actions.pushLibrary([{ key: "eoo:current", value: "a" }])).toMatchObject({ ok: false });
    expect(await actions.pullLibrary()).toMatchObject({ ok: false });
    expect(await actions.forgetLibraryKey("eoo:current")).toMatchObject({ ok: false });
    expect(await rowCount()).toBe(0);
  });

  it("refuses a bad key, a bad value or too many entries as a whole, writing nothing", async () => {
    const good = { key: "eoo:edition:fine", value: edition(Date.now()) };
    const farFuture = Date.UTC(3000, 0, 1);
    const bad: [string, { key: string; value: string }[]][] = [
      ["an ask record", [{ key: "eoo:edition:ask:k", value: edition(1) }]],
      ["a look draft", [{ key: "eoo:look-draft:x", value: "{}" }]],
      ["a prototype key", [{ key: "__proto__", value: "{}" }]],
      ["a 17 KB value", [{ key: "eoo:edition:big", value: edition(1, { background: "x".repeat(17 * 1024) }) }]],
      ["501 entries", Array.from({ length: 501 }, (_, i) => ({ key: `eoo:edition:e${i}`, value: edition(1) }))],
      ["a key twice", [good, good]],
      ["an edition that is not JSON", [{ key: "eoo:edition:x", value: "not json" }]],
      ["an edition that is not an object", [{ key: "eoo:edition:x", value: "[1]" }]],
      ["a long string field", [{ key: "eoo:edition:x", value: edition(1, { title: "x".repeat(2049) }) }]],
      ["more than 200 choices", [{ key: "eoo:edition:x", value: edition(1, { made: Array.from({ length: 201 }, () => "a") }) }]],
      ["a story id that is no UUID", [{ key: "eoo:edition:x", value: edition(1, { storyId: "nope" }) }]],
      ["a counter out of range", [{ key: "eoo:next-number", value: "1000001" }]],
      ["a counter that is no integer", [{ key: "eoo:next-number", value: "4.5" }]],
      ["a current slug with a slash", [{ key: "eoo:current", value: "a/b" }]],
      ["a whole-chapter value that is neither", [{ key: "eoo:whole-chapter", value: "yes" }]],
      ["one bad entry beside a good one", [good, { key: "eoo:look-draft:x", value: "{}" }]],
    ];
    for (const [name, entries] of bad) {
      const result = await actions.pushLibrary(entries);
      expect(result, name).toMatchObject({ ok: false });
    }
    expect(await rowCount()).toBe(0);
    expect(farFuture).toBeGreaterThan(Date.now());
  });

  it("stores an edition without keys it does not know, and pulls back exactly what it holds", async () => {
    const storyId = randomUUID();
    const value = edition(1000, { storyId, made: ["a"], injected: "<script>", ask: undefined });
    expect(await actions.pushLibrary([{ key: "eoo:edition:the-fall", value }, { key: "eoo:current", value: "the-fall" }, { key: "eoo:whole-chapter", value: "" }])).toEqual({ ok: true });

    const pulled = await actions.pullLibrary();
    const held = pulled.ok ? Object.fromEntries(pulled.entries.map((e) => [e.key, e.value])) : {};
    expect(Object.keys(held)).toEqual(["eoo:current", "eoo:edition:the-fall", "eoo:whole-chapter"]);
    expect([held["eoo:current"], held["eoo:whole-chapter"]]).toEqual(["the-fall", ""]);
    expect(JSON.parse(held["eoo:edition:the-fall"])).toEqual({ title: "A title", number: 413, readAt: 1000, storyId, made: ["a"] });
    const row = await testDb.db.selectFrom("reader_store").select("read_at").where("key", "=", "eoo:edition:the-fall").executeTakeFirstOrThrow();
    expect(Number(row.read_at)).toBe(1000);
  });

  it("clamps a forged readAt to five minutes from now, so a later honest save can still win", async () => {
    const before = Date.now();
    expect(await actions.pushLibrary([{ key: "eoo:edition:pinned", value: edition(Date.UTC(3000, 0, 1)) }])).toEqual({ ok: true });
    const row = await testDb.db.selectFrom("reader_store").select(["read_at", "value"]).where("key", "=", "eoo:edition:pinned").executeTakeFirstOrThrow();
    const readAt = Number(row.read_at);
    expect(readAt).toBeGreaterThanOrEqual(before + 5 * 60 * 1000);
    expect(readAt).toBeLessThanOrEqual(Date.now() + 5 * 60 * 1000);
    expect(JSON.parse(row.value).readAt).toBe(readAt);
  });

  it("never writes another user's rows and keeps each user's library apart", async () => {
    await actions.pushLibrary([{ key: "eoo:edition:mine", value: edition(1) }]);
    signInAs("user-b");
    await actions.pushLibrary([{ key: "eoo:edition:theirs", value: edition(1) }]);
    expect(Object.keys(await stored("user-a"))).toEqual(["eoo:edition:mine"]);
    expect(Object.keys(await stored("user-b"))).toEqual(["eoo:edition:theirs"]);
    const pulled = await actions.pullLibrary();
    expect(pulled.ok && pulled.entries.map((e) => e.key)).toEqual(["eoo:edition:theirs"]);
  });
});

describe("merging a push into what the server holds", () => {
  it("lets the newer edition win, keeps the server's on a tie, and keeps the newer when an older one arrives", async () => {
    const key = "eoo:edition:merge";
    await actions.pushLibrary([{ key, value: edition(2000, { chapter: 2 }) }]);

    await actions.pushLibrary([{ key, value: edition(1000, { chapter: 1 }) }]);
    expect(JSON.parse((await stored("user-a"))[key]).chapter).toBe(2);

    await actions.pushLibrary([{ key, value: edition(2000, { chapter: 9 }) }]);
    expect(JSON.parse((await stored("user-a"))[key]).chapter).toBe(2);

    await actions.pushLibrary([{ key, value: edition(3000, { chapter: 3 }) }]);
    expect(JSON.parse((await stored("user-a"))[key]).chapter).toBe(3);
  });

  it("keeps the greatest edition number, and the last write of current and whole-chapter", async () => {
    await actions.pushLibrary([{ key: "eoo:next-number", value: "420" }, { key: "eoo:current", value: "first" }, { key: "eoo:whole-chapter", value: "1" }]);
    await actions.pushLibrary([{ key: "eoo:next-number", value: "415" }, { key: "eoo:current", value: "second" }, { key: "eoo:whole-chapter", value: "" }]);
    expect(await stored("user-a")).toEqual({ "eoo:next-number": "420", "eoo:current": "second", "eoo:whole-chapter": "" });
    await actions.pushLibrary([{ key: "eoo:next-number", value: "500" }]);
    expect((await stored("user-a"))["eoo:next-number"]).toBe("500");
  });

  it("forgets one key of the caller's own and refuses a key that is not the library's", async () => {
    await actions.pushLibrary([{ key: "eoo:edition:gone", value: edition(1) }, { key: "eoo:edition:kept", value: edition(1) }]);
    signInAs("user-b");
    await actions.pushLibrary([{ key: "eoo:edition:gone", value: edition(1) }]);

    expect(await actions.forgetLibraryKey("eoo:edition:gone")).toEqual({ ok: true });
    expect(await actions.forgetLibraryKey("eoo:edition:ask:k")).toMatchObject({ ok: false });
    expect(Object.keys(await stored("user-b"))).toEqual([]);
    expect(Object.keys(await stored("user-a")).sort()).toEqual(["eoo:edition:gone", "eoo:edition:kept"]);
  });
});

describe("the per-user caps", () => {
  const seed = (userId: string, rows: number, bytes: number) =>
    sql`insert into reader_store (user_id, key, value) select ${userId}, 'eoo:edition:seed' || i, repeat('x', ${bytes}) from generate_series(1, ${rows}) i`.execute(testDb.db);

  it("refuses a new key past 2,000, leaves the rows as they were, and still accepts an update of a key it holds", async () => {
    await seed("user-a", 2000, 10);
    const result = await actions.pushLibrary([{ key: "eoo:edition:one-more", value: edition(1) }]);
    expect(result).toMatchObject({ ok: false });
    expect(await rowCount("user-a")).toBe(2000);
    expect((await stored("user-a"))["eoo:edition:seed1"]).toBe("x".repeat(10));

    expect(await actions.pushLibrary([{ key: "eoo:edition:seed1", value: edition(1) }])).toEqual({ ok: true });
    expect(await rowCount("user-a")).toBe(2000);
  });

  it("refuses a push past 5 MB in all, and counts only the caller's own rows", async () => {
    await seed("user-a", 320, 16 * 1024);
    const before = await stored("user-a");
    expect(await actions.pushLibrary([{ key: "eoo:edition:more", value: edition(1, { background: "y".repeat(2000) }) }])).toMatchObject({ ok: false });
    expect(await stored("user-a")).toEqual(before);

    signInAs("user-b");
    expect(await actions.pushLibrary([{ key: "eoo:edition:more", value: edition(1) }])).toEqual({ ok: true });
  });
});
