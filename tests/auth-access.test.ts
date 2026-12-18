// docs/AUTH.md section 7, tests 1-12, 27, 28: who may open or change a world, a book or a build. Pages are async server
// components, called as functions with the request's params; the reader is whatever the test says it is.
import { confirmFixtureBook } from "./rights-fixture";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { show, type Load } from "./show-page";
import { createTestDb } from "./test-db";

type TestReader = { id: string; kind: "user"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };

const mocked = vi.hoisted(() => ({
  reader: null as unknown,
  scheduled: 0,
  resumed: [] as string[],
  drafted: 0,
  revealed: 0,
  textReads: 0,
  ready: new Map<string, { rating: string | null; readyAt: Date | null }>(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next/server", () => ({
  after: () => void mocked.scheduled++,
  connection: async () => {},
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/headers", async (original) => ({ ...(await original<typeof import("next/headers")>()), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/src/viewer/queries", async (original) => {
  const real = await original<typeof import("@/src/viewer/queries")>();
  return { ...real, getDivisionBody: (...args: Parameters<typeof real.getDivisionBody>) => (mocked.textReads++, real.getDivisionBody(...args)) };
});
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));
vi.mock("@/src/builder/job", async (original) => ({
  ...(await original<typeof import("@/src/builder/job")>()),
  resumeIfIdle: async (_db: unknown, id: string) => void mocked.resumed.push(id),
}));
vi.mock("@/src/story/service", async () => ({ refillPool: vi.fn(), storyDb: (await import("@/src/viewer/queries")).viewerDb }));
vi.mock("@/src/looks/draft", () => ({
  draftLooks: async () => {
    mocked.drafted++;
    return { drafts: { candidates: [], dropped: [] } };
  },
  draftWorldLooks: async (_db: unknown, _worldId: string, options?: { onAdmitted?: () => Promise<void> }) => {
    await options?.onAdmitted?.();
    mocked.drafted++;
    return { drafts: { candidates: [], dropped: [] } };
  },
  draftOffer: async () => ({ available: true, model: "openai/gpt-6-luna", expectedCost: "about half a cent" }),
  DRAFT_INTERACTIVE_MS: 120_000,
}));
vi.mock("@/src/looks/store", async (original) => ({ ...(await original<typeof import("@/src/looks/store")>()), writeLookDrafts: async () => {} }));
vi.mock("@/app/bench/runs", async (original) => ({
  ...(await original<typeof import("@/app/bench/runs")>()),
  findRun: async () => {
    mocked.revealed++;
    return null;
  },
}));
vi.mock("@/src/world/ready", async (original) => {
  const real = await original<typeof import("@/src/world/ready")>();
  return { ...real, readiness: async (_db: unknown, id: string) => mocked.ready.get(id) ?? { rating: null, readyAt: null } };
});

const NOT_FOUND = "NEXT_NOT_FOUND";
const KEY_MESSAGE = "Add your own key in Settings to do this.";
const EDITING_OFF = "Editing is switched off on this server.";
const noReader = null;
const user = (id: string, flags: Partial<Pick<TestReader, "isSuperadmin" | "isAuthor" | "canBuildOnSiteKeys">> = {}): TestReader => ({ id, kind: "user", isSuperadmin: false, isAuthor: true, canBuildOnSiteKeys: false, ...flags });

const saved = { DATABASE_URL: process.env.DATABASE_URL, WORLD_EDITING: process.env.WORLD_EDITING, PLATES_DIR: process.env.PLATES_DIR };
const platesDir = mkdtempSync(path.join(tmpdir(), "plates-"));

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: typeof testDb.db;

// Everyone and everything the tests share. A and B are plain users; C may build on the site's keys; ADM is an admin.
const ids = { A: "userA", B: "userB", C: "userC", ADM: "userAdm" };
const worlds = { A: randomUUID(), B: randomUUID(), C: randomUUID(), orphan: randomUUID(), open: randomUUID() };
const works = { open: "", A: "", B: "", C: "", orphan: "" };
const jobs = { A: randomUUID(), B: randomUUID(), C: randomUUID() };
const proposalB = randomUUID();
const someId = randomUUID();
const raw = readFileSync("fixtures/books/synthetic-small.txt", "utf8");

const as = (who: TestReader | null) => void (mocked.reader = who);
const A = () => as(user(ids.A));
const B = () => as(user(ids.B));
const ADM = () => as(user(ids.ADM, { isSuperadmin: true, canBuildOnSiteKeys: true }));

const form = (fields: Record<string, string | File>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

const count = async (table: "build_job" | "work" | "builder_run" | "model_call" | "operation") =>
  Number((await db.selectFrom(table).select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);

const pageProps = (params: Record<string, string>, searchParams: Record<string, string> = {}) => ({ params: Promise.resolve(params), searchParams: Promise.resolve(searchParams) });

const pagesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? pagesUnder(full) : name === "page.tsx" ? [full] : [];
  });
/** Every page of a world, found on disk so that one added later is held to the same test. */
const worldPages: [string, Load][] = pagesUnder("app/worlds/[worldId]").map((file) => [file, () => import(/* @vite-ignore */ path.resolve(file))]);

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
  process.env.DATABASE_URL = testDb.url;
  process.env.PLATES_DIR = platesDir;
  process.env.WORLD_EDITING = "on";

  for (const [key, id] of Object.entries(ids)) {
    await db.insertInto("auth_user").values({ id, name: key, email: `${key.toLowerCase()}@example.com`, role: key === "ADM" ? "superadmin" : "author", site_keys: key === "C" }).execute();
  }
  const { ingestBook } = await import("@/src/corpus/store");
  works.open = (await ingestBook(db, { raw, slug: "open-book", rightsBasis: "public_domain_us" })).workId;
  works.A = (await ingestBook(db, { raw: `${raw}\nA`, slug: "a-book", rightsBasis: "uploader_confirmed", ownerId: ids.A })).workId;
  works.B = (await ingestBook(db, { raw: `${raw}\nB`, slug: "b-book", rightsBasis: "uploader_confirmed", ownerId: ids.B })).workId;
  works.C = (await ingestBook(db, { raw: `${raw}\nC`, slug: "c-book", rightsBasis: "uploader_confirmed", ownerId: ids.C })).workId;
  works.orphan = (await ingestBook(db, { raw: `${raw}\nO`, slug: "orphan-book", rightsBasis: "uploader_confirmed" })).workId;
  for (const workId of Object.values(works)) await confirmFixtureBook(db, workId);

  const world = async (id: string, name: string, owner: string | null, workId: string) => {
    await db.insertInto("world").values({ id, name, owner_id: owner }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  };
  await world(worlds.A, "Alpha's World", ids.A, works.A);
  await world(worlds.B, "Bravo's World", ids.B, works.B);
  await world(worlds.C, "Charlie's World", ids.C, works.C);
  await world(worlds.orphan, "Nobody's World", null, works.orphan);
  await world(worlds.open, "Open World", null, works.open);

  for (const [key, owner] of [["A", works.A], ["B", works.B], ["C", works.C]] as const) {
    await db.insertInto("build_job").values({ id: jobs[key], work_id: owner, status: "queued", cap_usd: "2.00", rights_answer: "wrote_it" }).execute();
  }
  const runId = randomUUID();
  await db.insertInto("builder_run").values({ id: runId, world_id: worlds.B, stage: "edit", params: "{}" }).execute();
  await db.insertInto("proposal").values({ id: proposalB, run_id: runId, world_id: worlds.B, stage: "edit", unit: "x", payload: "{}", status: "pending" }).execute();
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await testDb.drop();
});

