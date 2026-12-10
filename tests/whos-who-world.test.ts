// The world's part of the journal's who's who: what the world's own sheet and facts say of a person the reader has met, read as
// of the story's seat and the reader's world as it stood when the story began, cut to what the protagonist could know. A leak
// test: never a name the book uses only later, a secret, a fact from a chapter not yet read or a branch not taken, nor anyone
// the story has not named; story words come first and each line says where it is from. No model is called.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { plan as base } from "@/eval/golden/agent.chronicler/story";
import { SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import type { StoryPlan } from "@/src/story/plan";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick } from "@/src/story/telling/choices";
import { storyView } from "@/src/story/view";
import { worldWho } from "@/src/story/whos-who";
import { pinFor } from "@/src/world/snapshot";
import { whoIs } from "@/app/t/[slug]/read/Journal";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";
import { appendReaderOperations, ensureReaderWorld, readerOpsNow, stableId } from "@/src/world/reader-world";
import { createTestDb } from "./test-db";
import { buildWorld, para, part } from "./world-fixture";

type Built = Awaited<ReturnType<typeof buildWorld>>;

const AGNES = "Agnes Pell";
const HARROW = "Captain Harrow";
const ORME = "the man who had brought the ledger";
const SECRET = "She hid the ledger in the strongroom herself, to shame the captain.";

