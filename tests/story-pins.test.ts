// Everything a story reads from its world reads its pin: the casting its plan is made from, the world's page and cards,
// and the place a cover picture is drawn for. A row with no pin keeps reading the live projection.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { drawPlates } from "@/src/plates/draw";
import { openingPlace } from "@/src/plates";
import { loadCastingMaterial } from "@/src/story/casting";
import { freePlans, planAhead, PROTAGONIST, retireStaleTitles, startFromTitle } from "@/src/story/pool";
import { eligibleTitles, readyWorldsWithTitles, titlesInWorld, worldPage } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { pinFor, publishedVersions } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { writeTemplate } from "./shelf-fixture";
import { buildWorld, para, part } from "./world-fixture";

// The planner answers at once with the plan a test sets; `during` runs first, standing for the minutes a real plan takes.
const planner = vi.hoisted(() => ({ plan: null as unknown, during: null as null | (() => Promise<void>) }));
// The fixed-facts check reads a model; tests never reach one.
vi.mock("@/src/story/checks/invariants", async (original) => ({
  ...(await original<typeof import("@/src/story/checks/invariants")>()),
  checkFixedFacts: vi.fn(async () => ({ problems: [], callIds: [], checked: [] })),
}));
vi.mock("@/src/story/planner", async (original) => ({
  ...(await original<typeof import("@/src/story/planner")>()),
  planStory: vi.fn(async () => {
    await planner.during?.();
    return { ok: true, plan: planner.plan, callIds: [] };
  }),
}));

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const opening = (title: string, place: string) => ({
  ...placeholdered,
  title,
  acts: placeholdered.acts.map((a, i) => (i === 0 ? { ...a, place } : a)),
  telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" },
});

