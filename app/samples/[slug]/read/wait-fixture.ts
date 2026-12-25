// A synthetic wait journey for the samples and the author's preview: the sample edition The Lamplighter's Ledger, read along one
// fixed route, as the states a reader meets while a wait runs on a fake clock. Each step is the view a page is given at that
// moment (lib/story.ts), built by compile() from the sample's own chapters, so a chapter the reader has not reached is never in
// it. Pure data: no clock, no randomness, no database, no network, no server action. Sample-only: the reader itself never imports it.

import { compile, typeParagraphs, type ChapterView, type SampleStory, type StoryView } from "@/lib/story";
import { getStory } from "@/lib/reading";

/** What a page is given: a story view (lib/story.ts), with the flags the live reader adds to it (src/story/view.ts). */
export type WaitInput = StoryView & { failed: boolean; closed: boolean; blocked?: string };

/** The state of the journey from `atMs` on the fake clock, in milliseconds from the start of the journey. */
export type WaitStep = { atMs: number; waitSinceMs: number | null; name: string; input: WaitInput };

const SAMPLE = "lamplighters-ledger";
// The route the journey takes: the sample's bittersweet path (SAMPLE_PATHS in lib/reading.ts), the first choice, then the office after dark.
export const WAIT_ROUTE = ["follow", "office"];
// Part-break art: a picture that exists in public/, then none, then an address that does not exist.
const AVAILABLE_ART = "/covers/ifstori-share.png";
const BROKEN_ART = "/covers/missing-interlude.webp";
const SINCE = "2026-12-25T09:00:00.000Z";

// Exclusion controls: text the journey must never show. The name is only in the unchosen "sevens" branch, not even in the
// chosen route's ending; the paragraph only in "trap", which the route never reaches.
export const WAIT_EXCLUSIONS = {
  siblingName: "Watson",
  futureParagraph: "turned the Mount Street lamps back on at ten",
};

// A longer book: the part break falls after Hanway Street.
function sampleStory(): SampleStory {
  const base = getStory(SAMPLE);
  if (!base) throw new Error(`The sample ${SAMPLE} is missing`);
  return { ...base, parts: [{ title: "Brook Street", from: 1, to: 2 }, { title: "Horseferry Road", from: 3, to: 3 }] };
}

// A letter from the sample's cast, typed as a letter: its date, salutation and signature are marks (src/story/telling/typeset.ts).
const LETTER = [
  "@date Horseferry Road, Saturday",
  "@salutation Dear {first},",
  "The rounds book came back from Hanway Street this morning with a page cut out of it, close to the binding. I signed it out, and I will say so to anyone who asks.",
  "Come to the office after dark, if you can. Bring the ledger, and do not show it to the Inspector until you have seen the page.",
  "@signature Yours, in haste, Abel Pryor",
];

/** The journey from the start: the reader on the first passage, a choice pressed one second later, and each wait timed from there. */
export function waitJourney(): WaitStep[] {
  const story = sampleStory();
  const route = (made: string[]) => compile(story, made);
  const [first] = route([]).chapters;
  const [kept, hanway] = route(["follow"]).chapters;
  const walked = route(WAIT_ROUTE).chapters;
  const typed = typeParagraphs(
    LETTER.map((text, i) => ({ id: `pryor.${i + 1}`, text })),
    ["letter"],
  );
  const letter: ChapterView = {
    number: 1,
    title: "A Letter from Horseferry Road",
    last: false,
    paragraphs: typed.paragraphs,
    sections: typed.sections,
    complete: true,
    choices: [],
    chosen: null,
  };

  // What a page knows of the people met comes from the route the step is on, as far as the reader has chosen. Only people the
  // shown prose names in full are listed, so one not yet met never appears.
  const view = (made: string[], chapters: ChapterView[], over: Partial<WaitInput> = {}): WaitInput => {
    const walk = route(made);
    const prose = chapters.flatMap((c) => c.paragraphs.map((p) => p.text)).join("\n");
    return {
      target: walk.target,
      people: Object.fromEntries(Object.entries(walk.people).filter(([name]) => prose.includes(name))),
      peopleKnown: walk.peopleKnown,
      peopleKnownIn: walk.peopleKnownIn,
      chapters,
      ending: null,
      failed: false,
      closed: false,
      ...over,
    };
  };
  const unwritten = (c: ChapterView): ChapterView => ({ ...c, paragraphs: [], complete: false, choices: [], chosen: null });
  const partial = (c: ChapterView, n: number): ChapterView => ({ ...c, paragraphs: c.paragraphs.slice(0, n), complete: false, choices: [], chosen: null });
  const unoffered = (c: ChapterView): ChapterView => ({ ...c, choices: [] });
  const broke = { stage: "writing" as const, since: SINCE };
  const step = (atMs: number, name: string, input: WaitInput, waitSinceMs: number | null = null): WaitStep => ({
    atMs,
    waitSinceMs,
    name,
    input,
  });

  return [
    step(0, "fast-ready", view([], [first])),
    step(1_000, "pending-choice", view(["follow"], [kept]), 1_000),
    step(31_000, "partial-chapter", view(["follow"], [kept, partial(hanway, 1)]), 1_000),
    step(76_000, "partial-still-unreadable", view(["follow"], [kept, partial(hanway, 1)]), 1_000),
    step(91_000, "delayed-offer", view(["follow"], [kept, unoffered(hanway)]), 1_000),
    step(121_000, "completed-chapter", view(["follow"], [kept, hanway])),
    step(151_000, "part-break", view(WAIT_ROUTE, walked.slice(0, 2), { actBreak: broke, interludeArt: AVAILABLE_ART }), 151_000),
    step(152_000, "part-break-no-art", view(WAIT_ROUTE, walked.slice(0, 2), { actBreak: broke, interludeArt: null }), 151_000),
    step(153_000, "part-break-broken-art", view(WAIT_ROUTE, walked.slice(0, 2), { actBreak: broke, interludeArt: BROKEN_ART }), 151_000),
    step(201_000, "chapter-failed", view(["follow"], [kept, unwritten(hanway)], { failed: true })),
    step(221_000, "chapter-blocked", view(["follow"], [kept, unwritten(hanway)], { blocked: "budget" })),
    step(241_000, "closed", view(["follow"], [kept, unoffered(hanway)], { closed: true })),
    step(261_000, "empty-opening", view([], [unwritten(first)]), 261_000),
    step(281_000, "letter-read", view([], [letter], { closed: true })),
  ];
}

/** The step the fake clock stands on at `atMs`: the last one that has begun by then, or none before the first. */
export function stepAt(steps: WaitStep[], atMs: number): WaitStep | undefined {
  return steps.filter((s) => s.atMs <= atMs).at(-1);
}

/** Reads a sample URL's finite millisecond offset, keeping the selected step's original wait start. */
export function stepAtQuery(steps: WaitStep[], value: string | null): WaitStep {
  const requested = value === null ? 1_000 : Number(value);
  const atMs = Number.isSafeInteger(requested) && requested >= 0 ? requested : 1_000;
  const step = stepAt(steps, atMs) ?? steps[0];
  if (!step) throw new Error("The wait journey has no opening step");
  return { ...step, atMs };
}
