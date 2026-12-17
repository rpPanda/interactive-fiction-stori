// docs/journeys/publishing.md for a reader's story (Engine H7): who may open it, share it, report it and take it down, on the
// columns the 0017 migration added, and what a shared edition shows. The visitor is whoever the test says.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement, Suspense, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { ShareControl } from "@/app/e/forms";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestConfirmedBook } from "./rights-fixture";
import type { Db } from "@/src/db";
import { guestEditionAllowed, mayTakeDown, newShareKey, storyAccess, type GuestEditionGate, type Viewer, type Visibility, type WorldGate } from "@/src/publishing/visibility";
import { FIRST_CHAPTER_FIRST, TOO_MANY_REPORTS, WORLD_PRIVATE } from "@/src/publishing/stories";
import { guestEditionStatus } from "@/src/publishing/guest-editions";
import { readableGuestEdition } from "@/src/auth/access";
import { NOT_READY_FOR_STORY, TAKEN_DOWN } from "@/src/publishing/messages";
import { editionOf } from "@/src/story/edition";
import { PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { publicSampleForWorld } from "@/src/story/share";
import { appendStoryOperations } from "@/src/story/store";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating, unmarkReady } from "@/src/world/ready";
import { shelvePlan } from "./shelf-fixture";
import { createTestDb } from "./test-db";

