// A chapter in scenes (src/story/scenes.ts, telling/write.ts): the brief is divided among as many scenes as its events need,
// within the pack's pacing target, deterministically. Each scene is its own call that is given the scenes before it; a live chapter streams scene after scene,
// a held one writes them all and goes through the gate once, and a story begun without the scene form is what it always was.
// The model's stream and the checks' answers are scripted.
import { randomUUID } from "node:crypto";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SceneBreak } from "@/app/t/[slug]/read/KitParts";
import { SCENES as BENCH_SCENES } from "@/eval/prose-bench/fixtures";
import { WRITERS } from "@/eval/prose-bench/run";
import { longBrief, SCENE_BENCH_SCENES, SCENE_MARK, sceneChecks, scenesOfText } from "@/eval/prose-bench/scenes";
import { briefOf, TELLING_SCENARIOS } from "@/eval/prose-bench/telling";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import type { ModelChoice } from "@/src/llm/providers";
import { getPack } from "@/src/packs";
import { Brief } from "@/src/story/brief";
import { briefFor } from "@/src/story/director";
import { codeGrade } from "@/src/story/grade";
import { COST, RESERVE_PARTS } from "@/src/story/service";
import { chapterWords, DEFAULT_PACING, openingLines, sceneStartsOf, scenesByStarts, scenesWhole, splitScenes } from "@/src/story/scenes";
import { emptyStory, takeAction, type Settings, type StoryState } from "@/src/story/state";
import { createStory, loadStory } from "@/src/story/store";
import { chapterContext } from "@/src/story/telling/context";
import { scenePrompt, writerPrompt } from "@/src/story/telling/prompt";
import { raisedOutputCap } from "@/src/llm/raise";
import { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP, MAX_EFFORT_OUTPUT_CAP, SCENE_INPUT_CAP, SCENE_OUTPUT_CAP, writeChapter } from "@/src/story/telling/write";
import { setParagraphs } from "@/src/story/view";
import { createTestDb } from "./test-db";
import { shortBrief } from "./short-brief";

const models = vi.hoisted(() => {
  process.env.STORY_OUTPUT_CHECK_MS = "150";
  return { primary: null as unknown };
});
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => models.primary, siteFallback: () => null, siteProseFallback: () => null }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn(async () => []) }));
vi.mock("@/src/story/memory/repair", async (original) => ({
  ...(await original<typeof import("@/src/story/memory/repair")>()),
  repairsBeforeRelease: vi.fn(() => false),
  repairBeforeRelease: vi.fn(),
}));
vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));

const mystery = getPack("genre", "mystery", 1)!;
const romance = getPack("genre", "romance", 2)!;
const mysteryV3 = getPack("genre", "mystery", 3)!;
const romanceV3 = getPack("genre", "romance", 3)!;
const SCENES: Settings = { ...SETTINGS, scenes: 1 };
const at = (keys: string[] = [], settings: Settings = SCENES): StoryState => keys.reduce<StoryState>((s, k) => takeAction(s, k), { ...emptyStory(), plan: PLAN, settings });
const world = { id: "w", name: "Holmes", rating: null, profile: [{ field: "period", text: "Victorian" }], voice: [], characters: [], places: [] } as never;

describe("the pack's pacing", () => {
  it("sets both v3 genres to 1,800–2,200 words and two populated scenes at the midpoint", () => {
    const range = { min: 1800, max: 2200 };
    for (const pack of [mysteryV3, romanceV3]) {
      for (const length of ["short", "medium", "novel"] as const) {
        expect(chapterWords(pack, length)).toEqual(range);
        expect(pack.pacing[length].scenes).toEqual({ min: 2, max: 3 });
      }
      expect(pack.telling.maxSections).toBe(3);
      expect(pack.wordRanges.chapter).toEqual([1800, 2200]);
      expect(pack.wordRanges.final).toEqual([1800, 2200]);
    }

    const source = briefFor(at(["follow-ned"]));
    const brief = { ...source, targetWords: 2000, wordRange: range };
    const scenes = splitScenes(brief, mysteryV3, "short");
    expect(scenes).toHaveLength(2);
    expect(scenes.every((scene) => scene.turns?.length || scene.must.length)).toBe(true);
    expect(scenes.reduce((total, scene) => total + scene.wordRange.min, 0)).toBe(range.min);
    expect(scenes.reduce((total, scene) => total + scene.wordRange.max, 0)).toBe(range.max);
  });

  it("sets a chapter at the upper end of a novel's, and a number of scenes", () => {
    expect(chapterWords(mystery, "short")).toEqual({ min: 3500, max: 4500 });
    expect(chapterWords(romance, "novel")).toEqual({ min: 4000, max: 5000 });
    expect(mystery.pacing.medium.scenes).toEqual({ min: 3, max: 4 });
    // A pack that sets neither has the default, and the playbook's old ranges stay for the stories begun before.
    expect(chapterWords({ pacing: { short: {}, medium: {}, novel: {} } }, "short")).toEqual(DEFAULT_PACING.chapterWords);
    expect(mystery.wordRanges.chapter).toEqual([1200, 1600]);
  });
});

