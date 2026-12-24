import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { cadenceText } from "@/src/story/telling/cadence";
import { applyEdits } from "@/src/world/edits";
import { auditReadOnly, renderReport } from "@/scripts/world-audit";
import { createTestDb } from "./test-db";
import { buildWorld, para } from "./world-fixture";

/** Rows the audit must leave alone: the log, the snapshots, the mentions and the derived sheets, counted. */
const tally = (db: Db) =>
  sql<Record<string, string>>`select (select count(*) from operation) as operations, (select count(*) from world_snapshot) as snapshots, (select count(*) from entity_mention) as mentions, (select count(*) from world_derived) as derived`
    .execute(db)
    .then((r) => r.rows[0]);

describe("world audit", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    world = await buildWorld(db);
    const { id, worldId, actor } = world;
    const added = await applyEdits(
      db,
      worldId,
      [
        // Agnes's speech cites a quoted paragraph that names her ("Mrs. Pell"); Cole's cites the same one, which does not name him.
        { kind: "sheet.set", entityId: id.agnes, field: "speech", text: "Dry and exact, with a question in most answers.", passages: [para(1, 2)] },
        { kind: "sheet.set", entityId: id.cole, field: "speech", text: "Plain and short.", passages: [para(1, 2)] },
        // Harrow's cites a paragraph of narration only.
        { kind: "sheet.set", entityId: id.harrow, field: "speech", text: "Clipped and formal.", passages: [para(2, 3)] },
        { kind: "sheet.set", entityId: id.lantern, field: "summary", text: "An inn on the harbour steps.", passages: [para(1, 1)] },
        { kind: "world.profile.set", field: "summary", text: "A quiet harbour town where the lamps are kept", passages: [] },
        { kind: "world.profile.set", field: "socialOrder", text: "harbour town", passages: [] },
        { kind: "world.voice.set", aspect: "rhythm", text: "Short sentences that turn at the end", passages: [para(1, 1)] },
        { kind: "world.voice.set", aspect: "diction", text: "Plain nouns and few adjectives", passages: [para(2, 3)] },
        { kind: "world.voice.set", aspect: "anchor", text: cadenceText({ dialogue: 40, sentenceMean: 14, noDialogueCap: 300 }), passages: [para(1, 1), para(1, 2)] },
      ],
      actor,
    );
    expect(added.rejected).toEqual([]);
  });
  afterAll(async () => drop());

  it("reports the sheets, speech lines, passages and profile lines the writer is sent", async () => {
    const audit = await auditReadOnly(db, world.worldId);
    const { id } = world;
    expect(audit.counts).toEqual({ characters: 4, withSheet: 3, places: 2, placesWithSheet: 1 });
    expect(audit.mostNamed.filter((m) => !m.sheet || !m.speech).map((m) => m.id)).toEqual([id.abe]);
    const speech = Object.fromEntries(audit.speech.map((s) => [s.id, s]));
    expect(speech[id.agnes]).toMatchObject({ cited: 1, inBook: 1, naming: 1, quoted: 1, beside: true });
    expect(speech[id.cole]).toMatchObject({ naming: 0, quoted: 1, beside: false });
    expect(speech[id.harrow]).toMatchObject({ naming: 0, quoted: 0, beside: false });
    expect(audit.share).toEqual({ speech: 3, quoted: 2, beside: 1, paragraphs: 3, naming: 1 });
    expect(audit.voice.map((v) => v.address).sort()).toEqual([para(1, 1), para(2, 3)].sort());
    expect(audit.anchor).toMatchObject({ addresses: [para(1, 1), para(1, 2)], found: 2 });
    const reaches = Object.fromEntries(audit.profile.map((p) => [p.line, p.reaches]));
    expect(reaches["A harbour town in the 1890s"]).toBe(true);
    expect(reaches["A quiet harbour town where the lamps are kept"]).toBe(false);
    // Inside a sent line, but not sent as a line of its own.
    expect(reaches["harbour town"]).toBe(false);
    expect(reaches["Past, close on one person"]).toBe(false);
    expect(reaches["Nobody answers a knock after dark"]).toBe(true);
    expect(renderReport(audit).split("\n")).toContain(
      "**Share of sheets with a speech line whose cited paragraphs contain quoted speech: 2 of 3 (67%). Of those speech lines, 1 of 2 (50%) name the character beside a quotation.**",
    );
  });

  it("writes nothing to the world it reads", async () => {
    const before = await tally(db);
    await auditReadOnly(db, world.worldId);
    expect(await tally(db)).toEqual(before);
  });
});