type TestReader = { id: string; kind: "user" | "anonymous"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };
const mocked = vi.hoisted(() => ({ reader: null as unknown, editionOptions: [] as unknown[] }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
vi.mock("next/headers", async (original) => ({ ...(await original<typeof import("next/headers")>()), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));
vi.mock("@/src/story/edition", async (original) => {
  const real = await original<typeof import("@/src/story/edition")>();
  return {
    ...real,
    editionOf: (...args: Parameters<typeof real.editionOf>) => {
      mocked.editionOptions.push(args[2] ?? null);
      return real.editionOf(...args);
    },
  };
});

const look = Object.values(PUBLISHED)[0];
const actor = "author:test";
const ids = { owner: "userWorldOwner", reader: "userReader", other: "userOther", admin: "userAdmin" };
const user = (id: string, isSuperadmin = false): TestReader => ({ id, kind: "user", isSuperadmin, isAuthor: true, canBuildOnSiteKeys: false });
const as = (who: keyof typeof ids | "signed out") => void (mocked.reader = who === "signed out" ? null : user(ids[who], who === "admin"));
const asAnonymous = (id: string) => void (mocked.reader = { id, kind: "anonymous", isSuperadmin: false, isAuthor: false, canBuildOnSiteKeys: false } satisfies TestReader);

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
const saved = { WORLD_EDITING: process.env.WORLD_EDITING, STORY_BEGINS_PER_HOUR: process.env.STORY_BEGINS_PER_HOUR };
let bookId = "";

const personalised = (title: string) => {
  const copy = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  return { ...copy, title, telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" } };
};

/** A ready world and a story the reader began in it, with its first chapter written (a copy of the title's). */
async function setup(name: string, visibility: Visibility = "public") {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name, owner_id: ids.owner, share_key: `${name}`.padEnd(22, "x").slice(0, 22).replace(/[^A-Za-z0-9_-]/g, "x") }).execute();
  await db.insertInto("world_source").values({ world_id: worldId, work_id: bookId, publication_order: 1, in_world_order: 1 }).execute();
  await db.updateTable("world").set({ visibility }).where("id", "=", worldId).execute();
  await applyEdits(db, worldId, [{ kind: "look.set", look, source: "published" }], actor);
  await setRating(db, worldId, "teens", actor);
  await markReady(db, worldId, actor);
  const planId = await shelvePlan(db, worldId, personalised(`Tale of ${name}`));
  const begun = await startFromTitle(db, planId, { printedFor: "Ada Lovelace" }, randomUUID(), Infinity, { readerId: ids.reader, keyOwner: null });
  const storyId = (begun as { storyId: string }).storyId;
  return { worldId, storyId };
}

/** Ends the three-chapter settlement fixture along one path without invoking a writer or any model. */
async function finishForGuest(storyId: string) {
  await appendStoryOperations(db, storyId, [{ kind: "choice.make", after: 1, action: "follow-ned" }], "test");
  await db
    .insertInto("story_chapter")
    .values({ story_id: storyId, number: 2, branch: "follow-ned", brief: JSON.stringify({}), title: "Two", paragraphs: JSON.stringify(["The office door opened."]), complete: true })
    .execute();
  await appendStoryOperations(
    db,
    storyId,
    [{
      kind: "choice.offer",
      after: 2,
      choices: ["accuse-hurd", "accuse-lisle", "wait-holmes"].map((action) => ({
        action,
        label: `Do ${action}`,
        told: `Agnes did ${action}.`,
        title: `After ${action}`,
      })),
    }],
    "test",
  );
  await appendStoryOperations(db, storyId, [{ kind: "choice.make", after: 2, action: "accuse-hurd" }], "test");
  await db
    .insertInto("story_chapter")
    .values({ story_id: storyId, number: 3, branch: "accuse-hurd", brief: JSON.stringify({}), title: "Three", paragraphs: JSON.stringify(["The case was settled."]), complete: true })
    .execute();
}

const state = (storyId: string) => db.selectFrom("story").select(["visibility", "public_id", "published_at", "removed_at", "removed_by"]).where("id", "=", storyId).executeTakeFirstOrThrow();
const count = async (table: "operation" | "story_operation" | "story_chapter" | "model_call") =>
  Number((await db.selectFrom(table).select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow()).n);
async function readSideCounts() {
  const [operations, storyOperations, chapters, calls] = await Promise.all([
    count("operation"),
    count("story_operation"),
    count("story_chapter"),
    count("model_call"),
  ]);
  return { operations, storyOperations, chapters, calls };
}

beforeAll(async () => {
  testDb = await createTestDb();
  db = testDb.db;
  (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db;
  (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db;
  process.env.WORLD_EDITING = "on";
  process.env.STORY_BEGINS_PER_HOUR = "1000";
  for (const [key, id] of Object.entries(ids)) {
    await db.insertInto("auth_user").values({ id, name: key, email: `${key}@example.com`, role: key === "admin" ? "superadmin" : "author", site_keys: false }).execute();
  }
  bookId = (await ingestConfirmedBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), slug: "shared-book", rightsBasis: "public_domain_us" })).workId;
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
  as("signed out");
  mocked.editionOptions.length = 0;
});

describe("anonymous edition denial matrix", () => {
  const eligible: GuestEditionGate = {
    storyVisibility: "public",
    storyRemoved: false,
    publicAddress: true,
    published: true,
    consentGeneration: "4",
    worldVisibility: "public",
    worldRemoved: false,
    worldArchived: false,
    worldGeneration: "4",
    rating: "everyone",
    ready: true,
    sourceCount: 1,
    unconfirmedSourceCount: 0,
    finished: true,
  };
  const cases: [string, Partial<GuestEditionGate>, boolean][] = [
    ["no owner consent", { consentGeneration: null }, false],
    ["consent from before an eligibility change", { consentGeneration: "3" }, false],
    ["private edition", { storyVisibility: "private" }, false],
    ["unlisted edition", { storyVisibility: "unlisted" }, false],
    ["edition never published", { published: false }, false],
    ["edition has no public address", { publicAddress: false }, false],
    ["removed edition", { storyRemoved: true }, false],
    ["private world", { worldVisibility: "private" }, false],
    ["unlisted world", { worldVisibility: "unlisted" }, false],
    ["withdrawn world", { worldRemoved: true }, false],
    ["archived world", { worldArchived: true }, false],
    ["unrated world", { rating: null }, false],
    ["teen-rated world", { rating: "teens" }, false],
    ["adult-rated world", { rating: "adults" }, false],
    ["world not ready", { ready: false }, false],
    ["world with no source books", { sourceCount: 0 }, false],
    ["world with unconfirmed source rights", { unconfirmedSourceCount: 1 }, false],
    ["unfinished edition", { finished: false }, false],
    ["eligible edition with current consent", {}, true],
  ];

  it.each(cases)("%s", (_, change, expected) => {
    expect(guestEditionAllowed({ ...eligible, ...change })).toBe(expected);
  });
});

describe("storyAccess", () => {
  const world = (visibility: Visibility, extra: Partial<WorldGate> = {}): WorldGate => ({ owner_id: "w", visibility, share_key: null, removed_at: null, ...extra });
  const story = (visibility: Visibility, removed = false) => ({ reader_id: "r", visibility, removed_at: removed ? new Date() : null });
  const who = (readerId: string | null, isAdmin = false): Viewer => ({ readerId, isAdmin, linkKeys: [] });
  it.each([
    ["an admin sees any", who(null, true), story("private", true), world("private"), "admin"],
    ["the owner sees their private story", who("r"), story("private"), world("public"), "owner"],
    ["the owner still sees a taken-down story, to see why", who("r"), story("public", true), world("public"), "owner"],
    ["anyone sees a public story", who(null), story("public"), world("public"), "open"],
    ["anyone with the link sees an unlisted story", who("x"), story("unlisted"), world("unlisted"), "open"],
    ["nobody else sees a private story, not even the world's owner", who("w"), story("private"), world("public"), null],
    ["nobody else sees a taken-down story", who("x"), story("public", true), world("public"), null],
    ["a private world closes its stories to everyone but its owner and admins", who("x"), story("public"), world("private"), null],
    ["a story's owner is shut out of a private world they do not own", who("r"), story("public"), world("private"), null],
    ["the world's owner sees what is open in their private world", who("w"), story("public"), world("private"), "open"],
    ["a taken-down world closes its stories", who("x"), story("public"), world("public", { removed_at: new Date() }), null],
  ] as const)("%s", (_, viewer, s, w, access) => {
    expect(storyAccess(viewer as Viewer, s, w)).toBe(access);
  });
});

describe("mayTakeDown", () => {
  const who = (readerId: string | null, isAdmin = false): Viewer => ({ readerId, isAdmin, linkKeys: [] });
  it.each([
    ["an admin takes down any story", who(null, true), "private", true],
    ["the world's author takes down a story shared by link", who("w"), "unlisted", true],
    ["the world's author takes down a public story", who("w"), "public", true],
    ["the world's author may not take down a private story", who("w"), "private", false],
    ["nobody else may", who("x"), "public", false],
    ["a story's own reader is not, as such, the world's author", who("r"), "public", false],
  ] as const)("%s", (_, viewer, visibility, may) => {
    expect(mayTakeDown(viewer as Viewer, { owner_id: "w" }, { visibility })).toBe(may);
  });
});

describe("sharing an edition", () => {
  const share = async (storyId: string, visibility: string) => (await import("@/app/e/actions")).shareEdition(storyId, visibility);

  it("is for its owner alone: anyone else is told they cannot find it", async () => {
    const { storyId } = await setup("Alone");
    for (const who of ["signed out", "other", "owner", "admin"] as const) {
      as(who);
      expect(await share(storyId, "public")).toEqual({ ok: false, error: who === "signed out" ? "Sign in to do that." : "We can't find this edition." });
    }
    expect((await state(storyId)).visibility).toBe("private");
    as("reader");
    const done = await share(storyId, "unlisted");
    expect(done).toEqual({ ok: true, publicId: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/) });
    const first = (await state(storyId)).public_id;
    await share(storyId, "public");
    await share(storyId, "private");
    expect((await state(storyId)).public_id).toBe(first);
    expect((await state(storyId)).published_at).not.toBeNull();
    expect(await share(storyId, "everyone")).toEqual({ ok: false, error: "That is not one of the choices." });
  });

  it("needs its world open to others and a first chapter written, and is closed by a take-down", async () => {
    const closed = await setup("Closed", "private");
    as("reader");
    expect(await share(closed.storyId, "public")).toEqual({ ok: false, error: WORLD_PRIVATE });
    const bare = await setup("Bare");
    await db.deleteFrom("story_chapter").where("story_id", "=", bare.storyId).execute();
    expect(await share(bare.storyId, "unlisted")).toEqual({ ok: false, error: FIRST_CHAPTER_FIRST });
    const down = await setup("Down");
    await db.updateTable("story").set({ removed_at: new Date() }).where("id", "=", down.storyId).execute();
    expect(await share(down.storyId, "public")).toEqual({ ok: false, error: TAKEN_DOWN });

    const withdrawn = await setup("Withdrawn");
    const { publicId } = (await share(withdrawn.storyId, "public")) as { publicId: string };
    await db.updateTable("world").set({ removed_at: new Date() }).where("id", "=", withdrawn.worldId).execute();
    expect(await share(withdrawn.storyId, "unlisted")).toEqual({ ok: false, error: NOT_READY_FOR_STORY });
    expect(await share(withdrawn.storyId, "private")).toEqual({ ok: true, publicId });
  });
});

