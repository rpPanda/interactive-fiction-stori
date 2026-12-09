// The journal's who's who: what the reader's protagonist knows of each person met. A leak test over every story the
// tests can build (the settlement plan, the medium and the novel synthetic plans) and every sample title: nothing the
// protagonist does not know, no secret, clue meaning or cost, no person the prose has not named, nothing from the
// chapter still being read.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { syntheticPlan } from "@/fixtures/stories/long";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { allTitles } from "@/lib/catalogue";
import { getStory } from "@/lib/reading";
import { namedIn } from "@/lib/reading-text";
import { compile, type SampleStory } from "@/lib/story";
import type { Db } from "@/src/db";
import { hiddenTexts, lastChoice, type StoryPlan } from "@/src/story/plan";
import type { Fact } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick } from "@/src/story/telling/choices";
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
   * A story read through `choices` choices, each chapter on the route taken written (and complete) naming only the first
   * two of the cast, as `prose` has it. `other` is the choice not taken after each chapter.
   */
  async function begin(plan: StoryPlan, choices: number, prose = (n: number) => [`${plan.cast[0].name} met ${plan.cast[1].name} in the hall.`, `Nothing else was said, chapter ${n}.`]) {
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
    return { id, one: plan.cast[0], two: plan.cast[1], other, write, met: prose(1)[0] };
  }

  for (const [label, plan] of PLANS) {
    for (const where of ["partway", "at the last chapter"] as const) {
      it(`${label}, ${where}: shows only what the protagonist knows of the people met, from chapters already finished`, async () => {
        const choices = where === "partway" ? 1 : lastChoice(plan);
        const current = choices + 1;
        const { id, one, two, met } = await begin(plan, choices);
        const unmet = plan.cast.slice(2).map((c) => c.name);
        const cost = plan.actions.find((a) => a.effects.cost)!.effects.cost!;
        // As a fact records them (at most 300 characters), and again each chapter in a new sentence, so the latest lines are theirs if they get through.
        const outcomes = plan.threads.flatMap((t) => t.outcomes.map((o) => o.line));
        const hidden = [...hiddenTexts(plan), ...outcomes, cost].filter(Boolean).map((t) => t.slice(0, 250));
        expect(outcomes.some(Boolean)).toBe(true);

        // A ledger full of what must and must not reach the reader, for every chapter up to the one being read. Each is backed by the chapter's own words unless it says otherwise.
        const rings: string[] = [];
        const sticks: string[] = [];
        let next = 1;
        for (let n = 1; n <= current; n++) {
          const first = `f${next++}`;
          const ring = `${surname(one.name)} wears a ring on a chain, chapter ${n}.`;
          const stick = `${surname(two.name)} walks with a stick, chapter ${n}.`;
          const facts: Fact[] = [
            fact(first, one.name, ring, { quote: met }),
            fact(`f${next++}`, surname(two.name), stick, { quote: met }),
            fact(`f${next++}`, one.name, `${surname(one.name)} is out of favour, chapter ${n}.`, { quote: met }),
            fact(`f${next++}`, one.name, `${surname(one.name)} is not what the protagonist thinks, chapter ${n}.`, { quote: met, knownToProtagonist: false }),
            fact(`f${next++}`, unmet[0], `${unmet[0]} keeps a second set of books, chapter ${n}.`, { quote: met }),
            fact(`f${next++}`, one.name, `${surname(one.name)} is sure of the culprit, chapter ${n}.`, { quote: met, kind: "belief", holder: one.name, cites: [first] }),
            // Another person, unmet, named inside a fact about someone met: by full name, and by surname alone.
            fact(`f${next++}`, one.name, `${surname(one.name)} was seen with ${unmet[0]}, chapter ${n}.`, { quote: met }),
            fact(`f${next++}`, two.name, `${surname(two.name)} answers to ${surname(unmet[1])}, chapter ${n}.`, { quote: met }),
            // What the plan hides, copied, with the chapter's words behind it.
            ...hidden.map((text) => fact(`f${next++}`, one.name, `${text} (chapter ${n})`, { quote: met })),
            fact(`f${next++}`, one.name, `${plan.threads[0].answer.text.slice(0, 250)} Or so it seemed.`, { quote: met }),
            // A paraphrase of what the plan hides, which no copy check catches: nothing in a chapter backs it, or only words that are not there.
            fact(`f${next++}`, one.name, `Someone close to the money turned the paper into cash, chapter ${n}.`),
            fact(`f${next++}`, one.name, `Everyone is wrong about who it was, chapter ${n}.`, { quote: `He did it for the money, and said so at the end of chapter ${n}.` }),
          ];
          // The third is true no longer by the end of its own chapter.
          await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: n, facts }, { kind: "fact.retire", chapter: n, id: facts[2].id, by: null }], "test");
          if (n < current) {
            rings.push(ring);
            sticks.push(stick);
          }
        }

        const view = (await storyView(db, id))!;
        // Exactly the known, settled, plain, backed lines of finished chapters, in story order, for the two people met.
        expect(view.peopleKnown).toEqual({ [one.name]: rings.slice(-WHO_LINES), [two.name]: sticks.slice(-WHO_LINES) });

        // Nothing the plan hides, nothing unknown, no belief, nothing from the chapter being read, no one unmet.
        const out = JSON.stringify({ known: view.peopleKnown, people: view.people });
        for (const text of hidden) expect(out).not.toContain(text);
        expect(out).not.toMatch(/Or so it seemed|not what the protagonist thinks|is sure of the culprit|out of favour|second set of books|was seen with|answers to|turned the paper|Everyone is wrong/);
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

  it("withholds a fact whose words are only in a chapter of a route the reader did not take", async () => {
    const { id, one, other, write } = await begin(PLAN, 2);
    // The other way after chapter 1 had a chapter 2 of its own, which this reader never read.
    const unread = `${one.name} wore a green coat on the other road.`;
    await write(2, other[0], [unread]);
    const read = `${one.name} met ${PLAN.cast[1].name} in the hall.`;
    const facts = [
      fact("f1", one.name, `${surname(one.name)} wears a green coat.`, { quote: unread }),
      fact("f2", one.name, `${surname(one.name)} wears a plain grey coat.`, { quote: read }),
    ];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: [] }, { kind: "fact.record", chapter: 2, facts }], "test");
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: [facts[1].text] });
  });

  it("withholds a fact that has no words of its own chapter behind it, or only those of another", async () => {
    const { id, one, met } = await begin(PLAN, 2);
    const second = "Nothing else was said, chapter 2.";
    const first = [fact("f1", one.name, `${surname(one.name)} keeps a ring.`, { quote: met }), fact("f2", one.name, `${surname(one.name)} keeps a watch.`), fact("f3", one.name, `${surname(one.name)} keeps a key.`, { quote: second })];
    const later = [fact("f4", one.name, `${surname(one.name)} keeps a knife.`, { quote: second })];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: first }, { kind: "fact.record", chapter: 2, facts: later }], "test");
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: [first[0].text, later[0].text] });
  });

  it("withholds a fact that repeats the line of one of a thread's outcomes", async () => {
    const line = "The ferryman's widow confessed to the whole affair before the Lord Mayor.";
    const plan: StoryPlan = { ...PLAN, threads: PLAN.threads.map((t) => ({ ...t, outcomes: t.outcomes.map((o, i) => (i === 0 ? { ...o, line } : o)) })) };
    const { id, one, met } = await begin(plan, 1);
    const facts = [fact("f1", one.name, `${surname(one.name)} keeps a ring.`, { quote: met }), fact("f2", one.name, `${line} It was heard.`, { quote: met })];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts }], "test");
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: [facts[0].text] });
  });

  it("names no one when two of the cast share a name, and keeps the one named in full", async () => {
    const twins: StoryPlan = { ...PLAN, cast: PLAN.cast.map((c, i) => (i === 0 ? { ...c, name: "Mr. Ambrose Tench" } : i === 1 ? { ...c, name: "Mrs. Edith Tench" } : c)) };
    const [mr, mrs] = [twins.cast[0].name, twins.cast[1].name];
    // Chapter one names Mr. Tench in full, and Mrs. Tench not at all; the surname alone is no one in particular.
    const { id } = await begin(twins, 1, () => [`${mr} came in. Later Tench left. Nothing else was said.`]);
    const facts = [
      fact("f1", mr, "Mr. Ambrose Tench wears a ring on a chain.", { quote: "Mr. Ambrose Tench came in." }),
      fact("f2", "Tench", "Walks with a stick.", { quote: "Later Tench left." }),
      fact("f3", mrs, "Mrs. Edith Tench keeps a second set of books.", { quote: "Later Tench left." }),
      fact("f4", mr, "Tench is a man of habit.", { quote: "Mr. Ambrose Tench came in." }),
    ];
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts }], "test");
    const view = (await storyView(db, id))!;
    expect(Object.keys(view.people)).toEqual([mr]);
    expect(view.peopleKnown).toEqual({ [mr]: [facts[0].text] });
  });

  it("keeps the latest few lines of a person who has many", async () => {
    const { id, one, met } = await begin(PLAN, 1);
    const habits = Array.from({ length: WHO_LINES + 2 }, (_, i) => fact(`f${i + 1}`, one.name, `${surname(one.name)} has habit number ${i + 1}.`, { quote: met }));
    await appendStoryOperations(db, id, [{ kind: "fact.record", chapter: 1, facts: habits }], "test");
    expect((await storyView(db, id))!.peopleKnown).toEqual({ [one.name]: habits.slice(-WHO_LINES).map((f) => f.text) });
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
