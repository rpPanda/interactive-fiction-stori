// The prose bench's scenarios for the telling profile (plan/book-engine/c-author-and-narrator.md, C3, C7 and "Done when"):
// a chapter told in three sections by different tellers and forms, one chapter in each author pack, and the narration
// combinations a reader may ask for. SPECS ONLY: nothing here calls a model. The phase-end bench runs them the way it
// runs SCENES (run.ts), on the same writers, and reads the checks below beside the blind judge.
//
// What each run is measured on (the bench's "Done when"):
// - stock-phrase and length checks per section, not per chapter (a section is at least its `minWords`);
// - sectionProblems (src/story/telling/accounts.ts): the sections, headings and form marks the brief asked for are there;
// - the blind judge rates no combination worse than the baseline scene written with the version 11 prompt, and finds no
//   voice bleed between sections (a teller's vocabulary, knowledge or person leaking into the next);
// - head-hopping: a section boundary is a legitimate switch and nothing else is (the grader's sections prompt);
// - a section never reports what its teller could not know (the brief's `knower`, `howTheyKnow`);
// - second person and present tense are offered to readers only if their stock-phrase rate is no worse than third and past.
import type { Brief } from "@/src/story/brief";
import { tellingVoiceOf } from "@/src/story/telling/context";
import type { ChapterContext } from "@/src/story/telling/prompt";
import { DEFAULT_NARRATION, profileOf, type BriefSection, type NarrationSettings, type TellingProfile } from "@/src/story/plan";
import type { Narration } from "@/src/story/brief";
import { SCENES, type SceneId } from "./fixtures";

export interface TellingScenario {
  id: string;
  title: string;
  /** What this scenario tests, shown on the bench page. */
  tests: string;
  /** The bench scene whose brief, characters, places and passages it is written from. */
  scene: SceneId;
  /** The reader's narration settings (C9). */
  narration: NarrationSettings;
  person: "second" | "third";
  /** The sections of the chapter, when it has them; each lands must items of the scene's brief, by place in `must`. */
  sections?: BriefSection[];
  /** What the run is read for, besides the checks every scenario has. */
  measures: string[];
}

const HESTER = "Hester Dunn";
const WORLD_VOICE = { pack: { id: "world-voice", version: 1 }, voice: null } as const;
const told = (over: Partial<TellingProfile["narrator"]>, form: TellingProfile["form"] = "prose", author: TellingProfile["author"] = WORLD_VOICE): TellingProfile => ({
  author,
  form,
  narrator: { teller: { kind: "protagonist", name: null, howTheyKnow: "witnessed", source: null }, person: 3, tense: "past", distance: "close", vantage: "immediate", reliability: "reliable", ...over },
});
const section = (telling: TellingProfile, covers: number[], mark: BriefSection["mark"], extra: Partial<BriefSection> = {}): BriefSection => ({
  telling,
  covers,
  knower: telling.narrator.teller.kind === "protagonist" ? HESTER : telling.narrator.teller.name,
  howTheyKnow: telling.narrator.teller.howTheyKnow,
  mark,
  minWords: 300,
  foreshadow: [],
  may: [],
  ...extra,
});

const author = (id: string): NarrationSettings => ({ ...DEFAULT_NARRATION, author: { id, version: 1 } });