describe("a shared edition", () => {
  it("shows the chapters and the turns taken, and never the name it is printed for, the plan or the choices on offer", async () => {
    const { storyId } = await setup("Shown");
    const edition = await editionOf(db, storyId, { passive: true });
    expect(edition?.title).toBe("Tale of Shown");
    expect(edition?.chapters[0].paragraphs.length).toBeGreaterThan(0);
    const text = JSON.stringify(edition);
    for (const hidden of ["Ada Lovelace", "choices", "printedFor", "userReader", storyId]) expect(text).not.toContain(hidden);
    expect(text).not.toContain(PLAN.threads[0].answer.text);
  });

  it("opens by its public id for anyone while it is public, by its own id for its owner alone, and not at all once taken down", async () => {
    const { storyId } = await setup("Opened");
    as("reader");
    const { shareEdition } = await import("@/app/e/actions");
    const { publicId } = (await shareEdition(storyId, "public")) as { publicId: string };
    const { readableStory } = await import("@/src/auth/access");
    for (const who of ["signed out", "other", "reader"] as const) {
      as(who);
      expect(await readableStory(publicId)).toMatchObject({ ok: true, access: who === "reader" ? "owner" : "open" });
    }
    as("other");
    expect(await readableStory(storyId)).toMatchObject({ ok: false });
    as("reader");
    expect(await readableStory(storyId)).toMatchObject({ ok: true, access: "owner" });
    await db.updateTable("story").set({ removed_at: new Date() }).where("id", "=", storyId).execute();
    as("other");
    expect(await readableStory(publicId)).toMatchObject({ ok: false });
    as("reader");
    expect(await readableStory(publicId)).toMatchObject({ ok: true, access: "owner" });
  });
});

