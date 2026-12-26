// docs/journeys/publishing.md, P1 (worlds) and P2: who may open a world, begin a story in it, see its pictures and go on
// with a story already begun, for every kind of visitor and every visibility; the share link; the front-page lists; and
// the author's control. Pages are async server components called as functions; the visitor is whatever the test says.
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Suspense, type ReactElement } from "react";
import { sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { kitWorn } from "@/src/looks/current";
import { MARK_READY_FIRST, NOT_READY_FOR_STORY, TAKEN_DOWN, WORLD_CLOSED } from "@/src/publishing/messages";
import { newShareKey, worldAccess, type Viewer, type Visibility, type WorldGate } from "@/src/publishing/visibility";
import { writePlate } from "@/src/plates/files";
import { PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { storyStamp } from "@/src/story/store";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { confirmRights } from "@/src/publishing/rights";
import { renderToStaticMarkup } from "react-dom/server";
import { shelvePlan } from "./shelf-fixture";
import { confirmFixtureBook } from "./rights-fixture";
import { createTestDb } from "./test-db";

type TestReader = { id: string; kind: "user" | "anonymous"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };

const mocked = vi.hoisted(() => {
  process.env.STORY_BEGINS_PER_HOUR = "1000";
  return {
    reader: null as unknown,
    scheduled: 0,
    chose: 0,
    looksRead: [] as string[],
    jar: new Map<string, string>(),
    cookieOptions: null as unknown,
  };
});

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next/server", () => ({ after: () => void mocked.scheduled++, connection: async () => {} }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/headers", async (original) => ({
  ...(await original<typeof import("next/headers")>()),
  cookies: async () => ({
    get: (name: string) => (mocked.jar.has(name) ? { name, value: mocked.jar.get(name) } : undefined),
    set: (name: string, value: string, options: unknown) => {
      mocked.jar.set(name, value);
      mocked.cookieOptions = options;
    },
  }),
}));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));
vi.mock("@/src/auth/session", () => ({
  getSessionUser: async () => {
    const reader = mocked.reader as { id?: string; kind?: string } | null;
    return reader?.kind === "user" ? { id: reader.id, email: "reader@example.test", name: "Reader", role: "reader" } : null;
  },
}));
// Beginning and choosing reach a model; nothing here may.
vi.mock("@/src/story/play", async (original) => ({
  ...(await original<typeof import("@/src/story/play")>()),
  prepare: vi.fn(async () => ({})),
  makeChoice: vi.fn(async () => void mocked.chose++),
}));
vi.mock("@/src/looks/current", async (original) => ({
  ...(await original<typeof import("@/src/looks/current")>()),
  currentLookForWorld: async (worldId: string) => {
    mocked.looksRead.push(worldId);
    return Object.values(PUBLISHED)[0];
  },
}));

const NOT_FOUND = "NEXT_NOT_FOUND";
const look = Object.values(PUBLISHED)[0];
const actor = "author:test";
const user = (id: string, flags: Partial<Pick<TestReader, "isSuperadmin">> = {}): TestReader => ({ id, kind: "user", isSuperadmin: false, isAuthor: true, canBuildOnSiteKeys: false, ...flags });
const anonymousId = `anon_${"a".repeat(22)}`;

const ids = { owner: "userOwner", other: "userOther", admin: "userAdmin" };
type Kind = "private" | "unlisted" | "public" | "down";
const KINDS: Kind[] = ["private", "unlisted", "public", "down"];

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const plates = mkdtempSync(path.join(tmpdir(), "plates-"));
const saved = { PLATES_DIR: process.env.PLATES_DIR, WORLD_EDITING: process.env.WORLD_EDITING };

// One ready world per kind (a world an admin took down is public in its column, and removed), each with a title, a story
// already begun in it, a request already made in it and a drawn picture; and an unlisted world that is not ready.
const world = {} as Record<Kind | "unready", { id: string; name: string; key: string; slug: string; title: string; titleSlug: string; storyId: string; askKey: string; place: string }>;

/** Who is looking: the reader and the share keys the browser holds (a function: the keys are made with the worlds). */
const viewers: Record<string, { reader: TestReader | null; keys: () => string[] }> = {
  owner: { reader: user(ids.owner), keys: () => [] },
  "another user": { reader: user(ids.other), keys: () => [] },
  "signed out": { reader: null, keys: () => [] },
  anonymous: { reader: { id: anonymousId, kind: "anonymous", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false }, keys: () => [] },
  admin: { reader: user(ids.admin, { isSuperadmin: true }), keys: () => [] },
  "holder of the link": { reader: null, keys: () => KINDS.map((k) => world[k].key) },
  "holder of a wrong key": { reader: null, keys: () => [newShareKey()] },
};
type Who = keyof typeof viewers;