beforeEach(() => {
  process.env.WORLD_EDITING = "on";
  as(noReader);
  Object.assign(mocked, { scheduled: 0, resumed: [], drafted: 0, revealed: 0 });
  mocked.ready.clear();
});

describe("1. another user's world, on every page of it", () => {
  const params = (worldId: string) => ({ worldId, entityId: someId, a: someId, b: randomUUID() });

  it("finds the pages to check by looking, so a new one is covered", () => {
    expect(worldPages.length).toBeGreaterThan(15);
  });

  it.each(worldPages.map(([file, load]) => [file.replace("app/worlds/[worldId]", "").replace("/page.tsx", "") || "(world)", load] as const))(
    "answers 404 on %s to a user who does not own it, exactly as for an id that is nothing",
    async (_, load) => {
      B();
      await expect(show(load, pageProps(params(worlds.A)))).rejects.toThrow(NOT_FOUND);
      await expect(show(load, pageProps(params(randomUUID())))).rejects.toThrow(NOT_FOUND);
      as(noReader);
      await expect(show(load, pageProps(params(worlds.A)))).rejects.toThrow(NOT_FOUND);
    },
  );

  it("lets the owner past the check (the page may then find nothing of its own to show)", async () => {
    const [, home] = worldPages.find(([file]) => file.endsWith("[worldId]/page.tsx"))!;
    A();
    await expect(show(home, pageProps(params(worlds.A)))).resolves.toContain("Alpha");
  });

  it("lists only a user's own worlds and unfinished books, and an admin's list is everyone's", async () => {
    const { visibleBuilds, visibleWorlds } = await import("@/src/auth/access");
    A();
    expect((await visibleWorlds()).map((w) => w.id)).toEqual([worlds.A]);
    expect((await visibleBuilds()).map((b) => b.id)).toEqual([jobs.A]);
    B();
    expect((await visibleWorlds()).map((w) => w.id)).toEqual([worlds.B]);
    ADM();
    expect((await visibleWorlds()).map((w) => w.id).sort()).toEqual(Object.values(worlds).sort());
    expect((await visibleBuilds()).map((b) => b.id).sort()).toEqual(Object.values(jobs).sort());
    as(noReader);
    await expect(visibleWorlds()).rejects.toThrow(NOT_FOUND);
  });

  it("gives a world its book's owner, in the transaction that makes it", async () => {
    const { createWorldFor } = await import("@/src/builder/job/stages");
    const owned = await createWorldFor(db, works.A);
    const nobody = await createWorldFor(db, works.orphan);
    const rows = await db.selectFrom("world").select(["id", "owner_id"]).where("id", "in", [owned, nobody]).execute();
    expect(Object.fromEntries(rows.map((r) => [r.id, r.owner_id]))).toEqual({ [owned]: ids.A, [nobody]: null });
  });
});

