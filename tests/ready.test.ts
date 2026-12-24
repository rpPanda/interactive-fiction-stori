import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestBook } from "@/src/corpus/store";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { applyEdits, editHistory, undoBody } from "@/src/world/edits";
import { describeOperation } from "@/src/world/describe";
import { loadOperations } from "@/src/world/log";
import { OperationBody } from "@/src/world/operations";
import { listingBlocks, markReady, readiness, readyWorlds, setRating, unmarkReady } from "@/src/world/ready";
import { apply, emptyWorld, OperationRejected, replay } from "@/src/world/reducer";
import { createTestDb } from "./test-db";

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";

describe("a world's rating and readiness", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let workId: string;
  const newWorld = async (name: string) => {
    const id = randomUUID();
    await db.insertInto("world").values({ id, name }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    return id;
  };
  const chooseLook = (worldId: string) => applyEdits(db, worldId, [{ kind: "look.set", look, source: "published" }], actor);
  const state = async (worldId: string) => replay(await loadOperations(db, worldId));

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    ({ workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
  });
  afterAll(async () => drop());

  it("is not ready without a rating or a look, and says which is missing", async () => {
    const worldId = await newWorld("Bare");
    await expect(markReady(db, worldId, actor)).rejects.toThrow(/rating/);
    await setRating(db, worldId, "teens", actor);
    await expect(markReady(db, worldId, actor)).rejects.toThrow(/look/);
    expect(await readiness(db, worldId)).toEqual({ rating: "teens", readyAt: null });
    expect(await readyWorlds(db)).toEqual([]);
  });

  it("reads the same as a replay: a later rating replaces the earlier one and the world stays ready", async () => {
    const worldId = await newWorld("Lanterns");
    await chooseLook(worldId);
    await setRating(db, worldId, "adults", actor);
    await markReady(db, worldId, actor);
    await setRating(db, worldId, "everyone", actor);
    await markReady(db, worldId, actor);

    const replayed = await state(worldId);
    const read = await readiness(db, worldId);
    expect(replayed).toMatchObject({ rating: "everyone", ready: true });
    expect(read.rating).toBe(replayed.rating);
    expect(read.readyAt).toBeInstanceOf(Date);
    expect(await readyWorlds(db)).toEqual([{ id: worldId, name: "Lanterns", address: "lanterns", rating: "everyone", readyAt: read.readyAt, owner_id: null, visibility: "private", share_key: null, removed_at: null }]);
    expect((await loadOperations(db, worldId)).filter((o) => o.body.kind === "world.ready")).toHaveLength(1);
  });

  it("cannot be undone, in a batch or by an undo naming it", async () => {
    const worldId = await newWorld("Fixed");
    await chooseLook(worldId);
    await setRating(db, worldId, "teens", actor);
    await markReady(db, worldId, actor);
    const ops = await loadOperations(db, worldId);
    for (const op of ops.filter((o) => o.body.kind.startsWith("world."))) {
      await expect(undoBody(db, worldId, op.seq)).rejects.toThrow(/changed nothing/);
    }
    expect((await editHistory(db, worldId)).entries.filter((e) => e.op.body.kind.startsWith("world.")).every((e) => e.blocked)).toBe(true);
    expect(OperationBody.safeParse({ kind: "batch", label: "x", bodies: [{ kind: "world.ready" }] }).success).toBe(false);
    expect(OperationBody.safeParse({ kind: "undo", seq: 2, changes: [{ part: "rating", key: "rating", before: null, after: "teens" }] }).success).toBe(false);

    // The look a ready world was marked with cannot be undone away.
    const lookSeq = ops.find((o) => o.body.kind === "look.set")!.seq;
    const undone = await applyEdits(db, worldId, [await undoBody(db, worldId, lookSeq)], actor);
    expect(undone.rejected[0]?.reason).toMatch(/ready for a story/);
    expect((await state(worldId)).look.look).toBeDefined();
  });

  it("can be taken off the shelf and put back, the log's latest of ready and unready winning", async () => {
    const worldId = await newWorld("Shelved");
    await chooseLook(worldId);
    await setRating(db, worldId, "teens", actor);
    await expect(unmarkReady(db, worldId, actor)).rejects.toThrow(/not marked ready/);
    await markReady(db, worldId, actor);
    expect((await readyWorlds(db)).map((w) => w.id)).toContain(worldId);

    await unmarkReady(db, worldId, actor);
    expect(await readiness(db, worldId)).toEqual({ rating: "teens", readyAt: null });
    expect((await readyWorlds(db)).map((w) => w.id)).not.toContain(worldId);
    const off = await state(worldId);
    expect(off.rating).toBe("teens");
    expect("ready" in off).toBe(false);
    await expect(unmarkReady(db, worldId, actor)).rejects.toThrow(/not marked ready/);

    await markReady(db, worldId, actor);
    expect((await readyWorlds(db)).map((w) => w.id)).toContain(worldId);
    expect((await state(worldId)).ready).toBe(true);
    // Taking it off is as fixed as marking it: no undo reaches it.
    const ops = await loadOperations(db, worldId);
    const unreadySeq = ops.find((o) => o.body.kind === "world.unready")!.seq;
    await expect(undoBody(db, worldId, unreadySeq)).rejects.toThrow(/changed nothing/);
    expect(OperationBody.safeParse({ kind: "batch", label: "x", bodies: [{ kind: "world.unready" }] }).success).toBe(false);
  });

  it("leaves archived worlds out", async () => {
    const worldId = await newWorld("Archived");
    await chooseLook(worldId);
    await setRating(db, worldId, "teens", actor);
    await markReady(db, worldId, actor);
    expect((await readyWorlds(db)).map((w) => w.id)).toContain(worldId);
    await db.updateTable("world").set({ archived_at: new Date() }).where("id", "=", worldId).execute();
    expect((await readyWorlds(db)).map((w) => w.id)).not.toContain(worldId);
    expect((await readiness(db, worldId)).readyAt).toBeInstanceOf(Date);
  });
});

