import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { answerQuestion, keepStrengthDoubts, undoAnswers } from "@/src/builder/extract/answer";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { authorWords, getQuestions } from "@/src/viewer/questions";
import { excerptOf, groupQuestions, queueIsEmpty, shapesStories, wordQuestion, type AskedInput, type DoubtInput, type Question } from "@/src/viewer/question-words";
import { currentState } from "@/src/world/edits";
import { appendOperations } from "@/src/world/log";
import { writeProjections } from "@/src/world/projection";
import type { OperationBody } from "@/src/world/operations";
import { createTestDb } from "./test-db";

const [ann, ben, cy] = [randomUUID(), randomUUID(), randomUUID()];
const names: Record<string, string> = { [ann]: "Ann", [ben]: "Ben", [cy]: "Cy" };
const name = (id: string) => names[id] ?? "someone";

const moment = (standings: { axis: "trust" | "affection" | "respect" | "fear"; word: string }[]): Extract<OperationBody, { kind: "relationship.interact" }> =>
  ({ kind: "relationship.interact", interactionId: randomUUID(), fromId: ann, towardId: ben, at: "w/1", summary: "A moment.", standings, passages: [], quote: "", certainty: "stated" }) as never;

const doubt = (over: Partial<DoubtInput> & Pick<DoubtInput, "op">): DoubtInput => ({ source: "doubt", claim: "", verdict: "partly", why: "it is a little less than that.", absent: [], name, ...over });
const asked = (op: OperationBody): AskedInput => ({ source: "asked", op, summary: "Did a thing", why: "You asked.", moved: [], name, kindOf: () => "character" });

