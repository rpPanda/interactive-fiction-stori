import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { worldEntity, worldMaterial } from "@/src/agents/tools/world";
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
// world, its voice passages, its cadence anchor and the grader's cadence. A line the world wrote is shown only if every
// passage it cites lies at or before the seat's part, and it cites some.
describe("a world read as of a seat", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  let ids: Awaited<ReturnType<typeof buildWorld>>["id"];
  let pin: number;
  const at = part(1);
  const early = [para(1, 1)];
  const mixed = [para(1, 1), para(3, 1)];
  const late = [para(3, 1)];

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const w = await buildWorld(db);
    worldId = w.worldId;
    ids = w.id;
    const edited = await applyEdits(
      db,
      worldId,
      [
        // Voice: one line cited early, one early and late, one late only.
        { kind: "world.voice.set", aspect: "pointOfView", text: "Close on one person.", passages: [para(1, 2)] },
        { kind: "world.voice.set", aspect: "rhythm", text: "Short, then a long one.", passages: mixed },
        { kind: "world.voice.set", aspect: "diction", text: "A late turn of phrase.", passages: late },
        { kind: "world.voice.set", aspect: "anchor", text: cadenceText({ dialogue: 40, sentenceMean: 18, noDialogueCap: 500 }), passages: mixed },
        // Profile: early (shown), late, early and late, and the fixture's own "period", which cites nothing.
        { kind: "world.profile.set", field: "summary", text: "A harbour and its inn.", passages: early },
        { kind: "world.profile.set", field: "setting", text: "The harbour in the last week of the Gull's stay", passages: [para(3, 2)] },
        { kind: "world.profile.set", field: "socialOrder", text: "Keepers answer to captains, until the end.", passages: [para(1, 2), para(3, 2)] },
        // Sheets: a place cited late, a place cited early, Agnes's lines cited early, early and late, and not at all.
        { kind: "sheet.set", entityId: ids.quell, field: "summary", text: "Where the Gull sails from.", passages: late },
        { kind: "sheet.set", entityId: ids.lantern, field: "summary", text: "An inn on the steps.", passages: early },
        { kind: "sheet.set", entityId: ids.agnes, field: "traits", text: "Watchful; keeps a book of who comes in.", passages: early },
        { kind: "sheet.set", entityId: ids.agnes, field: "wants", text: "to learn who brought the ledger, and to see him sail", passages: mixed },
        { kind: "sheet.set", entityId: ids.agnes, field: "fears", text: "the lamps going out", passages: [] },
        { kind: "sheet.set", entityId: ids.agnes, field: "summary", text: "Keeper, and more than she says.", passages: [] },
        { kind: "sheet.set", entityId: ids.abe, field: "summary", text: "Tall and quiet, and more than he seems.", passages: [] },
        // Rules and fixed facts: one cited early (the fixture's own), one early and late, one not at all.
        { kind: "world.rule.set", ruleId: randomUUID(), text: "A knock after dark is answered by the one who sails.", binding: "lore", passages: mixed },
        { kind: "world.rule.set", ruleId: randomUUID(), text: "The lamps are lit in the order they were hung.", binding: "lore", passages: [] },
        { kind: "world.invariant.set", invariantId: randomUUID(), text: "The Gull sails with the ledger.", confirmed: true, passages: mixed },
        // A tension and an entry point that stand from the seat's part, citing early and late.
        { kind: "tension.set", tensionId: randomUUID(), nature: "debt", parties: [ids.agnes, ids.harrow], stake: "a debt the ending pays", trigger: "the Gull sails", from: at, passages: mixed },
        { kind: "tension.set", tensionId: randomUUID(), nature: "danger", parties: [ids.agnes, ids.harrow], stake: "a knock after dark", trigger: "Harrow knocks", from: at, passages: early },
      ],
      w.actor,
    );
    expect(edited.rejected).toEqual([]);
    pin = await pinFor(db, worldId);
  });
  afterAll(async () => drop());

  it("shows the whole book to a story with no seat, and to one with a seat only the people, places and lines the book has told by then", async () => {
    const whole = await loadWorldMaterial(db, worldId, pin);
    const cut = await loadWorldMaterial(db, worldId, pin, { asOf: at });

    // People: Cole is first met in part 3. Descriptions are the book's summary lines as far as it has told them, never the whole-book description.
    expect(whole.characters.map((c) => c.name)).toContain("Cole");
    expect(cut.characters.map((c) => c.name)).not.toContain("Cole");
    expect(whole.characters.find((c) => c.name === "Captain Harrow")?.description).toBe("A captain who comes ashore at dusk.");
    expect(cut.characters.find((c) => c.name === "Captain Harrow")?.description).toBe("A captain home from the sea.");
    // A summary that cites nothing is withheld.
    expect(whole.characters.find((c) => c.name === "Agnes Pell")?.description).toBe("Keeper of the Blue Lantern.");
    expect(cut.characters.find((c) => c.name === "Agnes Pell")?.description).toBe("");
    expect(whole.characters.find((c) => c.name === "Abe")?.description).toBe("<b>Tall</b> and <script>quiet</script>");
    // Abe, whom the book names nowhere by the seat, is not listed under a name the story could not use.
    expect(cut.characters.find((c) => c.name === "Abe")).toBeUndefined();
    expect(cut.characters.map((c) => c.name).sort()).toEqual(["Agnes Pell", "Captain Harrow"]);
    // Places: described by the summary line if all of it is told by the seat.
    expect(whole.places.find((p) => p.name === "Quell")?.description).toBe("The port the Gull sails from.");
    expect(cut.places.find((p) => p.name === "Quell")).toBeUndefined();
    expect(cut.places.find((p) => p.name === "Blue Lantern")?.description).toBe("An inn on the steps.");

    // Profile and voice: a line is shown only where every passage it cites is early.
    expect(whole.profile.map((p) => p.field).sort()).toEqual(["period", "rhythm", "setting", "socialOrder", "summary", "tense", "diction", "pointOfView"].sort());
    expect(cut.profile.map((p) => p.field).sort()).toEqual(["pointOfView", "summary", "tense"]);
    expect(cut.voice.map((v) => v.field).sort()).toEqual(["pointOfView", "tense"]);
    expect(voicePassageAddresses(cut).every((a) => a.startsWith(`${part(1)}/`))).toBe(true);
    expect(whole.voice.find((v) => v.field === "rhythm")?.passages).toEqual(mixed);
    expect(voicePassageAddresses(whole)).toContain(para(3, 1));
  });

  it("has no cadence anchor where any of the anchor's passages lies after the seat, for the writer and the grader alike", async () => {
    expect((await loadWorldMaterial(db, worldId, pin)).anchor).toMatchObject({ passages: mixed });
    expect((await loadWorldMaterial(db, worldId, pin, { asOf: at })).anchor).toBeNull();
    expect(await loadCadence(db, worldId, pin)).toMatchObject({ dialogue: 40, sentenceMean: 18 });
    expect(await loadCadence(db, worldId, pin, { asOf: at })).toBeNull();
    // A seat late enough to reach all of the anchor's passages keeps it.
    expect((await loadWorldMaterial(db, worldId, pin, { asOf: part(3) })).anchor).not.toBeNull();
    expect(await loadCadence(db, worldId, pin, { asOf: part(3) })).not.toBeNull();
  });

  it("withholds the same lines from the casting material and the world tools: one early and one late citation, or none, is not shown", async () => {
    const view = { worldId, seq: pin, asOf: at };
    // Casting material: Agnes's early line is there; the line citing a later passage as well, and the line citing none, are not.
    const agnes = (await loadCastingMaterial(db, worldId, pin, { asOf: at })).candidates.find((c) => c.name === "Agnes Pell")!;
    expect(agnes).toMatchObject({ traits: "Watchful; keeps a book of who comes in.", wants: "", fears: "" });
    expect((await loadCastingMaterial(db, worldId, pin)).candidates.find((c) => c.name === "Agnes Pell")).toMatchObject({ wants: "to learn who brought the ledger, and to see him sail", fears: "the lamps going out" });
    // Both tensions stand from the seat's part, as nature and parties; the stake of the one citing a late passage as well is not in the material.
    expect(agnes.tensions.map((t) => [t.nature, t.stake]).sort()).toEqual([["danger", "a knock after dark"], ["debt", ""]]);

    // The world tools: the sheet, the rules, the fixed facts, the tensions.
    const sheet = ((await worldEntity(db, view, "Agnes Pell")) as { sheet: Record<string, string> }).sheet;
    expect(Object.keys(sheet)).toEqual(["traits"]);
    const material = await worldMaterial(db, view);
    expect(material.rules.items.map((r) => r.text)).toEqual(["Nobody answers a knock after dark"]);
    expect(material.fixedFacts.items.map((f) => f.text)).toEqual(["Agnes Pell keeps the lamps"]);
    expect(material.tensions.items.map((t) => [t.nature, t.stake, t.trigger]).sort()).toEqual([["danger", "a knock after dark", "Harrow knocks"], ["debt", "", ""]]);
    // Without a cut, all of it is shown.
    const whole = await worldMaterial(db, { worldId, seq: pin });
    expect(whole.rules.items).toHaveLength(3);
    expect(whole.fixedFacts.items).toHaveLength(2);
    expect(Object.keys(((await worldEntity(db, { worldId, seq: pin }, "Agnes Pell")) as { sheet: Record<string, string> }).sheet).sort()).toEqual(["fears", "summary", "traits", "wants"]);
  });

  it("lists, for a story at a seat, the people the book has not yet met, and needs the pinned version to cut at all", async () => {
    expect((await loadCastingMaterial(db, worldId, pin, { asOf: at })).later?.sort()).toEqual(["Abe", "Cole"]);
    expect((await loadCastingMaterial(db, worldId, pin)).later).toBeUndefined();
    await expect(loadWorldMaterial(db, worldId, null, { asOf: at })).rejects.toThrow(/pinned version/);
  });
});