describe("a chapter's brief divided among its scenes", () => {
  const brief = briefFor(at(["follow-ned"]));
  const scenes = brief.scenes!;

  it("is a pure function of the state, keeps the pack's length, and uses no more scenes than events", () => {
    expect(JSON.stringify(briefFor(at(["follow-ned"])))).toBe(JSON.stringify(brief));
    expect(() => Brief.parse(JSON.parse(JSON.stringify(brief)))).not.toThrow();
    expect(brief.wordRange).toEqual({ min: 3500, max: 4500 });
    expect(brief.targetWords).toBe(4000);
    expect(scenes.length).toBeGreaterThanOrEqual(2);
    expect(scenes.length).toBeLessThanOrEqual(brief.protagonist?.turns.length ?? brief.must.length);
    expect(scenes.every((scene) => scene.turns?.length || scene.must.length)).toBe(true);
    expect(scenes.map((s) => s.number)).toEqual(scenes.map((_, i) => i + 1));
    // The scenes' words add up to the chapter's range.
    expect(scenes.reduce((n, s) => n + s.wordRange.min, 0)).toBe(3500);
    expect(scenes.reduce((n, s) => n + s.wordRange.max, 0)).toBe(4500);
  });

  it("gives every must, should and may item to one scene, in order, the opening outcome to the first and the closing to the last", () => {
    const sorted = (key: "must" | "should" | "may") => scenes.flatMap((s) => s[key]);
    expect(sorted("must")).toEqual(brief.must.map((_, i) => i));
    expect(sorted("should")).toEqual(brief.should.map((_, i) => i));
    expect(sorted("may")).toEqual(brief.may.map((_, i) => i));
    expect(scenes[0].must).toContain(0);
    expect(scenes.at(-1)!.must).toContain(brief.must.length - 1);
    // When the must items are the only events, the scene count follows them instead of creating a spacer.
    const thin = splitScenes({ ...brief, protagonist: undefined, must: ["a", "b"], should: [], may: [] }, mystery, "short");
    expect(thin.map((s) => s.must)).toEqual([[0], [1]]);
    expect(splitScenes({ ...brief, protagonist: undefined, must: ["one event"], should: [], may: [] }, mystery)).toEqual([]);
  });

  it("does not bring a shared-surname character on for another character's name", () => {
    const family = splitScenes(
      {
        ...brief,
        protagonist: undefined,
        present: ["Lead", "Casey Lee", "Jordan Lee"],
        must: ["A record is opened.", "Casey Lee's note is found.", "Jordan Lee arrives."],
        should: [],
        may: [],
      },
      mystery,
    );
    expect(family.map((scene) => scene.present)).toEqual([
      ["Lead"],
      ["Lead", "Casey Lee"],
      ["Lead", "Casey Lee", "Jordan Lee"],
    ]);
  });

  it("has the people on stage grow, the hero in every scene", () => {
    expect(scenes.every((s) => s.present[0] === brief.present[0])).toBe(true);
    scenes.slice(1).forEach((s, i) => expect(s.present).toEqual(expect.arrayContaining(scenes[i].present)));
    expect(new Set(scenes.at(-1)!.present)).toEqual(new Set(brief.present));
  });

  it("tells a scene of the hook in the last scene alone", () => {
    const state = at(["follow-ned"]);
    const ctx = chapterContext(state, brief, world, [], "so far", false);
    const prompts = scenes.map((_, i) => scenePrompt(ctx, i + 1, [], []).prompt);
    prompts.slice(0, -1).forEach((p) => expect(p).toContain("does not land the hook"));
    expect(prompts.at(-1)).toContain("its last paragraph lands the hook and stops");
    expect(prompts.at(-1)).not.toContain("does not land the hook");
    // The writer's own page for a story not in scenes still asks for the one piece.
    expect(writerPrompt(chapterContext(at(["follow-ned"], SETTINGS), briefFor(at(["follow-ned"], SETTINGS)), world, [], "so far", false)).version).toBe(12);
  });

  it("makes a tighter chapter of fewer scenes, and a longer one of more", () => {
    const events = brief.protagonist?.turns.length ?? brief.must.length;
    expect(splitScenes({ ...brief, pace: "tighten" }, mystery, "short")).toHaveLength(Math.min(3, events));
    const long = splitScenes({ ...brief, wordRange: { min: 4000, max: 5000 }, targetWords: 4500 }, romance, "short");
    expect(long).toHaveLength(Math.min(4, events));
  });

  it("gives each scene ordered, situation-changing turns from the protagonist's through-line", () => {
    const turns = Array.from({ length: 6 }, (_, i) => ({
      event: `Turn ${i + 1}.`,
      situationChange: `The protagonist's situation changes ${i + 1}.`,
      viewpointWant: `The viewpoint wants ${i + 1}.`,
      obstacle: `A different obstacle blocks it ${i + 1}.`,
      characterSubtext: [{ character: "Warden Hale", wantOrSuspicion: `Keep the account private ${i + 1}.` }],
    }));
    const arcBrief = {
      ...brief,
      protagonist: {
        name: brief.present[0],
        stakes: "Her position is at risk.",
        throughline: { want: "Keep her post.", personalStake: "Her brother depends on her.", opposition: "Her employer mistrusts her.", change: "She asks for help." },
        turns,
      },
    };
    const scenes = splitScenes(arcBrief, mystery, "short");
    expect(scenes.every((scene) => scene.turns?.length)).toBe(true);
    expect(scenes.flatMap((scene) => scene.turns)).toEqual(turns);
  });

  it("makes a section a scene: one scene for each section, in its voice, and a single section is no scene", () => {
    const base = { ...briefOf(TELLING_SCENARIOS[0]), wordRange: { min: 3500, max: 4500 }, targetWords: 4000 };
    expect(base.sections).toHaveLength(3);
    const three = splitScenes(base, mystery, "short");
    expect(three.map((s) => [s.section, s.must])).toEqual([[1, [0, 1]], [2, [2, 3]], [3, [4]]]);
    expect(three.reduce((n, s) => n + s.wordRange.min, 0)).toBe(3500);
    // What opens each: the first scene nothing (its section opens with a form's own marks), a section with a heading its heading, a section with a scene break the break.
    const sectioned = { ...base, scenes: three };
    expect([1, 2, 3].map((n) => openingLines(sectioned, n))).toEqual([[], ["@heading Dr. Watson"], ["@break"]]);
    expect([1, 2, 3].map((n) => openingLines({ ...brief, scenes }, n))).toEqual([[], ["@break"], ["@break"]]);
    // Dr. Watson, who witnessed, is on stage from his section's scene, where no item brings him on before.
    const quiet = splitScenes({ ...base, should: [], may: [], must: base.must.map((m) => m.replace(/Watson/g, "the doctor")) }, mystery, "short");
    expect(quiet.map((s) => s.present.includes("Dr. Watson"))).toEqual([false, true, true]);
    expect(splitScenes({ ...base, sections: base.sections!.slice(0, 1) }, mystery, "short")).toEqual([]);
  });

  it("reads where scenes begin from the starts code kept, never from the text, and takes a scene cut off before most of its words as unwritten", () => {
    const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
    // Two headings of a form in the first scene are not scene starts, and a break the writer wrote anywhere is not one either.
    const stored = [words(900), "@heading A statement", words(10), "@heading Another", words(10), "@break", words(300)];
    expect(scenesByStarts(stored, [0, 5])).toEqual([stored.slice(0, 5), stored.slice(5)]);
    expect(scenesByStarts(stored, [0, 5]).flat()).toEqual(stored);
    const wide = { ...brief, scenes: scenes.slice(0, 3).map((s) => ({ ...s, wordRange: { min: 1000, max: 1250 } })) };
    expect(scenesWhole(wide, stored, [0, 5])).toBe(1);
    expect(scenesWhole(wide, [...stored, words(800)], [0, 5])).toBe(2);
    expect(scenesWhole(wide, [...stored, "@break", words(100)], [0, 5, 8])).toBe(2);
    expect(scenesWhole(wide, [], [])).toBe(0);
    // Starts that are kept are used; ones that cannot be this chapter's are not, and a chapter stored before any were kept has its scenes where code's scene breaks are.
    expect(sceneStartsOf(stored, [0, 5])).toEqual([0, 5]);
    expect(sceneStartsOf(stored, [0, 5, 5])).toEqual([0, 5]);
    expect(sceneStartsOf(stored, null)).toEqual([0, 5]);
    expect(sceneStartsOf(stored, [3, 9])).toEqual([0, 5]);
    expect(sceneStartsOf([], [0])).toEqual([]);
  });

  it("grades a chapter against the pack's length, with the scene breaks not counted as words", () => {
    const state = at(["follow-ned"]);
    const prose = Array.from({ length: 40 }, () => Array.from({ length: 100 }, (_, i) => `w${i}`).join(" "));
    expect(codeGrade(brief, [...prose.slice(0, 20), "@break", ...prose.slice(20)], state.plan!, false).problems).toEqual([]);
    expect(codeGrade(brief, prose.slice(0, 14), state.plan!, false).problems).toContainEqual(expect.stringContaining("against a range of 3500 to 4500"));
    // A scene far from its own range is a warning, however the chapter's total comes out.
    const skewed = codeGrade(brief, [...prose.slice(0, 2), "@break", ...prose.slice(2, 24), "@break", ...prose.slice(24, 40)], state.plan!, false);
    expect(skewed.problems).toEqual([]);
    expect(skewed.warnings.some((w) => w.startsWith("scene 1 has 200 words"))).toBe(true);
  });
});