describe("a private story and the world's author", () => {
  /** A story that was shared once (so it has a public address) and is private again. */
  const reprivatised = async (name: string) => {
    const made = await setup(name);
    as("reader");
    const { publicId } = (await (await import("@/app/e/actions")).shareEdition(made.storyId, "public")) as { publicId: string };
    await (await import("@/app/e/actions")).shareEdition(made.storyId, "private");
    return { ...made, publicId };
  };

  it("never opens for them, by its public address or by its own id; its own reader and an admin still read it", async () => {
    const { storyId, publicId } = await reprivatised("Hidden");
    const { readableStory } = await import("@/src/auth/access");
    as("owner");
    for (const address of [publicId, storyId]) expect(await readableStory(address)).toMatchObject({ ok: false, reason: "not_found" });
    as("reader");
    expect(await readableStory(publicId)).toMatchObject({ ok: true, access: "owner" });
    as("admin");
    expect(await readableStory(publicId)).toMatchObject({ ok: true, access: "admin" });
    // Once its reader shares it again, the world's author may read it like anyone.
    as("reader");
    await (await import("@/app/e/actions")).shareEdition(storyId, "unlisted");
    as("owner");
    expect(await readableStory(publicId)).toMatchObject({ ok: true, access: "open" });
    expect(await readableStory(storyId)).toMatchObject({ ok: false });
  });

  it("is taken down by the world's author only while shared; a refusal reads as a story that is not there, and the superadmin always may", async () => {
    const { storyId, publicId } = await reprivatised("Held private");
    const { takeDownEdition } = await import("@/app/e/actions");
    as("owner");
    const refused = await takeDownEdition(publicId);
    expect(refused).toEqual({ ok: false, error: "We can't find this edition." });
    expect(await takeDownEdition(newShareKey())).toEqual(refused);
    // The story's own id is its reader's alone: it names nothing a take-down can act on.
    expect(await takeDownEdition(storyId)).toEqual(refused);
    expect((await state(storyId)).removed_at).toBeNull();
    as("reader");
    await (await import("@/app/e/actions")).shareEdition(storyId, "unlisted");
    as("owner");
    expect(await takeDownEdition(publicId)).toEqual({ ok: true });
    const again = await reprivatised("Admin only");
    as("admin");
    expect(await takeDownEdition(again.publicId)).toEqual({ ok: true });
    expect((await state(again.storyId)).removed_by).toBe(ids.admin);
  });
});

/** The props every element of a page carries, as the server hands them to the browser, with the page's Suspense children called as the server would. */
async function propsOf(page: () => Promise<{ default: unknown }>, params: Record<string, string>): Promise<string> {
  const seen: unknown[] = [];
  const pending: Promise<unknown>[] = [];
  const walk = (node: unknown, depth = 0): void => {
    if (depth > 14 || node === null || node === undefined || typeof node === "function") return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, depth + 1));
    if (typeof node !== "object") return;
    if (!("props" in node)) return Object.values(node).forEach((v) => walk(v, depth + 1));
    const element = node as ReactElement<Record<string, unknown>>;
    const { children, fallback, ...rest } = element.props;
    seen.push(rest);
    walk(children, depth + 1);
    if (element.type === Suspense) pending.push(Promise.resolve(children).then((child) => (typeof (child as ReactElement)?.type === "function" ? ((child as ReactElement).type as (p: unknown) => Promise<unknown>)((child as ReactElement).props).then((out) => walk(out, 1)) : undefined)));
    void fallback;
  };
  const render = (await page()).default as (props: unknown) => unknown;
  walk(await render({ params: Promise.resolve(params) }));
  await Promise.all(pending);
  return JSON.stringify(seen);
}

describe("a shared edition's page", () => {
  it("lets an anonymous owner open their own edition with the share control but without the signed-out consent control", async () => {
    const { storyId } = await setup("Anonymous owner");
    const ownerId = `anon_${"a".repeat(32)}`;
    await db.updateTable("story").set({ reader_id: ownerId }).where("id", "=", storyId).execute();
    asAnonymous(ownerId);

    const props = await propsOf(() => import("@/app/e/[id]/page"), { id: storyId });
    expect(props).toContain('"aria-labelledby":"c1"');
    expect(props).toContain('"storyId"');
    expect(props).not.toContain('"hasConsent"');
    expect(mocked.editionOptions.at(-1)).toEqual({ passive: false });
  });

  it("never hands another reader the story's own id: the world's author and an admin are given the edition's address to act on", async () => {
    const { storyId } = await setup("Serialised");
    as("reader");
    const { publicId } = (await (await import("@/app/e/actions")).shareEdition(storyId, "public")) as { publicId: string };
    const page = () => import("@/app/e/[id]/page");
    for (const who of ["owner", "admin", "other"] as const) {
      as(who);
      const props = await propsOf(page, { id: publicId });
      expect(props, who).not.toContain(storyId);
      if (who === "owner" || who === "admin") expect(props, who).toContain(`"address":"${publicId}"`);
      if (who === "other") expect(props, who).not.toContain('"name":"robots"');
    }
    as("signed out");
    await expect(propsOf(page, { id: publicId })).rejects.toThrow("NEXT_NOT_FOUND");
    // Its own reader holds the id already, and is given it to share by.
    as("reader");
    expect(await propsOf(page, { id: publicId })).toContain(`"storyId":"${storyId}"`);
  });
});

