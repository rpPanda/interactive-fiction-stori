import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_CHARS, worldEntity, worldFacts, worldKnowledge, worldMaterial, worldPassages, worldSearch, worldStanding, worldTimeline, worldTools, type WorldView } from "@/src/agents/tools/world";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";
import { confirmFixtureBook } from "./rights-fixture";
import { createTestDb } from "./test-db";
import { buildSaltRoad, buildWorld, para, part } from "./world-fixture";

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

    expect(await worldEntity(db, early, "Cole")).toMatchObject({ error: expect.stringContaining("no entity called") });
    expect(await worldEntity(db, full, "Cole")).toMatchObject({ name: "Cole" });
    const sheet = (await worldEntity(db, early, "Captain Harrow")) as { status: string | null; age: string | null; sheet: Record<string, string> };
    expect(sheet.status).toBeNull();
    // A line with no passage to show it, and a line shown only later, are both left out.
    expect(sheet.age).toBeNull();
    expect(sheet.sheet).toEqual({ summary: "A captain home from the sea." });
    expect(await worldEntity(db, early, "Captain Harrow")).toMatchObject({ description: null, mentions: null });
    expect(((await worldEntity(db, full, "Captain Harrow")) as { age: string }).age).toBe("about fifty");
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

  it("closes over its view: a model's arguments cannot widen it, and a call that tries is refused", async () => {
    const tools = worldTools(db, early);
    expect(Object.keys(tools)).toEqual(["world_search", "world_entity", "world_facts", "world_standing", "world_timeline", "world_knowledge", "world_material", "world_passages"]);
    const valid: Record<string, object> = {
      world_search: { query: "ledger" },
      world_entity: { id: "Cole" },
      world_facts: { about: "Captain Harrow" },
      world_standing: { a: "Agnes Pell", b: "Captain Harrow" },
      world_timeline: {},
      world_knowledge: { who: "Captain Harrow" },
      world_material: {},
      world_passages: { addresses: [para(1, 1)] },
    };
    const schema = (name: string) => (tools as unknown as Record<string, { inputSchema: { safeParse: (v: unknown) => { success: boolean } } }>)[name].inputSchema;
    for (const [name, input] of Object.entries(valid)) {
      expect(schema(name).safeParse(input).success, name).toBe(true);
      for (const extra of ["asOf", "knower", "worldId", "seq", "allowBookText"]) expect(schema(name).safeParse({ ...input, [extra]: part(3) }).success, `${name} ${extra}`).toBe(false);
    }
    // Even a call that got past the schema reads the view it was made with.
    const options = { toolCallId: "t", messages: [] };
    const widened = { about: "Captain Harrow", asOf: part(3), seq: 1, worldId: "other", knower: w.id.cole };
    const run = (view: WorldView, input: object) => worldTools(db, view).world_facts.execute!(input as never, options as never);
    expect(await run(early, widened)).toEqual(await worldFacts(db, early, { about: "Captain Harrow" }));
    expect(await tools.world_entity.execute!({ id: "Cole" }, options as never)).toMatchObject({ error: expect.any(String) });
  });

  it("gives a view that reads as a character no book text unless it is allowed", async () => {
    for (const view of [asHarrow, asAgnes]) {
      expect(await worldPassages(db, view, [para(1, 1)])).toMatchObject({ error: expect.stringContaining("no book text") });
      const results = JSON.stringify([await worldSearch(db, view, "ledger Harrow door"), await worldFacts(db, view, {}), await worldTimeline(db, view), await worldKnowledge(db, view, view.knower!)]);
      expect(results).not.toContain('"passage"');
      expect(results).not.toContain("knocked twice");
      expect(results).not.toMatch(/"quote":"[^"]/);
    }
    const open = { ...asHarrow, allowBookText: true };
    expect(await worldPassages(db, open, [para(1, 1)])).toMatchObject({ passages: [{ address: para(1, 1) }] });
    expect(JSON.stringify(await worldFacts(db, open, {}))).toContain("knocked twice");
    expect(JSON.stringify(await worldSearch(db, open, "ledger"))).toContain('"passage"');
    // The flag lifts nothing else: Harrow still does not know what Agnes hid.
    expect(ids(await worldKnowledge(db, open, "Agnes Pell"))).toEqual([w.id.kReveal]);
  });
});