export const TELLING_SCENARIOS: TellingScenario[] = [
  {
    id: "three-sections",
    title: "A client on the stair, in three voices",
    tests: "A chapter that changes teller and form twice: Hester's diary, Dr. Watson's statement taken down, and the editor who sets the papers in order",
    scene: "client",
    narration: DEFAULT_NARRATION,
    person: "third",
    sections: [
      section(told({ person: 1 }, "diary", { pack: { id: "hardboiled", version: 1 }, voice: "plain and hurried, in pencil" }), [0, 1], { kind: "form", text: null }),
      section(told({ teller: { kind: "third-party", name: "Dr. Watson", howTheyKnow: "witnessed", source: null }, person: 1, reliability: "partial" }, "testimony"), [2, 3], { kind: "heading", text: "Dr. Watson" }),
      section(
        told({ teller: { kind: "frame", name: null, howTheyKnow: "omniscient", source: null }, person: 1, distance: "far", vantage: "retrospective" }, "document"),
        [4],
        { kind: "break", text: null },
        { foreshadow: ["Nothing in the papers yet told what Saturday would bring."] },
      ),
    ],
    measures: ["voice bleed between the three sections", "the diary stays unguarded and private", "Watson's section reports nothing he could not have seen from the room", "the frame's foreshadowing line is the only one"],
  },
  {
    id: "two-witnesses",
    title: "Two witnesses, one event",
    tests: "The Rashomon pattern: two tellers land the same must item and tell it differently; one of them misreads",
    scene: "client",
    narration: DEFAULT_NARRATION,
    person: "third",
    sections: [
      section(told({ teller: { kind: "third-party", name: "Dr. Watson", howTheyKnow: "witnessed", source: null }, person: 1, reliability: "partial" }, "testimony"), [0, 1, 2], { kind: "heading", text: "Dr. Watson" }),
      section(
        told({ teller: { kind: "cast", name: "Sherlock Holmes", howTheyKnow: "witnessed", source: null }, person: 1, reliability: "partial" }, "case-notes"),
        [1, 2, 3, 4],
        { kind: "heading", text: "From Mr. Holmes's notes" },
        { may: ["Mr. Holmes records the deductions as he made them, and nothing of what Dr. Watson thought of them."] },
      ),
    ],
    measures: ["the two accounts differ where their tellers would", "no section knows the other's thoughts", "both stay inside the brief's must-nots"],
  },
  ...(["gothic", "hardboiled", "comic", "chronicler"] as const).map(
    (id): TellingScenario => ({
      id: `author-${id}`,
      title: `The same chapter in the ${id} author's voice`,
      tests: `Whether the ${id} author pack gives the chapter its own voice without breaking the brief, the stock-phrase bands or the house rules`,
      scene: id === "comic" ? "walk" : "client",
      narration: author(id),
      person: "third",
      measures: ["the blind judge can tell the author from the world's own voice", "the pack's banned phrases are absent", "sentence and dialogue shares sit in the pack's bands", "no living author is imitated"],
    }),
  ),
  {
    id: "chronicler-watson",
    title: "Watson writes it up",
    tests: "A chronicler chosen by the reader: Dr. Watson, first person, told by Hester afterwards, looking back",
    scene: "client",
    narration: { ...DEFAULT_NARRATION, teller: { kind: "chronicler", name: "Dr. Watson" }, author: { id: "chronicler", version: 1 } },
    person: "third",
    measures: ["Watson says how he knows where it matters", "he claims no scene he was not in", "no hindsight beyond the brief"],
  },
  {
    id: "second-present",
    title: "Second person, present tense",
    tests: "The reader's person and tense: whether second person and present tense raise the stock-phrase rate (the plan's risk), before the edition page offers them",
    scene: "roylott",
    narration: { ...DEFAULT_NARRATION, tense: "present" },
    person: "second",
    measures: ["stock-phrase rate against third person and past tense on the same scene", "the tense holds for the whole chapter"],
  },
];

/** The brief of a scenario: its scene's brief, with the scenario's sections. */
export function briefOf(s: TellingScenario): Brief {
  const scene = SCENES.find((x) => x.id === s.scene);
  if (!scene) throw new Error(`no bench scene "${s.scene}"`);
  return { ...scene.brief, ...(s.sections ? { sections: s.sections } : {}) };
}

/**
 * The context a scenario is written from: the bench's own (run.ts builds it from the scene) with the telling profile laid
 * over it, so the writer's prompt is version 12 and each section has its voice sheet. The bench keeps no story record, so
 * a section's teller draws on nothing but the brief.
 */
export function withTelling(context: ChapterContext, s: TellingScenario): ChapterContext {
  const brief = briefOf(s);
  const scene = SCENES.find((x) => x.id === s.scene)!;
  const base = profileOf({ mode: "close", viewpoints: [{ name: HESTER, about: "the protagonist" }], person: s.person }, HESTER, brief.chapter.number, s.person, s.narration);
  const narration: Narration = { ...context.voice.narration, person: s.person, tense: s.narration.tense };
  return { ...context, brief, voice: { ...context.voice, narration, telling: tellingVoiceOf(brief, scene.narration.focus, HESTER, base, () => []) } };
}
