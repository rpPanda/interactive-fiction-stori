import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { worldFacts, worldKnowledge, worldMaterial, worldSearch, worldStanding, worldTimeline } from "@/src/agents/tools/world";
import type { Db } from "@/src/db";
import { getPack } from "@/src/packs";
import { castingText, castPickerOf, entryPointsOf, entryText, loadCastingMaterial, rolesOf, shortlist } from "@/src/story/casting";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";
import { pinFor } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { buildSaltRoad } from "./world-fixture";

// What the world wrote about the book (a fact's note, the summary of an event or a moment, what someone knows, a seat's text)
// is shown in a cut view only where every passage it cites lies at or before the cutoff. A direct quotation from a paragraph
// at or before the cutoff still shows. The book's first chapter has two sections, Morning and Evening; the story begins at
// Morning, and a record of the whole chapter may cite both.
describe("the records of a world read as of a seat", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  let pin: number;
  let people: { ana: string; stranger: string; cottage: string; weir: string };
  let parts: { morning: string; evening: string; one: string };
  const at = () => parts.morning;
  const view = (asOf?: string) => ({ worldId, seq: pin, ...(asOf ? { asOf } : {}) });
  const mixed = () => [`${parts.morning}/p2`, `${parts.evening}/p1`];
  const seatId = randomUUID();
  const factIds = { mixed: randomUUID(), uncited: randomUUID(), early: randomUUID() };
  const ids = { event: randomUUID(), early: randomUUID(), moment: randomUUID(), know: randomUUID() };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const w = await buildSaltRoad(db);
    worldId = w.worldId;
    people = { ana: w.id.ana, stranger: w.id.stranger, cottage: w.id.cottage, weir: w.id.weir };
    parts = w.parts;
    const fact = (factId: string, subjectId: string, link: string, objectId: string, where: string, note: string, passages: string[], quote: string): OperationBody => ({
      kind: "fact.state",
      factId,
      subjectId,
      link,
      objectId,
      at: where,
      until: null,
      says: null,
      certainty: "stated",
      status: "accepted",
      note,
      passages,
      quote,
    });
    const moment = (interactionId: string, where: string, word: string, summary: string, passages: string[]): OperationBody =>
      ({ kind: "relationship.interact", interactionId, fromId: w.id.ana, towardId: w.id.stranger, at: where, standings: [{ axis: "trust", word }], summary, passages, quote: "", certainty: "stated" }) as OperationBody;
    const edited = await applyEdits(
      db,
      worldId,
      [
        // Facts: one of the whole chapter whose note cites a Morning and an Evening passage; one of Morning that cites nothing; and one of Morning, cited there only.
        fact(factIds.mixed, w.id.ana, "owns", w.id.cottage, parts.one, "Saltings was inherited through the ferryman's will.", [`${parts.morning}/p1`, `${parts.evening}/p1`], "walked to the ferry"),
        fact(factIds.uncited, w.id.ana, "owns", w.id.weir, parts.morning, "The weir is cursed.", [], ""),
        fact(factIds.early, w.id.ana, "knows", w.id.stranger, parts.morning, "She noticed his grey coat.", [`${parts.morning}/p2`], ""),
        // An event, a moment and a piece of knowledge of the whole chapter, each citing Morning and Evening; and an early moment to stand against.
        { kind: "event.add", eventId: ids.event, at: parts.one, summary: "Ana burns the forged letter.", participants: [w.id.ana], placeId: w.id.ferry, told: "now", after: null, placed: false, passages: mixed(), quote: "" },
        // The early moment comes from the paragraph before the first one the late-citing moment cites, so that moment is the later word on trust.
        moment(ids.early, parts.morning, "unsure", "She keeps an eye on the stranger", [`${parts.morning}/p1`]),
        moment(ids.moment, parts.one, "confides", "She confides the whole matter to him", mixed()),
        { kind: "knowledge.record", knowledgeId: ids.know, whoId: w.id.ana, act: "learns", what: "the ferryman betrayed her", otherId: null, at: parts.one, passages: mixed(), quote: "", certainty: "stated" },
        // A seat of Morning whose text cites an Evening passage.
        { kind: "seat.set", seatId, role: "a guest at the cottage", at: parts.morning, text: "A guest arrives, and the letter is already forged.", meets: [w.id.ana], passages: mixed() },
      ],
      w.actor,
    );
    expect(edited.rejected).toEqual([]);
    pin = await pinFor(db, worldId);
  });
  afterAll(async () => drop());

  const noteOf = async (asOf?: string) => {
    const facts = (await worldFacts(db, view(asOf), {})) as { items: { id: string; note: string; quote: string }[] };
    return new Map(facts.items.map((f) => [f.id, f]));
  };

  it("withholds a fact's note that cites a later passage or none, and keeps its quotation from an early paragraph", async () => {
    const whole = await noteOf();
    expect(whole.get(factIds.mixed)?.note).toContain("inherited through the ferryman");
    expect(whole.get(factIds.uncited)?.note).toContain("cursed");
    const cut = await noteOf(at());
    // The facts are there, as what they join; their notes are not, unless every citation is early.
    expect(cut.get(factIds.mixed)).toMatchObject({ note: "", quote: "walked to the ferry" });
    expect(cut.get(factIds.uncited)).toMatchObject({ note: "" });
    expect(cut.get(factIds.early)?.note).toBe("She noticed his grey coat.");
  });

  it("withholds an event's summary, a moment's summary and standings, and the words of what someone knows, where a citation is late", async () => {
    type Items = { items: { id: string; summary?: string; what?: string }[] };
    const wholeTime = (await worldTimeline(db, view())) as Items;
    expect(wholeTime.items.find((e) => e.id === ids.event)?.summary).toBe("Ana burns the forged letter.");
    const cutTime = (await worldTimeline(db, view(at()))) as Items;
    expect(cutTime.items.find((e) => e.id === ids.event)).toMatchObject({ summary: "" });
    expect(JSON.stringify(cutTime)).not.toMatch(/burns/);

    const wholeKnows = (await worldKnowledge(db, view(), "Ana")) as Items;
    expect(wholeKnows.items.find((k) => k.id === ids.know)?.what).toBe("the ferryman betrayed her");
    const cutKnows = (await worldKnowledge(db, view(at()), "Ana")) as Items;
    expect(cutKnows.items.find((k) => k.id === ids.know)).toMatchObject({ what: "" });
    expect(JSON.stringify(cutKnows)).not.toMatch(/betrayed/);

    type Standing = { aTowardB: { now: Record<string, string>; items: { id: string; summary: string; standings: string[] }[] } };
    const wholeStand = (await worldStanding(db, view(), "Ana", "Stranger")) as unknown as Standing;
    expect(wholeStand.aTowardB.now.trust).toBe("confides");
    expect(wholeStand.aTowardB.items.find((m) => m.id === ids.moment)?.summary).toContain("confides the whole matter");
    const cutStand = (await worldStanding(db, view(at()), "Ana", "Stranger")) as unknown as Standing;
    // Where Ana stands toward the stranger is what the early moment says; the late-citing moment is listed with no words and moves nothing.
    expect(cutStand.aTowardB.now).toEqual({ trust: "unsure" });
    expect(cutStand.aTowardB.items.find((m) => m.id === ids.early)).toMatchObject({ summary: "She keeps an eye on the stranger", standings: ["trust: unsure"] });
    expect(cutStand.aTowardB.items.find((m) => m.id === ids.moment)).toMatchObject({ summary: "", standings: [] });
    expect(JSON.stringify(cutStand)).not.toMatch(/confides/);
  });

  it("is not searched into: the words of a withheld line surface no hit, and a quotation still can", async () => {
    const find = async (query: string, asOf?: string) => ((await worldSearch(db, view(asOf), query)) as { items: { kind: string; ref: string; text: string }[] }).items;
    for (const [query, ref, word] of [
      ["inherited", factIds.mixed, "inherited"],
      ["cursed", factIds.uncited, "cursed"],
      ["burns", ids.event, "burns"],
      ["betrayed", ids.know, "betrayed"],
    ] as const) {
      expect((await find(query)).some((h) => h.ref === ref && h.text.includes(word)), `${query}, whole`).toBe(true);
      const hits = await find(query, at());
      expect(hits.some((h) => h.ref === ref), `${query}, cut`).toBe(false);
    }
    // The quotation of a fact's first, early paragraph is searchable and shown, without the note.
    const quoted = (await find("walked ferry", at())).find((h) => h.ref === factIds.mixed);
    expect(quoted?.text).toContain("walked to the ferry");
    expect(quoted?.text).not.toContain("inherited");
  });

  it("leaves a moment with a late citation out of the casting bonds, and gives the seat its role and the people it meets, not its text", async () => {
    const standing = (m: Awaited<ReturnType<typeof loadCastingMaterial>>) => m.bonds.find((b) => b.from === "Ana" && b.toward === "Stranger");
    const cut = await loadCastingMaterial(db, worldId, pin, { asOf: at() });
    expect(standing(cut)).toMatchObject({ standings: [{ axis: "trust", word: "unsure" }], moment: "She keeps an eye on the stranger" });
    expect(JSON.stringify(cut.bonds)).not.toMatch(/confides/);
    expect(standing(await loadCastingMaterial(db, worldId, pin))?.standings).toContainEqual({ axis: "trust", word: "confides" });

    const guest = (await entryPointsOf(db, worldId, pin)).find((s) => s.id === seatId)!;
    // Its role is the model's words too, and it cites a later passage: the seat is a newcomer.
    expect(guest).toMatchObject({ role: "a newcomer", at: at(), text: "", meets: ["Ana"] });
    expect(entryText(guest)).toBe("The protagonist enters the story as a newcomer. There they meet Ana. The story is set at this point in the book: nothing the book tells after it has happened yet, and no one may know it.");
    expect((await castPickerOf(db, worldId)).seats.find((s) => s.id === seatId)).toMatchObject({ role: "a newcomer", text: "" });
  });

  it("gives a seat that cites nothing, like one that cites a later passage, its role and the people it meets and no text; one cited only up to its part keeps its text", async () => {
    const own = randomUUID();
    const early = randomUUID();
    const edited = await applyEdits(
      db,
      worldId,
      [
        { kind: "seat.set", seatId: own, role: "a ferry passenger", at: parts.morning, text: "A passenger waits for the ferry.", meets: [people.ana], passages: [] },
        { kind: "seat.set", seatId: early, role: "a letter-carrier", at: parts.morning, text: "A letter-carrier crosses at dawn.", meets: [people.ana], passages: [`${parts.morning}/p1`] },
      ],
      "author:test",
    );
    expect(edited.rejected).toEqual([]);
    const seq = await pinFor(db, worldId);
    const seats = await entryPointsOf(db, worldId, seq);
    expect(seats.find((s) => s.id === own)).toMatchObject({ role: "a newcomer", at: parts.morning, text: "", meets: ["Ana"] });
    expect(seats.find((s) => s.id === early)).toMatchObject({ role: "a letter-carrier", text: "A letter-carrier crosses at dawn." });
    expect(seats.find((s) => s.id === seatId)).toMatchObject({ role: "a newcomer", text: "" });

    // The casting agent's world_material tool reads the same: roles and people, text only where it is cited early.
    const material = await worldMaterial(db, { worldId, seq, asOf: at() });
    const byId = new Map(material.entryPoints.items.map((e) => [e.id, e]));
    expect(byId.get(own)).toMatchObject({ role: "a newcomer", text: "", meets: ["Ana"] });
    expect(byId.get(seatId)).toMatchObject({ role: "a newcomer", text: "" });
    expect(byId.get(early)).toMatchObject({ role: "a letter-carrier", text: "A letter-carrier crosses at dawn." });
    expect((await worldMaterial(db, { worldId, seq })).entryPoints.items.find((e) => e.id === own)).toMatchObject({ role: "a ferry passenger", text: "A passenger waits for the ferry." });
  });

  it("keeps a tension's nature, parties and part where it cites nothing or a later passage, with no stake or trigger; one cited early keeps its words", async () => {
    const tension = (nature: string, stake: string, trigger: string, passages: string[]): OperationBody => ({ kind: "tension.set", tensionId: randomUUID(), nature, parties: [people.ana, people.stranger], stake, trigger, from: parts.morning, passages }) as OperationBody;
    const edited = await applyEdits(
      db,
      worldId,
      [
        tension("secret", "what the stranger came for", "he is asked", []),
        tension("danger", "the grey coat at the rail", "he stays", [`${parts.morning}/p2`]),
        tension("rivalry", "who keeps the crossing", "the ferry runs late", mixed()),
      ],
      "author:test",
    );
    expect(edited.rejected).toEqual([]);
    const seq = await pinFor(db, worldId);
    const words = (items: { nature: string; stake: string; trigger: string }[]) => items.map((t) => [t.nature, t.stake, t.trigger]).sort();

    const tools = (await worldMaterial(db, { worldId, seq, asOf: at() })).tensions.items.filter((t) => t.at === parts.morning);
    expect(tools.map((t) => t.parties)).toEqual([["Ana", "Stranger"], ["Ana", "Stranger"], ["Ana", "Stranger"]]);
    expect(words(tools)).toEqual([["danger", "the grey coat at the rail", "he stays"], ["rivalry", "", ""], ["secret", "", ""]]);
    expect(tools.flatMap((t) => t.passages).every((a) => a.startsWith(parts.morning))).toBe(true);
    expect(words((await worldMaterial(db, { worldId, seq })).tensions.items.filter((t) => t.at === parts.morning))).toEqual([
      ["danger", "the grey coat at the rail", "he stays"],
      ["rivalry", "who keeps the crossing", "the ferry runs late"],
      ["secret", "what the stranger came for", "he is asked"],
    ]);

    // The casting material keeps the same three as nature and parties, and the shortlist's reasons say no more of them than that.
    const cut = await loadCastingMaterial(db, worldId, seq, { asOf: at() });
    const ana = cut.candidates.find((c) => c.name === "Ana")!;
    expect(ana.tensions.map((t) => [t.nature, t.stake, t.with]).sort()).toEqual([["danger", "the grey coat at the rail", ["Stranger"]], ["rivalry", "", ["Stranger"]], ["secret", "", ["Stranger"]]]);
    const text = castingText(shortlist(cut, { roles: rolesOf(getPack("genre", "mystery", 1)!) }));
    expect(text).toMatch(/party to a (?:secret|rivalry) with Stranger(?!:)/);
    expect(text).not.toMatch(/what the stranger came for|who keeps the crossing/);
    expect(JSON.stringify((await loadCastingMaterial(db, worldId, seq)).candidates.find((c) => c.name === "Ana")!.tensions)).toContain("what the stranger came for");
  });
});