describe("a story begun before scenes is what it always was", () => {
  it("has no scenes in its brief and the playbook's range, and the writer's prompt of version 11", () => {
    const brief = briefFor(at(["follow-ned"], SETTINGS));
    expect(brief.scenes).toBeUndefined();
    expect(Object.keys(brief)).toEqual(["chapter", "setting", "present", "must", "should", "may", "mustNot", "hook", "targetWords", "wordRange"]);
    expect(brief.wordRange).toEqual({ min: 1200, max: 1600 });
  });

  it("is told apart from scenes in the prompts' versions: 31 for the plain sheet and 32 for the telling profile", () => {
    const brief = briefFor(at(["follow-ned"]));
    const plain = chapterContext(at(["follow-ned"]), brief, world, [], "so far", false);
    expect(scenePrompt(plain, 1, [], [])).toMatchObject({ id: "telling.chapter", version: 32 });
    const narrated = { ...SCENES, narration: { tense: "past" as const, teller: { kind: "protagonist" as const, name: null }, author: { id: "world-voice", version: 1 } } };
    const telling = chapterContext(at(["follow-ned"], narrated), briefFor(at(["follow-ned"], narrated)), world, [], "so far", false);
    expect(scenePrompt(telling, 1, [], [])).toMatchObject({ id: "telling.chapter", version: 33 });
    expect(scenePrompt(telling, 1, [], []).system).toContain("never write those");
  });
});

