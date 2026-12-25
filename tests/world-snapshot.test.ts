import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { loadCastingMaterial } from "@/src/story/casting";
import { planAhead, PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { planStory } from "@/src/story/planner";
import { createStory } from "@/src/story/store";
import { loadWorldMaterial } from "@/src/story/world";
import { applyEdits } from "@/src/world/edits";
import { loadOperations } from "@/src/world/log";
import { markReady } from "@/src/world/ready";
import { replay, stateHash } from "@/src/world/reducer";
import { pinFor, snapshotAt } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

// A plan comes back at once, from whatever world the planner is handed; no model is reached.
const shelved = vi.hoisted(() => ({ plan: null as unknown }));
vi.mock("@/src/story/planner", async (original) => ({
  ...(await original<typeof import("@/src/story/planner")>()),
  planStory: vi.fn(async () => ({ ok: true, plan: shelved.plan })),
}));

// The fixed-facts check reads a model; the world here has an invariant the plan touches, and none may be reached.
vi.mock("@/src/story/checks/invariants", async (original) => ({
  ...(await original<typeof import("@/src/story/checks/invariants")>()),
  checkFixedFacts: vi.fn(async () => ({ problems: [], callIds: [], checked: [] })),
}));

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
    expect(await db.selectFrom("world_snapshot").select("seq").where("world_id", "=", worldId).where("seq", "=", String(seq + 5)).executeTakeFirst()).toBeUndefined();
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

  it("hands every concurrent reader one snapshot, in the form the table keeps it", async () => {
    const edited = await applyEdits(db, world.worldId, [{ kind: "entity.describe", entityId: world.id.agnes, description: "Keeper, again." }], world.actor);
    const seq = edited.applied[0].seq;
    const [a, b, c] = await Promise.all([snapshotAt(db, world.worldId, seq), snapshotAt(db, world.worldId, seq), snapshotAt(db, world.worldId, seq)]);
    expect(b).toBe(a);
    expect(c).toBe(a);
    const rows = await db.selectFrom("world_snapshot").select("state").where("world_id", "=", world.worldId).where("seq", "=", String(seq)).execute();
    expect(rows).toHaveLength(1);
    const kept = rows[0].state as unknown as { format: number; state: typeof a.state; mentions: typeof a.mentions };
    expect(kept.format).toBe(1);
    expect(Object.keys(a.state.entities)).toEqual(Object.keys(kept.state.entities));
    expect(Object.keys(a.mentions)).toEqual(Object.keys(kept.mentions));
    expect(a.state.entities[world.id.agnes].description).toBe("Keeper, again.");
  });

  it("reads the original unmarked snapshot at its pin after the live world moves on", async () => {
    const pinned = await applyEdits(db, world.worldId, [{ kind: "entity.describe", entityId: world.id.harrow, description: "At the legacy pin." }], world.actor);
    const seq = pinned.applied[0].seq;
    const state = replay((await loadOperations(db, world.worldId)).filter((op) => op.seq <= seq));
    const legacyState = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
    for (const field of ["brief", "situations", "seeds", "standings", "names", "controls", "desk"]) delete legacyState[field];
    const mentions = Object.fromEntries(Object.keys(state.entities).map((id) => [id, 0]));
    await db.insertInto("world_snapshot").values({ world_id: world.worldId, seq, state: JSON.stringify({ state: legacyState, mentions }) }).execute();

    const later = await applyEdits(db, world.worldId, [{ kind: "entity.describe", entityId: world.id.harrow, description: "After the legacy pin." }], world.actor);
    expect(later.rejected).toEqual([]);

    const snapshot = await snapshotAt(db, world.worldId, seq);
    expect(snapshot.seq).toBe(seq);
    expect(snapshot.state.entities[world.id.harrow].description).toBe("At the legacy pin.");
    expect(snapshot.state).not.toHaveProperty("brief");
    const pinnedMaterial = await loadWorldMaterial(db, world.worldId, seq);
    const currentMaterial = await loadWorldMaterial(db, world.worldId);
    expect(pinnedMaterial.characters.find((c) => c.name === "Captain Harrow")?.description).toBe("At the legacy pin.");
    expect(currentMaterial.characters.find((c) => c.name === "Captain Harrow")?.description).toBe("After the legacy pin.");
  });

  it("accepts additive reducer state fields in the current snapshot format", async () => {
    const edited = await applyEdits(db, world.worldId, [{ kind: "entity.describe", entityId: world.id.abe, description: "Additive state pin." }], world.actor);
    const seq = edited.applied[0].seq;
    const state = replay((await loadOperations(db, world.worldId)).filter((op) => op.seq <= seq));
    const reducerExtension = { futureReducerField: { retained: true } };
    await db.insertInto("world_snapshot").values({ world_id: world.worldId, seq, state: JSON.stringify({ format: 1, state: { ...state, ...reducerExtension }, mentions: {} }) }).execute();

    const snapshot = await snapshotAt(db, world.worldId, seq);
    expect((snapshot.state as unknown as Record<string, unknown>).futureReducerField).toEqual(reducerExtension.futureReducerField);
  });

  it("rejects an unknown stored snapshot format without rewriting the row", async () => {
    const edited = await applyEdits(db, world.worldId, [{ kind: "entity.describe", entityId: world.id.abe, description: "Before the future format." }], world.actor);
    const seq = edited.applied[0].seq;
    const state = replay((await loadOperations(db, world.worldId)).filter((op) => op.seq <= seq));
    const future = { format: 2, state, mentions: {} };
    await db.insertInto("world_snapshot").values({ world_id: world.worldId, seq, state: JSON.stringify(future) }).execute();

    await expect(snapshotAt(db, world.worldId, seq)).rejects.toThrow(/unsupported world snapshot format/);
    const row = await db.selectFrom("world_snapshot").select("state").where("world_id", "=", world.worldId).where("seq", "=", String(seq)).executeTakeFirstOrThrow();
    expect(row.state).toEqual(future);
  });

  it("rejects a malformed versioned state at the read boundary", async () => {
    const edited = await applyEdits(db, world.worldId, [{ kind: "entity.describe", entityId: world.id.abe, description: "Malformed snapshot pin." }], world.actor);
    const seq = edited.applied[0].seq;
    const state = JSON.parse(JSON.stringify(replay((await loadOperations(db, world.worldId)).filter((op) => op.seq <= seq)))) as { entities: Record<string, unknown> };
    state.entities[world.id.abe] = null;
    const malformed = { format: 1, state, mentions: {} };
    await db.insertInto("world_snapshot").values({ world_id: world.worldId, seq, state: JSON.stringify(malformed) }).execute();

    await expect(snapshotAt(db, world.worldId, seq)).rejects.toThrow(/invalid world snapshot/);
  });
});