describe("2. a world nobody owns", () => {
  it("is the admin's alone, on its page and to the edit action", async () => {
    const [, home] = worldPages.find(([file]) => file.endsWith("[worldId]/page.tsx"))!;
    const { edit } = await import("@/app/worlds/actions");
    const rename = form({ worldId: worlds.orphan, intent: "rename", entityId: someId, name: "Z" });
    A();
    await expect(show(home, pageProps({ worldId: worlds.orphan }))).rejects.toThrow(NOT_FOUND);
    expect(await edit(null, rename)).toEqual({ ok: false, error: "We can't find this world." });
    ADM();
    await expect(show(home, pageProps({ worldId: worlds.orphan }))).resolves.toContain("Nobody");
    expect(await edit(null, rename)).not.toEqual({ ok: false, error: "We can't find this world." });
  });
});

/** Every author action, called as the current reader would; each must be refused with nothing written and no work scheduled. */
async function everyAuthorActionIsRefused() {
  const actions = await import("@/app/worlds/actions");
  const books = await import("@/app/worlds/book-actions");
  const ready = await import("@/app/worlds/ready-actions");
  const world = { worldId: worlds.A };
  const file = new File([raw], "book.txt");
  const before = [await count("build_job"), await count("work"), await count("builder_run"), await count("model_call"), await count("operation")];

  const results = [
    await actions.edit(null, form({ ...world, intent: "rename", entityId: someId, name: "Z" })),
    await actions.ask(null, form({ ...world, instruction: "Rename someone." })),
    await actions.answer({ ...world, proposalId: someId, answer: { kind: "keep" } }),
    await actions.keepAsRead({ ...world, ids: [someId] }),
    await actions.takeBack({ ...world, undo: { decisions: [] } }),
    await actions.notQuite(null, form({ ...world, entityId: someId, kind: "character", field: "x", feeling: "y" })),
    await books.suggest(null, form({ file })),
    await books.bringIn(null, form({ file, rights: "wrote_it", title: "Mine" })),
    await books.startReading(null, form({ workId: works.A, rights: "wrote_it", cap: "1" })),
    await books.answerBuild(null, form({ jobId: jobs.A, intent: "stop" })),
    await ready.chooseRating(null, form({ ...world, rating: "teens" })),
    await ready.markWorldReady(null, form(world)),
    await ready.takeOffShelf(null, form(world)),
    await ready.publishVersion(null, form({ ...world, label: "A version" })),
    await ready.rollBackToVersion(null, form({ ...world, version: "1" })),
    await ready.setDiscoveryListing(null, form({ ...world, listed: "on" })),
  ];
  const refused = (result: unknown) => typeof result === "object" && result !== null && ("error" in result || (result as { ok?: unknown }).ok === false);
  for (const result of results) expect(refused(result), JSON.stringify(result)).toBe(true);
  expect([await count("build_job"), await count("work"), await count("builder_run"), await count("model_call"), await count("operation")]).toEqual(before);
  expect(mocked.scheduled).toBe(0);
}