describe("signed-out edition permission", () => {
  const grant = async (storyId: string) => (await import("@/app/e/actions")).setGuestEditionAccess(storyId, true, true);
  const origin = "https://ifstori.example";
  const metadataOf = async (id: string) => (await import("@/app/e/[id]/page")).generateMetadata({ params: Promise.resolve({ id }) });
  /** Asks with the site's origin set as given (none when undefined), and puts the setting back as it was. */
  async function underOrigin<T>(configured: string | undefined, ask: () => Promise<T>): Promise<T> {
    const before = process.env.BETTER_AUTH_URL;
    if (configured === undefined) delete process.env.BETTER_AUTH_URL;
    else process.env.BETTER_AUTH_URL = configured;
    try {
      return await ask();
    } finally {
      if (before === undefined) delete process.env.BETTER_AUTH_URL;
      else process.env.BETTER_AUTH_URL = before;
    }
  }

  async function prepared(name: string) {
    const made = await setup(name);
    await finishForGuest(made.storyId);
    await setRating(db, made.worldId, "everyone", actor);
    as("reader");
    const shared = await (await import("@/app/e/actions")).shareEdition(made.storyId, "public");
    return { ...made, publicId: (shared as { publicId: string }).publicId };
  }

  it("does not offer a sample from a private world, but finds one in the requested public world", async () => {
    const closed = await setup("Private sample world", "private");
    await shelvePlan(db, closed.worldId, personalised("A private sample"));
    expect(await publicSampleForWorld(db, closed.worldId)).toBeNull();

    const open = await setup("Public sample world");
    await shelvePlan(db, open.worldId, personalised("A public sample"));
    expect(await publicSampleForWorld(db, open.worldId)).toMatchObject({ worldName: "Public sample world" });
  });

  it("requires owner review, a published public edition, a finished path and the approved world state", async () => {
    const made = await setup("Guest gate");
    await setRating(db, made.worldId, "everyone", actor);
    as("reader");
    const { publicId } = (await (await import("@/app/e/actions")).shareEdition(made.storyId, "public")) as { publicId: string };
    const { setGuestEditionAccess: consent } = await import("@/app/e/actions");
    expect(await consent(made.storyId, true, false)).toEqual({ ok: false, error: "Review the edition and confirm before offering it." });
    expect(await consent(made.storyId, true, true)).toMatchObject({ ok: false });

    await finishForGuest(made.storyId);
    await setRating(db, made.worldId, "teens", actor);
    expect(await consent(made.storyId, true, true)).toMatchObject({ ok: false });
    await setRating(db, made.worldId, "everyone", actor);

    as("signed out");
    for (const address of [made.storyId, randomUUID(), "bad"]) {
      expect(await readableGuestEdition(address)).toMatchObject({ ok: false, reason: "not_found" });
    }
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: false, reason: "not_found" });

    as("other");
    expect(await consent(made.storyId, true, true)).toMatchObject({ ok: false });
    as("admin");
    expect(await consent(made.storyId, true, true)).toMatchObject({ ok: false });

    as("reader");
    expect(await consent(made.storyId, true, true)).toEqual({ ok: true });
    as("signed out");
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: true, access: "guest", status: { allowed: true, eligible: true } });
  });

  it("keeps a public address behind current consent for an anonymous non-owner", async () => {
    const { publicId } = await prepared("Anonymous non-owner");
    asAnonymous(`anon_${"b".repeat(32)}`);
    await expect(propsOf(() => import("@/app/e/[id]/page"), { id: publicId })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("revokes old links after story downgrade, world withdrawal or restoration", async () => {
    const { storyId, worldId, publicId } = await prepared("Revoked");
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    as("signed out");
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: true });

    as("reader");
    await (await import("@/app/e/actions")).shareEdition(storyId, "unlisted");
    expect(await guestEditionStatus(db, { publicId })).toMatchObject({ eligible: false, hasConsent: false, allowed: false });
    await (await import("@/app/e/actions")).shareEdition(storyId, "public");
    expect(await guestEditionStatus(db, { publicId })).toMatchObject({ eligible: true, hasConsent: false, allowed: false });
    as("signed out");
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: false, reason: "not_found" });

    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    await db.updateTable("world").set({ visibility: "private" }).where("id", "=", worldId).execute();
    expect(await guestEditionStatus(db, { publicId })).toMatchObject({ eligible: false, hasConsent: true, allowed: false });
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    expect(await guestEditionStatus(db, { publicId })).toMatchObject({ eligible: true, hasConsent: true, allowed: false });
    as("signed out");
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: false, reason: "not_found" });

    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    const generation = async () => Number((await db.selectFrom("world").select("guest_edition_generation").where("id", "=", worldId).executeTakeFirstOrThrow()).guest_edition_generation);
    const beforeWithdrawal = await generation();
    await db.updateTable("world").set({ removed_at: new Date() }).where("id", "=", worldId).execute();
    expect(await generation()).toBeGreaterThan(beforeWithdrawal);
    as("signed out");
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: false, reason: "not_found" });
    await db.updateTable("world").set({ removed_at: null }).where("id", "=", worldId).execute();
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: false, reason: "not_found" });

    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    const beforeArchive = await generation();
    await db.updateTable("world").set({ archived_at: new Date() }).where("id", "=", worldId).execute();
    expect(await generation()).toBeGreaterThan(beforeArchive);
    await db.updateTable("world").set({ archived_at: null }).where("id", "=", worldId).execute();
    as("signed out");
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: false, reason: "not_found" });
  });

  it("clears consent on an edition take-down and does not restore it with the edition", async () => {
    const { storyId, publicId } = await prepared("Taken down with consent");
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });

    as("owner");
    const { takeDownEdition, restoreEdition } = await import("@/app/e/actions");
    expect(await takeDownEdition(publicId)).toEqual({ ok: true });
    expect((await state(storyId)).removed_at).not.toBeNull();
    expect((await db.selectFrom("story").select("guest_edition_consent_generation").where("id", "=", storyId).executeTakeFirstOrThrow()).guest_edition_consent_generation).toBeNull();

    as("signed out");
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: false, reason: "not_found" });
    as("admin");
    expect(await restoreEdition(publicId)).toEqual({ ok: true });
    as("signed out");
    expect(await readableGuestEdition(publicId)).toMatchObject({ ok: false, reason: "not_found" });
  });

  it("invalidates consent on source, rights, rating and ready-operation changes", async () => {
    const { storyId, worldId, publicId } = await prepared("Eligibility changes");
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    const consentGeneration = Number((await db.selectFrom("story").select("guest_edition_consent_generation").where("id", "=", storyId).executeTakeFirstOrThrow()).guest_edition_consent_generation);
    const generation = async () => Number((await db.selectFrom("world").select("guest_edition_generation").where("id", "=", worldId).executeTakeFirstOrThrow()).guest_edition_generation);
    const changed = async (change: () => Promise<unknown>, eligible = true) => {
      const before = await generation();
      await change();
      expect(await generation()).toBeGreaterThan(before);
      expect(await guestEditionStatus(db, { publicId })).toMatchObject({ eligible, hasConsent: true, allowed: false });
      expect(Number((await db.selectFrom("story").select("guest_edition_consent_generation").where("id", "=", storyId).executeTakeFirstOrThrow()).guest_edition_consent_generation)).toBe(consentGeneration);
    };

    const extra = await ingestConfirmedBook(db, {
      raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"),
      slug: `guest-extra-${randomUUID()}`,
      rightsBasis: "public_domain_us",
    });
    await changed(() => db.insertInto("world_source").values({ world_id: worldId, work_id: extra.workId, publication_order: 2, in_world_order: 2 }).execute());
    await changed(() => db.deleteFrom("world_source").where("world_id", "=", worldId).where("work_id", "=", extra.workId).execute());
    await changed(() => db.updateTable("work").set({ rights_basis: "uploader_confirmed" }).where("id", "=", bookId).execute());
    await changed(() => setRating(db, worldId, "teens", actor), false);
    await changed(() => setRating(db, worldId, "everyone", actor));
    await changed(() => unmarkReady(db, worldId, actor), false);
    await changed(() => markReady(db, worldId, actor));
  });

  it("clears saved consent when the story changes owners", async () => {
    const { storyId, publicId } = await prepared("Consent follows its owner");
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });

    await db.updateTable("story").set({ reader_id: ids.other }).where("id", "=", storyId).execute();
    expect((await db.selectFrom("story").select("guest_edition_consent_generation").where("id", "=", storyId).executeTakeFirstOrThrow()).guest_edition_consent_generation).toBeNull();
    expect(await guestEditionStatus(db, { publicId })).toMatchObject({ eligible: true, hasConsent: false, allowed: false });
  });

  it("keeps guest output out of indexing and sends it only to a public sample or home", async () => {
    const { storyId, publicId } = await prepared("Rendered for a guest");
    as("reader");
    await grant(storyId);
    const ownerProps = await propsOf(() => import("@/app/e/[id]/page"), { id: publicId });
    expect(ownerProps).toContain('"active":true');

    asAnonymous(`anon_${"c".repeat(32)}`);
    const before = await readSideCounts();
    const props = await propsOf(() => import("@/app/e/[id]/page"), { id: publicId });
    expect(await readSideCounts()).toEqual(before);
    expect(mocked.editionOptions.at(-1)).toEqual({ passive: true });
    expect(props).not.toContain(storyId);
    expect(props).not.toContain(ids.reader);
    expect(props).not.toContain("share_key");
    expect(props).toMatch(/"href":"\/t\/[^"]+\/first"/);
    expect(props).not.toContain('"/w/');
    expect(props).toContain('"name":"robots"');
    expect(props).toContain('"content":"noindex"');
    expect(await underOrigin(undefined, () => metadataOf(publicId))).toMatchObject({ title: "An edition" });
  });

  it("gives an offered edition its approved title, a generic line and the brand's cover at its public address, and nothing of the story", async () => {
    const { storyId, publicId } = await prepared("Offered metadata");
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    const title = "Tale of Offered metadata";
    const description = "A finished story from ifstori. What would you have done?";
    const image = `${origin}/covers/ifstori-share.png`;
    const meta = await underOrigin(origin, () => metadataOf(publicId));
    expect(meta).toEqual({
      title,
      description,
      openGraph: { title, description, url: `${origin}/e/${publicId}`, siteName: "ifstori", type: "website", images: [{ url: image, width: 1200, height: 630, alt: "ifstori" }] },
      twitter: { card: "summary_large_image", title, description, images: [image] },
    });
    expect(() => readFileSync("public/covers/ifstori-share.png")).not.toThrow();
    for (const hidden of [storyId, ids.reader, "Ada Lovelace", "The case was settled.", "Agnes did accuse-hurd."]) expect(JSON.stringify(meta)).not.toContain(hidden);
  });

  it("gives an edition that is not offered the generic metadata, as before", async () => {
    const { storyId, worldId, publicId } = await prepared("Not offered");
    const generic = { title: "An edition" };
    const asked = () => underOrigin(origin, () => metadataOf(publicId));
    expect(await asked()).toEqual(generic);
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    expect(await asked()).toMatchObject({ title: "Tale of Not offered" });
    await (await import("@/app/e/actions")).shareEdition(storyId, "unlisted");
    expect(await asked()).toEqual(generic);
    await (await import("@/app/e/actions")).shareEdition(storyId, "public");
    expect(await asked()).toEqual(generic);
    expect(await grant(storyId)).toEqual({ ok: true });
    await db.updateTable("world").set({ visibility: "private" }).where("id", "=", worldId).execute();
    expect(await asked()).toEqual(generic);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    expect(await asked()).toEqual(generic);
    as("owner");
    expect(await (await import("@/app/e/actions")).takeDownEdition(publicId)).toEqual({ ok: true });
    expect(await asked()).toEqual(generic);
  });

  it("gives the generic metadata to an unknown, malformed or internal address, even to its owner", async () => {
    const { storyId, publicId } = await prepared("Unknown addresses");
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    expect(await underOrigin(origin, () => metadataOf(publicId))).toMatchObject({ title: "Tale of Unknown addresses" });
    for (const address of [newShareKey(), "bad", storyId, randomUUID()]) expect(await underOrigin(origin, () => metadataOf(address)), address).toEqual({ title: "An edition" });
  });

  it("gives an offered edition the same metadata to every visitor", async () => {
    const { storyId, publicId } = await prepared("Same for everyone");
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    const offered = await underOrigin(origin, () => metadataOf(publicId));
    for (const who of ["reader", "other", "admin", "signed out"] as const) {
      as(who);
      expect(await underOrigin(origin, () => metadataOf(publicId)), who).toEqual(offered);
    }
    asAnonymous(`anon_${"e".repeat(32)}`);
    expect(await underOrigin(origin, () => metadataOf(publicId))).toEqual(offered);
  });

  it("keeps the generic metadata for an offered edition while the site has no configured origin", async () => {
    const { storyId, publicId } = await prepared("No origin");
    as("reader");
    expect(await grant(storyId)).toEqual({ ok: true });
    expect(await underOrigin(undefined, () => metadataOf(publicId))).toEqual({ title: "An edition" });
  });

  it("tells the owner who can open the edition now, for the share line under its ending, and tells nobody else", async () => {
    const { storyId, publicId } = await prepared("Share line");
    const { readShare } = await import("@/app/t/[slug]/read/actions");
    as("reader");
    expect(await readShare(storyId)).toEqual({ publicId, visibility: "public", worldOpen: true, takenDown: false, webReaders: false });
    expect(await grant(storyId)).toEqual({ ok: true });
    expect(await readShare(storyId)).toMatchObject({ webReaders: true });
    as("other");
    expect(await readShare(storyId)).toBeNull();
    as("signed out");
    expect(await readShare(storyId)).toBeNull();
  });
});