describe("question wording, one entry per kind", () => {
  const fact = (says: string | null) => ({ kind: "fact.state", factId: randomUUID(), subjectId: ann, link: "knows", objectId: ben, at: "w/1", until: null, says, certainty: "stated", status: "accepted", note: "", passages: [], quote: "" }) as OperationBody & { kind: "fact.state" };
  const table: [string, DoubtInput | AskedInput, string, string][] = [
    ["feeling", doubt({ op: moment([{ axis: "affection", word: "fond" }]) }), "feeling", "How does Ann feel about Ben here?"],
    ["a feeling of trust", doubt({ op: moment([{ axis: "trust", word: "trusts" }]) }), "feeling", "How far does Ann trust Ben here?"],
    ["a name the check could not find", doubt({ op: moment([{ axis: "fear", word: "afraid" }]), absent: ["Ben"], verdict: "supports" }), "who", "Is Ben in this passage?"],
    ["a narrated fact", doubt({ op: fact(null), claim: "Ann knows Ben." }), "fact", "Is it true that Ann knows Ben?"],
    ["a character's claim", doubt({ op: fact(cy), claim: "Cy says that Ann knows Ben." }), "claim", "Is it true that Ann knows Ben?"],
    ["an ending", doubt({ op: { ...fact(null), kind: "fact.revise" } as OperationBody, claim: "it stops being true that Ann knows Ben." }), "ending", "Has it stopped being true that Ann knows Ben?"],
    ["an event", doubt({ op: { kind: "event.add" } as OperationBody, claim: "Ann leaves." }), "event", "Did this happen: Ann leaves?"],
    ["what someone knows", doubt({ op: { kind: "knowledge.record", whoId: ann, act: "reveals", otherId: ben, what: "the key is lost" } as OperationBody }), "knowledge", "Does Ann tell Ben this?"],
    ["a name added", asked({ kind: "entity.alias.add", entityId: ann, alias: "Annie" }), "alias.add", "Is “Annie” Ann?"],
    ["a name taken off", asked({ kind: "entity.alias.remove", entityId: ann, alias: "Annie" }), "alias.remove", "Should “Annie” stop counting as Ann?"],
    ["a rename", asked({ kind: "entity.rename", entityId: ann, name: "Anne" }), "rename", "Should Ann be called Anne?"],
    ["a merge", asked({ kind: "entity.merge", fromId: ann, intoId: ben }), "merge", "Are Ann and Ben the same person?"],
    ["a description", asked({ kind: "entity.describe", entityId: ann, description: "x" }), "describe", "Describe Ann this way?"],
    ["anything else", asked({ kind: "world.profile.set", field: "period", text: "x", passages: [] }), "other", "Make this change?"],
  ];

  it.each(table)("words %s as its own kind of question", (_, input, kind, title) => {
    expect(wordQuestion(input)).toMatchObject({ kind, title });
  });

  it("answers a feeling on its own scale with our reading marked, and says it settles one moment only", () => {
    const wording = wordQuestion(doubt({ op: moment([{ axis: "affection", word: "fond" }, { axis: "respect", word: "admires" }]) }));
    expect(wording.scale).toEqual([
      { axis: "affection", label: "Affection", words: ["hates", "dislikes", "indifferent", "fond", "loves"], ours: "fond" },
      { axis: "respect", label: "Respect", words: ["despises", "disdains", "accepts", "respects", "admires"], ours: "admires" },
    ]);
    expect(wording.changes).toMatch(/this moment only/);
  });

  it("never applies a name book-wide without saying what it changes", () => {
    const withEffect = wordQuestion({ ...asked({ kind: "entity.alias.add", entityId: ann, alias: "Annie" }), moved: [{ name: "Ann", before: 12, after: 19 }] });
    expect(withEffect.changes).toContain("Ann goes from 12 to 19 mentions");
    expect(wordQuestion(asked({ kind: "entity.alias.add", entityId: ann, alias: "Annie" })).changes).toContain("No mention counts change");
    // A name the check could not find is kept for this reading only.
    expect(wordQuestion(doubt({ op: moment([{ axis: "fear", word: "afraid" }]), absent: ["Ben"] })).changes).toMatch(/doesn’t make any other words in the book count as Ben/);
  });

  it("marks the quote in its paragraph, and shows a quote that is not word for word on its own", () => {
    const paragraph = "She opened the door. “You are late,” she said, and let him in without another word, though the rain was coming on hard.";
    expect(excerptOf(paragraph, "let him in without another word")).toEqual([
      { text: "She opened the door. “You are late,” she said, and ", mark: false },
      { text: "let him in without another word", mark: true },
      { text: ", though the rain was coming on hard.", mark: false },
    ]);
    expect(excerptOf(paragraph, "You are late, she said")).toEqual([{ text: "You are late, she said", mark: true }]);
    expect(excerptOf(undefined, "")).toEqual([]);
  });
});

describe("the queue when its last question is answered", () => {
  it("keeps a group or the can-wait list on the page, with its answers and Undo, rather than saying nothing waits", () => {
    expect(queueIsEmpty(0, {})).toBe(true);
    expect(queueIsEmpty(0, { show: "wait" })).toBe(false);
    expect(queueIsEmpty(0, { group: "a.b" })).toBe(false);
    expect(queueIsEmpty(3, {})).toBe(false);
  });
});

describe("who a question shapes stories for", () => {
  const person = (id: string, mentions: number) => ({ id, name: name(id), mentions });
  const q = (people: ReturnType<typeof person>[], shape: boolean) => ({ people, shape });

  it("shapes stories only when every person named is among the most named, or the author asked", () => {
    const main = new Set([ann, ben]);
    expect(shapesStories([{ id: ann }, { id: ben }], false, main)).toBe(true);
    expect(shapesStories([{ id: ann }, { id: cy }], false, main)).toBe(false);
    expect(shapesStories([{ id: cy }], true, main)).toBe(true);
    expect(shapesStories([], false, main)).toBe(false);
  });

  it("groups by the pair, the one with most to answer first, and leaves the rest to wait without holding anything up", () => {
    const [annBen, annCy, cyOnly] = [q([person(ann, 90), person(ben, 40)], true), q([person(ann, 90), person(cy, 5)], true), q([person(cy, 5)], false)];
    const { shape, wait } = groupQuestions([annCy, annBen, annBen, cyOnly]);
    expect(shape.map((g) => [g.label, g.questions.length])).toEqual([
      ["Ann and Ben", 2],
      ["Ann and Cy", 1],
    ]);
    expect(wait).toEqual([cyOnly]);
  });
});

