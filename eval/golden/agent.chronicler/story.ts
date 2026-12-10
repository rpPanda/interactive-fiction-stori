// The story the agent.chronicler set plays into a reader's world: the settlement plan with its first two people the Lantern
// Keepers world's Captain Harrow and Agnes Pell and the rest invented, played to its end on the first legal action at each
// offer, with chapters and the memory step's facts as a case gives them. Shared with the tests of the chronicler.
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { acceptedOffer, type Fact, type Settings } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";

export const plan = { ...PLAN, cast: PLAN.cast.map((c, i) => ({ ...c, name: i === 0 ? "Captain Harrow" : i === 1 ? "Agnes Pell" : c.name, worldName: i === 0 ? "Captain Harrow" : i === 1 ? "Agnes Pell" : null })) };
/** The people of the plan: the first two are in the world, the third is invented for the story. */
export const [A, B, C] = plan.cast;
export const HERO = SETTINGS.protagonist.name;

export const fact = (id: string, over: Partial<Fact>): Fact => ({ id, subject: A.name, text: "Something.", kind: "detail", holder: null, cites: [], knownToProtagonist: true, importance: 2, quote: "", ...over });

export interface Confirmation {
  id: string;
  chapter: number;
  by: string | null;
  evidence: string;
}

export interface Played {
  storyId: string;
  /** The text of each chapter the reader read, by number. */
  route: string[];
}

/**
 * A story played to its end: its chapters written (the text of each chapter on the route, and optionally one written ahead on a
 * branch the reader did not take), the facts the memory step recorded in each, and the claims it saw confirmed.
 */
export async function playStory(
  db: Db,
  worldId: string,
  own: { readerId: string; readerWorldId: string },
  chapters: string[][],
  facts: Record<number, Fact[]>,
  extra: { ahead?: { number: number; text: string }; confirms?: Confirmation[]; hero?: string } = {},
): Promise<Played> {
  const settings: Settings = extra.hero ? { ...SETTINGS, protagonist: { ...SETTINGS.protagonist, name: extra.hero } } : SETTINGS;
  const storyId = await createStory(db, worldId, { kind: "story.start", plan, settings }, "reader");
  // As a begin leaves it: the world it writes to, and the world it reads as it then stood.
  const ops = (await db.selectFrom("reader_world_operation").select((eb) => eb.fn.max("seq").as("seq")).where("reader_world_id", "=", own.readerWorldId).executeTakeFirst())?.seq;
  await db.updateTable("story").set({ reader_id: own.readerId, reader_world_id: own.readerWorldId, read_world_id: own.readerWorldId, read_world_ops: Number(ops ?? 0) }).where("id", "=", storyId).execute();
  const write = async (number: number, branch: string, paragraphs: string[]) => {
    await db.insertInto("story_chapter").values({ story_id: storyId, number, branch, brief: JSON.stringify({}), title: `Chapter ${number}`, paragraphs: JSON.stringify(paragraphs), complete: true }).execute();
  };
  await write(1, "", chapters[0]);
  await appendStoryOperations(db, storyId, [{ kind: "fact.record", chapter: 1, facts: facts[1] ?? [] }], "memory");
  let state = await loadStory(db, storyId);
  while (!state.ending) {
    const offer = acceptedOffer(state)!;
    const choices = offer.map((a) => ({ action: a.key, label: a.label.slice(0, 200), told: "He chose.", title: "Onward" }));
    await appendStoryOperations(db, storyId, [{ kind: "choice.offer", after: state.chapter, choices }], "director");
    if (extra.ahead && extra.ahead.number === state.chapter + 1 && offer.length > 1) await write(extra.ahead.number, offer[offer.length - 1].key, [extra.ahead.text]);
    await appendStoryOperations(db, storyId, [{ kind: "choice.make", after: state.chapter, action: offer[0].key }], "reader");
    state = await loadStory(db, storyId);
    await write(state.chapter, offer[0].key, chapters[state.chapter - 1]);
    await appendStoryOperations(db, storyId, [{ kind: "fact.record", chapter: state.chapter, facts: facts[state.chapter] ?? [] }], "memory");
    state = await loadStory(db, storyId);
  }
  for (const c of extra.confirms ?? []) await appendStoryOperations(db, storyId, [{ kind: "fact.confirm", chapter: c.chapter, id: c.id, by: c.by, evidence: c.evidence }], "memory");
  return { storyId, route: chapters.slice(0, state.chapter).map((c) => c.join("\n\n")) };
}