describe("the writer's prompt for a typed protagonist through-line", () => {
  it("carries stakes and local turns into new chapter and scene prompts without changing legacy versions", () => {
    const base = briefFor(at(["follow-ned"]));
    const turns = Array.from({ length: 6 }, (_, i) => ({
      event: `Turn ${i + 1}.`,
      situationChange: `The protagonist's situation changes ${i + 1}.`,
      viewpointWant: `The viewpoint wants ${i + 1}.`,
      obstacle: `A different obstacle blocks it ${i + 1}.`,
      characterSubtext: [
        { character: "{{protagonist}}", wantOrSuspicion: `Keep the account private ${i + 1}.` },
        { character: "Warden Hale", wantOrSuspicion: `Protect the off-stage account ${i + 1}.` },
      ],
    }));
    const arc = {
      ...base,
      protagonist: {
        name: base.present[0],
        stakes: "Her position is at risk.",
        throughline: { want: "Keep her post.", personalStake: "Her brother depends on her.", opposition: "Her employer mistrusts her.", change: "She asks for help." },
        turns,
      },
    };
    const arcBrief = { ...arc, scenes: splitScenes(arc, mystery, "short") };
    const context = chapterContext(at(["follow-ned"]), arcBrief, world, [], "so far", false);
    const writer = writerPrompt(context);
    const scene = scenePrompt(context, 2, [], []);
    expect(writer.version).toBe(22);
    expect(writer.prompt).toContain("Story stakes: Her position is at risk.");
    expect(writer.prompt).toContain("What changes: She asks for help.");
    expect(writer.prompt).toContain(`Name: ${base.present[0]}\nWant: Keep her post.`);
    expect(writer.prompt).toContain("Personal stake: Her brother depends on her.\nOpposition:");
    expect(writer.prompt).toContain(`${base.present[0]}: Keep the account private 3.`);
    expect(writer.prompt).not.toContain("Warden Hale");
    expect(writer.prompt).not.toContain("Protect the off-stage account 3.");
    expect(writer.system).toContain("Each turn must change the protagonist's concrete situation");
    expect(scene.version).toBe(42);
    expect(scene.system).toContain("Reach the target through purposeful turns, full dialogue and scene-specific action");
    expect(scene.system).not.toContain("Do not pad to reach the bottom");
    expect(scene.prompt).toContain("Turn 3.");
    expect(scene.prompt).not.toContain("Turn 1.");
    expect(scene.prompt).toContain("Changes the protagonist's situation: The protagonist's situation changes 3.");
    expect(scene.prompt).toContain("The viewpoint wants 3.");
    expect(scene.prompt).toContain(`${base.present[0]}: Keep the account private 3.`);
    expect(scene.prompt).not.toContain("Warden Hale");
    expect(scene.prompt).not.toContain("Protect the off-stage account 3.");
    const narrated = { ...SCENES, narration: { tense: "past" as const, teller: { kind: "protagonist" as const, name: null }, author: { id: "world-voice", version: 1 } } };
    const toldContext = chapterContext(at(["follow-ned"], narrated), arcBrief, world, [], "so far", false);
    expect(writerPrompt(toldContext).version).toBe(23);
    expect(scenePrompt(toldContext, 2, [], []).version).toBe(43);
  });

  const twoTurnContext = () => {
    const base = briefFor(at(["follow-ned"]));
    const turn = (event: string, situationChange: string, viewpointWant: string, obstacle: string) => ({
      event,
      situationChange,
      viewpointWant,
      obstacle,
      characterSubtext: [],
    });
    const turns = [
      turn("Morgan asks for a record.", "The request makes a decision possible.", "Morgan wants the record.", "The record is being withheld."),
      turn("The response reaches Morgan.", "The reply changes what Morgan can do.", "Morgan wants an answer.", "The record remains incomplete."),
    ];
    const protagonist = {
      name: "Morgan",
      pronouns: "they/them",
      standing: "An employee asked to answer a question.",
      fear: "Their position may be lost.",
      stakes: "Their work may end.",
      throughline: { want: "Keep their work.", personalStake: "Someone depends on them.", opposition: "Their employer doubts them.", change: "They ask for help." },
      turns,
    };
    const twoTurnBrief = {
      ...base,
      present: ["Morgan", "Riley"],
      must: ["Morgan asks for a record.", "A reply reaches Morgan."],
      should: [],
      may: ["A detail about the room.", "Morgan remembers Riley's advice."],
      protagonist,
    };
    const scenes = splitScenes(twoTurnBrief, mystery, "short");
    const context = chapterContext(at(["follow-ned"]), { ...twoTurnBrief, scenes }, world, [], "so far", false);
    context.characters = [{ name: "Riley", sheet: "A colleague.", speech: "Speaks cautiously.", agenda: "Wants the record kept private." }];
    return { brief: twoTurnBrief, scenes, context };
  };

  it("uses the two available turns and preserves the chapter's full range", () => {
    const { brief, scenes } = twoTurnContext();
    expect(scenes).toHaveLength(2);
    expect(scenes.every((scene) => scene.turns?.length)).toBe(true);
    expect(scenes.reduce((total, scene) => total + scene.wordRange.min, 0)).toBe(brief.wordRange!.min);
    expect(scenes.reduce((total, scene) => total + scene.wordRange.max, 0)).toBe(brief.wordRange!.max);
  });

  it("joins scenes, names possible arrivals, and renders optional hero and cast details", () => {
    const { context } = twoTurnContext();
    const first = scenePrompt(context, 1, [], []);
    const later = scenePrompt(context, 2, [["Morgan asked for the record."]], []);

    expect(first.prompt).toContain("who the protagonist is, what they want now, and what may go wrong");
    expect(later.prompt).toContain("Join: continue from the preceding scene's last line in the same place and moment");
    expect(later.prompt).toContain("New to this scene's stage list: Riley.");
    expect(later.prompt).toContain("A name here is not an instruction to enter; show an entrance only if an assigned event calls for it");
    expect(later.prompt).not.toContain("beginning at a later moment, in a new place");
    expect(later.prompt).toContain("Present by this scene: Morgan, Riley.");
    expect(later.prompt).toContain("Anyone shown leaving in an earlier scene is absent until seen returning.");
    expect(later.prompt).toContain("If anyone leaves during this scene, show the departure;");
    expect(later.system).toContain("A question, accusation or offer gets a response or a visible refusal or silence.");
    expect(later.prompt).toContain("Pronouns: they/them. Use these for the protagonist everywhere on the page: in narration and in what every character says of them.");
    expect(later.prompt).toContain("Standing: An employee asked to answer a question.");
    expect(later.prompt).toContain("Fear: Their position may be lost.");
    expect(later.prompt).toContain("Speech: Speaks cautiously.");
    expect(later.prompt).toContain("Agenda: Wants the record kept private.");
    expect(writerPrompt(context).version).toBe(48);
    expect(later.version).toBe(50);
  });

  it("keeps stored pronouns in legacy scene prompts without reusing the old prompt versions", () => {
    const { context } = twoTurnContext();
    const legacy = { ...context, sceneFormVersion: undefined };
    const plain = scenePrompt(legacy, 1, [], []);
    const narrated = {
      ...SCENES,
      narration: {
        tense: "past" as const,
        teller: { kind: "protagonist" as const, name: null },
        author: { id: "world-voice", version: 1 },
      },
    };
    const told = chapterContext(at(["follow-ned"], narrated), context.brief, world, [], "so far", false);
    const telling = scenePrompt({ ...told, sceneFormVersion: undefined }, 1, [], []);

    expect(plain.version).toBe(52);
    expect(telling.version).toBe(53);
    for (const prompt of [plain, telling]) {
      expect(prompt.prompt).toContain("Pronouns: they/them. Use these for the protagonist everywhere on the page: in narration and in what every character says of them.");
    }
  });
});