describe("rating and ready in the reducer", () => {
  const at = (seq: number) => ({ id: randomUUID(), seq, layer: "curator" as const, actor, proposalId: null });

  it("keeps a world that never used them hashing as before, and refuses repeats", () => {
    expect("rating" in emptyWorld() || "ready" in emptyWorld()).toBe(false);
    const rated = apply(emptyWorld(), { ...at(1), body: { kind: "world.rating.set", rating: "teens" } });
    expect(() => apply(rated, { ...at(2), body: { kind: "world.rating.set", rating: "teens" } })).toThrow(OperationRejected);
  });

  it("describes both in plain words", () => {
    expect(describeOperation({ kind: "world.rating.set", rating: "teens" }, {})).toBe("Rated the world \u201cTeens and up\u201d");
    expect(describeOperation({ kind: "world.ready" }, {})).toBe("Marked the world ready for a story");
    expect(describeOperation({ kind: "world.unready" }, {})).toMatch(/off the shelf/);
  });
});

describe("what keeps a world's sample stories from being listed", () => {
  const open = { visibility: "public", removed_at: null, archived_at: null };
  const ready = { rating: "everyone" as const, readyAt: new Date() };
  it.each([
    ["a world open to everyone, rated, ready and neither taken down nor archived: nothing blocks it", open, ready, []],
    ["a world open to some people only: not open to everyone", { ...open, visibility: "unlisted" }, ready, ["not-public"]],
    ["a private world: not open to everyone", { ...open, visibility: "private" }, ready, ["not-public"]],
    ["a world with no rating: no rating", open, { ...ready, rating: null }, ["no-rating"]],
    ["a world not marked ready: not marked ready", open, { ...ready, readyAt: null }, ["not-ready"]],
    ["a world taken down: taken down", { ...open, removed_at: new Date() }, ready, ["taken-down"]],
    ["an archived world: archived", { ...open, archived_at: new Date() }, ready, ["archived"]],
  ])("%s", (_, world, state, blocks) => {
    expect(listingBlocks(world, state)).toEqual(blocks);
  });
});