describe("answers and their undo", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  const run = randomUUID();

  const flag = async (standings: { axis: string; word: string }[], checks: { names: string | null; judge: { verdict: string; reason: string } | null }) => {
    const id = randomUUID();
    const body = { fromId: ann, towardId: ben, at: "the-lantern-keepers/1", summary: "Lets him in.", standings, passages: ["the-lantern-keepers/1/p2"], quote: "let him in without another word", certainty: "stated" };
    const payload = { interactionId: randomUUID(), body, raw: {}, names: { from: "Ann", toward: "Ben" }, unitLabel: "CHAPTER I.", checks: { quote: "found", ...checks } };
    await db
      .insertInto("proposal")
      .values({ id, run_id: run, world_id: worldId, stage: "relationships", unit: "u", payload: JSON.stringify(payload), status: "flagged", reason: "judged partly: maybe" })
      .execute();
    return { id, interactionId: payload.interactionId };
  };
  const status = async (id: string) => (await db.selectFrom("proposal").select("status").where("id", "=", id).executeTakeFirstOrThrow()).status;
  const partly = { names: null, judge: { verdict: "partly", reason: "not clearly fond." } };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const { workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" });
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    const entity = (entityId: string, entityName: string) => ({ body: { kind: "entity.add" as const, entityId, entityKind: "character" as const, name: entityName, description: "", aliases: [], sourceDivisions: ["the-lantern-keepers/1"] }, layer: "extracted" as const, actor: "test" });
    await appendOperations(db, worldId, [entity(ann, "Ann"), entity(ben, "Ben")]);
    await writeProjections(db, worldId);
    await db.insertInto("builder_run").values({ id: run, world_id: worldId, stage: "relationships", params: "{}" }).execute();
  });
  afterAll(async () => drop());

  it("reads every kind of doubt into the one queue, with the strength-only ones marked", async () => {
    const [strength, unnamed, unsure] = [
      await flag([{ axis: "affection", word: "fond" }], partly),
      await flag([{ axis: "affection", word: "fond" }], { names: "Ben not named in this part", judge: { verdict: "partly", reason: "unsure." } }),
      await flag([{ axis: "trust", word: "trusts" }], { names: null, judge: { verdict: "no", reason: "not there." } }),
    ];
    const { questions, requests } = await getQuestions(db, worldId);
    const byId = new Map(questions.map((x) => [x.id, x]));
    expect(byId.get(strength.id)).toMatchObject({ kind: "feeling", strengthOnly: true, shape: true, where: "Chapter 1" });
    expect(byId.get(strength.id)?.quote.some((p) => p.mark)).toBe(true);
    expect(byId.get(unnamed.id)).toMatchObject({ kind: "who", strengthOnly: false, title: "Is Ben in this passage?" });
    expect(byId.get(unsure.id)).toMatchObject({ kind: "feeling", strengthOnly: false });
    expect(requests).toEqual([]);
  });

  it("keeps in bulk only the doubts about the strength of a word, whatever else is sent", async () => {
    const { questions } = await getQuestions(db, worldId);
    const kept = await keepStrengthDoubts(db, worldId, questions.map((x) => x.id));
    expect(kept.kept).toBe(1);
    expect(kept.undo.decisions).toHaveLength(1);
    const left = await getQuestions(db, worldId);
    expect(left.questions.map((x) => x.kind).sort()).toEqual(["feeling", "who"]);
    // Taking it back puts the doubt back to wait for an answer.
    expect(await undoAnswers(db, worldId, kept.undo)).toEqual({ ok: true });
    expect((await getQuestions(db, worldId)).questions).toHaveLength(3);
  });

  it("changes a feeling on its scale as one edit, and undoes it back to the first reading", async () => {
    const { id, interactionId } = await flag([{ axis: "trust", word: "trusts" }], partly);
    const done = await answerQuestion(db, worldId, id, { kind: "change", picks: { trust: "confides" } });
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect((await currentState(db, worldId)).interactions[interactionId].standings).toEqual([{ axis: "trust", word: "confides" }]);
    expect(await status(id)).toBe("accepted");
    expect(await answerQuestion(db, worldId, id, { kind: "keep" })).toMatchObject({ ok: false });

    expect(await undoAnswers(db, worldId, done.undo)).toEqual({ ok: true });
    expect((await currentState(db, worldId)).interactions[interactionId]).toBeUndefined();
    expect(await status(id)).toBe("flagged");
    // A word that is not on the scale is refused, and nothing is recorded.
    expect(await answerQuestion(db, worldId, id, { kind: "change", picks: { trust: "adores" } })).toMatchObject({ ok: false });
    expect(await status(id)).toBe("flagged");
  });

  it("binds an Undo to the decision it was given for: one taken back and decided again is not undone by the first Undo", async () => {
    const { id, interactionId } = await flag([{ axis: "trust", word: "trusts" }], partly);
    const first = await answerQuestion(db, worldId, id, { kind: "keep" });
    if (!first.ok) throw new Error(first.error);
    expect(await undoAnswers(db, worldId, first.undo)).toEqual({ ok: true });
    const second = await answerQuestion(db, worldId, id, { kind: "keep" });
    if (!second.ok) throw new Error(second.error);
    // The first answer's Undo is old: the later decision stands.
    expect(await undoAnswers(db, worldId, first.undo)).toMatchObject({ ok: false });
    expect((await currentState(db, worldId)).interactions[interactionId]).toBeDefined();
    expect(await status(id)).toBe("accepted");
    expect(await undoAnswers(db, worldId, second.undo)).toEqual({ ok: true });

    // The same for a reading left out and asked again.
    const left = await answerQuestion(db, worldId, id, { kind: "leave" });
    if (!left.ok) throw new Error(left.error);
    expect(await undoAnswers(db, worldId, left.undo)).toEqual({ ok: true });
    const leftAgain = await answerQuestion(db, worldId, id, { kind: "leave" });
    if (!leftAgain.ok) throw new Error(leftAgain.error);
    const kept = await answerQuestion(db, worldId, id, { kind: "keep" });
    expect(kept).toMatchObject({ ok: false });
    expect(await undoAnswers(db, worldId, left.undo)).toMatchObject({ ok: false });
    expect(await status(id)).toBe("rejected");
    expect(await undoAnswers(db, worldId, leftAgain.undo)).toEqual({ ok: true });
  });

  it("takes back a bulk keep whole or not at all", async () => {
    const [one, two] = [await flag([{ axis: "trust", word: "trusts" }], partly), await flag([{ axis: "respect", word: "respects" }], partly)];
    const kept = await keepStrengthDoubts(db, worldId, [one.id, two.id]);
    expect(kept.kept).toBe(2);
    expect(await undoAnswers(db, worldId, kept.undo)).toEqual({ ok: true });
    // The second is decided again by itself; the bulk Undo no longer fits the first, so it changes neither.
    const again = await answerQuestion(db, worldId, two.id, { kind: "keep" });
    expect(again.ok).toBe(true);
    expect(await undoAnswers(db, worldId, kept.undo)).toMatchObject({ ok: false });
    expect(await status(one.id)).toBe("flagged");
    expect((await currentState(db, worldId)).interactions[two.interactionId]).toBeDefined();
    expect(await status(two.id)).toBe("accepted");
  });

  it("settles after a bulk keep only the questions the server kept", async () => {
    const [good, gone] = [await flag([{ axis: "trust", word: "trusts" }], partly), await flag([{ axis: "respect", word: "respects" }], partly)];
    await db.updateTable("proposal").set({ status: "rejected" }).where("id", "=", gone.id).execute();
    const kept = await keepStrengthDoubts(db, worldId, [good.id, gone.id]);
    expect(kept.keptIds).toEqual([good.id]);
    expect(await undoAnswers(db, worldId, kept.undo)).toEqual({ ok: true });
  });

  it("never deadlocks an Undo against accepting the same asked change: the world is locked first in both", async () => {
    const editRun = randomUUID();
    await db.insertInto("builder_run").values({ id: editRun, world_id: worldId, stage: "edit", params: JSON.stringify({ instruction: "x", focusEntityId: null }) }).execute();
    for (let i = 0; i < 25; i++) {
      const id = randomUUID();
      const proposal = { body: { kind: "entity.describe", entityId: ann, description: `Ann, version ${i}.` }, change: { why: "" }, summary: "Described Ann", was: null, now: null, effects: [], expected: [] };
      await db.insertInto("proposal").values({ id, run_id: editRun, world_id: worldId, stage: "edit", unit: `edit:${i}`, payload: JSON.stringify(proposal), status: "pending" }).execute();
      const left = await answerQuestion(db, worldId, id, { kind: "leave" });
      if (!left.ok) throw new Error(left.error);
      expect(await undoAnswers(db, worldId, left.undo)).toEqual({ ok: true });
      // The Undo is now stale; it and the acceptance of the reopened question run together.
      const settled = await Promise.allSettled([undoAnswers(db, worldId, left.undo), answerQuestion(db, worldId, id, { kind: "keep" })]);
      expect(settled.map((s) => s.status)).toEqual(["fulfilled", "fulfilled"]);
      expect(settled[0]).toMatchObject({ value: { ok: false } });
    }
  });

  it("leaves a reading out and asks it again on undo; and answers a change asked for in the author's own words", async () => {
    const { id } = await flag([{ axis: "respect", word: "respects" }], partly);
    const left = await answerQuestion(db, worldId, id, { kind: "leave" });
    expect(left.ok).toBe(true);
    if (!left.ok) return;
    expect(await status(id)).toBe("rejected");
    expect(await undoAnswers(db, worldId, left.undo)).toEqual({ ok: true });
    expect(await status(id)).toBe("flagged");

    const editRun = randomUUID();
    const askedId = randomUUID();
    await db.insertInto("builder_run").values({ id: editRun, world_id: worldId, stage: "edit", params: JSON.stringify({ instruction: "Ann also goes by Annie.", focusEntityId: null }) }).execute();
    const proposal = { body: { kind: "entity.alias.add", entityId: ann, alias: "Annie" }, change: { why: "You said so." }, summary: "Added the name Annie to Ann", was: null, now: null, effects: [], expected: [] };
    await db.insertInto("proposal").values({ id: askedId, run_id: editRun, world_id: worldId, stage: "edit", unit: "edit:1", payload: JSON.stringify(proposal), status: "pending" }).execute();
    const q = (await getQuestions(db, worldId)).questions.find((x) => x.id === askedId) as Question;
    expect(q).toMatchObject({ asked: true, kind: "alias.add", title: "Is “Annie” Ann?", shape: true, instruction: "Ann also goes by Annie." });

    const yes = await answerQuestion(db, worldId, askedId, { kind: "keep" });
    expect(yes.ok).toBe(true);
    if (!yes.ok) return;
    expect((await currentState(db, worldId)).entities[ann].aliases).toContain("Annie");
    expect(await undoAnswers(db, worldId, yes.undo)).toEqual({ ok: true });
    expect((await currentState(db, worldId)).entities[ann].aliases).not.toContain("Annie");
    expect(await status(askedId)).toBe("pending");
  });
});

describe("requests from a page's Not quite", () => {
  it("reads as the author's own words, with the line they were about", () => {
    const filed = "On this page, the line \u201cWho she is\u201d reads \u201cA quiet girl.\u201d; the author says it is not quite right: she is loud.";
    expect(authorWords(filed)).toBe("she is loud. (about \u201cWho she is\u201d)");
    expect(authorWords("Ann also goes by Annie.")).toBe("Ann also goes by Annie.");
  });
});
