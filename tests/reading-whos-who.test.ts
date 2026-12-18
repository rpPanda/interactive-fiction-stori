// The journal's who's who: what the reader's protagonist knows of each person met, in the story's own words. A leak test
// over every story the tests can build (the settlement plan, the medium and the novel synthetic plans) and every sample
// title: nothing the protagonist does not know, nothing a model wrote about the story, no secret, reveal meaning, outcome
// or cost, no person the prose has not named, nothing from the chapter still being read.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { syntheticPlan } from "@/fixtures/stories/long";
import { PLAN, PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import { allTitles } from "@/lib/catalogue";
import { getStory } from "@/lib/reading";
import { fill, namedIn, namedViewpoint } from "@/lib/reading-text";
import { compile, type SampleStory } from "@/lib/story";
import type { Db } from "@/src/db";
import { briefFor } from "@/src/story/director";
import { fromV2 } from "@/src/story/plan-v2";
import { hiddenTexts, lastChoice, readerHiddenTexts, type StoryPlan } from "@/src/story/plan";
import { emptyStory, replayStory, type Fact } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick } from "@/src/story/telling/choices";
import { validatePlan } from "@/src/story/headless";
import { storyView, WHO_LINES } from "@/src/story/view";
import { createTestDb } from "./test-db";

const surname = (name: string) => name.split(" ").at(-1)!;
const fact = (id: string, subject: string, text: string, over: Partial<Fact> = {}): Fact => ({
  id,
  subject,
  text,
  kind: "detail",
  holder: null,
  cites: [],
  knownToProtagonist: true,
  importance: 2,
  quote: "",
  ...over,
});

const PLANS: [string, StoryPlan][] = [
  ["the settlement plan", PLAN],
  ["a medium plan", syntheticPlan("medium")],
  ["a novel plan", syntheticPlan("novel")],
];

describe("reader name placeholders", () => {
  it.each([
    ["Dr. Watson", "Watson"],
    ["Mr. and Mrs. Hurd", "Hurd"],
    ["Lord & Lady Agnes Pell", "Agnes"],
    ["Agnes Pell", "Agnes"],
    ["$& $1", "$&"],
  ])("uses the first name after leading honorifics and joiners in %s", (name, first) => {
    expect(fill("What does {first} do?", name)).toBe(`What does ${first} do?`);
    expect(fill("{name}", name)).toBe(name);
  });
});

describe("whom a story is with", () => {
  it("is no one when a legacy plan shows its nameless protagonist as 'The protagonist', so the choice asks 'What happens next?'", () => {
    expect([namedViewpoint("The protagonist"), namedViewpoint("the protagonist"), namedViewpoint(null), namedViewpoint(undefined), namedViewpoint("")]).toEqual([null, null, null, null, null]);
    expect(namedViewpoint("Dr. Watson")).toBe("Dr. Watson");
  });
});

/** The sentences a chapter of the test stories is made of: the two met people, and a few things said of them. */
const says = (plan: StoryPlan, n: number) => {
  const [one, two] = plan.cast;
  return {
    met: `${one.name} met ${two.name} in the hall.`,
    ring: `${surname(one.name)} wore a ring on a chain, chapter ${n}.`,
    stick: `${surname(two.name)} walked with a stick, chapter ${n}.`,
    favour: `${surname(one.name)} was out of favour, chapter ${n}.`,
    unknown: `${surname(one.name)} was not what Hester thought, chapter ${n}.`,
    belief: `${surname(one.name)} seemed sure of the culprit, chapter ${n}.`,
    plain: `The clock struck the hour, chapter ${n}.`,
  };
};