const plan = (title: string) => {
  const copy = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  return { ...copy, title, telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" } };
};

const as = (who: Who) => {
  mocked.reader = viewers[who].reader;
  mocked.jar.clear();
  const keys = viewers[who].keys();
  if (keys.length) mocked.jar.set("eoo_links", keys.join("."));
};

/** Who may open each world's pages and pictures. */
const opens = (who: Who, kind: Kind): boolean =>
  who === "admin" || who === "owner" || kind === "public" || (who === "holder of the link" && kind === "unlisted");
/** Who may go on with a story already begun: anyone while the world is open to others, and always its owner and admins. */
const goesOn = (who: Who, kind: Kind): boolean => who === "admin" || who === "owner" || kind === "unlisted" || kind === "public";

/** The page's strings and elements, as Next would render it: the default export, then what sits inside each Suspense. */
async function render(load: () => Promise<{ default: unknown }>, props: Record<string, unknown>): Promise<{ text: string; elements: ReactElement<Record<string, unknown>>[] }> {
  const page = (await load()).default as (props: unknown) => unknown;
  const strings: string[] = [];
  const elements: ReactElement<Record<string, unknown>>[] = [];
  const pending: Promise<unknown>[] = [];
  const walk = (node: unknown, depth = 0): void => {
    if (depth > 14 || node === null || node === undefined) return;
    if (typeof node === "string") strings.push(node);
    else if (Array.isArray(node)) node.forEach((n) => walk(n, depth + 1));
    else if (typeof node === "object" && "props" in node) {
      const element = node as ReactElement<Record<string, unknown>>;
      elements.push(element);
      if (element.type === Suspense) pending.push(callChild(element.props.children));
      for (const [key, value] of Object.entries(element.props)) if (key !== "fallback") walk(value, depth + 1);
    } else if (typeof node === "object") Object.values(node).forEach((v) => walk(v, depth + 1));
  };
  const callChild = async (child: unknown) => {
    const element = child as ReactElement<Record<string, unknown>>;
    if (typeof element?.type === "function") walk(await (element.type as (p: unknown) => unknown)(element.props), 1);
  };
  walk(await page(props));
  await Promise.all(pending);
  return { text: strings.join("\n"), elements };
}

const pageProps = (params: Record<string, string>) => ({ params: Promise.resolve(params), searchParams: Promise.resolve({}) });

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
  (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db;
  (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db;
  process.env.PLATES_DIR = plates;
  process.env.WORLD_EDITING = "on";

  for (const [key, id] of Object.entries(ids)) {
    await db.insertInto("auth_user").values({ id, name: key, email: `${key}@example.com`, role: key === "admin" ? "superadmin" : "author", site_keys: false }).execute();
  }
  const { workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), slug: "shared-book", rightsBasis: "public_domain_us" });
  await confirmRights(db, workId, "public_domain_us", ids.owner);

  const specs: [Kind | "unready", Visibility, boolean, boolean][] = [
    ["private", "private", true, false],
    ["unlisted", "unlisted", true, false],
    ["public", "public", true, false],
    ["down", "public", true, true],
    ["unready", "unlisted", false, false],
  ];
  for (const [kind, visibility, ready, removed] of specs) {
    const id = randomUUID();
    const name = `The ${kind} world`;
    const key = newShareKey();
    await db.insertInto("world").values({ id, name, owner_id: ids.owner, visibility, share_key: key, removed_at: removed ? new Date() : null }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    if (ready) {
      await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], actor);
      await setRating(db, id, "teens", actor);
      await markReady(db, id, actor);
    }
    const title = `Tale of the ${kind} world`;
    const { worldSlug, titlesInWorld } = await import("@/src/story/titles");
    const planId = await shelvePlan(db, id, plan(title));
    const shelf = ready ? await titlesInWorld(db, id) : [];
    const begun = await startFromTitle(db, planId, {}, randomUUID());
    const place = randomUUID();
    await writePlate(id, place, Buffer.from("RIFFpicture"), "teens", plates);
    const askKey = randomUUID();
    const { askForTitle } = await import("@/src/story/ask");
    await askForTitle(db, id, askKey);
    world[kind] = {
      id,
      name,
      key,
      slug: (await worldSlug(db, id)) ?? "",
      title,
      titleSlug: shelf.find((t) => t.planId === planId)?.slug ?? "",
      storyId: "storyId" in begun ? begun.storyId : "",
      askKey,
      place,
    };
  }
});

