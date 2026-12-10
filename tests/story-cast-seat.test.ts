import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { loadCastingMaterial } from "@/src/story/casting";
import { cadenceText } from "@/src/story/telling/cadence";
import { voicePassageAddresses } from "@/src/story/telling/context";
import { loadCadence, loadWorldMaterial } from "@/src/story/world";
import { applyEdits } from "@/src/world/edits";
import { pinFor } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { buildWorld, para, part } from "./world-fixture";

// A story that begins at an entry seat reads the book only up to the seat's part: not only the planner, but the writer's
// world, its voice passages, its cadence anchor and the grader's cadence.
describe("a world read as of a seat", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  let pin: number;
  const at = part(1);

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const w = await buildWorld(db);
    worldId = w.worldId;
    const edited = await applyEdits(
      db,
      worldId,
      [
        { kind: "world.voice.set", aspect: "rhythm", text: "Short, then a long one.", passages: [para(1, 1), para(3, 1)] },
        { kind: "world.voice.set", aspect: "diction", text: "A late turn of phrase.", passages: [para(3, 1)] },
        { kind: "world.voice.set", aspect: "anchor", text: cadenceText({ dialogue: 40, sentenceMean: 18, noDialogueCap: 500 }), passages: [para(3, 1)] },
        { kind: "world.profile.set", field: "setting", text: "The harbour in the last week of the Gull's stay", passages: [para(3, 2)] },
        { kind: "sheet.set", entityId: w.id.quell, field: "summary", text: "Where the Gull sails from.", passages: [para(3, 1)] },
        { kind: "sheet.set", entityId: w.id.lantern, field: "summary", text: "An inn on the steps.", passages: [para(1, 1)] },
      ],
      w.actor,
    );
    expect(edited.rejected).toEqual([]);
    pin = await pinFor(db, worldId);
  });
  afterAll(async () => drop());

  it("shows the whole book to a story with no seat, and nothing later than the seat's part to one with a seat", async () => {
    const whole = await loadWorldMaterial(db, worldId, pin);
    const cut = await loadWorldMaterial(db, worldId, pin, { asOf: at });

    // People: Cole is first met in part 3. Descriptions are the book's summary lines as far as it has told them, never the whole-book description.
    expect(whole.characters.map((c) => c.name)).toContain("Cole");
    expect(cut.characters.map((c) => c.name)).not.toContain("Cole");
    expect(whole.characters.find((c) => c.name === "Captain Harrow")?.description).toBe("A captain who comes ashore at dusk.");
    expect(cut.characters.find((c) => c.name === "Captain Harrow")?.description).toBe("A captain home from the sea.");
    // Places: a place's description is its summary line if the book has told it by the seat; a line told later is withheld.
    expect(whole.places.find((p) => p.name === "Quell")?.description).toBe("The port the Gull sails from.");
    expect(cut.places.find((p) => p.name === "Quell")?.description).toBe("");
    expect(cut.places.find((p) => p.name === "Blue Lantern")?.description).toBe("An inn on the steps.");

    // The profile and voice: a line whose passages all lie later is left out, and a line's later passages are cut from it.
    expect(whole.profile.map((p) => p.field)).toContain("setting");
    expect(cut.profile.map((p) => p.field)).not.toContain("setting");
    expect(cut.profile.map((p) => p.field)).toContain("period");
    expect(whole.voice.find((v) => v.field === "rhythm")?.passages).toEqual([para(1, 1), para(3, 1)]);
    expect(cut.voice.find((v) => v.field === "rhythm")?.passages).toEqual([para(1, 1)]);
    expect(cut.voice.find((v) => v.field === "diction")).toBeUndefined();
    expect(voicePassageAddresses(cut).every((a) => a.startsWith(`${part(1)}/`))).toBe(true);
    expect(voicePassageAddresses(whole)).toContain(para(3, 1));
  });

  it("has no cadence anchor where the anchor's passages all lie after the seat, for the writer and the grader alike", async () => {
    expect((await loadWorldMaterial(db, worldId, pin)).anchor).toMatchObject({ passages: [para(3, 1)] });
    expect((await loadWorldMaterial(db, worldId, pin, { asOf: at })).anchor).toBeNull();
    expect(await loadCadence(db, worldId, pin)).toMatchObject({ dialogue: 40, sentenceMean: 18 });
    expect(await loadCadence(db, worldId, pin, { asOf: at })).toBeNull();
    // A seat late enough to reach the anchor's passage keeps it.
    expect((await loadWorldMaterial(db, worldId, pin, { asOf: part(3) })).anchor).not.toBeNull();
    expect(await loadCadence(db, worldId, pin, { asOf: part(3) })).not.toBeNull();
  });

  it("lists, for a story at a seat, the people the book has not yet met, and needs the pinned version to cut at all", async () => {
    expect((await loadCastingMaterial(db, worldId, pin, { asOf: at })).later).toEqual(["Cole"]);
    expect((await loadCastingMaterial(db, worldId, pin)).later).toBeUndefined();
    await expect(loadWorldMaterial(db, worldId, null, { asOf: at })).rejects.toThrow(/pinned version/);
  });
});