describe("a world as its pin has it", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;
  let dir: string;
  let pin: number;
  let titleId: string;
  let unpinnedId: string;
  const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => {
    const result = await applyEdits(db, world.worldId, bodies, world.actor);
    expect(result.rejected).toEqual([]);
    return result.applied.at(-1)!.seq;
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    world = await buildWorld(db);
    dir = await mkdtemp(path.join(tmpdir(), "pins-"));
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, world.worldId, world.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", world.worldId).execute();
    pin = await pinFor(db, world.worldId);

    // A title made against the world as it stands, one made before plans carried a pin, both opening in the Blue Lantern.
    titleId = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: titleId, world_id: world.worldId, world_seq: pin, plan: JSON.stringify(opening("Pinned Title", "The common room of the Blue Lantern")) }).execute();
    await writeTemplate(db, titleId);
    unpinnedId = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: unpinnedId, world_id: world.worldId, plan: JSON.stringify(opening("Unpinned Title", "The common room of the Blue Lantern")) }).execute();
    await writeTemplate(db, unpinnedId);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
    await drop();
  });

  it("gives casting the same material from the snapshot as from the live projection, then keeps it when the world moves on", async () => {
    const live = await loadCastingMaterial(db, world.worldId);
    const pinned = await loadCastingMaterial(db, world.worldId, pin);
    expect(pinned).toEqual(live);
    // The sheets, a tension, and the latest word between two people all reach it.
    const harrow = pinned.candidates.find((c) => c.name === "Captain Harrow")!;
    expect(harrow).toMatchObject({ summary: "A captain home from the sea.", age: "adult", description: "A captain who comes ashore at dusk." });
    expect(harrow.tensions.map((t) => t.nature).sort()).toEqual(["grievance", "secret"]);
    expect(pinned.bonds.find((b) => b.from === "Agnes Pell" && b.toward === "Captain Harrow")?.standings).toEqual([
      { axis: "trust", word: "trusts" },
      { axis: "fear", word: "uneasy" },
    ]);
    expect(pinned.allNames).toContain("Cole");

    // Later: a newer word between the two on the same line (ties go to the one written last), a new sheet line, a new character.
    await edit(
      { kind: "relationship.interact", interactionId: randomUUID(), fromId: world.id.agnes, towardId: world.id.harrow, at: part(3), summary: "She turns him away", standings: [{ axis: "trust", word: "distrusts" }], passages: [para(3, 2)], quote: "", certainty: "stated" },
      { kind: "sheet.set", entityId: world.id.harrow, field: "wants", text: "To be forgotten", passages: [] },
      { kind: "entity.add", entityId: randomUUID(), entityKind: "character", name: "Latecomer", description: "", aliases: [], sourceDivisions: [] },
    );
    const now = await loadCastingMaterial(db, world.worldId);
    expect(now).not.toEqual(pinned);
    expect(now.candidates.find((c) => c.name === "Captain Harrow")?.wants).toBe("To be forgotten");
    expect(now.bonds.find((b) => b.from === "Agnes Pell" && b.toward === "Captain Harrow")?.standings).toContainEqual({ axis: "trust", word: "distrusts" });
    expect(await loadCastingMaterial(db, world.worldId, pin)).toEqual(pinned);
    expect((await loadCastingMaterial(db, world.worldId, pin)).allNames).not.toContain("Latecomer");
    // The live projection is also what a call without a seq gets.
    expect(await loadCastingMaterial(db, world.worldId, null)).toEqual(now);
  });

  it("finds a cover's opening place in the world as the plan was made, and in the live world for a plan with no pin", async () => {
    const titles = await titlesInWorld(db, world.worldId);
    const pinned = titles.find((t) => t.planId === titleId)!;
    const unpinned = titles.find((t) => t.planId === unpinnedId)!;
    expect((await openingPlace(db, pinned))?.name).toBe("Blue Lantern");
    expect((await openingPlace(db, unpinned))?.name).toBe("Blue Lantern");

    // The inn is folded into the port after the plan was made: the port now answers to its name.
    await edit({ kind: "entity.merge", fromId: world.id.lantern, intoId: world.id.quell });
    expect((await openingPlace(db, pinned))?.name).toBe("Blue Lantern");
    expect((await openingPlace(db, unpinned))?.name).toBe("Quell");

    // A picture is wanted for each plan's place as its own world has it, drawn from that world's sheet.
    const report = await drawPlates(db, { limit: 5, dryRun: true, dir });
    const wanted = Object.fromEntries(report.wouldDraw.map((w) => [w.placeName, w.prompt]));
    expect(Object.keys(wanted).sort()).toEqual(["Blue Lantern", "Quell"]);
    expect(wanted["Blue Lantern"]).toContain("An inn on the harbour steps.");
    expect(wanted.Quell).toContain("The port the Gull sails from.");
    expect(report.unmatched).toEqual([]);
  });

  it("shows a world's page and card as its published version, and as it stands while it was never published", async () => {
    const harrowLine = async () => (await worldPage(db, world.worldId))?.people.find((p) => p.name === "Captain Harrow")?.line;
    const card = async () => (await readyWorldsWithTitles(db)).find((w) => w.id === world.worldId)?.summary;
    // Never published: no version to hold back, so an edit shows at once.
    await edit({ kind: "sheet.set", entityId: world.id.harrow, field: "summary", text: "A captain home from the sea, by now.", passages: [] });
    expect(await harrowLine()).toBe("A captain home from the sea, by now.");

    await edit({ kind: "version.publish", label: "Opened" });
    await edit({ kind: "sheet.set", entityId: world.id.harrow, field: "summary", text: "A captain nobody expected.", passages: [] }, { kind: "world.profile.set", field: "summary", text: "A different town.", passages: [] });
    expect(await harrowLine()).toBe("A captain home from the sea, by now.");
    expect(await card()).toBe("A harbour town and its lamps.");

    await edit({ kind: "version.publish", label: "Reworked" });
    expect(await harrowLine()).toBe("A captain nobody expected.");
    expect(await card()).toBe("A different town.");
  });
});