describe("3. nobody signed in", () => {
  it("is refused by every author action, with nothing written and no work scheduled", everyAuthorActionIsRefused);
});

describe("3b. a reader, who is not an author", () => {
  const reader = () => as(user(ids.A, { isAuthor: false }));
  const params = { worldId: worlds.A, entityId: someId, a: someId, b: randomUUID() };

  it("is refused every author action even on a world and book that were once their own", async () => {
    reader();
    await everyAuthorActionIsRefused();
  });

  it.each(worldPages.map(([file, load]) => [file.replace("app/worlds/[worldId]", "").replace("/page.tsx", "") || "(world)", load] as const))(
    "gets 404 on %s of a world they own",
    async (_, load) => {
      reader();
      await expect(show(load, pageProps(params))).rejects.toThrow(NOT_FOUND);
    },
  );

  it("gets 404 on the list, the way to bring a book in, the book's check and the build's page, and sees no worlds or builds", async () => {
    const { visibleBuilds, visibleWorlds } = await import("@/src/auth/access");
    reader();
    for (const [load, props] of [
      [() => import("@/app/worlds/page"), {}],
      [() => import("@/app/worlds/new/page"), {}],
      [() => import("@/app/worlds/new/[workId]/page"), pageProps({ workId: works.A })],
      [() => import("@/app/worlds/reading/[jobId]/page"), pageProps({ jobId: jobs.A })],
    ] as const) {
      await expect(show(load as Load, props)).rejects.toThrow(NOT_FOUND);
    }
    await expect(visibleWorlds()).rejects.toThrow(NOT_FOUND);
    expect(await visibleBuilds().catch((e: Error) => e.message)).toBe(NOT_FOUND);
    expect(mocked.resumed).toEqual([]);
  });

  it("is sent none of the builder's masthead, headings or links: the layout stops them before any page is read", async () => {
    const layout = () => import("@/app/worlds/layout");
    reader();
    await expect(show(layout, { children: "BUILDER CHROME" })).rejects.toThrow(NOT_FOUND);
    as(noReader);
    await expect(show(layout, { children: "BUILDER CHROME" })).rejects.toThrow(NOT_FOUND);
    A();
    await expect(show(layout, { children: "BUILDER CHROME" })).resolves.toContain("BUILDER CHROME");
  });

  it("cannot read the manuscript of their own uploaded book on the author's source page", async () => {
    reader();
    const { authorizeWork } = await import("@/src/auth/access");
    expect(await authorizeWork(works.A, "view")).toMatchObject({ ok: false });
  });

  it("is an author again the moment the role says so", async () => {
    const [, home] = worldPages.find(([file]) => file.endsWith("[worldId]/page.tsx"))!;
    A();
    await expect(show(home, pageProps({ worldId: worlds.A }))).resolves.toContain("Alpha");
  });
});