describe("who's who: what the world adds to the people met", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Built;
  let orme: string;
  let pin: number;
  const reader = `anon_${"5".repeat(32)}`;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    orme = randomUUID();
    const sheet = (entityId: string, field: string, text: string, passages: string[]): OperationBody => ({ kind: "sheet.set", entityId, field, text, passages });
    const edits: OperationBody[] = [
      { kind: "entity.add", entityId: orme, entityKind: "character", name: "Silas Orme", description: "The man who forged the entry.", aliases: [ORME], sourceDivisions: [part(2)] },
      sheet(w.id.agnes, "summary", "Keeper of the Blue Lantern.", [para(1, 1)]),
      sheet(w.id.agnes, "secrets", SECRET, [para(1, 1)]),
      sheet(w.id.agnes, "wants", "To keep every lamp lit.", [para(1, 1)]),
      sheet(w.id.agnes, "fears", "That the ledger is found.", [para(1, 1)]),
      sheet(w.id.agnes, "status", "Has locked the ledger in the strongroom.", [para(3, 1)]),
      sheet(orme, "summary", "Silas Orme, who forged the entry.", [para(2, 3)]),
      sheet(orme, "status", "Waits on the quay.", [para(2, 3)]),
      { kind: "fact.state", factId: randomUUID(), subjectId: w.id.harrow, link: "owns", objectId: w.id.lantern, at: part(3), until: null, says: null, certainty: "stated", status: "accepted", note: "", passages: [para(3, 2)], quote: "" },
    ];
    const made = await applyEdits(db, w.worldId, edits, w.actor);
    expect(made.rejected).toEqual([]);
    pin = await pinFor(db, w.worldId);
  });
  afterAll(async () => drop());

  const prose = (...names: string[]) => [`${names.join(" and ")} stood in the hall, and the rain came on hard.`];

  /**
   * A story of the world's plan with `asOf`, read two chapters in: the first finished (it names who it names), the second
   * being read. The reader's world, when given, is the one it began in, as it then stood.
   */
  async function begun(over: { asOf?: string; finished: string[]; reading?: string[]; cast?: StoryPlan["cast"]; secret?: string; readerWorld?: { id: string; ops: number } | null; pin?: boolean }) {
    const plan = {
      ...base,
      ...(over.asOf ? { asOf: over.asOf } : {}),
      ...(over.cast ? { cast: over.cast } : {}),
      ...(over.secret ? { threads: base.threads.map((t, i) => (i === 0 ? { ...t, answer: { ...t.answer, text: over.secret! } } : t)) } : {}),
    } as StoryPlan;
    const id = await createStory(db, w.worldId, { kind: "story.start", plan, settings: SETTINGS }, "test");
    if (over.readerWorld) {
      await db.updateTable("story").set({ reader_id: reader, reader_world_id: over.readerWorld.id, read_world_id: over.readerWorld.id, read_world_ops: over.readerWorld.ops }).where("id", "=", id).execute();
    }
    if (over.pin === false) await db.updateTable("story").set({ world_seq: null }).where("id", "=", id).execute();
    const offered = fallbackPick(await loadStory(db, id));
    const offer = { kind: "choice.offer" as const, after: 1, choices: offered.map((a) => ({ action: a.key, label: a.label, told: a.label, title: "A title" })) };
    await appendStoryOperations(db, id, [offer, { kind: "choice.make", after: 1, action: offered[0].key }], "test");
    const write = (number: number, branch: string, paragraphs: string[]) =>
      db.insertInto("story_chapter").values({ story_id: id, number, branch, brief: JSON.stringify({}), title: `Chapter ${number}`, paragraphs: JSON.stringify(paragraphs), complete: true }).execute();
    await write(1, "", over.finished);
    await write(2, offered[0].key, over.reading ?? ["The next morning came."]);
    // The branch the reader did not take, written ahead.
    await write(2, offered[1].key, [`${ORME} was on the quay and ${HARROW} saw him.`]);
    return id;
  }
  const world = async (id: string) => (await storyView(db, id, { world: true }))!.peopleWorld;
  const texts = (lines: { text: string }[] | undefined) => (lines ?? []).map((l) => l.text);

  it("shows the book's sheet and facts as of the seat, each from the book, and nothing a sheet keeps secret or the book says later", async () => {
    const id = await begun({ asOf: part(1), finished: prose(AGNES, HARROW) });
    const out = (await world(id))!;
    expect(out[AGNES]).toEqual([
      { text: "Keeper of the Blue Lantern.", from: "book" },
      { text: "Agnes Pell lives at Blue Lantern.", from: "book" },
    ]);
    expect(out[HARROW]).toEqual([{ text: "A captain home from the sea.", from: "book" }]);
    const all = JSON.stringify(out);
    for (const hidden of [SECRET, "every lamp lit", "ledger is found", "strongroom", "sails away", "about fifty", "Orme", "owns"]) expect(all).not.toContain(hidden);

    // A later seat reads more of the book: what the second chapter adds, and still not the third's.
    const later = (await world(await begun({ asOf: part(2), finished: prose(AGNES, HARROW) })))!;
    expect(texts(later[AGNES])).toEqual(["Keeper of the Blue Lantern.", "Agnes Pell lives at Blue Lantern.", "Agnes Pell knows Captain Harrow."]);
    expect(texts(later[HARROW])).toEqual(["A captain home from the sea.", "Agnes Pell knows Captain Harrow."]);
    expect(JSON.stringify(later)).not.toMatch(/strongroom|sails away|owns/);
    // At the end of the book, the sheet's later lines and facts are there too; secrets, wants and fears never are.
    const end = (await world(await begun({ asOf: part(3), finished: prose(AGNES, HARROW) })))!;
    expect(texts(end[AGNES])).toContain("Has locked the ledger in the strongroom.");
    expect(texts(end[HARROW])).toContain("Captain Harrow owns Blue Lantern.");
    expect(JSON.stringify(end)).not.toMatch(/hid the ledger|every lamp lit|ledger is found/);
  });

  it("names no one the story has not: a person only the chapter being read has named is not there, nor a fact that names one", async () => {
    const id = await begun({ asOf: part(2), finished: prose(AGNES), reading: prose(HARROW) });
    const out = (await world(id))!;
    expect(Object.keys(out)).toEqual([AGNES]);
    expect(texts(out[AGNES])).toEqual(["Keeper of the Blue Lantern.", "Agnes Pell lives at Blue Lantern."]);
    expect(JSON.stringify(out)).not.toContain("Harrow");
    // Nor a character of the world the story never cast.
    expect(JSON.stringify(out)).not.toContain("Cole");
  });

  it("never shows a name the book uses only later, and calls a person by the name it has used by then", async () => {
    const cast = base.cast.map((c, i) => (i === 2 ? { ...c, name: "The man who brought the ledger", worldName: ORME } : c));
    const id = await begun({ asOf: part(2), cast, finished: ["The man who brought the ledger waited on the quay, and Agnes Pell watched him."] });
    const out = (await world(id))!;
    // His sheet's summary names him by the name the book has not used, and is dropped; the line that does not name him stays.
    expect(texts(out["The man who brought the ledger"])).toEqual(["Waits on the quay."]);
    expect(JSON.stringify(out)).not.toMatch(/Orme|Silas/);
    // Nor does anyone else's entry carry it.
    expect(JSON.stringify(await storyView(db, id, { world: true }))).not.toMatch(/Orme|Silas/);
  });

  it("withholds a line that repeats what the plan keeps from the reader", async () => {
    const answer = "The settlement was taken by the stationer's own clerk, who sold it to a rival for forty pounds on Thursday night.";
    await applyEdits(db, w.worldId, [{ kind: "sheet.set", entityId: w.id.harrow, field: "status", text: answer, passages: [para(1, 2)] }], w.actor);
    const id = await begun({ asOf: part(1), secret: answer, finished: prose(AGNES, HARROW) });
    const out = (await world(id))!;
    expect(JSON.stringify(out)).not.toContain("forty pounds");
    expect(texts(out[HARROW])).toEqual(["A captain home from the sea."]);
  });

  it("cuts facts to what the viewpoint knows when they are a person of the world", async () => {
    const ask = (viewpoint: string | null) =>
      worldWho(db, { worldId: w.worldId, seq: pin, readerWorld: null, viewpoint, cast: base.cast.map((c) => ({ name: c.name, worldName: c.worldName })), met: [AGNES, HARROW], blocked: () => false });
    const [reader, asHarrow, asAgnes] = [await ask(null), await ask(HARROW), await ask(AGNES)];
    // Harrow owns the inn in the third part, but Agnes was never party to it.
    expect(texts(asHarrow[HARROW])).toContain("Captain Harrow owns Blue Lantern.");
    expect(texts(asAgnes[HARROW])).not.toContain("Captain Harrow owns Blue Lantern.");
    expect(texts(asAgnes[AGNES])).toContain("Agnes Pell lives at Blue Lantern.");
    // With no one of the world to know it, the book's facts are not shown at all.
    expect(JSON.stringify(reader)).not.toMatch(/lives at|owns|knows/);
    // A claim is someone's word, never the book's (the Gull's ownership is Agnes's); where someone is now is not who they are.
    expect(JSON.stringify([asHarrow, asAgnes])).not.toMatch(/Gull|is at/);
  });

  it("shows no fact of the book to a reader who is no one of the world and has no seat, only the sheet", async () => {
    const out = (await world(await begun({ finished: prose(AGNES, HARROW) })))!;
    expect(out[AGNES]).toEqual([
      { text: "Keeper of the Blue Lantern.", from: "book" },
      { text: "Has locked the ledger in the strongroom.", from: "book" },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/lives at|owns|knows/);
  });

  it("reads the reader's own world as it stood when the story began: earlier stories' facts, not a later chapter's or branch's", async () => {
    const rw = (await ensureReaderWorld(db, reader, w.worldId)).id;
    const earlier = await createStory(db, w.worldId, { kind: "story.start", plan: base, settings: SETTINGS }, "test");
    const fact = (name: string, link: string, quote: string): OperationBody => ({ kind: "fact.state", factId: stableId(rw, name), subjectId: w.id.agnes, link, objectId: w.id.harrow, at: part(3), until: null, says: null, certainty: "stated", status: "accepted", note: "", passages: [], quote });
    const add = async (body: OperationBody, chapter: number) => expect((await appendReaderOperations(db, rw, [{ body, actor: "chronicler", storyId: earlier, chapter }])).rejected).toEqual([]);
    await add(fact("works for", "employed_by", "Agnes worked for the captain"), 3);
    const pin = await readerOpsNow(db, rw);
    const id = await begun({ finished: prose(AGNES, HARROW), readerWorld: { id: rw, ops: pin } });
    // What a later chapter of this story, or a branch not taken, leaves in the reader's world after the story began is not read.
    await add(fact("engaged", "engaged_to", "Agnes was engaged to the captain on the other road"), 2);
    const out = (await world(id))!;
    expect(out[AGNES]).toContainEqual({ text: "Agnes Pell works for Captain Harrow.", from: "earlier" });
    expect(JSON.stringify(out)).not.toContain("engaged");
    // The reader's world is not read for a story that pinned none of it.
    const alone = (await world(await begun({ finished: prose(AGNES, HARROW), readerWorld: null })))!;
    expect(JSON.stringify(alone)).not.toContain("works for");
    // Nor where the ops it was pinned at are not kept.
    await db.updateTable("story").set({ read_world_ops: null }).where("id", "=", id).execute();
    expect(JSON.stringify(await world(id))).not.toContain("works for");
  });

  it("is absent for a story that pinned no version of its world, and the story's own words stand as they were", async () => {
    const id = await begun({ finished: prose(AGNES, HARROW), pin: false });
    const view = (await storyView(db, id, { world: true }))!;
    expect(view.peopleWorld).toBeUndefined();
    expect(view.people).toHaveProperty(AGNES);
    // Asked for without the world, the poll's view carries none at all.
    expect((await storyView(db, id))!.peopleWorld).toBeUndefined();
  });

  it("tells the story's words first, each from its chapter, then the world's, each from the book or earlier stories", () => {
    const view = { peopleKnown: { [AGNES]: ["Agnes Pell wore a ring on a chain."] }, peopleKnownIn: { [AGNES]: { "Agnes Pell wore a ring on a chain.": 2 } } };
    expect(whoIs(AGNES, view, { [AGNES]: [{ text: "Keeper of the Blue Lantern.", from: "book" }, { text: "Agnes Pell works for Captain Harrow.", from: "earlier" }] })).toEqual([
      { text: "Agnes Pell wore a ring on a chain.", from: "chapter two" },
      { text: "Keeper of the Blue Lantern.", from: "the book" },
      { text: "Agnes Pell works for Captain Harrow.", from: "your earlier stories" },
    ]);
    // The interim: no world read, the story's own words alone; nothing at all is no entry.
    expect(whoIs(AGNES, view)).toEqual([{ text: "Agnes Pell wore a ring on a chain.", from: "chapter two" }]);
    expect(whoIs("Nobody", view, {})).toEqual([]);
  });
});