describe("a view inside one viewer column", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let s: Awaited<ReturnType<typeof buildSaltRoad>>;
  const view = (asOf?: string): WorldView => ({ worldId: s.worldId, seq: s.seq, ...(asOf ? { asOf } : {}) });
  const p = (n: string, i: number) => `the-salt-road/${n}/p${i}`;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    s = await buildSaltRoad(db, 205);
  });
  afterAll(async () => drop());

  it("shows a morning view nothing from the evening of the same chapter", async () => {
    const { id } = s;
    const morning = [id.fMorning, id.fSplit, id.fStranger, id.fGirl, id.fStay, id.fCottage];
    expect(new Set(ids(await worldFacts(db, view(s.parts.morning), {})))).toEqual(new Set(morning));
    expect(ids(await worldTimeline(db, view(s.parts.morning)))).toEqual([id.eMorning]);
    // The evening, and the chapter that holds both, once the evening is behind the view.
    const chapter = [...morning, id.fEvening, id.fChapter, id.fBare];
    expect(new Set(ids(await worldFacts(db, view(s.parts.evening), {})))).toEqual(new Set(chapter));
    expect(new Set(ids(await worldFacts(db, view(s.parts.one), {})))).toEqual(new Set(chapter));
    expect(ids(await worldTimeline(db, view(s.parts.evening)))).toEqual([id.eMorning, id.eEvening]);
    // A paragraph is a cutoff too.
    expect(new Set(ids(await worldFacts(db, view(p("1.1", 1)), {})))).toEqual(new Set([id.fMorning, id.fCottage]));
  });

  it("drops a citation or quote that lies later, and hides a record whose only evidence does", async () => {
    const split = (await worldFacts(db, view(s.parts.morning), { about: "Ana" })) as { items: { id: string; passages: string[]; quote: string }[] };
    expect(split.items.find((f) => f.id === s.id.fSplit)).toMatchObject({ passages: [p("1.1", 2)], quote: "Her brother Bo waited" });
    const later = (await worldFacts(db, view(s.parts.evening), { about: "Ana" })) as { items: { id: string; passages: string[] }[] };
    expect(later.items.find((f) => f.id === s.id.fSplit)?.passages).toEqual([p("1.1", 2), p("1.2", 1)]);
    // Evidence in the evening hides a fact placed in the chapter; a fact with none is shown only when the chapter has ended.
    expect(ids(await worldFacts(db, view(s.parts.morning), { about: "Ana" }))).not.toEqual(expect.arrayContaining([s.id.fChapter]));
    expect(ids(await worldFacts(db, view(s.parts.morning), { about: "Ana" }))).not.toEqual(expect.arrayContaining([s.id.fBare]));
  });

  it("scopes an entity's description, sheet and fixed facts to the evidence up to the cutoff", async () => {
    const morning = view(s.parts.morning);
    expect(await worldEntity(db, morning, "Ana")).toMatchObject({ description: null, mentions: null, age: null, status: null, sheet: { summary: "She walks to the ferry." } });
    expect(await worldEntity(db, view(s.parts.evening), "Ana")).toMatchObject({ status: "knows the letter was forged", description: null });
    expect(await worldEntity(db, view(), "Ana")).toMatchObject({ description: expect.stringContaining("betrays Bo"), age: "thirty" });

    expect((await worldMaterial(db, morning)).fixedFacts.items).toEqual([]);
    expect((await worldMaterial(db, view(s.parts.evening))).fixedFacts.items).toMatchObject([{ text: "Ana never speaks of the letter", passages: [p("1.2", 1)] }]);
    expect((await worldMaterial(db, view(s.parts.evening))).rules.items).toEqual([]);
    expect((await worldMaterial(db, view(s.parts.two))).rules.items).toHaveLength(1);
    expect((await worldMaterial(db, morning)).tensions.items).toEqual([]);
    // A tension stands from its part: its nature and parties are there once the part has begun, and it cites nothing, so the words the model drafted for it (stake and trigger) are withheld in a cut view and shown in a whole one.
    expect((await worldMaterial(db, view(s.parts.evening))).tensions.items).toMatchObject([{ nature: "secret", parties: ["Ana", "Bo"], stake: "", trigger: "", passages: [] }]);
    expect((await worldMaterial(db, view())).tensions.items).toMatchObject([{ nature: "secret", parties: ["Ana", "Bo"], stake: "the forged letter", trigger: "Bo asks" }]);
    // A search sees the cast by name only, not by what the whole book says of them.
    expect(JSON.stringify(await worldSearch(db, morning, "betrays"))).not.toContain("betrays");
    expect(JSON.stringify(await worldSearch(db, view(), "betrays"))).toContain("betrays");
  });

  it("does not find, or suggest, an entity the view has not met", async () => {
    const morning = view(s.parts.morning);
    expect(await worldEntity(db, morning, "Bo")).toEqual({ error: expect.not.stringContaining(s.id.bo) });
    expect(await worldEntity(db, morning, "B")).toEqual({ error: expect.not.stringMatching(/Bo|did you mean/) });
    expect(await worldEntity(db, morning, s.id.bo)).toMatchObject({ error: expect.stringContaining("no entity called") });
    expect(await worldFacts(db, morning, { about: "Bo" })).toMatchObject({ error: expect.any(String) });
    expect(await worldStanding(db, morning, "Ana", "Bo")).toMatchObject({ error: expect.any(String) });
    expect(await worldEntity(db, view(s.parts.evening), "B")).toMatchObject({ error: expect.stringMatching(/did you mean Bo/) });
    expect(await worldEntity(db, view(s.parts.evening), "Bo")).toMatchObject({ name: "Bo" });
  });

  it("limits a search to what the view may read before it takes its best rows", async () => {
    // Two hundred and five later paragraphs match all three words; the morning's match fewer, and must still be found.
    const found = (await worldSearch(db, view(s.parts.morning), "ferry letter noon", 20)) as { items: { kind: string; ref: string }[] };
    const refs = found.items.filter((h) => h.kind === "passage").map((h) => h.ref);
    expect(refs).toEqual(expect.arrayContaining([p("1.1", 1), p("1.1", 2)]));
    for (const ref of refs) expect(ref.startsWith("the-salt-road/1.1/")).toBe(true);
    const later = (await worldSearch(db, view(), "ferry letter noon", 20)) as { items: { kind: string; ref: string }[] };
    expect(later.items.some((h) => h.kind === "passage" && h.ref.startsWith("the-salt-road/2/"))).toBe(true);
  });

  it("shows an alias only once the book up to the cutoff names it, and finds nothing by one it does not show", async () => {
    const { id } = s;
    const aliases = async (v: WorldView) => ((await worldEntity(db, v, "Ana")) as { aliases: string[] }).aliases;
    expect(await aliases(view(s.parts.morning))).toEqual([]);
    // "Annie" is first named in the evening; "Nell" never is, so no cut view shows it.
    expect(await aliases(view(s.parts.evening))).toEqual(["Annie"]);
    expect(new Set(await aliases(view()))).toEqual(new Set(["Annie", "Nell", "The ferry girl"]));
    const morning = view(s.parts.morning);
    const none = { error: 'no entity called "Annie"; try world_search' };
    expect(await worldEntity(db, morning, "Annie")).toEqual(none);
    expect(await worldFacts(db, morning, { about: "Annie" })).toEqual(none);
    expect(await worldStanding(db, morning, "Annie", "Ana")).toEqual(none);
    expect(await worldKnowledge(db, morning, "annie")).toEqual({ error: 'no entity called "annie"; try world_search' });
    expect(await worldEntity(db, morning, "Anni")).toEqual({ error: 'no entity called "Anni"; try world_search' });
    expect(JSON.stringify(await worldSearch(db, morning, "Annie Nell"))).not.toContain('"entity"');
    expect(await worldEntity(db, view(s.parts.evening), "annie")).toMatchObject({ id: id.ana, name: "Ana" });
    expect(await worldEntity(db, view(s.parts.evening), "Nell")).toMatchObject({ error: expect.any(String) });
    expect(await worldEntity(db, view(), "Nell")).toMatchObject({ id: id.ana });
  });

  it("does not follow a merge in a cut view, which holds no evidence of where the book reveals it", async () => {
    const { id } = s;
    // As the log stands, "The ferry girl" is Ana; a cut view holds her as the book first gives her.
    expect(await worldEntity(db, view(), "The ferry girl")).toMatchObject({ id: id.ana });
    const morning = view(s.parts.morning);
    expect(await worldEntity(db, morning, "The ferry girl")).toMatchObject({ id: id.girl, name: "The ferry girl" });
    const girl = (await worldFacts(db, morning, { about: "The ferry girl" })) as { items: { id: string; subject: string }[] };
    expect(girl.items).toMatchObject([{ id: id.fGirl, subject: "The ferry girl" }]);
    expect(ids(await worldFacts(db, morning, { about: "Ana" }))).not.toContain(id.fGirl);
    const joined = (await worldFacts(db, view(), { about: "Ana" })) as { items: { id: string; subject: string }[] };
    expect(joined.items.find((f) => f.id === id.fGirl)).toMatchObject({ subject: "Ana" });
    expect(ids(await worldFacts(db, view(), { about: "The ferry girl" }))).toContain(id.fGirl);
  });

  it("does not see through a disguise in a cut view, nor in a view of anyone but its wearer", async () => {
    const { id } = s;
    const evening = view(s.parts.evening);
    const subjectOf = async (v: WorldView, about: string) => ((await worldFacts(db, v, { about })) as { items: { id: string; subject: string }[] }).items.find((f) => f.id === id.fStranger)?.subject;
    expect(await subjectOf(view(), "Bo")).toBe("Bo");
    expect(await subjectOf(evening, "Bo")).toBeUndefined();
    expect(await subjectOf(evening, "Stranger")).toBe("Stranger");
    expect(await subjectOf(view(s.parts.morning), "Stranger")).toBe("Stranger");
    expect(await subjectOf({ ...view(), knower: id.bo }, "Bo")).toBe("Bo");
    expect(await subjectOf({ ...view(), knower: id.ana }, "Bo")).toBeUndefined();
    expect(await subjectOf({ ...view(), knower: id.ana }, "Stranger")).toBe("Stranger");
  });

  it("withholds a fixed fact that cites no passage from a cut view and from a knower's", async () => {
    const texts = async (v: WorldView) => (await worldMaterial(db, v)).fixedFacts.items.map((f) => f.text);
    expect((await texts(view())).sort()).toEqual(["Ana never speaks of the letter", "Bo is never named at dusk"]);
    expect(await texts(view(s.parts.evening))).toEqual(["Ana never speaks of the letter"]);
    expect(await texts(view(s.parts.two))).toEqual(["Ana never speaks of the letter"]);
    expect(await texts({ ...view(), knower: s.id.ana })).toEqual(["Ana never speaks of the letter"]);
    expect(await texts(view(s.parts.morning))).toEqual([]);
  });

  it("reads a stay that ends later like one that never does, until the end is behind the view", async () => {
    const { id } = s;
    const stay = async (v: WorldView, factId: string) => {
      const found = ((await worldFacts(db, v, {})) as { items: { id: string; [k: string]: unknown }[] }).items.find((f) => f.id === factId)!;
      const { id: _id, subject, subjectId, object, objectId, passages, quote, note, ...shown } = found;
      void [_id, subject, subjectId, object, objectId, passages, quote, note];
      return shown;
    };
    for (const asOf of [s.parts.morning, s.parts.evening, s.parts.one, p("1.1", 2)]) {
      const [never, later] = [await stay(view(asOf), id.fMorning), await stay(view(asOf), id.fStay)];
      expect(later, asOf).toEqual(never);
      expect(never).toMatchObject({ until: null, uncertain: expect.stringContaining("never says it ended") });
    }
    // Once the part where one ends is behind the view it is told, and no longer uncertain; the other stays as it was.
    expect(await stay(view(s.parts.two), id.fStay)).toMatchObject({ until: s.parts.two });
    expect(await stay(view(s.parts.two), id.fStay)).not.toHaveProperty("uncertain");
    expect(await stay(view(s.parts.two), id.fMorning)).toMatchObject({ until: null, uncertain: expect.any(String) });
    expect(await stay(view(), id.fStay)).not.toHaveProperty("uncertain");
  });

  it("labels an entity with a name the book has used by the cutoff, though the log has since renamed it", async () => {
    const { id } = s;
    // The log calls it "Saltings", and keeps "the cottage" as an alias; the book first says "Saltings" in the evening.
    const morning = view(s.parts.morning);
    expect(await worldEntity(db, morning, "the cottage")).toMatchObject({ id: id.cottage, name: "the cottage", aliases: [] });
    expect(await worldEntity(db, morning, "Saltings")).toEqual({ error: 'no entity called "Saltings"; try world_search' });
    expect(await worldEntity(db, morning, id.cottage)).toMatchObject({ name: "the cottage" });
    const early = await worldFacts(db, morning, { about: "the cottage" });
    expect(early).toMatchObject({ items: [{ id: id.fCottage, subject: "Ana", object: "the cottage" }] });
    const everything = JSON.stringify([early, await worldFacts(db, morning, {}), await worldSearch(db, morning, "cottage Saltings", 20), await worldTimeline(db, morning), await worldEntity(db, morning, "Ana")]);
    expect(everything).not.toContain("Saltings");
    expect(JSON.stringify(await worldSearch(db, morning, "cottage"))).toContain('"entity"');

    const evening = view(s.parts.evening);
    expect(await worldEntity(db, evening, "Saltings")).toMatchObject({ id: id.cottage, name: "Saltings", aliases: ["the cottage"] });
    expect(await worldEntity(db, evening, "the cottage")).toMatchObject({ id: id.cottage, name: "Saltings" });
    expect(await worldFacts(db, evening, { about: "Saltings" })).toMatchObject({ items: expect.arrayContaining([expect.objectContaining({ id: id.fCottage, object: "Saltings" })]) });
    expect(await worldEntity(db, view(), "the cottage")).toMatchObject({ name: "Saltings", aliases: ["the cottage"] });
  });

  it("withholds the label of an entity the book has named in no form, and finds it by no name", async () => {
    const { id } = s;
    for (const asOf of [s.parts.morning, s.parts.two]) {
      expect(await worldEntity(db, view(asOf), id.weir)).toMatchObject({ id: id.weir, name: `an unnamed place (${id.weir})`, aliases: [] });
      expect(await worldEntity(db, view(asOf), "the weir")).toEqual({ error: 'no entity called "the weir"; try world_search' });
      expect(JSON.stringify(await worldSearch(db, view(asOf), "weir"))).not.toContain("the weir");
    }
    expect(await worldEntity(db, view(), "the weir")).toMatchObject({ id: id.weir, name: "the weir" });
  });

  it("withholds a rule that cites no passage from a cut view and from a knower's, and shows it to neither alone", async () => {
    const texts = async (v: WorldView) => (await worldMaterial(db, v)).rules.items.map((r) => r.text).sort();
    expect(await texts(view())).toEqual(["The ferry never runs at night", "The ferry runs at noon"]);
    // A knower alone: the cited rule stays, the uncited one goes.
    expect(await texts({ ...view(), knower: s.id.ana })).toEqual(["The ferry runs at noon"]);
    expect(await texts({ ...view(), knower: s.id.ana, allowBookText: true })).toEqual(["The ferry runs at noon"]);
    expect(await texts(view(s.parts.two))).toEqual(["The ferry runs at noon"]);
    expect(await texts({ ...view(s.parts.two), knower: s.id.ana })).toEqual(["The ferry runs at noon"]);
    expect(await texts(view(s.parts.morning))).toEqual([]);
  });
});