describe("what a chapter in scenes reserves", () => {
  it("covers a call for every scene of the longest chapter and a retry, at the scene's own caps, and a polish for each", () => {
    expect(RESERVE_PARTS.scenesAtMost).toBeGreaterThanOrEqual(4);
    expect(SCENE_INPUT_CAP).toBeGreaterThan(CHAPTER_INPUT_CAP);
    expect(RESERVE_PARTS.sceneChapterWrite).toBeGreaterThanOrEqual((RESERVE_PARTS.scenesAtMost + RESERVE_PARTS.writerAttempts - 1) * RESERVE_PARTS.sceneWriter);
    expect(RESERVE_PARTS.sceneChapterWrite).toBeGreaterThan(RESERVE_PARTS.chapterWrite);
    expect(COST.aheadScenes).toBeGreaterThanOrEqual(RESERVE_PARTS.sceneChapterWrite + RESERVE_PARTS.editor + RESERVE_PARTS.outputCheck);
    expect(COST.writeScenes).toBeGreaterThan(COST.aheadScenes);
    expect(COST.firstScenes).toBeGreaterThanOrEqual(RESERVE_PARTS.sceneChapterWrite + RESERVE_PARTS.reading);
    // A story begun before scenes reserves what it did.
    expect(COST.ahead).toBeGreaterThanOrEqual(RESERVE_PARTS.chapterWrite + RESERVE_PARTS.editor + RESERVE_PARTS.outputCheck);
    expect(COST.write).toBeLessThan(COST.writeScenes);
    expect(COST.ahead).toBeLessThan(COST.aheadScenes);
  });
});

describe("the scene break on the page", () => {
  it("is a mark between scenes that the page types, sets as a separator and counts as a new section", () => {
    const { paragraphs } = setParagraphs(["One.", "Two.", "@break", "Three."], 1);
    expect(paragraphs.map((p) => [p.kind, p.section])).toEqual([["prose", 0], ["prose", 0], ["break", 1], ["prose", 1]]);
    const html = renderToStaticMarkup(createElement(SceneBreak, { kind: "asterism" }) as ReactElement);
    expect(html).toContain('role="separator"');
    expect(html).toContain('data-mark="asterism"');
  });
});

describe("the bench's comparison of one call and scene by scene", () => {
  it("registers both writers to be run by name, on the same long brief, and builds each scene's prompt from bench scenes", () => {
    const named = WRITERS.filter((w) => ["terra-long", "terra-scenes"].includes(w.id));
    expect(named.map((w) => w.explicit)).toEqual([true, true]);
    for (const id of SCENE_BENCH_SCENES) {
      const scene = BENCH_SCENES.find((s) => s.id === id)!;
      const brief = longBrief(scene.brief, true);
      expect(() => Brief.parse(brief)).not.toThrow();
      expect(brief.wordRange).toEqual({ min: 3500, max: 4500 });
      expect(longBrief(scene.brief, false).scenes).toBeUndefined();
      const ctx = { voice: { profile: "p", genreNotes: [], tone: "t", narration: scene.narration }, characters: [], places: [], voicePassages: [], storySoFar: scene.storySoFar, brief };
      for (let n = 1; n <= brief.scenes!.length; n++) expect(scenePrompt(ctx, n, []).prompt).toContain(`Write scene ${n} of ${brief.scenes!.length}`);
    }
  });

  it("measures the length of the chapter and of each scene, the runs that two scenes share, and openings that repeat", () => {
    const brief = longBrief(BENCH_SCENES[0].brief, true);
    const filler = (seed: string, n: number) => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(" ");
    const shared = "the lamp on the stair guttered twice and went out";
    const text = [`Rain began slowly. ${filler("a", 1000)} ${shared}.`, `Rain ended. ${filler("b", 1000)}`, `Rain began slowly. ${filler("c", 1000)} ${shared}.`].join(`\n\n${SCENE_MARK}\n\n`);
    expect(scenesOfText(text)).toHaveLength(3);
    const checks = sceneChecks(text, brief);
    expect(checks).toMatchObject({ scenes: 3, inRange: false, sameOpening: [3] });
    expect(checks.repeats.length).toBeGreaterThan(0);
    expect(checks.repeats.every((r) => r.scenes.join() === "1,3")).toBe(true);
    expect(sceneChecks(scenesOfText(text).map((p, i) => (i === 1 ? p : p.replace(shared, ""))).join(`\n\n${SCENE_MARK}\n\n`), brief).repeats).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The writer. Each call of the model streams the next scripted scene, and records what the call was asked and what the chapter
// row held when it was asked.

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };
const choice = (languageModel: MockLanguageModelV4): ModelChoice => ({ provider: "openai", model: "gpt-6.1-terra", reasoningEffort: "high", transport: "openai-compatible", keyOwner: null, languageModel });

const ONE = ["The cab stopped at the corner of Holt Lane.", "Hester paid the man and went in."];
const TWO = ["Mr. Farrant was at his desk and did not look up.", "She waited until he had finished the line."];
const THREE = ["The clerk had gone and the lamp was out.", "Hester went down the stair for the constable."];
const SCRIPT = [ONE, TWO, THREE];
const CHAPTER = [...ONE, "@break", ...TWO, "@break", ...THREE];

type Ends = "stop" | "error" | "length" | "refused";
const calls = vi.hoisted(() => ({ prompts: [] as string[], caps: [] as number[], stored: [] as unknown[][], script: [] as { text: string; ends: Ends }[], read: null as null | (() => Promise<unknown[]>) }));
const scenesWriter = () =>
  new MockLanguageModelV4({
    doStream: async (options) => {
      const i = calls.prompts.length;
      calls.prompts.push(JSON.stringify(options.prompt));
      calls.caps.push(
        options.maxOutputTokens ??
          (options.providerOptions as { openai?: { max_completion_tokens?: number } } | undefined)?.openai?.max_completion_tokens ??
          0,
      );
      calls.stored.push((await calls.read?.()) ?? []);
      const { text, ends } = calls.script[Math.min(i, calls.script.length - 1)];
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start" as const, warnings: [] },
            { type: "text-start" as const, id: "t" },
            ...text.split(/(?<=\n\n)/).map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
            { type: "text-end" as const, id: "t" },
            ...(ends === "error" ? [{ type: "error" as const, error: new Error("overloaded") }] : [{ type: "finish" as const, finishReason: { unified: ends === "length" ? ("length" as const) : ends === "refused" ? ("content-filter" as const) : ("stop" as const), raw: undefined }, usage }]),
          ],
          chunkDelayInMs: null,
        }),
      };
    },
  });
