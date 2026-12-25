// What a reader is shown of the claims a story keeps (plan/book-engine/c-author-and-narrator.md, C4): the journal's who's
// who never states a claim as settled, and states a confirmed one only once its reader has finished the chapter that
// confirms it, on the words that confirm it.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { claimOutcomes, remember } from "@/src/story/memory/record";
import type { Fact } from "@/src/story/state";
import type { ChapterTold } from "@/src/story/telling/accounts";
import { fallbackPick } from "@/src/story/telling/choices";
import { storyView } from "@/src/story/view";
import { createTestDb } from "./test-db";

// The recorder answers what a test sets; recall shows it every fact true now, as the ledger holds them.
const model = vi.hoisted(() => ({ verdicts: [] as { reasoning: string; claimId: string; verdict: string; evidenceQuote: string }[], retire: [] as { id: string; quote: string; reason: string }[], facts: [] as unknown[] }));
vi.mock("@/src/llm/call", async (original) => ({
  ...(await original<typeof import("@/src/llm/call")>()),
  callStructured: vi.fn(async () => ({ ok: true, output: { reasoning: "ok", facts: model.facts, retire: model.retire, verdicts: model.verdicts }, callId: "c", costUsd: null, attemptIds: [] })),
}));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}), roleChoiceAt: () => ({}) }));
vi.mock("@/src/story/memory/recall", async (original) => ({
  ...(await original<typeof import("@/src/story/memory/recall")>()),
  recall: vi.fn(async (_db: unknown, _id: string, state: { facts: Record<string, Fact & { chapter: number; retiredIn: number | null }> }) => Object.values(state.facts).filter((f) => f.retiredIn === null).map((f) => ({ ...f, score: 1 }))),
}));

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

  describe("confirming a claim as a chapter is remembered", () => {
    const said = "Mr. Hurd left by the side door at nine.";
    /** A story in chapter 2 whose ledger holds Dr. Watson's claim, and what remembering chapter 2 as `paragraphs` does with it when the recorder gives `verdict` with `quote`. */
    async function judged(paragraphs: string[], quote: string, told: ChapterTold | null = null, verdict = "confirms") {
      const id = await story(1, { 1: [`Dr. Watson said: ${said}`], 2: paragraphs });
      await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: [fact("f1", { says: "Dr. Watson", text: said, quote: `Dr. Watson said: ${said}` })] }], "test");
      model.verdicts = [{ reasoning: "ok", claimId: "f1", verdict, evidenceQuote: quote }];
      await remember(db, id, 2, paragraphs.join("\n\n"), { checked: [], told });
      return (await loadStory(db, id)).facts.f1;
    }
    const sections = (tellers: (string | null)[], sources: (string | null)[] = tellers.map(() => null)): ChapterTold => ({ sectionOf: tellers.map((_, i) => i), tellers, sources: sources.map((s) => (s ? [s] : [])), aligned: true, marked: "" });

    it("confirms it on the recorder's verdict, on narration's own words: the evidence is kept with the confirmation", async () => {
      const claimed = await judged(["Mr. Hurd left by the side door at nine, and the porter saw him go."], "Mr. Hurd left by the side door at nine");
      expect(claimed.says).toBeNull();
      expect(claimed.confirmed).toEqual({ chapter: 2, by: null, evidence: "Mr. Hurd left by the side door at nine, and the porter saw him go.", claimedBy: "Dr. Watson" });
    });

    it("records a contradiction as one, and leaves the claim a claim; and a verdict of unrelated changes nothing", async () => {
      const denied = await judged(["Mr. Hurd did not leave by the side door at nine; he was at his desk till ten."], "Mr. Hurd did not leave by the side door at nine", null, "contradicts");
      expect(denied.says).toBe("Dr. Watson");
      expect(denied.confirmed).toBeUndefined();
      expect(denied.disputed).toEqual([{ chapter: 2, by: null, evidence: "Mr. Hurd did not leave by the side door at nine; he was at his desk till ten." }]);
      const unrelated = await judged(["Mr. Hurd left by the side door at nine, and the porter saw him go."], "", null, "unrelated");
      expect(unrelated.says).toBe("Dr. Watson");
      expect(unrelated.confirmed ?? unrelated.disputed).toBeUndefined();
    });

    it("records a retelling by a voice that had it from someone as that person's claim, never as a settled fact, whatever else the recorder proposes", async () => {
      const text = "Mr. Hurd left by the side door at nine, and the porter saw him go.";
      const proposed = (quote: string, fact: string) => ({ quote, subject: "Mr. Josiah Hurd", text: fact, kind: "event", holder: null, cites: [], knownToProtagonist: true, importance: 2 });
      const run = async (told: ChapterTold | null, paragraphs = [text]) => {
        const id = await story(1, { 1: [`Dr. Watson said: ${said}`], 2: paragraphs });
        await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: [fact("f1", { says: "Dr. Watson", text: said, quote: `Dr. Watson said: ${said}` })] }], "test");
        model.facts = [proposed("the porter saw him go", "The porter saw Mr. Hurd go."), proposed("Mr. Hurd left by the side door at nine", "Mr. Hurd left by the side door.")];
        model.verdicts = [{ reasoning: "ok", claimId: "f1", verdict: "confirms", evidenceQuote: "Mr. Hurd left by the side door at nine" }];
        try {
          await remember(db, id, 2, paragraphs.join("\n\n"), { checked: [], told });
        } finally {
          model.facts = [];
        }
        return (await loadStory(db, id)).facts;
      };
      // A frame voice that had it from Dr. Watson: what it retells is his, and no one else's word on it.
      const retold = await run({ sectionOf: [0], tellers: [null], sources: [["Dr. Watson"]], aligned: true, marked: "" });
      expect(retold.f1.says).toBe("Dr. Watson");
      expect(retold.f1.confirmed).toBeUndefined();
      expect([retold.f2.says, retold.f3.says]).toEqual(["Dr. Watson", "Dr. Watson"]);
      expect(Object.values(retold).filter((f) => f.chapter === 2 && !f.says)).toEqual([]);
      // Papers a third party wrote from what Dr. Watson told them: his claim still, however far it has come.
      const papers = await run({ sectionOf: [0], tellers: [null], sources: [["Mr. Farrant", "Dr. Watson"]], aligned: true, marked: "" });
      expect(papers.f2.says).toBe("Dr. Watson");
      // A teller's own account that had it from someone is that person's claim too, not the teller's.
      const told = await run({ sectionOf: [0], tellers: ["Mr. Farrant"], sources: [["Dr. Watson"]], aligned: true, marked: "" });
      expect(told.f2.says).toBe("Dr. Watson");
      // Narration that had it from no one is settled, and confirms the claim.
      const plain = await run(null);
      expect([plain.f2.says, plain.f3.says]).toEqual([undefined, undefined]);
      expect(plain.f1.confirmed?.evidence).toBe(text);
      // Where the words cannot be placed in one section, nothing is recorded from them: the claim's words in two sections.
      const twice = await run({ sectionOf: [0, 1], tellers: [null, "Mr. Farrant"], sources: [[], []], aligned: true, marked: "" }, [text, "Mr. Hurd left by the side door at nine, I saw him."]);
      expect(Object.values(twice).filter((f) => f.chapter === 2).map((f) => f.text)).toEqual(["The porter saw Mr. Hurd go."]);
      expect(twice.f1.says).toBe("Dr. Watson");
    });

    it("never retires an open claim: a response that retires it and disputes it records the dispute and keeps the claim, and an established fact is still retired", async () => {
      const denied = "Mr. Hurd did not leave by the side door at nine; he was at his desk till ten.";
      const id = await story(1, { 1: [`Dr. Watson said: ${said}`, "Ned Kettle kept the shop's keys in a tin."], 2: [denied, "Ned Kettle gave the keys to Mr. Hurd."] });
      await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: [fact("f1", { says: "Dr. Watson", text: said, quote: `Dr. Watson said: ${said}` }), fact("f2", { subject: "Ned Kettle", text: "Ned kept the shop's keys in a tin.", quote: "Ned Kettle kept the shop's keys in a tin." })] }], "test");
      model.verdicts = [{ reasoning: "ok", claimId: "f1", verdict: "contradicts", evidenceQuote: "Mr. Hurd did not leave by the side door at nine" }];
      model.retire = [
        { id: "f1", quote: "Mr. Hurd did not leave by the side door at nine", reason: "the chapter says otherwise" },
        { id: "f2", quote: "Ned Kettle gave the keys to Mr. Hurd", reason: "he no longer has them" },
      ];
      try {
        await remember(db, id, 2, [denied, "Ned Kettle gave the keys to Mr. Hurd."].join("\n\n"), { checked: [], told: null });
      } finally {
        model.retire = [];
      }
      const facts = (await loadStory(db, id)).facts;
      expect(facts.f1.retiredIn).toBeNull();
      expect(facts.f1.says).toBe("Dr. Watson");
      expect(facts.f1.disputed).toEqual([{ chapter: 2, by: null, evidence: denied }]);
      expect(facts.f2.retiredIn).toBe(2);
    });

    it("refuses a verdict whose words are not the chapter's, are the claimant's own, are told by the claimant, span two sections or name another", async () => {
      // Not verbatim: a paraphrase of the chapter's words, or words the chapter lacks.
      expect((await judged(["Mr. Hurd left by the side door at nine, and the porter saw him go."], "Hurd went out the side door at nine")).says).toBe("Dr. Watson");
      // The claimant's own section says it again; a teller who had it from the claimant says it; and a quote that runs over two sections.
      const own = ["The sky was low.", `${said} I saw it.`];
      expect((await judged(own, "left by the side door at nine", sections([null, "Dr. Watson"]))).says).toBe("Dr. Watson");
      const heard = ["The sky was low.", `${said} so he tells me.`];
      expect((await judged(heard, "left by the side door at nine", sections([null, "Mr. Farrant"], [null, "Dr. Watson"]))).says).toBe("Dr. Watson");
      const across = ["The sky was low, and Mr. Hurd", "left by the side door at nine, I saw it."];
      expect((await judged(across, "Mr. Hurd\n\nleft by the side door", sections([null, "Mr. Farrant"]))).says).toBe("Dr. Watson");
      const twice = [`${said} The cook said so.`, `${said} I saw it.`];
      expect((await judged(twice, "left by the side door at nine", sections(["Mr. Farrant", "Dr. Watson"]))).says).toBe("Dr. Watson");
      // Words about another person, though the recorder says they confirm it: the cheap check rules it out.
      expect((await judged(["Mr. Lisle left by the side door at nine."], "Mr. Lisle left by the side door at nine")).says).toBe("Dr. Watson");
    });

    it("confirms it by an independent second teller, and by one who is not the claimant's, with a verdict from the recorder", async () => {
      const second = ["The sky was low.", `${said} I saw it too.`];
      expect((await judged(second, "left by the side door at nine", sections([null, "Mr. Farrant"]))).confirmed?.by).toBe("Mr. Farrant");
    });
  });
});

