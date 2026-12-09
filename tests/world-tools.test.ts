import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_CHARS, worldEntity, worldFacts, worldKnowledge, worldMaterial, worldPassages, worldSearch, worldStanding, worldTimeline, worldTools, type WorldView } from "@/src/agents/tools/world";
import type { Db } from "@/src/db";
import { applyEdits } from "@/src/world/edits";
import { createTestDb } from "./test-db";
import { buildWorld, para, part } from "./world-fixture";

type Built = Awaited<ReturnType<typeof buildWorld>>;
const ids = (r: { items?: { id: string }[] } | { error: string }) => ("items" in r && r.items ? r.items.map((x) => x.id) : []);

describe("world tools", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Built;
  let full: WorldView;
  let early: WorldView;
  let asHarrow: WorldView;
  let asAgnes: WorldView;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    full = { worldId: w.worldId, seq: w.seq };
    early = { ...full, asOf: part(1) };
    asHarrow = { ...full, knower: w.id.harrow };
    asAgnes = { ...full, knower: w.id.agnes };
  });
  afterAll(async () => drop());

  it("answers the same for the same view, even after the world moves on", async () => {
    const ask = async (view: WorldView) => [
      await worldSearch(db, view, "ledger Harrow"),
      await worldEntity(db, view, "Captain Harrow"),
      await worldFacts(db, view, { about: "Captain Harrow" }),
      await worldFacts(db, view, { between: ["Agnes Pell", "Captain Harrow"] }),
      await worldStanding(db, view, "Agnes Pell", "Captain Harrow"),
      await worldTimeline(db, view),
      await worldKnowledge(db, view, "Captain Harrow"),
      await worldMaterial(db, view),
      await worldPassages(db, view, [para(1, 1), para(2, 1)]),
    ];
    const views = [full, early, asHarrow, asAgnes];
    const first = await Promise.all(views.map(ask));
    const edited = await applyEdits(db, w.worldId, [{ kind: "entity.describe", entityId: w.id.harrow, description: "Changed since." }], w.actor);
    expect(edited.rejected).toEqual([]);
    expect(await Promise.all(views.map(ask))).toEqual(first);
    expect(first[0][1]).toMatchObject({ description: "A captain who comes ashore at dusk." });
    for (const results of first.flat()) expect(JSON.stringify(results).length).toBeLessThanOrEqual(MAX_CHARS * 1.2);
  });

  it("hides everything later in the book than asOf", async () => {
    const all = await worldFacts(db, full, {});
    expect(ids(all)).toEqual(expect.arrayContaining([w.id.fHarrowAt, w.id.fAgnesLives, w.id.fKnows, w.id.fClaim, w.id.fCole]));
    expect(new Set(ids(await worldFacts(db, early, {})))).toEqual(new Set([w.id.fHarrowAt, w.id.fAgnesLives]));

    expect(ids(await worldTimeline(db, full))).toEqual([w.id.eArrive, w.id.eLedger, w.id.eSail]);
    expect(ids(await worldTimeline(db, early))).toEqual([w.id.eArrive]);
    expect(ids(await worldTimeline(db, full, { from: part(2), to: part(2) }))).toEqual([w.id.eLedger]);

    expect(ids(await worldKnowledge(db, full, "Captain Harrow"))).toEqual([w.id.kLearn, w.id.kLate]);
    expect(await worldKnowledge(db, early, "Agnes Pell")).toMatchObject({ items: [{ id: w.id.kReveal, act: "reveals", to: "Captain Harrow" }] });

    const standing = await worldStanding(db, full, "Agnes Pell", "Captain Harrow");
    expect(standing).toMatchObject({ aTowardB: { now: { trust: "trusts", fear: "uneasy" } } });
    expect(await worldStanding(db, early, "Agnes Pell", "Captain Harrow")).toMatchObject({ aTowardB: { now: { trust: "unsure" }, items: [{ id: w.id.i1 }] }, bTowardA: { items: [] } });

    const material = await worldMaterial(db, early);
    expect(material.tensions.items).toEqual([]);
    expect((await worldMaterial(db, full)).tensions.items.map((t) => t.nature)).toEqual(["secret", "grievance"]);
    expect(material.entryPoints.items).toHaveLength(1);

    expect(await worldEntity(db, early, "Cole")).toMatchObject({ error: expect.stringContaining("so far") });
    expect(await worldEntity(db, full, "Cole")).toMatchObject({ name: "Cole" });
    const sheet = (await worldEntity(db, early, "Captain Harrow")) as { status: string | null; age: string | null; sheet: Record<string, string> };
    expect(sheet.status).toBeNull();
    expect(sheet.age).toBe("about fifty");
    expect(sheet.sheet).toEqual({ summary: "A captain home from the sea." });
    expect(((await worldEntity(db, full, "Captain Harrow")) as { status: string }).status).toBe("sails away at the end");

    expect(await worldPassages(db, early, [para(1, 1), para(3, 1), para(9, 9)])).toMatchObject({ passages: [{ address: para(1, 1) }], missing: [para(3, 1), para(9, 9)] });
    const late = await worldSearch(db, early, "Gull sailed");
    expect(JSON.stringify(late)).not.toContain(part(3));
    expect(JSON.stringify(await worldSearch(db, full, "Gull sailed"))).toContain(para(3, 1));
    await expect(worldFacts(db, { ...full, asOf: "no-such-book/1" }, {})).rejects.toThrow(/no part of the book/);
  });

  it("cuts facts, events, moments and knowledge to what the knower could know", async () => {
    // Harrow: facts he is party to, not the innkeeper's own home; what he learns, and what is revealed to him, not what is hidden from him.
    expect(new Set(ids(await worldFacts(db, asHarrow, {})))).toEqual(new Set([w.id.fHarrowAt, w.id.fKnows, w.id.fClaim, w.id.fCole]));
    expect(ids(await worldKnowledge(db, asHarrow, "Captain Harrow"))).toEqual([w.id.kLearn, w.id.kLate]);
    expect(ids(await worldKnowledge(db, asHarrow, "Agnes Pell")).sort()).toEqual([w.id.kReveal]);
    expect(ids(await worldKnowledge(db, full, "Agnes Pell"))).toHaveLength(2);
    expect(ids(await worldTimeline(db, asHarrow))).toEqual([w.id.eArrive, w.id.eLedger, w.id.eSail]);
    expect(ids(await worldTimeline(db, asAgnes))).toEqual([w.id.eArrive]);

    // Agnes: her own home and what she said, not where Harrow went.
    expect(new Set(ids(await worldFacts(db, asAgnes, {})))).toEqual(new Set([w.id.fAgnesLives, w.id.fKnows, w.id.fClaim]));
    expect(ids(await worldKnowledge(db, asAgnes, "Agnes Pell"))).toHaveLength(2);

    // A fact is also known through a record that shares its paragraph: Cole's learned nothing, so he sees only his own.
    const cole = { ...full, knower: w.id.cole };
    expect(new Set(ids(await worldFacts(db, cole, {})))).toEqual(new Set([w.id.fCole]));
    // A moment is known to those it is between; others it is not.
    expect(await worldStanding(db, cole, "Agnes Pell", "Captain Harrow")).toMatchObject({ aTowardB: { items: [] }, bTowardA: { items: [] } });
    expect(await worldStanding(db, asHarrow, "Agnes Pell", "Captain Harrow")).toMatchObject({ aTowardB: { items: expect.arrayContaining([expect.objectContaining({ id: w.id.i1 })]) } });
    // Paragraphs are not searched for a knower.
    expect(JSON.stringify(await worldSearch(db, asHarrow, "ledger"))).not.toContain('"passage"');
    expect(JSON.stringify(await worldSearch(db, full, "ledger"))).toContain('"passage"');
    await expect(worldFacts(db, { ...full, knower: "not-an-entity" }, {})).rejects.toThrow(/knower/);
  });

  it("marks a stay the book never ends as uncertain, and a claim as the speaker's", async () => {
    const facts = [await worldFacts(db, full, { about: "Agnes Pell" }), await worldFacts(db, full, { about: "Gull" })] as { items: { id: string; uncertain?: string; claimedBy?: string }[] }[];
    const byId = new Map(facts.flatMap((r) => r.items).map((f) => [f.id, f]));
    expect(byId.get(w.id.fAgnesLives)?.uncertain).toMatch(/never says it ended/);
    expect(byId.get(w.id.fKnows)?.uncertain).toBeUndefined();
    expect(byId.get(w.id.fClaim)).toMatchObject({ claimedBy: "Agnes Pell" });
    expect(byId.get(w.id.fClaim)?.uncertain).toBeUndefined();
  });

  it("wraps what came from the book as data, and answers a bad reference with a result the model can act on", async () => {
    const abe = (await worldEntity(db, full, w.id.abe)) as { description: string };
    expect(abe.description).toBe("‹b›Tall‹/b› and ‹script›quiet‹/script›");
    const passages = (await worldPassages(db, full, [para(1, 1)])) as { passages: { text: string }[] };
    expect(passages.passages[0].text).toContain("Captain Harrow climbed");
    expect(passages.passages[0].text).not.toMatch(/[<>]/);

    expect(await worldEntity(db, full, "Captain")).toMatchObject({ error: expect.stringMatching(/did you mean Captain Harrow/) });
    expect(await worldFacts(db, full, { about: "Nobody Atall" })).toMatchObject({ error: expect.stringContaining("no entity called") });
    expect(await worldFacts(db, full, { between: ["Cole"] })).toMatchObject({ error: expect.stringContaining("two entities") });
    expect(await worldSearch(db, full, "the and")).toMatchObject({ items: expect.any(Array) });
    expect(await worldSearch(db, full, "   ")).toMatchObject({ error: expect.any(String) });
  });

  it("searches by words, best matches first, with an ID or address on each hit", async () => {
    const found = (await worldSearch(db, full, "Gull Quell")) as { items: { kind: string; ref: string; score: number }[] };
    expect(found.items.length).toBeGreaterThan(1);
    expect(found.items[0].score).toBeGreaterThanOrEqual(found.items[found.items.length - 1].score);
    expect(found.items.map((h) => h.ref)).toEqual(expect.arrayContaining([w.id.eSail, para(3, 1)]));
    expect((await worldSearch(db, full, "Gull Quell", 2) as { items: unknown[] }).items).toHaveLength(2);
  });

  it("closes over its view: a model's arguments cannot widen it", async () => {
    const tools = worldTools(db, early);
    expect(Object.keys(tools)).toEqual(["world_search", "world_entity", "world_facts", "world_standing", "world_timeline", "world_knowledge", "world_material", "world_passages"]);
    for (const t of Object.values(tools)) {
      const keys = Object.keys((t.inputSchema as unknown as { shape: Record<string, unknown> }).shape);
      expect(keys).not.toEqual(expect.arrayContaining(["worldId"]));
      expect(keys).not.toEqual(expect.arrayContaining(["asOf"]));
      expect(keys).not.toEqual(expect.arrayContaining(["seq"]));
      expect(keys).not.toEqual(expect.arrayContaining(["knower"]));
    }
    const options = { toolCallId: "t", messages: [] };
    const widened = { about: "Captain Harrow", asOf: part(3), seq: 1, worldId: "other", knower: w.id.cole };
    const run = (view: WorldView, input: object) => worldTools(db, view).world_facts.execute!(input as never, options as never);
    expect(await run(early, widened)).toEqual(await worldFacts(db, early, { about: "Captain Harrow" }));
    expect(await tools.world_entity.execute!({ id: "Cole" }, options as never)).toMatchObject({ error: expect.any(String) });
  });
});