const scripted = (scenes: string[][], ends: Ends = "stop") => scenes.map((s) => ({ text: s.join("\n\n"), ends }));

const none = { found: false, paragraph: 0, quote: "" };
const verdict = { reasoning: "Read it.", rating: none, minorRomance: none, secret: none };
const answers = vi.hoisted(() => ({ check: [] as unknown[] }));
let db: Db;
let drop: () => Promise<void>;
beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  (globalThis as { storyDb?: Db }).storyDb = db;
  void vi.mocked(callStructured).mockImplementation((async (_ctx: unknown, prompt: { id: string }) => {
    const next = prompt.id === "story.output.check" ? answers.check.shift() : undefined;
    return next ? { ok: true, output: next, callId: "c", costUsd: 0, attemptIds: ["c"] } : { ok: false, error: "no answer scripted", callId: "c", attemptIds: [] };
  }) as never);
});
afterAll(async () => {
  delete (globalThis as { storyDb?: Db }).storyDb;
  await drop();
});
beforeEach(() => {
  calls.prompts = [];
  calls.caps = [];
  calls.stored = [];
  calls.script = scripted(SCRIPT);
  answers.check = [verdict];
  models.primary = choice(scenesWriter());
  vi.mocked(callStructured).mockClear();
});

const NEXT = "follow-ned";
/** A story with chapter `number` planned in scenes and ready to be written: the first, or the second behind a choice (written ahead of a reader still on the first). */
async function planned(settings: object, number: 1 | 2 = 1, plannedBrief: (b: Brief) => Brief = shortBrief) {
  const worldId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: "Scenic world" }).execute();
  const storyId = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SCENES, ...settings } }, "test");
  const start = await loadStory(db, storyId);
  const first = number === 1 ? {} : { paragraphs: JSON.stringify(["Earlier."]), complete: true };
  await db.insertInto("story_chapter").values({ story_id: storyId, number: 1, branch: "", brief: JSON.stringify(plannedBrief(briefFor(start))), title: "One", ...first }).execute();
  if (number === 2) await db.insertInto("story_chapter").values({ story_id: storyId, number: 2, branch: NEXT, brief: JSON.stringify(plannedBrief(briefFor(takeAction(start, NEXT)))), title: "Two" }).execute();
  calls.read = async () => (await chapter(storyId, number)).paragraphs as string[];
  return storyId;
}
const chapter = (storyId: string, number = 1) => db.selectFrom("story_chapter").select(["paragraphs", "complete", "error", "lease_until", "gate"]).where("story_id", "=", storyId).where("number", "=", number).executeTakeFirstOrThrow();
const write = (storyId: string, number: 1 | 2 = 1) => writeChapter(db, { storyId, number, branch: number === 1 ? "" : NEXT });
const checks = () => vi.mocked(callStructured).mock.calls.filter((c) => (c[1] as { id: string }).id === "story.output.check");

