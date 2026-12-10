// The sample the kit editor's preview reads: one short chapter that holds what a kit styles beyond plain prose, in the
// paragraph kinds the telling engine stores (src/story/telling/typeset.ts: a scene break, a heading naming the teller of
// a section, and a letter's date, salutation and signature), then three choices and two endings. Sample data only: the
// names are invented and belong to no book, so it can dress any world's kit. The reading page sets each mark as the kit
// asks; until it does, the marks read as the lines they are. Pure, so a test can hold it to the engine's own parser.
import type { ReadTitle } from "@/lib/read-title";
import type { SamplePaths } from "@/lib/reading";
import type { SampleStory } from "@/lib/story";
import { markedParagraph } from "@/src/story/telling/typeset";

export const SAMPLE_SLUG = "kit-sample";

/** The title the preview's page wears: no catalogue title, so no world's cover or cast stands behind the kit. */
export const SAMPLE_TITLE: ReadTitle = {
  slug: SAMPLE_SLUG,
  title: "The Quay Ledger",
  genre: "mystery",
  world: null,
  cast: [],
  chapterOne: "A Letter on the Counter",
  sampleOpening: null,
  defaultName: "Marian Quill",
  defaultTone: "wry",
  retired: false,
  live: false,
  viewpoint: null,
};

const mark = markedParagraph;

export const SAMPLE_STORY: SampleStory = {
  slug: SAMPLE_SLUG,
  target: 2,
  start: "counter",
  people: { "Mrs. Vane": "keeper of the house on the quay", "Mr. Pell": "clerk at the counting-house" },
  chapters: {
    counter: {
      title: "A Letter on the Counter",
      paragraphs: [
        {
          id: "k1",
          text: "The tide had turned an hour before, and the quay smelled of wet rope and lamp oil. {first} came up the counting-house steps with the day’s ledger under one arm and found the door unlocked, which it never was, and a letter laid square in the middle of the counter, as if someone had measured it.",
        },
        {
          id: "k2",
          text: "Mr. Pell’s stool was empty. His pen lay across the blotter with the nib still wet, and the clock over the stair, which he wound every morning of his life, had stopped at ten past four.",
          meets: ["Mr. Pell"],
        },
        { id: "k3", text: mark("break") },
        { id: "k4", text: mark("heading", "Mrs. Vane") },
        {
          id: "k5",
          text: "I have kept the house on the quay for twenty-two years, and I know the sound of every step on those stairs. At a quarter to four it was a step I did not know: light, and in no hurry, and it went up and did not come down.",
          meets: ["Mrs. Vane"],
        },
        {
          id: "k6",
          text: "I said nothing of it to Mr. Pell. He is not a man who likes to be told what a house sounds like. But I put the letter where he would see it, and I have been sorry for it since.",
        },
        { id: "k7", text: mark("break") },
        { id: "k8", text: mark("date", "11 November") },
        { id: "k9", text: mark("salutation", "Dear Ottoline,") },
        {
          id: "k10",
          text: "You will have had my last by now, and you will think me foolish for writing again so soon. The books do not agree with one another. I have checked the columns twice, in two hands, and they differ by exactly what the Marguerite carried out in March.",
        },
        {
          id: "k11",
          text: "If anything should happen to me before Thursday, the key to the lower drawer is behind the clock. Do not send it to the office.",
        },
        { id: "k12", text: "Yours in great haste," },
        { id: "k13", text: mark("signature", "Ada Vane") },
        {
          id: "k14",
          text: "{first} read it twice, standing. The lower drawer was behind the counter, and the clock, as it happened, was the one that had stopped. Somewhere above, on the stair, a board gave under a light step.",
        },
      ],
      choices: [
        {
          id: "ask",
          label: "Go up the stair, and ask whoever is there what they want.",
          told: "{first} went up the stair and asked, plainly, what they wanted.",
          next: "landing",
        },
        {
          id: "wait",
          label: "Take the key from behind the clock, and wait below with the door open.",
          told: "{first} took the key from behind the clock and waited below, with the door open.",
          next: "quay",
        },
      ],
    },
    landing: {
      title: "The Landing",
      paragraphs: [
        {
          id: "k20",
          text: "It was Ottoline herself, in a wet coat, sitting on the top step with her boots in her hands. She had come on the night boat to be sure the letter was not a mistake, she said, and had not liked to knock.",
        },
      ],
      ending: "hopeful",
    },
    quay: {
      title: "The Quay",
      paragraphs: [
        {
          id: "k30",
          text: "Nobody came down. By the time the clock in the church struck five, {first} had gone up, and the room above was empty, and the window was open to the water.",
        },
      ],
      ending: "bittersweet",
    },
  },
  endings: {
    hopeful: {
      tone: "hopeful",
      line: "Ottoline stayed, and the books came right by Thursday.",
      epilogue: [
        {
          id: "ke1",
          text: "Ottoline stayed the week. By Thursday the two hands agreed with one another, and Mr. Pell, who had been in the cellar looking for the stopped clock’s weight, came up covered in dust and said he had never been so glad to be wrong.",
        },
      ],
    },
    bittersweet: {
      tone: "bittersweet",
      line: "The key opened a drawer that held only the other half of the letter.",
      epilogue: [
        {
          id: "ke2",
          text: "The key opened the lower drawer, and the drawer held a second page in the same hand, which said that the books had been right all along, and that she had wanted somebody to look.",
        },
      ],
    },
  },
};

/** The choices behind each state the preview can open, for the title's slug. */
export const SAMPLE_PATHS: SamplePaths = {
  [SAMPLE_SLUG]: { turn: ["ask"], hopeful: ["ask"], bittersweet: ["wait"] },
};
