// What a reader is shown of the claims a story keeps (plan/book-engine/c-author-and-narrator.md, C4): the journal's who's
// who never states a claim as settled, and states a confirmed one only once its reader has finished the chapter that
// confirms it, on the words that confirm it.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import type { Fact } from "@/src/story/state";
import { fallbackPick } from "@/src/story/telling/choices";
import { storyView } from "@/src/story/view";
import { createTestDb } from "./test-db";

const HURD = "Mr. Josiah Hurd";
const claim = "Mr. Hurd left by the side door at nine.";
const fact = (id: string, over: Partial<Fact> = {}): Fact => ({ id, subject: HURD, text: claim, kind: "event", holder: null, cites: [], knownToProtagonist: true, importance: 2, quote: claim, ...over });

describe("the who's who and claims", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Test world" }).execute();
  });
  afterAll(async () => drop());

  /** A story read to its third chapter, each chapter written as `prose` has it; the choices after chapters 1 and 2 made as far as `choices`. */
  async function story(choices: number, prose: Record<number, string[]>) {
    const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    const taken: string[] = [];
    for (let after = 1; after <= choices; after++) {
      const offered = fallbackPick(await loadStory(db, id));
      await appendStoryOperations(db, id, [{ kind: "choice.offer", after, choices: offered.map((a) => ({ action: a.key, label: a.label, told: a.label, title: "A title" })) }, { kind: "choice.make", after, action: offered[0].key }], "test");
      taken.push(offered[0].key);
    }
    const branches = ["", ...taken];
    for (let n = 1; n <= choices + 1; n++) {
      await db.insertInto("story_chapter").values({ story_id: id, number: n, branch: branches[n - 1], brief: JSON.stringify({}), title: `Chapter ${n}`, paragraphs: JSON.stringify(prose[n] ?? [`${HURD} was there, chapter ${n}.`]), complete: true }).execute();
    }
    return id;
  }

  const who = async (id: string) => (await storyView(db, id))!.peopleKnown?.[HURD] ?? [];

  it("shows a claim as nothing, and a plain fact of the same words as the line it is", async () => {
    const id = await story(1, { 1: [claim], 2: ["Chapter two."] });
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: [fact("f1", { says: "Dr. Watson" })] }], "test");
    expect(await who(id)).toEqual([]);
    const plain = await story(1, { 1: [claim], 2: ["Chapter two."] });
    await appendStoryOperations(db, plain, [{ kind: "fact.record", chapter: 1, facts: [fact("f1")] }], "test");
    expect(await who(plain)).toEqual([claim]);
  });

  it("shows a confirmed claim only after its reader has finished the chapter that confirms it, and on the words that confirm it", async () => {
    const confirming = `${HURD} went out by the side door at nine, and was seen.`;
    const id = await story(1, { 1: [`Dr. Watson said: ${claim}`, claim], 2: [confirming] });
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: [fact("f1", { says: "Dr. Watson", quote: `Dr. Watson said: ${claim}` })] }, { kind: "fact.confirm", chapter: 2, id: "f1", by: null, evidence: confirming }], "test");
    // The reader is in chapter 2, the chapter that confirms it: for them it is still a claim.
    expect(await who(id)).toEqual([]);
    // Having finished chapter 2, it is settled, and it is the confirming words that are shown, never the claimant's.
    const later = await story(2, { 1: [`Dr. Watson said: ${claim}`], 2: [confirming], 3: ["Chapter three."] });
    await appendStoryOperations(db, later, [{ kind: "fact.record", chapter: 1, facts: [fact("f1", { says: "Dr. Watson", quote: `Dr. Watson said: ${claim}` })] }, { kind: "fact.confirm", chapter: 2, id: "f1", by: null, evidence: confirming }], "test");
    expect(await who(later)).toEqual([confirming]);
  });
});