describe("a pooled plan's pin", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    world = await buildWorld(db);
    (await applyEdits(db, world.worldId, [{ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" }], world.actor)).rejected.forEach((r) => {
      throw new Error(r.reason);
    });
    await markReady(db, world.worldId, world.actor);
    const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
    shelved.plan = { ...placeholdered, telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl who reads every letter she copies." }], person: "third" } };
  });
  afterAll(async () => drop());

  it("reaches the story begun from the plan, though the world has moved on, and the writer and grader read the world as planned", async () => {
    const planned = await pinFor(db, world.worldId);
    expect(await planAhead(db, world.worldId)).toBe(true);
    // The planner was given the world as it stood at the pin.
    const input = vi.mocked(planStory).mock.calls.at(-1)![1];
    expect(input.world).toEqual(await loadWorldMaterial(db, world.worldId, planned));
    // So was the casting: the plan's cast is chosen from the people as they stood at the pin.
    expect(input.casting).toEqual(await loadCastingMaterial(db, world.worldId, planned));
    const row = await db.selectFrom("story_plan_pool").select(["id", "world_seq"]).where("world_id", "=", world.worldId).executeTakeFirstOrThrow();
    expect(Number(row.world_seq)).toBe(planned);

    const edited = await applyEdits(db, world.worldId, [{ kind: "entity.describe", entityId: world.id.harrow, description: "Changed after planning." }], world.actor);
    expect(edited.rejected).toEqual([]);
    expect(await pinFor(db, world.worldId)).toBeGreaterThan(planned);

    const begun = await startFromTitle(db, row.id, { tone: "tense" }, randomUUID());
    expect(begun).toMatchObject({ fresh: true });
    const story = await db.selectFrom("story").select(["world_id", "world_seq"]).where("id", "=", (begun as { storyId: string }).storyId).executeTakeFirstOrThrow();
    expect(Number(story.world_seq)).toBe(planned);
    // What the chapter writer (write.ts) and the grader (grade.ts) load for the story: the world as it was planned.
    const material = await loadWorldMaterial(db, story.world_id, story.world_seq);
    expect(material).toEqual(input.world);
    expect(material.characters.find((c) => c.name === "Captain Harrow")?.description).toBe("A captain who comes ashore at dusk.");
    expect(input.casting?.candidates.find((c) => c.name === "Captain Harrow")?.description).toBe("A captain who comes ashore at dusk.");
  });

  it("gives a plan made before pinning a pin when its story is begun", async () => {
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({ id, world_id: world.worldId, plan: JSON.stringify(shelved.plan) }).execute();
    const begun = await startFromTitle(db, id, { tone: "tense" }, randomUUID());
    const story = await db.selectFrom("story").select("world_seq").where("id", "=", (begun as { storyId: string }).storyId).executeTakeFirstOrThrow();
    expect(Number(story.world_seq)).toBe(await pinFor(db, world.worldId));
  });
});