describe("who's who in the journal", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Test world" }).execute();
  });
  afterAll(async () => drop());

  /**
   * A story read through `choices` choices, each chapter on the route taken written (and complete) as `prose` has it,
   * by default naming only the first two of the cast. `other` is the choice not taken after each chapter.
   */
  async function begin(plan: StoryPlan, choices: number, prose = (n: number) => Object.values(says(plan, n))) {
    const id = await createStory(db, worldId, { kind: "story.start", plan, settings: SETTINGS }, "test");
    const taken: string[] = [];
    const other: string[] = [];
    for (let after = 1; after <= choices; after++) {
      const offered = fallbackPick(await loadStory(db, id));
      const offer = { kind: "choice.offer" as const, after, choices: offered.map((a) => ({ action: a.key, label: a.label, told: a.label, title: "A title" })) };
      await appendStoryOperations(db, id, [offer, { kind: "choice.make", after, action: offered[0].key }], "test");
      taken.push(offered[0].key);
      other.push(offered[1].key);
    }
    const branches = ["", ...taken];
    const write = (number: number, branch: string, paragraphs: string[]) =>
      db
        .insertInto("story_chapter")
        .values({ story_id: id, number, branch, brief: JSON.stringify({}), title: `Chapter ${number}`, paragraphs: JSON.stringify(paragraphs), complete: true })
        .execute();
    for (let n = 1; n <= choices + 1; n++) await write(n, branches[n - 1], prose(n));
    return { id, one: plan.cast[0], two: plan.cast[1], other, write };
  }

  for (const [label, plan] of PLANS) {
    for (const where of ["partway", "at the last chapter"] as const) {
      it(`${label}, ${where}: shows only the story's own words about the people met, from chapters already finished`, async () => {
        const choices = where === "partway" ? 1 : lastChoice(plan);
        const current = choices + 1;
        const { id, one, two } = await begin(plan, choices);
        const unmet = plan.cast.slice(2).map((c) => c.name);
        // Everything the plan keeps, as a fact records it (at most 300 characters), and the whole truth.
        const hidden = readerHiddenTexts(plan).map((t) => t.slice(0, 250));
        expect(hidden.length).toBeGreaterThan(hiddenTexts(plan).length);

        // A ledger full of what must and must not reach the reader, for every chapter up to the one being read.
        const rings: string[] = [];
        const sticks: string[] = [];
        let next = 1;
        for (let n = 1; n <= current; n++) {
          const say = says(plan, n);
          const first = `f${next++}`;
          const facts: Fact[] = [
            fact(first, one.name, "He wears a ring.", { quote: say.ring }),
            fact(`f${next++}`, surname(two.name), "He walks with a stick.", { quote: say.stick }),
            fact(`f${next++}`, one.name, "He is out of favour.", { quote: say.favour }),
            fact(`f${next++}`, one.name, "He is not what she thinks.", { quote: say.unknown, knownToProtagonist: false }),
            fact(`f${next++}`, unmet[0], `${unmet[0]} keeps a second set of books.`, { quote: say.met }),
            fact(`f${next++}`, one.name, "He is sure of the culprit.", { quote: say.belief, kind: "belief", holder: one.name, cites: [first] }),
            // A summary of what the plan hides, which no copy check need catch: only the unrelated words it cites can show.
            ...hidden.map((text) => fact(`f${next++}`, one.name, `${text} (chapter ${n})`, { quote: say.plain })),
            fact(`f${next++}`, one.name, `${plan.threads[0].answer.text.slice(0, 250)} Or so it seemed.`, { quote: say.plain }),
            // And one with no words of the chapter behind it, or words that are not there.
            fact(`f${next++}`, one.name, `Someone close to the money turned the paper into cash, chapter ${n}.`),
            fact(`f${next++}`, one.name, `Everyone is wrong about who it was, chapter ${n}.`, { quote: `He did it for the money, and said so at the end of chapter ${n}.` }),
          ];
          // The third is true no longer by the end of its own chapter.
          await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: n, facts }, { kind: "fact.retire", chapter: n, id: facts[2].id, by: null }], "test");
          if (n < current) {
            rings.push(say.ring, say.plain);
            sticks.push(say.stick);
          }
        }

        const view = (await storyView(db, id))!;
        // Exactly the story's words behind known, settled facts of finished chapters, in story order, for the two people met.
        expect(view.peopleKnown).toEqual({ [one.name]: rings.slice(-WHO_LINES), [two.name]: sticks.slice(-WHO_LINES) });

        // Nothing the plan hides, no summary, nothing unknown, no belief, nothing from the chapter being read, no one unmet.
        const out = JSON.stringify({ known: view.peopleKnown, people: view.people });
        for (const text of [...hidden, plan.threads[0].answer.text]) expect(out).not.toContain(text);
        expect(out).not.toMatch(/Or so it seemed|He wears|He walks|out of favour|not what she|sure of the culprit|second set of books|turned the paper|Everyone is wrong|chapter \d+\)/);
        expect(out).not.toContain(`chapter ${current}.`);
        for (const name of unmet) {
          expect(out).not.toContain(name);
          expect(out).not.toContain(surname(name));
        }
        expect(Object.keys(view.peopleKnown!).every((n) => n in view.people)).toBe(true);
        expect(JSON.stringify(view)).not.toContain(plan.threads[0].answer.text);
      });
    }
  }

  it("shows the chapter's words behind a fact, never the summary written of them", async () => {
    const { id, one } = await begin(PLAN, 1);
    const spoiler = "Mr. Hurd sold the settlement to Dr. Roylott for twenty pounds, and Ned let him in.";
    const facts = [fact("f1", one.name, spoiler, { quote: says(PLAN, 1).plain })];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts }], "test");
    const view = (await storyView(db, id))!;
    expect(view.peopleKnown).toEqual({ [one.name]: [says(PLAN, 1).plain] });
    expect(JSON.stringify(view)).not.toMatch(/Roylott|twenty pounds/);
  });

  it("trims a long quote to whole sentences, and withholds one whose first sentence is too long to trim", async () => {
    const sentence = (word: string) => `The ${word} ${"went on and on and on ".repeat(4).trim()} until it stopped.`;
    const [a, b, c] = [sentence("first"), sentence("second"), sentence("third")];
    const tooLong = `The ${"very ".repeat(60)}long sentence ended.`;
    const { id, one } = await begin(PLAN, 1, () => [`${PLAN.cast[0].name} came in.`, `${a} ${b} ${c}`, tooLong]);
    const facts = [fact("f1", one.name, "x", { quote: `${a} ${b} ${c}` }), fact("f2", one.name, "y", { quote: tooLong })];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts }], "test");
    expect(`${a} ${b} ${c}`.length).toBeGreaterThan(240);
    expect(`${a} ${b}`.length).toBeLessThanOrEqual(240);
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: [`${a} ${b}`] });
  });

  it("withholds a fact whose words are only in a chapter of a route the reader did not take", async () => {
    const { id, one, other, write } = await begin(PLAN, 2);
    // The other way after chapter 1 had a chapter 2 of its own, which this reader never read.
    const unread = `${one.name} wore a green coat on the other road.`;
    await write(2, other[0], [unread]);
    const facts = [fact("f1", one.name, "He wears a green coat.", { quote: unread }), fact("f2", one.name, "He wears a plain grey coat.", { quote: says(PLAN, 2).ring })];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: [] }, { kind: "fact.record", chapter: 2, facts }], "test");
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: [says(PLAN, 2).ring] });
  });

  it("withholds a fact that has no words of its own chapter behind it, or only those of another", async () => {
    const { id, one } = await begin(PLAN, 2);
    const first = [
      fact("f1", one.name, "He keeps a ring.", { quote: says(PLAN, 1).ring }),
      fact("f2", one.name, "He keeps a watch."),
      fact("f3", one.name, "He keeps a key.", { quote: says(PLAN, 2).stick }),
    ];
    const later = [fact("f4", one.name, "He keeps a knife.", { quote: says(PLAN, 2).stick })];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: first }, { kind: "fact.record", chapter: 2, facts: later }], "test");
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: [says(PLAN, 1).ring, says(PLAN, 2).stick] });
  });

  it("withholds words that repeat a secret, a reveal's meaning, an outcome's line or an action's cost", async () => {
    const secret = {
      answer: "The ferryman's widow sold the deed to a stranger on the Tuesday night.",
      meaning: "The torn stub proves the widow stood on the quay before the bell.",
      outcome: "The widow confessed before the Lord Mayor and was pardoned.",
      cost: "The old clerk no longer greets her at the door.",
    };
    const plan: StoryPlan = {
      ...PLAN,
      threads: PLAN.threads.map((t) => ({
        ...t,
        answer: { ...t.answer, text: secret.answer },
        reveals: t.reveals.map((r, i) => (i === 0 ? { ...r, meaning: secret.meaning } : r)),
        outcomes: t.outcomes.map((o, i) => (i === 0 ? { ...o, line: secret.outcome } : o)),
      })),
      actions: PLAN.actions.map((a, i) => (i === 0 ? { ...a, effects: { ...a.effects, cost: secret.cost } } : a)),
    };
    const ring = says(plan, 1).ring;
    const { id, one } = await begin(plan, 1, () => [says(plan, 1).met, ring, ...Object.values(secret)]);
    const facts = [fact("f1", one.name, "He wears a ring.", { quote: ring }), ...Object.values(secret).map((q, i) => fact(`f${i + 2}`, one.name, "Something.", { quote: q }))];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts }], "test");
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: [ring] });
  });

  it("names no one when two of the cast share a name, and keeps the one named in full", async () => {
    const twins: StoryPlan = { ...PLAN, cast: PLAN.cast.map((c, i) => (i === 0 ? { ...c, name: "Mr. Ambrose Tench" } : i === 1 ? { ...c, name: "Mrs. Edith Tench" } : c)) };
    const [mr, mrs] = [twins.cast[0].name, twins.cast[1].name];
    // Chapter one names Mr. Tench in full, and Mrs. Tench not at all; the surname alone is no one in particular.
    const { id } = await begin(twins, 1, () => [`${mr} came in. Later Tench left. Nothing else was said.`]);
    const facts = [
      fact("f1", mr, "x", { quote: "Mr. Ambrose Tench came in." }),
      // Whose subject could be either, in words that name no one.
      fact("f2", "Tench", "x", { quote: "Nothing else was said." }),
      fact("f3", mrs, "x", { quote: "Nothing else was said." }),
      // A subject plain enough, in words that name a surname two people share.
      fact("f4", mr, "x", { quote: "Later Tench left." }),
    ];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts }], "test");
    const view = (await storyView(db, id))!;
    expect(Object.keys(view.people)).toEqual([mr]);
    expect(view.peopleKnown).toEqual({ [mr]: ["Mr. Ambrose Tench came in."] });
  });

  it("keeps the latest few lines of a person who has many", async () => {
    const habits = Array.from({ length: WHO_LINES + 2 }, (_, i) => `${surname(PLAN.cast[0].name)} had habit number ${i + 1}.`);
    const { id, one } = await begin(PLAN, 1, () => habits);
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: habits.map((q, i) => fact(`f${i + 1}`, one.name, "x", { quote: q })) }], "test");
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: habits.slice(-WHO_LINES) });
  });
});

