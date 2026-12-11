// A story's own pictures (its frontispiece) are served by the rule that lets someone read the story, not the world's, under a
// random art token of the story's own, never its id: its reader and the superadmin see a private one; the world's author and every
// other reader get what a missing picture gets; a story that is shared is open to whoever may read it.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/plates/[world]/[place]/route";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { frontispieceFor } from "@/src/art/frontispiece";
import { ingestConfirmedBook } from "./rights-fixture";
import type { Db } from "@/src/db";
import { writePlate } from "@/src/plates/files";
import type { Visibility } from "@/src/publishing/visibility";
import { createStory } from "@/src/story/store";
import { setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";

type TestReader = { id: string; kind: "user" | "anonymous"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };
const mocked = vi.hoisted(() => ({ reader: null as unknown }));
vi.mock("next/headers", async (original) => ({ ...(await original<typeof import("next/headers")>()), cookies: async () => ({ get: () => undefined, set: () => {} }) }));
vi.mock("@/src/identity/reader", async (original) => ({ ...(await original<typeof import("@/src/identity/reader")>()), currentReader: async () => mocked.reader }));

const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const STYLE = "plate-pieces@1";
const ids = { author: "userAuthor", reader: "userReader", other: "userOther", admin: "userAdmin" };
const user = (id: string, isSuperadmin = false): TestReader => ({ id, kind: "user", isSuperadmin, isAuthor: true, canBuildOnSiteKeys: false });
const as = (who: keyof typeof ids | "signed out") => void (mocked.reader = who === "signed out" ? null : user(ids[who], who === "admin"));

describe("a story's frontispiece, served", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let dir: string;
  let workId: string;

  /** A world rated teens, and a story the reader began in it, with its frontispiece drawn (a file) under the story's art token. */
  async function drawn(visibility: { world?: Visibility; story?: Visibility } = {}) {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: `World ${worldId}`, owner_id: ids.author }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await db.updateTable("world").set({ visibility: visibility.world ?? "public" }).where("id", "=", worldId).execute();
    await setRating(db, worldId, "teens", "author:test");
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    const token = randomUUID();
    await db.updateTable("story").set({ reader_id: ids.reader, visibility: visibility.story ?? "private", art_token: token }).where("id", "=", storyId).execute();
    await writePlate(worldId, token, WEBP, "teens", dir, STYLE, "frontispiece", { alt: "A silhouette of the story’s protagonist, standing." });
    return { worldId, storyId, token, name: `${token}.frontispiece.plate-pieces.1.webp` };
  }
  const get = (worldId: string, name: string) => GET(new Request("http://x/plates/w/p"), { params: Promise.resolve({ world: worldId, place: name }) } as never);
  const status = async (who: keyof typeof ids | "signed out", art: { worldId: string; name: string }) => {
    as(who);
    return (await get(art.worldId, art.name)).status;
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db;
    (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db;
    dir = await mkdtemp(path.join(tmpdir(), "story-art-"));
    ({ workId } = await ingestConfirmedBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
    vi.stubEnv("PLATES_DIR", dir);
    for (const [key, id] of Object.entries(ids)) {
      await db.insertInto("auth_user").values({ id, name: key, email: `${key}@example.com`, role: key === "admin" ? "superadmin" : "author", site_keys: false }).execute();
    }
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    delete (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb;
    delete (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb;
    await rm(dir, { recursive: true, force: true });
    await drop();
  });

  it("on a private story is its reader's and the superadmin's alone: the world's author, another reader and a visitor get a 404, as for a picture that is not there", async () => {
    const art = await drawn({ world: "public", story: "private" });
    expect(await status("reader", art)).toBe(200);
    expect(await status("admin", art)).toBe(200);
    for (const who of ["author", "other", "signed out"] as const) expect(await status(who, art), who).toBe(404);
    // The same answer, in the same words, as a picture that was never drawn.
    as("author");
    const refused = await get(art.worldId, art.name);
    const missing = await get(art.worldId, `${randomUUID()}.frontispiece.plate-pieces.1.webp`);
    expect(refused.status).toBe(missing.status);
    expect(await refused.text()).toBe(await missing.text());
    expect(refused.headers.get("cache-control")).toBe("no-store");

    // Private to the reader even when the world is unlisted or public to everyone else; and a private world is closed to all but its author and the superadmin.
    const closed = await drawn({ world: "private", story: "private" });
    expect(await status("reader", closed)).toBe(404);
    expect(await status("author", closed)).toBe(404);
    expect(await status("admin", closed)).toBe(200);
  });

  it("serves the reader the picture itself, never shared by a cache", async () => {
    const art = await drawn();
    as("reader");
    const response = await get(art.worldId, art.name);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("cache-control")).toBe("private, no-cache");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(WEBP);
    const etag = response.headers.get("etag")!;
    const again = await GET(new Request("http://x/plates/w/p", { headers: { "if-none-match": etag } }), { params: Promise.resolve({ world: art.worldId, place: art.name }) } as never);
    expect(again.status).toBe(304);
    expect(again.headers.get("cache-control")).toBe("private, no-cache");
  });

  it("on a shared story is open to whoever may read the story, and not past what closes it", async () => {
    for (const shared of ["unlisted", "public"] as const) {
      const art = await drawn({ world: "public", story: shared });
      for (const who of ["reader", "author", "other", "signed out", "admin"] as const) expect(await status(who, art), `${shared} / ${who}`).toBe(200);
    }
    // Taken down, it is the reader's and the superadmin's again.
    const down = await drawn({ world: "public", story: "unlisted" });
    await db.updateTable("story").set({ removed_at: new Date(), removed_by: ids.admin }).where("id", "=", down.storyId).execute();
    expect(await status("other", down)).toBe(404);
    expect(await status("signed out", down)).toBe(404);
    expect(await status("reader", down)).toBe(200);
    expect(await status("admin", down)).toBe(200);
    // In a world that has gone private it is closed to everyone but the world's author and the superadmin; the author is let in to a shared story.
    const shut = await drawn({ world: "private", story: "unlisted" });
    expect(await status("other", shut)).toBe(404);
    expect(await status("reader", shut)).toBe(404);
    expect(await status("author", shut)).toBe(200);
  });

  it("is named by the art token alone: the story's id is no way in, and a token is of its own story's world", async () => {
    const art = await drawn({ story: "public" });
    // The same picture filed under the story's id, as it once was, is not served to anyone, its reader included.
    await writePlate(art.worldId, art.storyId, WEBP, "teens", dir, STYLE, "frontispiece");
    for (const who of ["reader", "admin", "signed out"] as const) expect(await status(who, { worldId: art.worldId, name: `${art.storyId}.frontispiece.plate-pieces.1.webp` }), who).toBe(404);
    // The token of a story of one world, asked for under another's.
    const elsewhere = await drawn({ story: "public" });
    expect(await status("signed out", { worldId: elsewhere.worldId, name: art.name })).toBe(404);
    // And a rating tightened since it was drawn hides it, as it hides any picture.
    as("reader");
    await setRating(db, art.worldId, "everyone", "author:test");
    expect(await status("reader", art)).toBe(404);
  });

  it("is addressed without the story's id: the page's address for it holds only the token", async () => {
    const art = await drawn();
    await db.updateTable("story").set({ world_seq: null }).where("id", "=", art.storyId).execute();
    // The page's view of a story whose world's style draws no frontispiece shows none; the address, where there is one, has the token.
    expect(await frontispieceFor(db, art.storyId, dir)).toEqual({ shown: null, pending: false });
    const { drawnPiece } = await import("@/src/plates/pieces");
    const found = await drawnPiece(art.worldId, art.token, "frontispiece", STYLE, "teens", dir);
    expect(found?.src).toBe(`/plates/${art.worldId}/${art.name}?v=${found!.src.split("?v=")[1]}`);
    expect(found!.src).not.toContain(art.storyId);
    expect(JSON.stringify(found)).not.toContain(art.storyId);
  });

  it("keeps an unpublished candidate cover private to its author, then serves it only when that exact cover is published", async () => {
    const world = await drawn();
    const candidateId = randomUUID();
    await db
      .insertInto("author_story")
      .values({ id: candidateId, world_id: world.worldId, author_id: ids.author, request_key: randomUUID(), premise: "A lodger finds a letter", genre: "mystery", world_seq: 0, state: "ready" })
      .execute();
    const name = `${candidateId}.plate-pieces.1.webp`;
    await writePlate(world.worldId, candidateId, WEBP, "teens", dir, STYLE);

    as("author");
    const preview = await get(world.worldId, name);
    expect(preview.status).toBe(200);
    expect(preview.headers.get("cache-control")).toBe("private, no-store");
    as("other");
    expect((await get(world.worldId, name)).status).toBe(404);

    await db.insertInto("story_plan_pool").values({ id: candidateId, world_id: world.worldId, plan: JSON.parse(JSON.stringify(PLAN)), world_seq: 0, story_id: null }).execute();
    await db.updateTable("author_story").set({ published_at: new Date(), pool_id: candidateId }).where("id", "=", candidateId).execute();
    expect((await get(world.worldId, name)).status).toBe(200);
    as("signed out");
    expect((await get(world.worldId, name)).status).toBe(200);

    const otherPoolId = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: otherPoolId, world_id: world.worldId, plan: JSON.parse(JSON.stringify(PLAN)), world_seq: 0, story_id: null }).execute();
    await db.updateTable("author_story").set({ pool_id: otherPoolId }).where("id", "=", candidateId).execute();
    expect((await get(world.worldId, name)).status).toBe(404);
    const typeOnlyName = `${otherPoolId}.plate-pieces.1.webp`;
    await writePlate(world.worldId, otherPoolId, WEBP, "teens", dir, STYLE);
    as("signed out");
    expect((await get(world.worldId, typeOnlyName)).status).toBe(404);
    const elsewhere = await drawn();
    expect((await get(elsewhere.worldId, name)).status).toBe(404);
  });
});