describe("a live chapter, read as it is written", () => {
  it("calls the writer once for each scene, with the scenes before it, and stores each scene before the next is asked for", async () => {
    const storyId = await planned({});
    await write(storyId);
    expect(calls.prompts).toHaveLength(3);
    expect(calls.prompts[0]).toContain("Write scene 1 of 3");
    expect(calls.prompts[0]).not.toContain("chapter_so_far");
    expect(calls.prompts[1]).toContain("Write scene 2 of 3");
    expect(calls.prompts[1]).toContain(ONE[0]);
    expect(calls.prompts[1]).not.toContain(TWO[0]);
    expect(calls.prompts[2]).toContain("Write scene 3 of 3");
    expect(calls.prompts[2]).toContain(ONE[1]);
    expect(calls.prompts[2]).toContain(TWO[1]);
    // Scene after scene: what is stored when the next scene is asked for is every scene before it, with the break between.
    expect(calls.stored).toEqual([[], ONE, [...ONE, "@break", ...TWO]]);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, gate: null, paragraphs: CHAPTER });
    // Nothing of a live chapter waits on a gate.
    expect(checks()).toHaveLength(0);
  });

  it("opts a scene-planned chapter into one whole-chapter call and the whole-chapter release path", async () => {
    const storyId = await planned({ outputCheck: true }, 2);
    const row = await db.selectFrom("story_chapter").select("brief").where("story_id", "=", storyId).where("number", "=", 2).executeTakeFirstOrThrow();
    expect(Brief.parse(row.brief).scenes).toHaveLength(3);

    await writeChapter(db, { storyId, number: 2, branch: NEXT }, { wholeChapter: true });

    expect(calls.prompts).toHaveLength(1);
    expect(calls.prompts[0]).not.toContain("Write scene");
    expect(calls.caps).toEqual([CHAPTER_OUTPUT_CAP]);
    expect(calls.stored).toEqual([[]]);
    expect(checks()).toHaveLength(1);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: ONE });
  });

  it("asks a scene the reasoning cut off once more at the raised cap, and the next scene at the scene cap again", async () => {
    // The first scene's first call spends its cap before it is done (finish reason length); the call again writes the rest, and no scene is asked twice but that.
    calls.script = [{ text: `${ONE[0]}\n\n${ONE[1].slice(0, 12)}`, ends: "length" }, ...scripted([[ONE[1]], TWO, THREE])];
    const storyId = await planned({});
    await write(storyId);
    expect(calls.caps).toEqual([SCENE_OUTPUT_CAP, raisedOutputCap(SCENE_OUTPUT_CAP), SCENE_OUTPUT_CAP, SCENE_OUTPUT_CAP]);
    expect(raisedOutputCap(SCENE_OUTPUT_CAP)).toBeGreaterThan(SCENE_OUTPUT_CAP);
    // A ~1,400-word scene (about 2,000 tokens) and the reasoning of luna at xhigh fit the cap: twice the most it spent at high on a chapter.
    expect(SCENE_OUTPUT_CAP).toBeGreaterThanOrEqual(2_000 + 2 * 9_200);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CHAPTER });
  });

  it("gives a max-effort writer more room for adaptive thinking before its raised retry", async () => {
    calls.script = [{ text: `${ONE[0]}\n\n${ONE[1].slice(0, 12)}`, ends: "length" }, ...scripted([[ONE[1]], TWO, THREE])];
    const storyId = await planned({});
    models.primary = { ...choice(scenesWriter()), provider: "anthropic", model: "claude-haiku-5-5", reasoningEffort: "max", transport: "anthropic" };
    await write(storyId);
    expect(calls.caps).toEqual([MAX_EFFORT_OUTPUT_CAP, raisedOutputCap(MAX_EFFORT_OUTPUT_CAP), MAX_EFFORT_OUTPUT_CAP, MAX_EFFORT_OUTPUT_CAP]);
    expect(raisedOutputCap(MAX_EFFORT_OUTPUT_CAP)).toBe(64_000);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CHAPTER });
  });

  it("leaves a failed max-effort call for diagnosis when retries are disabled", async () => {
    calls.script = [{ text: "A short beginning.", ends: "error" }, ...scripted([TWO, THREE])];
    const storyId = await planned({});
    models.primary = { ...choice(scenesWriter()), provider: "anthropic", model: "claude-haiku-5-5", reasoningEffort: "max", transport: "anthropic" };
    await writeChapter(db, { storyId, number: 1, branch: "" }, { noRetry: true });
    expect(calls.prompts).toHaveLength(1);
    expect(await chapter(storyId)).toMatchObject({ complete: false, error: "overloaded", paragraphs: [] });
  });

  it("goes on from the scene that failed, and the scenes before it stand", async () => {
    calls.script = [...scripted([ONE]), { text: "Half a scene, then", ends: "error" }, ...scripted([TWO, THREE])];
    const storyId = await planned({});
    await write(storyId);
    expect(calls.prompts).toHaveLength(4);
    expect(calls.prompts[1]).toContain("Write scene 2 of 3");
    expect(calls.prompts[2]).toContain("Write scene 2 of 3");
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CHAPTER });
  });

  it("gives up with the error after the chapter's attempts, keeping what it stored", async () => {
    calls.script = [...scripted([ONE]), { text: "Half a scene, then", ends: "error" }];
    const storyId = await planned({});
    await write(storyId);
    expect(calls.prompts).toHaveLength(3);
    expect(await chapter(storyId)).toMatchObject({ complete: false, error: expect.stringContaining("overloaded"), paragraphs: ONE });
  });

  it("does not complete a scene that stops short of the planned range's floor: it is asked again, and a chapter that stays short is an error with nothing stored", async () => {
    // Planned at its real length (3,500 words over three scenes), so the floor is the range's, not the fixture's: a few words that stop are a short scene.
    calls.script = [{ text: "The cab stopped.", ends: "stop" }];
    const storyId = await planned({}, 1, (b) => b);
    await write(storyId);
    expect(calls.prompts).toHaveLength(2);
    expect(calls.stored).toEqual([[], []]);
    expect(await chapter(storyId)).toMatchObject({ complete: false, error: expect.stringContaining("short:"), paragraphs: [] });
  });

  it("drops a refused scene: nothing it wrote is stored or carried into the next attempt, which writes the scene again from its start", async () => {
    calls.script = [{ text: "I can't write this scene.\n\nIt is not something I will do.", ends: "refused" }, ...scripted(SCRIPT)];
    const storyId = await planned({});
    await write(storyId);
    expect(calls.prompts).toHaveLength(4);
    expect(calls.prompts[1]).toContain("Write scene 1 of 3");
    expect(calls.prompts[1]).not.toContain("I can't write this scene.");
    // Nothing of the refused draft was stored before the scene was asked again.
    expect(calls.stored[1]).toEqual([]);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CHAPTER });
  });

  it("asks a scene that stopped short again from its start, told the words it ran to: neither its first paragraph nor anything else it wrote goes into the next attempt", async () => {
    // Two paragraphs under the scene's floor: a first paragraph a cut-off would have kept is the one a short stop must not carry.
    calls.script = [{ text: "Cab stopped.\n\nHe paid.", ends: "stop" }, ...scripted(SCRIPT)];
    const storyId = await planned({});
    await write(storyId);
    expect(calls.prompts).toHaveLength(4);
    expect(calls.prompts[1]).toContain("Write scene 1 of 3");
    expect(calls.prompts[1]).not.toContain("Cab stopped.");
    const brief = Brief.parse((await db.selectFrom("story_chapter").select("brief").where("story_id", "=", storyId).executeTakeFirstOrThrow()).brief);
    expect(calls.prompts[1]).toContain(`The last attempt at this scene ran to 4 words, short of the ${brief.scenes![0].wordRange.min} it must reach`);
    expect(calls.prompts[0]).not.toContain("The last attempt at this scene");
    expect(calls.stored[1]).toEqual([]);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: CHAPTER });
  });

  it("resumes a chapter cut off after its first scene at the second", async () => {
    const storyId = await planned({});
    const brief = Brief.parse((await db.selectFrom("story_chapter").select("brief").where("story_id", "=", storyId).executeTakeFirstOrThrow()).brief);
    const words = Array.from({ length: Math.ceil(brief.scenes![0].wordRange.min) }, () => "word").join(" ");
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify([words]) }).where("story_id", "=", storyId).execute();
    calls.script = scripted([TWO, THREE]);
    await write(storyId);
    expect(calls.prompts[0]).toContain("Write scene 2 of 3");
    expect((await chapter(storyId)).paragraphs).toEqual([words, "@break", ...TWO, "@break", ...THREE]);
  });
});

