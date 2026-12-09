import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { createStory } from "@/src/story/store";
import { loadWorldMaterial } from "@/src/story/world";
import { applyEdits } from "@/src/world/edits";
import { loadOperations } from "@/src/world/log";
import { replay, stateHash } from "@/src/world/reducer";
import { pinFor, snapshotAt } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

describe("pinned world snapshots", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    world = await buildWorld(db);
  });
  afterAll(async () => drop());

  it("replays to the live state at the current seq and is written once", async () => {
    const { worldId, seq } = world;
    const snapshot = await snapshotAt(db, worldId, seq);
    const live = replay(await loadOperations(db, worldId));
    expect(snapshot.seq).toBe(seq);
    expect(stateHash(snapshot.state)).toBe(stateHash(live));
    const projected = await db.selectFrom("projection_state").select("state_sha256").where("world_id", "=", worldId).executeTakeFirstOrThrow();
    expect(stateHash(snapshot.state)).toBe(projected.state_sha256);
    // The names in the book are counted outside the reducer, and kept with it.
    expect(snapshot.mentions[world.id.harrow]).toBeGreaterThan(snapshot.mentions[world.id.agnes]);
    expect(snapshot.mentions[world.id.abe]).toBe(0);

    const rows = await db.selectFrom("world_snapshot").select(["seq", "state"]).where("world_id", "=", worldId).execute();
    expect(rows.map((r) => Number(r.seq))).toEqual([seq]);
    expect(stateHash((rows[0].state as unknown as { state: typeof live }).state)).toBe(stateHash(live));
    await expect(snapshotAt(db, worldId, seq + 5)).rejects.toThrow(/no operation/);
  });

  it("pins to the latest published version, or else the current seq, and an older snapshot stays as it was", async () => {
    const { worldId, id, actor } = world;
    const before = replay(await loadOperations(db, worldId)).seq;
    expect(await pinFor(db, worldId)).toBe(before);

    const published = await applyEdits(db, worldId, [{ kind: "version.publish", label: "first" }], actor);
    expect(published.rejected).toEqual([]);
    const pinned = published.applied[0].seq;
    expect(await pinFor(db, worldId)).toBe(pinned);

    const later = randomUUID();
    const edited = await applyEdits(db, worldId, [{ kind: "entity.add", entityId: later, entityKind: "character", name: "Late Comer", description: "", aliases: [], sourceDivisions: [] }], actor);
    expect(edited.rejected).toEqual([]);
    expect(await pinFor(db, worldId)).toBe(pinned);

    const old = await snapshotAt(db, worldId, pinned);
    expect(old.state.entities[later]).toBeUndefined();
    expect(old.state.entities[id.harrow].name).toBe("Captain Harrow");
    expect(old.state.versions).toEqual([{ label: "first", seq: pinned }]);
    expect((await snapshotAt(db, worldId, edited.applied[0].seq)).state.entities[later].name).toBe("Late Comer");
  });

  it("gives the story creator the same material from the snapshot as from the live projection, and keeps it when the world moves on", async () => {
    const { worldId } = world;
    const seq = replay(await loadOperations(db, worldId)).seq;
    const live = await loadWorldMaterial(db, worldId);
    const pinned = await loadWorldMaterial(db, worldId, seq);
    expect(pinned).toEqual(live);
    expect(pinned.rating).toBe("teens");
    expect(pinned.profile.map((l) => l.field)).toEqual(["period", "tense"]);
    expect(pinned.characters.map((c) => c.name).slice(0, 2)).toEqual(["Captain Harrow", "Agnes Pell"]);
    expect(pinned.places.map((p) => p.name)).toContain("Blue Lantern");

    const edited = await applyEdits(db, worldId, [{ kind: "entity.describe", entityId: world.id.harrow, description: "Changed after the pin." }], world.actor);
    expect(edited.rejected).toEqual([]);
    expect(await loadWorldMaterial(db, worldId, seq)).toEqual(pinned);
    expect((await loadWorldMaterial(db, worldId)).characters.find((c) => c.name === "Captain Harrow")?.description).toBe("Changed after the pin.");
  });

  it("pins a new story, and a story with no pin keeps reading the live projection", async () => {
    const { worldId } = world;
    const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    const story = await db.selectFrom("story").select("world_seq").where("id", "=", storyId).executeTakeFirstOrThrow();
    expect(Number(story.world_seq)).toBe(await pinFor(db, worldId));

    const old = randomUUID();
    await db.insertInto("story").values({ id: old, world_id: worldId }).execute();
    const row = await db.selectFrom("story").select("world_seq").where("id", "=", old).executeTakeFirstOrThrow();
    expect(row.world_seq).toBeNull();
    expect(await loadWorldMaterial(db, worldId, row.world_seq)).toEqual(await loadWorldMaterial(db, worldId));
  });
});