describe("4. editing switched off", () => {
  it("refuses an owner's edit in words, and opens only a world built wholly from public books, to anyone", async () => {
    const [, home] = worldPages.find(([file]) => file.endsWith("[worldId]/page.tsx"))!;
    const { edit } = await import("@/app/worlds/actions");
    delete process.env.WORLD_EDITING;
    A();
    await expect(show(home, pageProps({ worldId: worlds.A }))).rejects.toThrow(NOT_FOUND);
    expect(await edit(null, form({ worldId: worlds.A, intent: "rename", entityId: someId, name: "Z" }))).toEqual({ ok: false, error: EDITING_OFF });
    as(noReader);
    await expect(show(home, pageProps({ worldId: worlds.open }))).resolves.toContain("Open World");
    expect(await edit(null, form({ worldId: worlds.open, intent: "rename", entityId: someId, name: "Z" }))).toEqual({ ok: false, error: EDITING_OFF });
  });
});

describe("5 and 6. watching a build", () => {
  const reading = () => import("@/app/worlds/reading/[jobId]/page");

  it("is 404 to another user, and starts nothing", async () => {
    B();
    await expect(show(reading, pageProps({ jobId: jobs.A }))).rejects.toThrow(NOT_FOUND);
    expect(mocked.resumed).toEqual([]);
    expect((await db.selectFrom("build_job").select("lease_until").where("id", "=", jobs.A).executeTakeFirstOrThrow()).lease_until).toBeNull();
  });

  it("shows its owner the page but, without a key to pay with, does not set paid work going, and says so", async () => {
    A();
    const text = await show(reading, pageProps({ jobId: jobs.A }));
    expect(text).toContain(KEY_MESSAGE);
    expect(mocked.resumed).toEqual([]);
  });

  it("sets it going for an owner who may pay with the site's keys", async () => {
    as(user(ids.C, { canBuildOnSiteKeys: true }));
    const text = await show(reading, pageProps({ jobId: jobs.C }));
    expect(text).not.toContain(KEY_MESSAGE);
    expect(mocked.resumed).toEqual([jobs.C]);
  });
});

describe("7. an owner with no key to pay with", () => {
  it("is refused every paid action with the key message, and nothing is made or spent", async () => {
    const actions = await import("@/app/worlds/actions");
    const books = await import("@/app/worlds/book-actions");
    const ready = await import("@/app/worlds/ready-actions");
    A();
    const before = [await count("build_job"), await count("builder_run"), await count("model_call")];
    const results = [
      await books.startReading(null, form({ workId: works.A, rights: "wrote_it", cap: "1" })),
      await actions.ask(null, form({ worldId: worlds.A, instruction: "Rename someone." })),
      await actions.notQuite(null, form({ worldId: worlds.A, entityId: someId, kind: "character", field: "x", feeling: "y" })),
      await ready.markWorldReady(null, form({ worldId: worlds.A })),
      await books.answerBuild(null, form({ jobId: jobs.A, intent: "carry-on", fromCap: "2", toCap: "3", status: "paused" })),
      await books.answerBuild(null, form({ jobId: jobs.A, intent: "try-again" })),
    ];
    for (const result of results) expect(result).toMatchObject({ error: KEY_MESSAGE });
    expect([await count("build_job"), await count("builder_run"), await count("model_call")]).toEqual(before);
    expect(mocked.scheduled).toBe(0);
  });

  it("may still stop its own build, which spends nothing", async () => {
    const { answerBuild } = await import("@/app/worlds/book-actions");
    A();
    expect(await answerBuild(null, form({ jobId: jobs.A, intent: "stop" }))).toBeNull();
    expect((await db.selectFrom("build_job").select("status").where("id", "=", jobs.A).executeTakeFirstOrThrow()).status).toBe("stopped");
    await db.updateTable("build_job").set({ status: "queued", finished_at: null }).where("id", "=", jobs.A).execute();
  });

  it("is let through by the site's keys or its own", async () => {
    const { authorizeWork } = await import("@/src/auth/access");
    as(user(ids.C, { canBuildOnSiteKeys: true }));
    expect((await authorizeWork(works.C, "spend")).ok).toBe(true);
    as(user(ids.C));
    expect(await authorizeWork(works.C, "spend")).toMatchObject({ ok: false, reason: "needs_key", message: KEY_MESSAGE });
  });
});

