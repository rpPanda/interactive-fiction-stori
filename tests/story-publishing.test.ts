// docs/journeys/publishing.md for a reader's story (Engine H7): who may open it, share it, report it and take it down, on the
// columns the 0017 migration added, and what a shared edition shows. The visitor is whoever the test says.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Suspense, type ReactElement } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestConfirmedBook } from "./rights-fixture";
import type { Db } from "@/src/db";
import { mayTakeDown, newShareKey, storyAccess, type Viewer, type Visibility, type WorldGate } from "@/src/publishing/visibility";
import { FIRST_CHAPTER_FIRST, TOO_MANY_REPORTS, WORLD_PRIVATE } from "@/src/publishing/stories";
import { TAKEN_DOWN } from "@/src/publishing/messages";
import { editionOf } from "@/src/story/edition";
import { PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { shelvePlan } from "./shelf-fixture";
import { createTestDb } from "./test-db";

type TestReader = { id: string; kind: "user" | "anonymous"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };
const mocked = vi.hoisted(() => ({ reader: null as unknown }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
vi.mock("next/headers", async (original) => ({ ...(await original<typeof import("next/headers")>()), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));

const look = Object.values(PUBLISHED)[0];
const actor = "author:test";
const ids = { owner: "userWorldOwner", reader: "userReader", other: "userOther", admin: "userAdmin" };
const user = (id: string, isSuperadmin = false): TestReader => ({ id, kind: "user", isSuperadmin, isAuthor: true, canBuildOnSiteKeys: false });
const as = (who: keyof typeof ids | "signed out") => void (mocked.reader = who === "signed out" ? null : user(ids[who], who === "admin"));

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

const state = (storyId: string) => db.selectFrom("story").select(["visibility", "public_id", "published_at", "removed_at", "removed_by"]).where("id", "=", storyId).executeTakeFirstOrThrow();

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

beforeEach(() => as("signed out"));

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
  });
});

describe("a shared edition", () => {
  it("shows the chapters and the turns taken, and never the name it is printed for, the plan or the choices on offer", async () => {
    const { storyId } = await setup("Shown");
    const edition = await editionOf(db, storyId);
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
  it("never hands another reader the story's own id: the world's author and an admin are given the edition's address to act on", async () => {
    const { storyId } = await setup("Serialised");
    as("reader");
    const { publicId } = (await (await import("@/app/e/actions")).shareEdition(storyId, "public")) as { publicId: string };
    const page = () => import("@/app/e/[id]/page");
    for (const who of ["owner", "admin", "other", "signed out"] as const) {
      as(who);
      const props = await propsOf(page, { id: publicId });
      expect(props, who).not.toContain(storyId);
      if (who === "owner" || who === "admin") expect(props, who).toContain(`"address":"${publicId}"`);
    }
    // Its own reader holds the id already, and is given it to share by.
    as("reader");
    expect(await propsOf(page, { id: publicId })).toContain(`"storyId":"${storyId}"`);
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
