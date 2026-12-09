// Everything a story reads from its world reads its pin: the casting its plan is made from, the world's page and cards,
// and the place a cover picture is drawn for. A row with no pin keeps reading the live projection.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { drawPlates } from "@/src/plates/draw";
import { openingPlace } from "@/src/plates";
import { loadCastingMaterial } from "@/src/story/casting";
import { PROTAGONIST } from "@/src/story/pool";
import { readyWorldsWithTitles, titlesInWorld, worldPage } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { pinFor } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { writeTemplate } from "./shelf-fixture";
import { buildWorld, para, part } from "./world-fixture";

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
});