type Grounding = {
  book: { title: string; chapters: { heading: string; paragraphs: { address: string; text: string }[] }[] };
  records: {
    entities: Record<string, { kind: "character" | "place" | "item"; name: string; description: string; aliases: string[]; sourceDivisions: string[] }>;
    facts: Record<string, { subject: string; link: string; object: string; at: string; passages: string[]; quote: string; says: string | null }>;
    events: Record<string, { at: string; told: "now" | "recalled"; after?: string; summary: string; participants: string[]; place: string; passages: string[]; quote: string }>;
    knowledge: Record<string, { who: string; act: "learns" | "reveals" | "conceals"; other: string | null; what: string; at: string; passages: string[]; quote: string }>;
  };
  cases: {
    caseId: string;
    kind: "addressing" | "names" | "visibility" | "quotation" | "claim";
    worldPin: string;
    knower: string | null;
    allowedFacts?: string[];
    allowedEvents?: string[];
    allowedKnowledge?: string[];
    allowedPassages?: string[];
    missingPassages?: string[];
    allowedNames?: Record<string, { name: string; aliases: string[] } | null>;
    notVisibleKnowledge?: string[];
    allowedEventTold?: Record<string, string>;
  }[];
  quotations: { id: string; passage: string; quote: string }[];
};
const grounding = JSON.parse(readFileSync("tests/fixtures/ar-grounding-cases.json", "utf8")) as Grounding;