describe("a story's replay does not read what the who's who hides", () => {
  it("validates a version 2 plan whose reveal repeats an opening beat, as it always did", () => {
    const beat = briefFor({ ...emptyStory(), plan: PLAN, settings: SETTINGS }).must[0];
    expect(beat.split(" ").length).toBeGreaterThan(8);
    const plan = fromV2({ ...PLAN_V2, reveal: beat });
    expect(readerHiddenTexts(plan)).toContain(beat);
    expect(hiddenTexts(plan)).not.toContain(beat);
    expect(validatePlan(plan, SETTINGS)).toEqual([]);
    expect(() => replayStory([{ id: randomUUID(), seq: 1, body: { kind: "story.start", plan, settings: SETTINGS }, actor: "test" }])).not.toThrow();
  });
});

describe("who's who in the samples", () => {
  /** Every walk of a sample's choices, as the choices made. */
  const walks = (story: SampleStory, id = story.start, made: string[] = []): string[][] => {
    const choices = story.chapters[id]?.choices ?? [];
    return choices.length ? choices.flatMap((c) => walks(story, c.next, [...made, c.id])) : [made];
  };

  it("shows only people met and lines learned in chapters before the one being read", () => {
    let shownLines = 0;
    for (const title of allTitles()) {
      const story = getStory(title.slug);
      if (!story) continue;
      const cast = new Set([...title.cast.map((c) => c.name), ...Object.keys(story.people)]);
      for (const walk of walks(story)) {
        for (let n = 0; n <= walk.length; n++) {
          const view = compile(story, walk.slice(0, n));
          const earlier = view.chapters.slice(0, -1).flatMap((c) => c.paragraphs);
          const text = earlier.map((p) => p.text).join("\n");
          const learned = new Set(earlier.flatMap((p) => (p.learns ? [p.learns] : [])));
          const known = view.peopleKnown ?? {};
          for (const [who, lines] of Object.entries(known)) {
            expect(cast.has(who), who).toBe(true);
            expect(earlier.some((p) => p.meets?.includes(who)) || namedIn(text, who), who).toBe(true);
            for (const line of lines) expect(learned.has(line), line).toBe(true);
            shownLines += lines.length;
          }
          // What only the chapter being read teaches is not there yet.
          const current = view.chapters.at(-1)!.paragraphs.flatMap((p) => (p.learns && !learned.has(p.learns) ? [p.learns] : []));
          const all = Object.values(known).flat();
          for (const line of current) expect(all).not.toContain(line);
        }
      }
    }
    expect(shownLines).toBeGreaterThan(0);
  });
});