afterAll(async () => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  delete (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb;
  delete (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb;
  await testDb.drop();
});

beforeEach(() => {
  mocked.scheduled = 0;
  mocked.chose = 0;
  mocked.looksRead = [];
  as("signed out");
});

const everyone = Object.keys(viewers) as Who[];
const matrix = everyone.flatMap((who) => KINDS.map((kind) => [who, kind] as const));

describe("worldAccess", () => {
  const gate = (visibility: Visibility, extra: Partial<WorldGate> = {}): WorldGate => ({ owner_id: "o", visibility, share_key: "K".repeat(22), removed_at: null, ...extra });
  const viewer = (extra: Partial<Viewer> = {}): Viewer => ({ readerId: null, isAdmin: false, linkKeys: [], ...extra });
  const taken = new Date();

  it.each([
    ["admin sees a private world", viewer({ isAdmin: true }), gate("private"), "admin"],
    ["admin sees a taken-down world", viewer({ isAdmin: true }), gate("public", { removed_at: taken }), "admin"],
    ["the owner sees a private world", viewer({ readerId: "o" }), gate("private"), "owner"],
    ["the owner still sees a taken-down world, to see why", viewer({ readerId: "o" }), gate("public", { removed_at: taken }), "owner"],
    ["anyone sees a public world", viewer(), gate("public"), "public"],
    ["nobody sees a taken-down public world", viewer({ readerId: "x" }), gate("public", { removed_at: taken }), null],
    ["a private world is closed to a stranger, whatever key they hold", viewer({ readerId: "x", linkKeys: ["K".repeat(22)] }), gate("private"), null],
    ["an unlisted world is closed without its key", viewer({ readerId: "x" }), gate("unlisted"), null],
    ["an unlisted world is closed to a wrong key", viewer({ linkKeys: ["J".repeat(22)] }), gate("unlisted"), null],
    ["an unlisted world opens to its key", viewer({ linkKeys: ["J".repeat(22), "K".repeat(22)] }), gate("unlisted"), "link"],
    ["a taken-down unlisted world is closed even to its key", viewer({ linkKeys: ["K".repeat(22)] }), gate("unlisted", { removed_at: taken }), null],
    ["a world with no owner opens to nobody who has no id", viewer(), gate("private", { owner_id: null }), null],
    ["a world with no key is never opened by an empty key", viewer({ linkKeys: [""] }), gate("unlisted", { share_key: null }), null],
  ] as const)("%s", (_, who, world, access) => {
    expect(worldAccess(who as Viewer, world as WorldGate)).toBe(access);
  });
});

describe("the world page", () => {
  const load = () => import("@/app/w/[world]/page");
  it.each(matrix)("%s, a %s world", async (who, kind) => {
    as(who);
    const shown = render(load, pageProps({ world: world[kind].slug }));
    if (!opens(who, kind)) return void (await expect(shown).rejects.toThrow(NOT_FOUND));
    const { text, elements } = await shown;
    expect(text).toContain(world[kind].name);
    // Only a listed world is for search engines.
    const noindex = elements.some((e) => e.type === "meta" && e.props.name === "robots");
    expect(noindex).toBe(kind !== "public");
  });

  it("names a ready cover's link by the words on the cover", async () => {
    await shelvePlan(db, world.unlisted.id, plan("A second unlisted tale"));
    as("holder of the link");
    const { elements } = await render(load, pageProps({ world: world.unlisted.slug }));
    // The world's two titles were shelved at the same moment, so either may come first.
    const links = elements.filter((e) => typeof e.props.href === "string" && e.props.href.startsWith("/t/")).map((e) => renderToStaticMarkup(e));
    const html = links.find((link) => link.includes("A second unlisted tale"));
    expect(html).toContain('href="/t/');
    expect(html).not.toContain("aria-label");
  });

  it("is not found for a world that is not ready, even to its link", async () => {
    as("holder of the link");
    await expect(render(load, pageProps({ world: world.unready.slug }))).rejects.toThrow(NOT_FOUND);
  });
});

describe("a title's pages", () => {
  const back = () => import("@/app/t/[slug]/page");
  const edition = () => import("@/app/t/[slug]/edition/page");
  it.each(matrix)("the back cover and edition page: %s, a %s world", async (who, kind) => {
    as(who);
    for (const load of [back, edition]) {
      const page = render(load, pageProps({ slug: world[kind].titleSlug }));
      if (opens(who, kind)) expect((await page).text).toContain(world[kind].title);
      else await expect(page).rejects.toThrow(NOT_FOUND);
    }
  });

  const reading = async (slug: string, searchParams: Record<string, string> = {}) => {
    const page = (await import("@/app/t/[slug]/read/page")).default as (props: unknown) => ReactElement<{ children: ReactElement<{ params: unknown }> }>;
    const edition = page({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(searchParams) }).props.children;
    const inner = (await (edition.type as (p: unknown) => Promise<ReactElement<{ children: ReactElement<{ title: unknown; look: unknown }> }>>)(edition.props)).props.children;
    return inner.props as { title: { slug: string } | null; look: unknown };
  };
  const read = async (slug: string) => (await reading(slug)).title;

  it("an earlier copy is first painted in the published look, not its title's: the URL does not name the copy's story", async () => {
    as("owner");
    const own = (await reading(world.public.titleSlug)).look;
    const copy = (await reading(world.public.titleSlug, { copy: "412" })).look;
    expect(copy).toEqual(kitWorn(look));
    expect(own).not.toEqual(copy);
  });

  it.each(matrix)("the reading page: %s, a %s world", async (who, kind) => {
    as(who);
    const looks = mocked.looksRead.length;
    const title = await read(world[kind].titleSlug);
    if (opens(who, kind)) {
      expect(title?.slug).toBe(world[kind].titleSlug);
    } else {
      // As good as a title gone from the shelf: nothing of the world, not even its look, is read.
      expect(title).toBeNull();
      expect(mocked.looksRead.length).toBe(looks);
    }
  });

  it("keeps a title that is gone from the shelf as it was", async () => {
    expect(await read("no-such-title-00000000")).toBeNull();
  });
});

describe("beginning a story", () => {
  it.each(matrix)("%s, a %s world", async (who, kind) => {
    as(who);
    const { beginLiveStory } = await import("@/app/t/[slug]/read/actions");
    const beginKey = randomUUID();
    const result = await beginLiveStory({ slug: world[kind].titleSlug, beginKey });
    const row = await db.selectFrom("story_plan_pool").select("story_id").where("begin_key", "=", beginKey).executeTakeFirst();
    if (opens(who, kind)) {
      expect(result).toMatchObject({ storyId: expect.any(String) });
      expect(row?.story_id).toBeTruthy();
    } else {
      expect(result).toEqual({ error: NOT_READY_FOR_STORY });
      expect(row).toBeUndefined();
    }
  });

  it("is refused under the world's lock when the world was closed after the page was checked", async () => {
    const { beginLiveStory } = await import("@/app/t/[slug]/read/actions");
    const target = world.public;
    as("another user");
    await expect(render(() => import("@/app/t/[slug]/page"), pageProps({ slug: target.titleSlug }))).resolves.toBeTruthy();
    await db.updateTable("world").set({ visibility: "private" }).where("id", "=", target.id).execute();
    try {
      const beginKey = randomUUID();
      expect(await beginLiveStory({ slug: target.titleSlug, beginKey })).toEqual({ error: NOT_READY_FOR_STORY });
      expect(await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", beginKey).executeTakeFirst()).toBeUndefined();
      // The owner may still begin one.
      as("owner");
      expect(await beginLiveStory({ slug: target.titleSlug, beginKey: randomUUID() })).toMatchObject({ storyId: expect.any(String) });
    } finally {
      await db.updateTable("world").set({ visibility: "public" }).where("id", "=", target.id).execute();
    }
  });
});

describe("asking for another title", () => {
  it.each(matrix)("%s, a %s world, by its address word", async (who, kind) => {
    as(who);
    const { askForAnother } = await import("@/app/w/actions");
    const askKey = randomUUID();
    const result = await askForAnother(world[kind].slug, askKey);
    const row = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${askKey}`).executeTakeFirst();
    if (opens(who, kind)) expect(result).toMatchObject({ status: "planning" });
    else expect(result).toEqual({ error: NOT_READY_FOR_STORY });
    expect(Boolean(row)).toBe(opens(who, kind));
  });

  it("is refused under the world's lock, when asked by id for a world that is closed to the asker", async () => {
    const { askForAnother } = await import("@/app/w/actions");
    as("another user");
    const askKey = randomUUID();
    expect(await askForAnother(world.private.id, askKey)).toEqual({ error: NOT_READY_FOR_STORY });
    expect(await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${askKey}`).executeTakeFirst()).toBeUndefined();
  });

  it.each(matrix)("how a request stands: %s, a %s world", async (who, kind) => {
    as(who);
    const { askedStatus } = await import("@/app/w/actions");
    const scheduled = mocked.scheduled;
    const status = await askedStatus(world[kind].askKey);
    if (goesOn(who, kind)) expect(status).toMatchObject({ status: "planning" });
    else {
      expect(status).toEqual({ error: WORLD_CLOSED });
      expect(mocked.scheduled).toBe(scheduled);
    }
  });
});