describe("8. somebody else's book and build", () => {
  it("are not found, and the build is untouched", async () => {
    const books = await import("@/app/worlds/book-actions");
    A();
    expect(await books.startReading(null, form({ workId: works.B, rights: "wrote_it", cap: "1" }))).toEqual({ error: "We can't find this book." });
    expect(await books.answerBuild(null, form({ jobId: jobs.B, intent: "stop" }))).toEqual({ error: "We can't find this reading." });
    expect((await db.selectFrom("build_job").select("status").where("id", "=", jobs.B).executeTakeFirstOrThrow()).status).toBe("queued");
    const check = await import("@/app/worlds/new/[workId]/page");
    await expect(show(async () => check, pageProps({ workId: works.B }))).rejects.toThrow(NOT_FOUND);
  });
});

describe("9. a proposal of another world", () => {
  it("is not answered or decided from a world of one's own, nor by naming its world", async () => {
    const actions = await import("@/app/worlds/actions");
    A();
    expect(await actions.answer({ worldId: worlds.B, proposalId: proposalB, answer: { kind: "leave" } })).toEqual({ ok: false, error: "We can't find this world." });
    expect(await actions.answer({ worldId: worlds.A, proposalId: proposalB, answer: { kind: "leave" } })).toMatchObject({ ok: false });
    expect(await actions.edit(null, form({ worldId: worlds.A, intent: "reject", proposalId: proposalB }))).toMatchObject({ ok: false });
    expect(await actions.edit(null, form({ worldId: worlds.B, intent: "reject", proposalId: proposalB }))).toEqual({ ok: false, error: "We can't find this world." });
    expect((await db.selectFrom("proposal").select("status").where("id", "=", proposalB).executeTakeFirstOrThrow()).status).toBe("pending");
  });
});