describe("a new edition begun from a title after a publish or a rollback", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;
  const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => {
    const result = await applyEdits(db, world.worldId, bodies, world.actor);
    expect(result.rejected).toEqual([]);
    return result.applied.at(-1)!.seq;
  };
  const describeHarrow = (description: string) => edit({ kind: "entity.describe", entityId: world.id.harrow, description });
  /** A listed title planned against the world as of `seq` (none: a plan made before pins), with its first chapter written. */
  const title = async (seq: number | null, name = "A Title") => {
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({ id, world_id: world.worldId, ...(seq === null ? {} : { world_seq: seq }), plan: JSON.stringify(opening(name, "The common room of the Blue Lantern")) }).execute();
    await writeTemplate(db, id);
    return id;
  };
  const begin = (planId: string, key = randomUUID()) => startFromTitle(db, planId, { tone: "tense" }, key);
  const edition = async (started: Awaited<ReturnType<typeof begin>>) => {
    expect(started).toMatchObject({ fresh: true });
    const storyId = (started as { storyId: string }).storyId;
    const story = await db.selectFrom("story").select("world_seq").where("id", "=", storyId).executeTakeFirstOrThrow();
    const chapter = await db.selectFrom("story_chapter").select(["complete", "paragraphs"]).where("story_id", "=", storyId).where("number", "=", 1).executeTakeFirst();
    return { storyId, pin: Number(story.world_seq), chapter };
  };
  const retired = async (planId: string) => (await db.selectFrom("story_plan_pool").select("taken_at").where("id", "=", planId).executeTakeFirstOrThrow()).taken_at?.getTime() === 0;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    world = await buildWorld(db);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await markReady(db, world.worldId, world.actor);
  });
  afterAll(async () => drop());

  it("keeps the world a title was planned against while nothing is published, as before", async () => {
    const planned = await pinFor(db, world.worldId);
    const early = await title(planned);
    await describeHarrow("Edited, not published.");
    expect((await edition(await begin(early))).pin).toBe(planned);
  });

  it("opens an edition on the published version, with the written first chapter, when the title was planned against it or an equal state", async () => {
    const planned = await pinFor(db, world.worldId);
    const fitting = await title(planned);
    const v1 = await edit({ kind: "version.publish", label: "v1" });
    const key = randomUUID();
    const first = await edition(await begin(fitting, key));
    expect(first.pin).toBe(v1);
    expect(first.chapter).toMatchObject({ complete: true, paragraphs: ["The lamps went out on Brook Street at nine."] });
    // The same begin key is the same story, after anything that happens later.
    await describeHarrow("Changed after v1.");
    await edit({ kind: "version.publish", label: "v2" });
    expect(await begin(fitting, key)).toEqual({ storyId: first.storyId, fresh: false });
  });

  it("refuses a title planned against an older version after a publish, takes it off the shelf, and leaves editions already begun on their pin", async () => {
    const [v1, v2] = await publishedVersionSeqs();
    const stale = await title(v1, "Planned on v1");
    const legacy = await title(null, "Planned before pins");
    // Four free rows are planned against another version (two earlier ones, these two); none is counted as on the shelf.
    const freeRows = () => db.selectFrom("story_plan_pool").select((eb) => eb.fn.countAll<string>().as("n")).where("world_id", "=", world.worldId).where("taken_at", "is", null).executeTakeFirstOrThrow().then((r) => Number(r.n));
    expect(await freeRows()).toBe(4);
    expect(await freePlans(db, world.worldId)).toBe(0);
    expect(await begin(stale)).toEqual({ none: "gone" });
    // One refused begin took every stale title off, as the refill does, so the shelf is refilled against v2.
    expect(await freeRows()).toBe(0);
    expect(await retired(stale)).toBe(true);
    expect(await retired(legacy)).toBe(true);
    expect(await freePlans(db, world.worldId)).toBe(0);
    expect(await begin(stale)).toEqual({ none: "gone" });
    expect(await retireStaleTitles(db, world.worldId)).toBe(0);

    // A title planned for one reader who asked is refused the same way, but left as it is.
    const asked = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: asked, world_id: world.worldId, world_seq: v1, begin_key: `ask/${randomUUID()}`, taken_at: new Date(), plan: JSON.stringify(opening("Asked for", "The common room of the Blue Lantern")) }).execute();
    await writeTemplate(db, asked);
    expect(await begin(asked)).toEqual({ none: "gone" });
    expect((await db.selectFrom("story_plan_pool").select("taken_at").where("id", "=", asked).executeTakeFirstOrThrow()).taken_at!.getTime()).toBeGreaterThan(0);

    const current = await title(v2, "Planned on v2");
    expect((await edition(await begin(current))).pin).toBe(v2);
    const stories = await db.selectFrom("story").select("world_seq").where("world_id", "=", world.worldId).execute();
    expect(stories.map((s) => Number(s.world_seq)).sort()).toEqual(expect.arrayContaining([v1, v2]));
  });

  it("follows a rollback: the version rolled back to is the one new editions open on, and titles planned against the one left stop", async () => {
    const [v1, v2] = await publishedVersionSeqs();
    const onV2 = await title(v2, "Planned on v2 too");
    const onV1 = await title(v1, "Planned on v1 again");
    expect(await edit({ kind: "version.publish", label: "Back to v1", of: v1 })).toBeGreaterThan(v2);
    expect(await pinFor(db, world.worldId)).toBe(v1);
    expect(await begin(onV2)).toEqual({ none: "gone" });
    expect(await retired(onV2)).toBe(true);
    expect((await edition(await begin(onV1))).pin).toBe(v1);
    // A rollback is not a content change: a title planned just before it fits the version it names, and a later publish moves on again.
    await describeHarrow("Rewritten after the rollback.");
    const v3 = await edit({ kind: "version.publish", label: "v3" });
    expect(await begin(await title(v1, "Planned on v1, now left"))).toEqual({ none: "gone" });
    expect((await edition(await begin(await title(v3, "Planned on v3")))).pin).toBe(v3);
  });

  /** The seqs of the plain publications, oldest first. */
  async function publishedVersionSeqs() {
    return (await publishedVersions(db, world.worldId)).map((v) => v.seq).reverse();
  }
});