/** Builds the labeled book and its records (tests/fixtures/ar-grounding-cases.json), with each label's record ID. */
async function buildGrounding(db: Db) {
  const { workId } = await ingestBook(db, {
    raw: [`# ${grounding.book.title}`, ...grounding.book.chapters.flatMap((c) => [`## ${c.heading}`, ...c.paragraphs.map((p) => p.text)])].join("\n\n"),
    format: "markdown",
    rightsBasis: "public_domain_us",
    title: grounding.book.title,
  });
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: grounding.book.title }).execute();
  await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  await confirmFixtureBook(db, workId);
  const { records } = grounding;
  const ref: Record<string, string> = Object.fromEntries(
    [...Object.keys(records.entities), ...Object.keys(records.facts), ...Object.keys(records.events), ...Object.keys(records.knowledge)].map((k) => [k, randomUUID()]),
  );
  const ops: OperationBody[] = [
    ...Object.entries(records.entities).map(([k, e]): OperationBody => ({ kind: "entity.add", entityId: ref[k], entityKind: e.kind, name: e.name, description: e.description, aliases: e.aliases, sourceDivisions: e.sourceDivisions })),
    ...Object.entries(records.facts).map(([k, f]): OperationBody => ({ kind: "fact.state", factId: ref[k], subjectId: ref[f.subject], link: f.link, objectId: ref[f.object], at: f.at, until: null, says: f.says ? ref[f.says] : null, certainty: "stated", status: "accepted", note: "", passages: f.passages, quote: f.quote })),
    ...Object.entries(records.events).map(([k, e]): OperationBody => ({ kind: "event.add", eventId: ref[k], at: e.at, summary: e.summary, participants: e.participants.map((p) => ref[p]), placeId: ref[e.place], told: e.told, after: e.after ? ref[e.after] : null, placed: false, passages: e.passages, quote: e.quote })),
    ...Object.entries(records.knowledge).map(([k, r]): OperationBody => ({ kind: "knowledge.record", knowledgeId: ref[k], whoId: ref[r.who], act: r.act, what: r.what, otherId: r.other ? ref[r.other] : null, at: r.at, passages: r.passages, quote: r.quote, certainty: "stated" })),
  ];
  const made = await applyEdits(db, worldId, ops, "author:test");
  expect(made.rejected).toEqual([]);
  return { worldId, ref, seq: made.applied[made.applied.length - 1].seq };
}