describe("a place picture", () => {
  it.each(matrix)("%s, a %s world", async (who, kind) => {
    as(who);
    const { GET } = await import("@/app/plates/[world]/[place]/route");
    const response = await GET(new Request("http://x/plates/w/p.webp"), { params: Promise.resolve({ world: world[kind].id, place: `${world[kind].place}.webp` }) } as never);
    // A listed world's pictures are served to anyone; the others only to whoever may open the world.
    expect(response.status).toBe(opens(who, kind) ? 200 : 404);
    if (response.status === 200) expect(response.headers.get("cache-control")).toBe(kind === "public" ? "no-cache" : "private, no-cache");
  });
});

describe("a story already begun", () => {
  it.each(matrix)("is read, chosen in and retried by %s only while it is open to them: a %s world", async (who, kind) => {
    as(who);
    const { readLiveStory, readLiveProgress, chooseLive, retryLiveChapter } = await import("@/app/t/[slug]/read/actions");
    const storyId = world[kind].storyId;
    const operations = async () => Number((await db.selectFrom("story_operation").select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);
    const before = { operations: await operations(), scheduled: mocked.scheduled, chose: mocked.chose };
    const progress = await readLiveProgress(storyId);
    const read = await readLiveStory(storyId);
    const chosen = await chooseLive(storyId, "anything", { chapter: 1, branch: "" });
    const retried = await retryLiveChapter(storyId);
    if (goesOn(who, kind)) {
      expect(progress).toHaveProperty("chapters");
      expect(read).toHaveProperty("chapters");
      expect(chosen).not.toEqual({ error: WORLD_CLOSED });
      expect(mocked.chose).toBe(before.chose + 1);
    } else {
      expect(progress).toEqual({ closed: true });
      expect(read).toEqual({ closed: true });
      expect(chosen).toEqual({ error: WORLD_CLOSED });
      expect(retried).toBe(false);
      expect([await operations(), mocked.scheduled, mocked.chose]).toEqual([before.operations, before.scheduled, before.chose]);
    }
  });

  it.each(matrix)("tells %s whether there is anything new only while it is open to them: a %s world", async (who, kind) => {
    as(who);
    const { readLiveStamp } = await import("@/app/t/[slug]/read/actions");
    const stamp = await readLiveStamp(world[kind].storyId);
    if (goesOn(who, kind)) expect(stamp).toMatch(/^[0-9a-f]{32}$/);
    else expect(stamp).toBeNull();
  });

  it("has a mark that stays while nothing changes, and moves when a chapter's words, its error or its writer do", async () => {
    const { storyId } = world.public;
    const mark = () => storyStamp(db, storyId);
    const chapter = (set: Record<string, unknown>) => db.updateTable("story_chapter").set(set).where("story_id", "=", storyId).where("number", "=", 1).execute();
    const before = await db.selectFrom("story_chapter").select(["paragraphs", "error", "lease_until"]).where("story_id", "=", storyId).where("number", "=", 1).executeTakeFirstOrThrow();
    try {
      const seen = [await mark()];
      expect(await mark()).toBe(seen[0]);
      for (const set of [{ paragraphs: JSON.stringify(["Other words."]) }, { error: "stopped" }, { lease_until: new Date(Date.now() + 600_000) }]) {
        await chapter(set);
        expect(seen).not.toContain(await mark());
        seen.push(await mark());
      }
    } finally {
      await chapter({ ...before, paragraphs: JSON.stringify(before.paragraphs) });
    }
  });

  it("is no story at all when the id is not one, as before", async () => {
    const { readLiveStory } = await import("@/app/t/[slug]/read/actions");
    expect(await readLiveStory("not-an-id")).toBeNull();
    expect(await readLiveStory(randomUUID())).toBeNull();
  });
});

describe("the share link", () => {
  const get = async (key: string) => (await import("@/app/s/[key]/route")).GET(new Request(`http://x/s/${key}`), { params: Promise.resolve({ key }) } as never);

  it("remembers the key of an unlisted world and sends the visitor to its page without the key in the address", async () => {
    const response = await get(world.unlisted.key);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/w/${world.unlisted.slug}`);
    expect(mocked.jar.get("eoo_links")).toBe(world.unlisted.key);
    expect(mocked.cookieOptions).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
    // With the cookie the browser holds, the world page opens to a visitor with no account.
    expect((await render(() => import("@/app/w/[world]/page"), pageProps({ world: world.unlisted.slug }))).text).toContain(world.unlisted.name);
  });

  it("keeps every key it has been given, newest last, and each once", async () => {
    await get(world.unlisted.key);
    await get(world.public.key);
    await get(world.unlisted.key);
    expect(mocked.jar.get("eoo_links")).toBe(`${world.public.key}.${world.unlisted.key}`);
  });

  it.each([
    ["a private world's key", () => world.private.key],
    ["a taken-down world's key", () => world.down.key],
    ["a key of a world that is not ready", () => world.unready.key],
    ["a key nobody holds", () => newShareKey()],
    ["a malformed key", () => "not-a-key"],
    ["a key of the wrong length", () => `${world.unlisted.key}x`],
  ])("is a plain 404 for %s, and remembers nothing", async (_, key) => {
    const response = await get(key());
    expect(response.status).toBe(404);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).toBe("Not found");
    expect(mocked.jar.has("eoo_links")).toBe(false);
  });
});

describe("the front page and the lists", () => {
  it("lists only public worlds that were not taken down, and the same for everyone", async () => {
    const { readyWorldsWithTitles, tonightsTitles } = await import("@/src/story/titles");
    const worlds = await readyWorldsWithTitles(db);
    expect(worlds.map((w) => w.name)).toEqual([world.public.name]);
    const tonight = await tonightsTitles(db, new Date());
    expect(tonight.map((t) => t.world.name)).toEqual([world.public.name]);
  });

  it("shows no other world on the front page for any kind of visitor", async () => {
    const page = () => import("@/app/page");
    for (const who of everyone) {
      as(who);
      const { text } = await render(page, {});
      for (const kind of KINDS) expect(text.includes(world[kind].name)).toBe(kind === "public");
    }
  });
});

describe("setWorldVisibility", () => {
  // A world the owner may open: ready, with a rating and its book.
  const make = async (options: { ready?: boolean; removed?: boolean } = {}) => {
    const id = randomUUID();
    await db.insertInto("world").values({ id, name: `Set ${id.slice(0, 6)}`, owner_id: ids.owner, removed_at: options.removed ? new Date() : null }).execute();
    const work = await db.selectFrom("work").select("id").where("slug", "=", "shared-book").executeTakeFirstOrThrow();
    await db.insertInto("world_source").values({ world_id: id, work_id: work.id, publication_order: 1, in_world_order: 1 }).execute();
    if (options.ready !== false) {
      await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], actor);
      await setRating(db, id, "teens", actor);
      await markReady(db, id, actor);
    } else {
      await setRating(db, id, "teens", actor);
    }
    return id;
  };
  const row = (id: string) => db.selectFrom("world").select(["visibility", "share_key"]).where("id", "=", id).executeTakeFirstOrThrow();
  const set = async (id: string, visibility: string) => (await import("@/app/worlds/ready-actions")).setWorldVisibility(id, visibility);

  it("is for the world's owner and an admin; anyone else is told they cannot find it", async () => {
    const id = await make();
    for (const who of ["another user", "signed out", "anonymous", "holder of the link"] as const) {
      as(who);
      expect(await set(id, "public")).toEqual({ ok: false, error: "We can't find this world." });
    }
    expect((await row(id)).visibility).toBe("private");
    as("owner");
    expect(await set(id, "unlisted")).toEqual({ ok: true });
    as("admin");
    expect(await set(id, "public")).toEqual({ ok: true });
    expect((await row(id)).visibility).toBe("public");
  });

  it("makes the link the first time a world is opened and keeps it, whatever it is set to after", async () => {
    const id = await make();
    as("owner");
    expect((await row(id)).share_key).toBeNull();
    await set(id, "unlisted");
    const first = (await row(id)).share_key;
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    await set(id, "public");
    await set(id, "private");
    await set(id, "unlisted");
    expect(await row(id)).toEqual({ visibility: "unlisted", share_key: first });
  });

  it("is always allowed to close, and refuses an opening before the world is ready, rated and built from a book", async () => {
    const unready = await make({ ready: false });
    const bookless = await make();
    await db.deleteFrom("world_source").where("world_id", "=", bookless).execute();
    as("owner");
    for (const id of [unready, bookless]) {
      expect(await set(id, "unlisted")).toEqual({ ok: false, error: MARK_READY_FIRST });
      expect(await set(id, "public")).toEqual({ ok: false, error: MARK_READY_FIRST });
      expect(await row(id)).toEqual({ visibility: "private", share_key: null });
      expect(await set(id, "private")).toEqual({ ok: true });
    }
    const open = await make();
    await set(open, "public");
    const { unmarkReady } = await import("@/src/world/ready");
    await unmarkReady(db, open, actor);
    expect(await set(open, "private")).toEqual({ ok: true });
    expect(await set(open, "unlisted")).toEqual({ ok: false, error: MARK_READY_FIRST });
  });

  it("refuses a world an admin took down, for its owner and for admins, and changes nothing", async () => {
    const id = await make({ removed: true });
    for (const who of ["owner", "admin"] as const) {
      as(who);
      for (const visibility of ["unlisted", "public", "private"]) expect(await set(id, visibility)).toEqual({ ok: false, error: TAKEN_DOWN });
    }
    expect(await row(id)).toEqual({ visibility: "private", share_key: null });
  });

  it("takes only one of the three words", async () => {
    const id = await make();
    as("owner");
    expect(await set(id, "everyone")).toEqual({ ok: false, error: "That is not one of the choices." });
    expect(await set("not-an-id", "public")).toEqual({ ok: false, error: "That is not one of the choices." });
    expect((await row(id)).visibility).toBe("private");
  });

  // A book with no recorded confirmation, as every book brought in before the rights record is: nothing is made up for it.
  const unconfirmedBook = async (slug: string, ownerId: string | null = ids.owner) => {
    const { workId } = await ingestBook(db, { raw: `${readFileSync("fixtures/books/synthetic-small.txt", "utf8")}\n${slug}`, slug, rightsBasis: "uploader_confirmed", ownerId });
    return workId;
  };
  const confirm = async (who: Who, worldId: string, workId: string) => {
    as(who);
    const form = new FormData();
    form.set("worldId", worldId);
    form.set("workId", workId);
    form.set("rights", "wrote_it");
    return (await import("@/app/worlds/ready-actions")).confirmSourceRights(null, form);
  };
  const confirmedAt = async (workId: string) => (await db.selectFrom("work").select(["rights_confirmed_by", "rights_confirmed_at"]).where("id", "=", workId).executeTakeFirstOrThrow());

  it("opens a world only once its author has confirmed the rights to each book in it, and records who and when", async () => {
    const id = await make();
    const legacy = await unconfirmedBook("legacy-book");
    await db.insertInto("world_source").values({ world_id: id, work_id: legacy, publication_order: 2, in_world_order: 2 }).execute();
    as("owner");
    const refused = await set(id, "public");
    expect(refused).toMatchObject({ ok: false, error: expect.stringMatching(/^Confirm the rights to “/) });
    expect(await row(id)).toEqual({ visibility: "private", share_key: null });

    expect(await confirm("owner", id, legacy)).toEqual({ ok: true });
    const recorded = await confirmedAt(legacy);
    expect(recorded.rights_confirmed_by).toBe(ids.owner);
    expect(recorded.rights_confirmed_at).toBeInstanceOf(Date);
    as("owner");
    expect(await set(id, "public")).toEqual({ ok: true });
  });

  it("refuses a confirmation for another's world, another's book, or a book not in this world, and records nothing", async () => {
    const id = await make();
    const others = await unconfirmedBook("others-book", ids.admin);
    const loose = await unconfirmedBook("loose-book", ids.owner);
    await db.insertInto("world_source").values({ world_id: id, work_id: others, publication_order: 2, in_world_order: 2 }).execute();
    expect(await confirm("another user", id, others)).toEqual({ ok: false, error: "We can't find this world." });
    expect(await confirm("owner", id, others)).toEqual({ ok: false, error: "We can't find this book." });
    expect(await confirm("owner", id, loose)).toEqual({ ok: false, error: "That book is not in this world." });
    expect((await confirmedAt(others)).rights_confirmed_at).toBeNull();
    expect((await confirmedAt(loose)).rights_confirmed_at).toBeNull();
    as("owner");
    expect(await set(id, "unlisted")).toMatchObject({ ok: false, error: expect.stringMatching(/^Confirm the rights to “/) });
  });
});

describe("the backfill in the migration", () => {
  it("makes a ready world built only from public-domain books public, with a link, and leaves the rest private", async () => {
    const { db: fresh, drop } = await createTestDb();
    try {
      const open = await ingestBook(fresh, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), slug: "open", rightsBasis: "public_domain_us" });
      await confirmFixtureBook(fresh, open.workId);
      const manuscript = await ingestBook(fresh, { raw: `${readFileSync("fixtures/books/synthetic-small.txt", "utf8")}\nmine`, slug: "mine", rightsBasis: "uploader_confirmed" });
      const make = async (name: string, works: string[], state: "ready" | "unready" | "taken-off") => {
        const id = randomUUID();
        await fresh.insertInto("world").values({ id, name }).execute();
        for (const [i, workId] of works.entries()) await fresh.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: i + 1, in_world_order: i + 1 }).execute();
        if (state !== "unready") {
          await applyEdits(fresh, id, [{ kind: "look.set", look, source: "published" }], actor);
          await setRating(fresh, id, "teens", actor);
          await markReady(fresh, id, actor);
        }
        if (state === "taken-off") await (await import("@/src/world/ready")).unmarkReady(fresh, id, actor);
        return id;
      };
      const ids = {
        ready: await make("Public domain, ready", [open.workId], "ready"),
        manuscript: await make("Manuscript, ready", [manuscript.workId], "ready"),
        mixed: await make("Both, ready", [open.workId, manuscript.workId], "ready"),
        unready: await make("Public domain, not ready", [open.workId], "unready"),
        takenOff: await make("Public domain, taken off the shelf", [open.workId], "taken-off"),
      };
      const sql = readFileSync("db/migrations/0017_publishing.sql", "utf8");
      const backfill = sql.slice(sql.indexOf("update world"));
      expect(backfill).toMatch(/^update world/);
      const { sql: raw } = await import("kysely");
      await raw.raw(backfill).execute(fresh);
      const rows = await fresh.selectFrom("world").select(["id", "visibility", "share_key"]).execute();
      const of = (id: string) => rows.find((r) => r.id === id)!;
      expect(of(ids.ready).visibility).toBe("public");
      expect(of(ids.ready).share_key).toMatch(/^[A-Za-z0-9_-]{22}$/);
      for (const id of [ids.manuscript, ids.mixed, ids.unready, ids.takenOff]) expect(of(id)).toEqual({ id, visibility: "private", share_key: null });
    } finally {
      await drop();
    }
  });
});

describe("the rights rollout for migration 0039", () => {
  it("the rollout file is a read-only list: no statement in it changes data", () => {
    const rollout = readFileSync("db/rollout/0039-close-unconfirmed-worlds.sql", "utf8");
    const statements = rollout
      .split("\n")
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(statements).not.toMatch(/\b(update|delete|insert|alter|drop|truncate|set)\b/i);
    expect(statements).toMatch(/^select w\.id/m);
  });

  it("lists the worlds open to others with an unconfirmed book, and changes none of them, legacy rows included", async () => {
    const { db: fresh, drop } = await createTestDb();
    try {
      await fresh.insertInto("auth_user").values({ id: ids.owner, name: "owner", email: "owner@example.com", role: "author", site_keys: false }).execute();
      const text = readFileSync("fixtures/books/synthetic-small.txt", "utf8");
      const legacy = await ingestBook(fresh, { raw: text, slug: "legacy", rightsBasis: "public_domain_us" });
      const confirmed = await ingestBook(fresh, { raw: `${text}\nconfirmed`, slug: "confirmed", rightsBasis: "public_domain_us" });
      await confirmRights(fresh, confirmed.workId, "public_domain_us", ids.owner);
      // A world open before migration 0039 is the state the guard never saw: the guard is switched off to make it.
      const legacyOpen = async (name: string, visibility: "public" | "unlisted", workId: string) => {
        const id = randomUUID();
        await fresh.insertInto("world").values({ id, name, owner_id: ids.owner }).execute();
        await fresh.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
        await sql.raw("alter table world disable trigger world_visibility_rights_guard").execute(fresh);
        await fresh.updateTable("world").set({ visibility }).where("id", "=", id).execute();
        await sql.raw("alter table world enable trigger world_visibility_rights_guard").execute(fresh);
        return id;
      };
      const worlds = {
        legacyPublic: await legacyOpen("Legacy, public", "public", legacy.workId),
        legacyUnlisted: await legacyOpen("Legacy, unlisted", "unlisted", legacy.workId),
        confirmedPublic: await legacyOpen("Confirmed, public", "public", confirmed.workId),
      };
      const privateWorld = randomUUID();
      await fresh.insertInto("world").values({ id: privateWorld, name: "Legacy, private", owner_id: ids.owner }).execute();
      await fresh.insertInto("world_source").values({ world_id: privateWorld, work_id: legacy.workId, publication_order: 1, in_world_order: 1 }).execute();

      const rollout = readFileSync("db/rollout/0039-close-unconfirmed-worlds.sql", "utf8");
      const listing = rollout.slice(rollout.indexOf("select w.id"), rollout.indexOf(";", rollout.indexOf("select w.id")) + 1);
      const listed = (await sql.raw<{ id: string }>(listing).execute(fresh)).rows.map((r) => r.id).sort();
      expect(listed).toEqual([worlds.legacyPublic, worlds.legacyUnlisted].sort());

      const state = await fresh.selectFrom("world").select(["id", "visibility"]).execute();
      const of = (id: string) => state.find((r) => r.id === id)!.visibility;
      expect(of(worlds.legacyPublic)).toBe("public");
      expect(of(worlds.legacyUnlisted)).toBe("unlisted");
      expect(of(worlds.confirmedPublic)).toBe("public");
      expect(of(privateWorld)).toBe("private");
      const book = await fresh.selectFrom("work").select(["rights_confirmed_by", "rights_confirmed_at"]).where("id", "=", legacy.workId).executeTakeFirstOrThrow();
      expect(book).toEqual({ rights_confirmed_by: null, rights_confirmed_at: null });
    } finally {
      await drop();
    }
  });
});