describe("a plan made while the world is published", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;
  const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => {
    const result = await applyEdits(db, world.worldId, bodies, world.actor);
    expect(result.rejected).toEqual([]);
    return result.applied.at(-1)!.seq;
  };
  const free = () => db.selectFrom("story_plan_pool").select(["id", "world_seq", "taken_at"]).where("world_id", "=", world.worldId).execute();
  let before = 0;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    world = await buildWorld(db);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await markReady(db, world.worldId, world.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", world.worldId).execute();
    planner.plan = opening("A Slow Plan", "The common room of the Blue Lantern");
  });
  afterAll(async () => {
    planner.during = null;
    await drop();
  });

  it("is dropped, not shelved, when a publish lands between the pin and the save, and the refill plans another against the new version", async () => {
    before = await pinFor(db, world.worldId);
    let published = 0;
    planner.during = async () => {
      await edit({ kind: "entity.describe", entityId: world.id.harrow, description: "Changed while the plan was being made." });
      published = await edit({ kind: "version.publish", label: "While planning" });
    };
    expect(await planAhead(db, world.worldId)).toBe(false);
    expect(published).toBeGreaterThan(before);
    expect(await free()).toEqual([]);
    expect(await freePlans(db, world.worldId)).toBe(0);
    expect(await eligibleTitles(db, world.worldId)).toBe(0);

    // The refill's next plan is made against the version now in use.
    planner.during = null;
    expect(await planAhead(db, world.worldId)).toBe(true);
    const [row] = await free();
    expect(Number(row.world_seq)).toBe(published);
    expect(row.taken_at).toBeNull();
    expect(await eligibleTitles(db, world.worldId)).toBe(1);
  });

  it("never shows or counts a title planned against another version, even one that slipped onto the shelf, so the refill is not held back", async () => {
    const [kept] = await free();
    const slipped = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: slipped, world_id: world.worldId, world_seq: before, plan: JSON.stringify(opening("Slipped Through", "The common room of the Blue Lantern")) }).execute();
    await writeTemplate(db, slipped);
    await writeTemplate(db, kept.id);
    // The world was edited, then published, after `slipped` was planned and before `kept` was, so only `kept` fits the version in use.
    expect((await titlesInWorld(db, world.worldId)).map((t) => t.title)).toEqual(["A Slow Plan"]);
    expect(await freePlans(db, world.worldId)).toBe(1);
    expect(await eligibleTitles(db, world.worldId)).toBe(1);
    expect((await readyWorldsWithTitles(db)).find((w) => w.id === world.worldId)?.titles).toBe(1);
  });
});