describe("the owner's edition controls", () => {
  const controls = (optedIn: boolean) =>
    renderToStaticMarkup(createElement(ShareControl, { storyId: ids.owner, current: "public", publicId: "Xq7Rk2mVd9cLw4Ht8Ns3Ab", worldOpen: true, title: "The Fog Ledger", optedIn }));

  it("names signed-in readers and never anyone, and offers the share sheet only once signed-out readers are allowed", () => {
    const html = controls(false);
    expect(html).toContain("Any signed-in reader");
    expect(html).toContain(">Copy<");
    expect(html).not.toMatch(/anyone|everyone/i);
    expect(controls(true)).toContain("Share link");
    expect(controls(true)).not.toContain(">Copy<");
  });
});

describe("reports", () => {
  const prepared = async (name: string) => {
    const made = await setup(name);
    as("reader");
    const { publicId } = (await (await import("@/app/e/actions")).shareEdition(made.storyId, "public")) as { publicId: string };
    return { ...made, publicId };
  };
  const report = async (address: string, reason = "rating", note = "") => (await import("@/app/e/actions")).reportEdition(address, reason, note);
  const open = (storyId: string) => db.selectFrom("report").select(["reason", "note", "reporter_id"]).where("story_id", "=", storyId).where("resolved_at", "is", null).execute();

  it("needs sign-in, a reason from the list and an edition that is not your own; one open report each", async () => {
    const { publicId, storyId } = await prepared("Reported");
    as("signed out");
    expect(await report(publicId)).toEqual({ ok: false, error: "Sign in to report it." });
    as("reader");
    expect(await report(publicId)).toEqual({ ok: false, error: "It is your own edition." });
    as("other");
    expect(await report(publicId, "spam")).toEqual({ ok: false, error: "That is not one of the choices." });
    expect(await report(publicId, "rating", "x".repeat(1001))).toEqual({ ok: false, error: "Keep the note under 1000 letters." });
    expect(await report(publicId, "rating", "  Too frightening for teens.  ")).toEqual({ ok: true });
    expect(await report(publicId, "harmful")).toEqual({ ok: true });
    expect(await open(storyId)).toEqual([{ reason: "rating", note: "Too frightening for teens.", reporter_id: ids.other }]);
    expect(await report(randomUUID())).toEqual({ ok: false, error: "That is not one of the choices." });
  });

  it("is refused for one that cannot be opened, and limited to twenty a day", async () => {
    const { publicId, storyId } = await prepared("Limited");
    await db.updateTable("story").set({ visibility: "private" }).where("id", "=", storyId).execute();
    as("other");
    expect(await report(publicId)).toEqual({ ok: false, error: "We can't find this edition." });
    await db.updateTable("story").set({ visibility: "public" }).where("id", "=", storyId).execute();
    for (let i = 0; i < 20; i++) await db.insertInto("report").values({ id: randomUUID(), story_id: storyId, reason: "other", reporter_id: ids.admin, resolved_at: new Date(), resolution: "dismissed" }).execute();
    as("admin");
    expect(await report(publicId)).toEqual({ ok: false, error: TOO_MANY_REPORTS });
  });

  it("is settled by a take-down, by the world's author or an admin and no one else; only an admin restores", async () => {
    const { publicId, storyId } = await prepared("Taken");
    as("other");
    await report(publicId);
    const { takeDownEdition, restoreEdition } = await import("@/app/e/actions");
    for (const who of ["signed out", "other", "reader"] as const) {
      as(who);
      expect((await takeDownEdition(publicId)).ok).toBe(false);
    }
    expect((await state(storyId)).removed_at).toBeNull();
    as("owner");
    expect(await takeDownEdition(publicId)).toEqual({ ok: true });
    const taken = await state(storyId);
    expect(taken.removed_at).not.toBeNull();
    expect(taken.removed_by).toBe(ids.owner);
    expect(await open(storyId)).toEqual([]);
    expect(await db.selectFrom("report").select("resolution").where("story_id", "=", storyId).executeTakeFirstOrThrow()).toEqual({ resolution: "taken_down" });
    expect(await restoreEdition(publicId)).toEqual({ ok: false, error: "We can't find this edition." });
    as("admin");
    expect(await restoreEdition(publicId)).toEqual({ ok: true });
    expect((await state(storyId)).removed_at).toBeNull();
    // An admin may take down any story, wherever it is set.
    expect(await takeDownEdition(publicId)).toEqual({ ok: true });
  });
});