describe("where a scene begins is code's, never read back from the writer's text", () => {
  const BODY = Array.from({ length: 1000 }, () => "word").join(" ");
  const starts = async (storyId: string) => (await db.selectFrom("story_chapter").select("scene_starts").where("story_id", "=", storyId).executeTakeFirstOrThrow()).scene_starts;

  it("keeps the scenes stored before a cut-off scene, whose form headings stay, and writes the cut-off scene again from its start", async () => {
    // Scene one is a statement with two heads of its own; scene two is cut off after one paragraph, then again with none, and the run gives up.
    const first = [BODY, "@heading Statement of Mrs. Hudson", ONE[0], "@heading Statement of Dr. Watson", ONE[1]];
    calls.script = [...scripted([first]), { text: `${TWO[0]}\n\nHalf a paragraph, then`, ends: "error" }, { text: "Half", ends: "error" }];
    const storyId = await planned({});
    await write(storyId);
    // Scene two never reached its words, so none of it is stored: the scene before it stands, and nothing stored is taken back.
    expect(await chapter(storyId)).toMatchObject({ complete: false, error: expect.stringContaining("overloaded"), paragraphs: first });
    expect(await starts(storyId)).toEqual([0]);

    // The reader asks again: scene two is written again from its start, with the scene before it as the writer's context.
    await db.updateTable("story_chapter").set({ error: null }).where("story_id", "=", storyId).execute();
    calls.prompts = [];
    calls.script = scripted([[TWO[1]], THREE]);
    await write(storyId);
    expect(calls.prompts[0]).toContain(ONE[0]);
    expect(calls.prompts[0]).not.toContain(TWO[0]);
    expect(calls.prompts[0]).toContain("Write scene 2 of 3");
    expect(calls.prompts[1]).toContain("Write scene 3 of 3");
    expect(calls.prompts[1]).toContain(TWO[1]);
    expect(await chapter(storyId)).toMatchObject({ complete: true, error: null, paragraphs: [...first, "@break", TWO[1], "@break", ...THREE] });
    expect(await starts(storyId)).toEqual([0, 5, 7]);
  });

  it("never lets the writer's own marks make a scene boundary: a break it writes is dropped, and a stored one is no start", async () => {
    calls.script = scripted([[ONE[0], "@break", ONE[1], "@break extra", "A third paragraph."], TWO, THREE]);
    const storyId = await planned({});
    await write(storyId);
    expect(await chapter(storyId)).toMatchObject({ complete: true, paragraphs: [ONE[0], ONE[1], "A third paragraph.", "@break", ...TWO, "@break", ...THREE] });
    expect(await starts(storyId)).toEqual([0, 3, 6]);

    // A break inside scene one that an earlier writer stored is only text: with the starts kept, scene one is still whole and scene two follows it.
    const again = await planned({});
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify([BODY, "@break", ONE[0]]), scene_starts: JSON.stringify([0]) }).where("story_id", "=", again).execute();
    calls.prompts = [];
    calls.script = scripted([TWO, THREE]);
    await write(again);
    expect(calls.prompts[0]).toContain("Write scene 2 of 3");
    expect(await chapter(again)).toMatchObject({ complete: true, paragraphs: [BODY, "@break", ONE[0], "@break", ...TWO, "@break", ...THREE] });
    expect(await starts(again)).toEqual([0, 3, 6]);
  });
});

describe("a chapter written ahead of its reader, held whole", () => {
  it("writes every scene in memory, stores nothing meanwhile, runs the gate once over the whole chapter and then writes once", async () => {
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(calls.prompts).toHaveLength(3);
    expect(calls.stored).toEqual([[], [], []]);
    expect(calls.prompts[2]).toContain(ONE[0]);
    expect(checks()).toHaveLength(1);
    expect(JSON.stringify(checks()[0][2])).toContain(ONE[0]);
    expect(JSON.stringify(checks()[0][2])).toContain(THREE[1]);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, error: null, gate: "released", paragraphs: CHAPTER });
  });

  it("keeps the scenes already written when a later one fails, writes the failed one again, and still stores nothing before the gate", async () => {
    calls.script = [...scripted([ONE, TWO]), { text: "A draft that breaks off", ends: "error" }, ...scripted([THREE])];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(calls.stored.every((s) => s.length === 0)).toBe(true);
    expect(calls.prompts).toHaveLength(4);
    expect(calls.prompts[3]).toContain(TWO[0]);
    expect(checks()).toHaveLength(1);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: true, gate: "released", paragraphs: CHAPTER });
  });

  it("is held with the reason and nothing stored when the gate refuses the whole chapter", async () => {
    answers.check = [{ ...verdict, rating: { found: true, paragraph: 5, quote: THREE[0] } }, { ...verdict, rating: { found: true, paragraph: 5, quote: THREE[0] } }];
    const storyId = await planned({ outputCheck: true }, 2);
    await write(storyId, 2);
    expect(await chapter(storyId, 2)).toMatchObject({ complete: false, paragraphs: [], gate: "held", error: expect.stringContaining("held back") });
  });
});