const grounding = JSON.parse(readFileSync("tests/fixtures/ar-grounding-cases.json", "utf8")) as {
  book: { chapters: { paragraphs: { text: string }[] }[] };
  quotations: { id: string; quote: string }[];
};

describe("labeled grounding cases: a claim, a partial quotation and a correction", () => {
  it("refuses a partial quotation as a confirmation, and records a later correction as a dispute", () => {
    const quote = (id: string) => grounding.quotations.find((q) => q.id === id)!.quote;
    const chapter = (n: number) => grounding.book.chapters[n - 1].paragraphs.map((p) => p.text).join("\n\n");
    const ledger = { f1: { text: "Agnes Pell owned the ledger outright.", subject: "Agnes Pell", holder: null, says: "Tom Corbin", retiredIn: null } };
    const people = ["Agnes Pell", "Tom Corbin", "Ben Hale"];
    const verdict = (kind: "confirms" | "contradicts", evidenceQuote: string, number: number) =>
      claimOutcomes({ verdicts: [{ reasoning: "labeled case", claimId: "f1", verdict: kind, evidenceQuote }], ledger, shown: new Set(["f1"]), chapter: chapter(number), told: null, people, number });
    expect(verdict("confirms", quote("Q2"), 2)).toEqual({
      confirms: [],
      disputes: [],
      refused: [{ claimId: "f1", verdict: "confirms", why: "the words name Ben Hale, not Agnes Pell" }],
    });
    expect(verdict("contradicts", quote("Q3"), 3)).toEqual({ confirms: [], disputes: [{ kind: "fact.dispute", chapter: 3, id: "f1", by: null, evidence: `${quote("Q3")}.` }], refused: [] });
  });
});