const partOf = (address: string) => Number(address.split("/")[1]);
/** Precision and recall of returned labels against expected ones; each is 1 when there is nothing on its side to find. */
const measure = (got: string[], want: string[]) => {
  const hits = got.filter((x) => want.includes(x)).length;
  return { precision: got.length ? hits / got.length : 1, recall: want.length ? hits / want.length : 1 };
};

describe("labeled grounding cases (tests/fixtures/ar-grounding-cases.json)", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let g: Awaited<ReturnType<typeof buildGrounding>>;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    g = await buildGrounding(db);
  });
  afterAll(async () => drop());

  it("answers each labeled case: addresses, names and what each knower may see, citing only paragraphs at or before its pin", async () => {
    const label = new Map(Object.entries(g.ref).map(([k, v]) => [v, k]));
    const every = grounding.book.chapters.flatMap((c) => c.paragraphs.map((p) => p.address));
    const authored = new Map(grounding.book.chapters.flatMap((c) => c.paragraphs.map((p) => [p.address, p.text])));
    const characters = Object.keys(grounding.records.entities).filter((k) => grounding.records.entities[k].kind === "character");
    for (const q of grounding.quotations) expect(authored.get(q.passage), q.id).toContain(q.quote);
    expect(new Set(grounding.cases.map((c) => c.caseId)).size, "caseId is unique").toBe(grounding.cases.length);
    for (const c of grounding.cases) {
      const view: WorldView = { worldId: g.worldId, seq: g.seq, asOf: c.worldPin, ...(c.knower ? { knower: g.ref[c.knower] } : {}) };
      if (c.kind === "addressing") {
        const plain: WorldView = { worldId: g.worldId, seq: g.seq, asOf: c.worldPin };
        const shown = (await worldPassages(db, plain, every)) as { passages: { address: string; text: string }[]; missing: string[] };
        expect(shown, c.caseId).toMatchObject({ passages: (c.allowedPassages ?? []).map((address) => ({ address })), missing: c.missingPassages });
        const retrieved = new Map(shown.passages.map((p) => [p.address, p.text]));
        for (const address of c.allowedPassages ?? []) expect(retrieved.get(address), `${c.caseId} ${address}`).toBe(authored.get(address));
        const rows = async (r: Promise<unknown>) => ((await r) as { items?: { id: string; quote: string; passages: string[] }[] }).items ?? [];
        const recorded = [
          ...(await rows(worldFacts(db, plain, {}))),
          ...(await rows(worldTimeline(db, plain))),
          ...(await Promise.all(characters.map((who) => rows(worldKnowledge(db, plain, g.ref[who]))))).flat(),
        ];
        for (const r of recorded) expect(retrieved.get(r.passages[0]), `${c.caseId} ${label.get(r.id)} quote`).toContain(r.quote);
      }
      for (const [who, want] of Object.entries(c.allowedNames ?? {})) {
        const found = await worldEntity(db, view, g.ref[who]);
        if (want) expect(found, `${c.caseId} ${who}`).toMatchObject({ name: want.name, aliases: want.aliases });
        else expect(found, `${c.caseId} ${who}`).toMatchObject({ error: expect.any(String) });
      }
      if (c.kind === "visibility" && c.knower) {
        const facts = ((await worldFacts(db, view, {})) as { items: { id: string; passages: string[] }[] }).items;
        const events = ((await worldTimeline(db, view)) as { items: { id: string; passages: string[]; told: string }[] }).items;
        const knowledge = ((await worldKnowledge(db, view, g.ref[c.knower])) as { items: { id: string; passages: string[] }[] }).items;
        const got = facts.map((f) => label.get(f.id)!);
        expect(measure(got, c.allowedFacts ?? []), `${c.caseId} facts`).toEqual({ precision: 1, recall: 1 });
        expect(got, `${c.caseId} facts, in the order returned`).toEqual(c.allowedFacts ?? []);
        expect(events.map((e) => label.get(e.id)!), `${c.caseId} events, in story order`).toEqual(c.allowedEvents ?? []);
        expect(events.map((e) => e.told), `${c.caseId} told`).toEqual((c.allowedEvents ?? []).map((k) => c.allowedEventTold?.[k]));
        expect(knowledge.map((k) => label.get(k.id)!), `${c.caseId} knowledge`).toEqual(c.allowedKnowledge ?? []);
        for (const f of facts) expect(f.passages).toEqual(grounding.records.facts[label.get(f.id)!].passages);
        const cited = [...facts, ...events, ...knowledge].flatMap((r) => r.passages);
        expect(cited.every((a) => partOf(a) <= partOf(c.worldPin)), `${c.caseId} chronology`).toBe(true);
        for (const k of c.notVisibleKnowledge ?? []) {
          const owner = grounding.records.knowledge[k].who;
          const asked = ((await worldKnowledge(db, view, g.ref[owner])) as { items?: { id: string }[] }).items ?? [];
          expect(asked.map((r) => label.get(r.id)), `${c.caseId} asks ${owner} for ${k}`).not.toContain(k);
        }
      }
    }
  });
});
