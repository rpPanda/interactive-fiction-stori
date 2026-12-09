import { randomUUID } from "node:crypto";
import { createServer, type Socket } from "node:net";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import SOURCES from "@/lib/look-drafts/sources.json";
import { checkLook, type Look } from "@/lib/look";
import { lookOfKit } from "@/lib/kit";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import { createDb, type Db } from "@/src/db";
import { currentLook, currentLookForWorld, NEUTRAL_LOOK, READ_LIMITS } from "@/src/looks/current";
import { plateContext } from "@/src/looks/preview";
import { plateWorld, subjectOf } from "@/src/plates/context";
import { appendAndProject } from "@/src/world/projection";
import { setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";

const chosen = { ...PUBLISHED.austen, name: "Logged proof", colors: { ...PUBLISHED.austen.colors, ground: "#f4efe4", leaf: "#ebe3d2" } };

describe("the look a world wears", () => {
  let db: Db;
  let url: string;
  let drop: () => Promise<void>;
  let worldId: string;

  beforeAll(async () => {
    ({ db, url, drop } = await createTestDb());
    const workId = randomUUID();
    await db.insertInto("work").values({ id: workId, slug: SOURCES.austen, title: "A book", file_sha256: "0".repeat(64), rights_basis: "public_domain_us", report: {} }).execute();
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Built" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await appendAndProject(db, worldId, [{ body: { kind: "world.profile.set", field: "period", text: "A winter.", passages: [] }, layer: "curator", actor: "test" }]);
  });
  afterAll(async () => drop());

  const setLook = (look: Look | typeof PUBLISHED_KITS.austen) => appendAndProject(db, worldId, [{ body: { kind: "look.set", look, source: "builder" }, layer: "curator", actor: "test" }]);

  it("is the published look until the built world's log sets one, and then the logged look", async () => {
    expect(await currentLook("austen", db)).toEqual(PUBLISHED.austen);
    expect(await currentLook("holmes", db)).toEqual(PUBLISHED.holmes);

    expect((await setLook(chosen)).rejected).toEqual([]);
    expect(await currentLook("austen", db)).toEqual(chosen);
    expect(await currentLook("holmes", db)).toEqual(PUBLISHED.holmes);
  });

  it("keeps a logged kit whole, and wears its look", async () => {
    const kit = { ...PUBLISHED_KITS.austen, name: "Logged kit", paper: { ...PUBLISHED_KITS.austen.paper, texture: "laid" as const } };
    expect((await setLook(kit)).rejected).toEqual([]);
    const stored = await db.selectFrom("world_derived").select("look").where("world_id", "=", worldId).executeTakeFirst();
    expect((stored?.look as { look: unknown }).look).toEqual(kit);
    expect(await currentLook("austen", db)).toEqual(lookOfKit(kit));
  });

  it("falls back to the published look when the stored look fails the checks", async () => {
    const unreadable = { ...chosen, colors: { ...chosen.colors, ink: chosen.colors.ground } };
    const updated = await db.updateTable("world_derived").set({ look: JSON.stringify({ look: unreadable, source: "builder" }) as never }).where("world_id", "=", worldId).executeTakeFirst();
    expect(Number(updated.numUpdatedRows)).toBe(1);
    expect(await currentLook("austen", db)).toEqual(PUBLISHED.austen);
  });

  it("falls back to the published look when the database cannot be reached", async () => {
    const down = createDb("postgres://eoo:eoo@127.0.0.1:1/eoo");
    try {
      expect(await currentLook("austen", down)).toEqual(PUBLISHED.austen);
    } finally {
      await down.destroy();
    }
  });

  it("falls back to the published look when the database stalls, within the read limits", async () => {
    const limited = createDb(url, { ...READ_LIMITS, connectionTimeoutMillis: 200, statement_timeout: 200 });
    try {
      await db.transaction().execute(async (trx) => {
        await sql`lock table world_derived in access exclusive mode`.execute(trx);
        const started = Date.now();
        expect(await currentLook("austen", limited)).toEqual(PUBLISHED.austen);
        expect(Date.now() - started).toBeLessThan(2000);
      });
    } finally {
      await limited.destroy();
    }
  });

  it("never shows a title's world another book's look when the database cannot answer", async () => {
    const unreadable = { ...chosen, colors: { ...chosen.colors, ink: chosen.colors.ground } };
    await db.updateTable("world_derived").set({ look: JSON.stringify({ look: unreadable, source: "builder" }) as never }).where("world_id", "=", worldId).execute();
    const down = createDb("postgres://eoo:eoo@127.0.0.1:1/eoo");
    try {
      // A world this process has never seen wears the neutral look, which is nobody's published look and passes the floor.
      expect(checkLook(NEUTRAL_LOOK).problems).toEqual([]);
      expect(Object.values(PUBLISHED)).not.toContainEqual(NEUTRAL_LOOK);
      expect(await currentLookForWorld(randomUUID(), down)).toEqual(NEUTRAL_LOOK);
      // A world that answered once wears its own look after that: here the published look of the book it was built from.
      expect(await currentLookForWorld(worldId, db)).toEqual(PUBLISHED.austen);
      expect(await currentLookForWorld(worldId, down)).toEqual(PUBLISHED.austen);
      // A world with neither a logged nor a published look is neutral even when the database answers.
      const stranger = randomUUID();
      await db.insertInto("world").values({ id: stranger, name: "Stranger" }).execute();
      expect(await currentLookForWorld(stranger, db)).toEqual(NEUTRAL_LOOK);
    } finally {
      await down.destroy();
    }
  });

  it("builds the editor's preview from the built world's real places, rating and era, else teens, no era and no places", async () => {
    await setRating(db, worldId, "adults", "test");
    expect(await plateContext("austen", db)).toEqual({ rating: "adults", era: { period: "A winter.", setting: null }, subjects: null });

    const place = (id: string, name: string, mentions: number) =>
      db.insertInto("entity").values({ world_id: worldId, id, kind: "place", name, description: `${name} as the book has it.`, status: "active", merged_into: null, first_block_id: null, mention_count: mentions }).execute();
    await place(randomUUID(), "Netherfield", 3);
    await place(randomUUID(), "Longbourn", 9);
    const { places, sheets, era } = await plateWorld(db, worldId);
    const longbourn = places.find((p) => p.name === "Longbourn")!;

    const context = await plateContext("austen", db);
    expect(context.subjects?.map((s) => s.name)).toEqual(["Longbourn", "Netherfield"]);
    expect(context.subjects?.[0]).toEqual(subjectOf(longbourn, sheets[longbourn.id]));
    expect(context.era).toEqual(era);

    expect(await plateContext("holmes", db)).toEqual({ rating: "teens", era: { period: null, setting: null }, subjects: null });
    const down = createDb("postgres://eoo:eoo@127.0.0.1:1/eoo");
    try {
      expect(await plateContext("austen", down)).toEqual({ rating: "teens", era: { period: null, setting: null }, subjects: null });
    } finally {
      await down.destroy();
    }
  });

  it("falls back when a connection is made but never answers", async () => {
    const sockets: Socket[] = [];
    const silent = createServer((socket) => sockets.push(socket));
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const { port } = silent.address() as { port: number };
    const stuck = createDb(`postgres://eoo:eoo@127.0.0.1:${port}/eoo`, { ...READ_LIMITS, connectionTimeoutMillis: 60_000 });
    try {
      const started = Date.now();
      expect(await currentLook("austen", stuck, 300)).toEqual(PUBLISHED.austen);
      expect(Date.now() - started).toBeLessThan(2000);
    } finally {
      sockets.forEach((socket) => socket.destroy());
      await stuck.destroy().catch(() => {});
      silent.close();
    }
  });
});