describe("10. the same file, brought in by two people", () => {
  it("makes each their own book and tells neither about the other's", async () => {
    const { bringIn } = await import("@/app/worlds/book-actions");
    const file = () => new File([`${raw}\nshared`], "shared.txt");
    const redirected = async (who: string, title: string) => {
      as(user(who));
      const result = await bringIn(null, form({ file: file(), rights: "wrote_it", title })).then(
        (r) => r,
        (e: Error) => e.message,
      );
      return result;
    };

    const first = await redirected(ids.B, "Bee Secret Title");
    const bWork = (await db.selectFrom("work").select("id").where("owner_id", "=", ids.B).where("title", "=", "Bee Secret Title").executeTakeFirstOrThrow()).id;
    expect(first).toMatch(`NEXT_REDIRECT /worlds/new/${bWork}`);

    const second = await redirected(ids.A, "Ay Title");
    expect(second).toMatch(/^NEXT_REDIRECT \/worlds\/new\//);
    expect(second).not.toContain(bWork);
    const aWork = (await db.selectFrom("work").select(["id", "owner_id"]).where("title", "=", "Ay Title").executeTakeFirstOrThrow());
    expect(aWork.owner_id).toBe(ids.A);

    // The same file again, as A: A's own copy is named, and only A's.
    const again = await bringIn(null, form({ file: file(), rights: "wrote_it", title: "Ay Title" }));
    expect(again).toMatchObject({ goOn: `/worlds/new/${aWork.id}` });
    expect(JSON.stringify(again)).not.toContain("Bee Secret Title");
    expect(JSON.stringify(again)).not.toContain(bWork);

    // A third person who picks B's own title gets a slug of their own, and B's work is not handed over.
    const third = await redirected(ids.C, "Bee Secret Title");
    expect(third).not.toContain(bWork);
    const copies = await db.selectFrom("work").select(["slug", "owner_id"]).where("title", "in", ["Bee Secret Title", "Ay Title"]).execute();
    expect(copies.map((c) => c.owner_id).sort()).toEqual([ids.A, ids.B, ids.C]);
    expect(new Set(copies.map((c) => c.slug)).size).toBe(3);
  });
});

describe("letting search engines list a world's samples", () => {
  it("is the world's author's to choose, or the superadmin's, and refused to anyone else in the words for a world that is nothing", async () => {
    const { setDiscoveryListing } = await import("@/app/worlds/ready-actions");
    const { DISCOVERY_NEEDS_PUBLIC } = await import("@/src/publishing/messages");
    const generation = String((await db.selectFrom("world").select("guest_edition_generation").where("id", "=", worlds.A).executeTakeFirstOrThrow()).guest_edition_generation);
    const choose = () => setDiscoveryListing(null, form({ worldId: worlds.A, listed: "on", generation }));
    const nothing = { ok: false, error: "We can't find this world." };
    const saved = process.env.PUBLIC_DISCOVERY;
    try {
      B();
      expect(await choose()).toEqual(nothing);
      as(user(ids.A, { isAuthor: false }));
      expect(await choose()).toEqual(nothing);
      as(noReader);
      expect(await choose()).toEqual(nothing);
      process.env.PUBLIC_DISCOVERY = "on";
      A();
      expect(await choose()).toEqual({ ok: false, error: DISCOVERY_NEEDS_PUBLIC });
      ADM();
      expect(await choose()).toEqual({ ok: false, error: DISCOVERY_NEEDS_PUBLIC });
      delete process.env.PUBLIC_DISCOVERY;
      A();
      expect(await choose()).toEqual({ ok: false, error: "Letting search engines list stories is switched off on this server." });
    } finally {
      if (saved === undefined) delete process.env.PUBLIC_DISCOVERY;
      else process.env.PUBLIC_DISCOVERY = saved;
    }
  });
});

describe("11 and 12. a book's own text", () => {
  const source = () => import("@/app/works/[slug]/[division]/page");
  const where = async (slug: string) => {
    const division = await db.selectFrom("division").select("address").where("address", "like", `${slug}/%`).orderBy("position").executeTakeFirstOrThrow();
    return { slug, division: division.address.slice(slug.length + 1) };
  };

  it("is served to its owner and an admin only, unless it is public domain", async () => {
    const mine = await where("b-book");
    const open = await where("open-book");
    for (const nobody of [noReader, user(ids.A)]) {
      as(nobody);
      await expect(show(source, pageProps(mine))).rejects.toThrow(NOT_FOUND);
      await expect(show(source, pageProps(open))).resolves.toBeTypeOf("string");
    }
    B();
    await expect(show(source, pageProps(mine))).resolves.toBeTypeOf("string");
    ADM();
    await expect(show(source, pageProps(mine))).resolves.toBeTypeOf("string");
  });

  it("reads no block or neighbouring chapter for someone who may not see it", async () => {
    const mine = await where("b-book");
    mocked.textReads = 0;
    for (const nobody of [noReader, user(ids.A)]) {
      as(nobody);
      await expect(show(source, pageProps(mine))).rejects.toThrow(NOT_FOUND);
    }
    expect(mocked.textReads).toBe(0);
    B();
    await show(source, pageProps(mine));
    expect(mocked.textReads).toBe(1);
  });

  it("with editing off, shows only a public-domain book", async () => {
    delete process.env.WORLD_EDITING;
    B();
    await expect(show(source, pageProps(await where("b-book")))).rejects.toThrow(NOT_FOUND);
    await expect(show(source, pageProps(await where("open-book")))).resolves.toBeTypeOf("string");
  });

  it("marks and names a world only for someone who may open that world", async () => {
    const open = await where("open-book");
    A();
    const mine = await show(source, pageProps(open, { world: worlds.A, entity: someId }));
    expect(mine).toContain("Alpha's World");
    const theirs = await show(source, pageProps(open, { world: worlds.B, entity: someId }));
    expect(theirs).not.toContain("Bravo");
    expect(theirs).not.toContain(worlds.B);
  });
});

describe("27. the owner's own pages", () => {
  it("are 404 to anyone but an admin: the house's look editor, the bench and what each does", async () => {
    const looks = () => import("@/app/looks/[world]/page");
    const bench = () => import("@/app/bench/page");
    const { draftKitsAction } = await import("@/app/looks/[world]/actions");
    const { revealRun } = await import("@/app/bench/actions");
    // A world nobody owns is the house's, as the two sample worlds are.
    const draft = form({ worldId: worlds.orphan, text: "" });

    for (const nobody of [noReader, user(ids.A)]) {
      as(nobody);
      await expect(show(looks, pageProps({ world: "holmes" }))).rejects.toThrow(NOT_FOUND);
      await expect(show(bench, {})).rejects.toThrow(NOT_FOUND);
      expect(await draftKitsAction(null, draft)).toMatchObject({ ok: false });
      expect(await revealRun(randomUUID())).toBeNull();
    }
    expect([mocked.drafted, mocked.revealed]).toEqual([0, 0]);

    ADM();
    await expect(show(looks, pageProps({ world: "holmes" }))).resolves.toBeTypeOf("string");
    await expect(show(bench, {})).resolves.toBeTypeOf("string");
    expect(await draftKitsAction(null, draft)).toMatchObject({ ok: true });
    await revealRun(randomUUID());
    expect([mocked.drafted, mocked.revealed]).toEqual([1, 1]);
  });

  it("keeps Workings and Quality for an admin, though an owner may open the rest of their world", async () => {
    const [, workings] = worldPages.find(([file]) => file.endsWith("workings/page.tsx"))!;
    const [, quality] = worldPages.find(([file]) => file.endsWith("quality/page.tsx"))!;
    A();
    await expect(show(workings, pageProps({ worldId: worlds.A }))).rejects.toThrow(NOT_FOUND);
    await expect(show(quality, pageProps({ worldId: worlds.A }))).rejects.toThrow(NOT_FOUND);
  });
});

describe("28. a drawn place picture", () => {
  const place = randomUUID();

  it("is served to anyone (the image optimizer sends no cookies) when its world is public and its exact id has a rating, else 404", async () => {
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worlds.A).execute();
    const { GET } = await import("@/app/plates/[world]/[place]/route");
    mkdirSync(path.join(platesDir, worlds.A), { recursive: true });
    writeFileSync(path.join(platesDir, worlds.A, `${place}.webp`), Buffer.from("RIFFpicture"));
    writeFileSync(path.join(platesDir, worlds.A, `${place}.json`), JSON.stringify({ rating: "everyone" }));
    const get = async (file = `${place}.webp`, world = worlds.A) =>
      (await GET(new Request("http://localhost/plates/x"), { params: Promise.resolve({ world, place: file }) } as never)).status;

    as(noReader);
    mocked.ready.set(worlds.A, { rating: "everyone", readyAt: null });
    expect(await get()).toBe(200);
    mocked.ready.set(worlds.A, { rating: "everyone", readyAt: new Date() });
    expect(await get()).toBe(200);

    mocked.ready.delete(worlds.A);
    expect(await get()).toBe(404);
    mocked.ready.set(worlds.A, { rating: "everyone", readyAt: new Date() });
    expect(await get(`${randomUUID()}.webp`)).toBe(404);
    expect(await get(`${place}.webp`, worlds.B)).toBe(404);
  });
});
