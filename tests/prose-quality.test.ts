import { createHash, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Brief } from "@/src/story/brief";
import { briefFor } from "@/src/story/director";
import { codeGrade, gradePrompt, gradeSectionsPrompt } from "@/src/story/grade";
import { getPack } from "@/src/packs";
import { StoryPlan } from "@/src/story/plan";
import { replayStory, type Fact, type StoryOperationBody, type StoryState } from "@/src/story/state";
import { cadenceOf, cadenceText, parseCadence, pickAnchor, targetsFor, type BookParagraph } from "@/src/story/telling/cadence";
import { chapterContext, whoKnowsWhat } from "@/src/story/telling/context";
import { acceptRewrite } from "@/src/story/telling/polish";
import { openingType, proseStats, proseWarnings, type ProseTargets } from "@/src/story/telling/prose-stats";
import { rewritePrompt, rewriteTellingPrompt, scenePrompt, writerPrompt } from "@/src/story/telling/prompt";
import { findClosingSummary } from "@/src/story/telling/stock-phrases";
import { ANCHOR_PASSAGES_MAX, PASSAGES_MAX } from "@/src/world/operations";
import { apply, emptyWorld, OperationRejected } from "@/src/world/reducer";

const pack = getPack("genre", "mystery", 1)!;
const MYSTERY = { prose: { ...pack.cadence, words: pack.wordRanges } };
const targets: ProseTargets = { dialogue: MYSTERY.prose.dialogue, sentenceMean: MYSTERY.prose.sentenceMean, noDialogueCap: MYSTERY.prose.noDialogueCap };
const run = (n: number) => Array.from({ length: n }, () => "word").join(" ");

describe("prose numbers in code", () => {
  it("measures the share of speech, sentence length, the longest stretch without speech and the opening", () => {
    const chapter = [
      `At nine o’clock on Monday morning the shop was shut. ${run(38)}.`,
      "“Come in,” she said. “It is not locked.”",
      `${run(100)}.`,
      "“Why?”",
    ];
    const s = proseStats(chapter);
    expect(s.opening).toBe("stamp");
    expect(s.longestNoDialogue).toBe(100);
    expect(s.dialoguePct).toBeCloseTo((100 * 7) / 157, 1);
    expect(s.sentenceMean).toBeGreaterThan(20);
    expect(s.timeSkips).toBe(0);
  });

  it("calls an opening a stamp when its first sentence names the hour or the day, and a scene when someone acts", () => {
    for (const stamp of ["At nine o’clock Agnes sat down.", "It was a wet evening in March.", "The clock struck four while she waited.", "The next morning she woke early."]) {
      expect(openingType([stamp])).toBe("stamp");
    }
    for (const scene of ["“I should like to see the records,” said Agnes.", "Agnes put the letter in the drawer and turned the key.", "Mrs. Hill was at the door before the bell rang."]) {
      expect(openingType([scene])).toBe("scene");
    }
  });

  it("warns, and never fails: a stamp opening after chapter 1, a long stretch without speech, time-skip phrases", () => {
    const chapter = ["At ten o’clock the bell rang.", run(450) + ".", "“Yes,” he said.", "Three days later she wrote."];
    const stats = proseStats(chapter);
    const warnings = proseWarnings(stats, targets, { chapter: 2, allowTimeSkips: false });
    expect(warnings.some((w) => w.includes("time stamp"))).toBe(true);
    expect(warnings.some((w) => w.includes("without a line of speech"))).toBe(true);
    expect(warnings.some((w) => w.includes("time-skip"))).toBe(true);
    const first = proseWarnings(stats, targets, { chapter: 1, allowTimeSkips: true });
    expect(first.some((w) => w.includes("time stamp") || w.includes("time-skip"))).toBe(false);
  });
});

describe("a world's cadence", () => {
  const talk = "“Is it so very far to the village?” she asked. “Not in fine weather,” he said, “but it is no road for a lady in this.”";
  const book = (divisions: number): BookParagraph[] =>
    Array.from({ length: divisions }, (_, d) =>
      Array.from({ length: 40 }, (_, i) => ({ address: `b/${d + 1}/p${i + 1}`, text: i % 2 ? talk : `${run(45)}.`, division: `d${d}` })),
    ).flat();

  it("reads the share of speech, the sentence length and a cap from the book, and reads its own line back", () => {
    const cadence = cadenceOf(book(6))!;
    expect(cadence.dialogue).toBeGreaterThan(25);
    expect(cadence.noDialogueCap).toBeGreaterThanOrEqual(300);
    expect(parseCadence(cadenceText(cadence))).toEqual(cadence);
    expect(cadenceOf(book(1))).toBeNull();
  });

  it("holds a chapter to the book's own bands, and lets a longer-winded book run longer than the playbook's cap", () => {
    const wordy = { dialogue: 47, sentenceMean: 20.7, noDialogueCap: 600 };
    const t = targetsFor(targets, wordy);
    expect(t.noDialogueCap).toBe(600);
    expect(t.sentenceMean[1]).toBeGreaterThan(MYSTERY.prose.sentenceMean[1]);
    expect(targetsFor(targets, { ...wordy, noDialogueCap: 300 }).noDialogueCap).toBe(MYSTERY.prose.noDialogueCap);
    expect(targetsFor(targets, null)).toBe(targets);
  });

  it("picks an anchor of 500 to 1,000 words, inside one division, with speech in it", () => {
    const pool = book(6);
    const anchor = pickAnchor(pool, cadenceOf(pool)!)!;
    expect(anchor.words).toBeGreaterThanOrEqual(500);
    expect(anchor.words).toBeLessThanOrEqual(1000);
    expect(new Set(anchor.addresses.map((a) => a.split("/")[1])).size).toBe(1);
    expect(anchor.addresses.length).toBeLessThanOrEqual(ANCHOR_PASSAGES_MAX);
  });

  it("is stored as a voice line that alone may cite many paragraphs", () => {
    const op = { id: randomUUID(), seq: 1, layer: "extracted" as const, actor: "t", proposalId: null };
    const passages = Array.from({ length: 12 }, (_, i) => `b/1/p${i + 1}`);
    expect(apply(emptyWorld(), { ...op, body: { kind: "world.voice.set", aspect: "anchor", text: "Cadence.", passages } }).voice.anchor.passages).toHaveLength(12);
    expect(() => apply(emptyWorld(), { ...op, body: { kind: "world.voice.set", aspect: "rhythm", text: "Quick.", passages } })).toThrow(OperationRejected);
    expect(passages.length).toBeGreaterThan(PASSAGES_MAX);
  });
});

describe("length and the prompt agree", () => {
  const state = replayStory([{ id: randomUUID(), seq: 1, actor: "t", body: { kind: "story.start", plan: PLAN, settings: SETTINGS } as StoryOperationBody }]);
  const [min, max] = MYSTERY.prose.words.chapter;

  it("gives the brief the playbook's range, tells the writer the range, and grades against the same range", () => {
    const brief = briefFor(state);
    expect(brief.wordRange).toEqual({ min, max });
    expect(writerPrompt(chapterContext(state, brief, { id: "w", name: "w", rating: null, profile: [], voice: [], characters: [], places: [] }, [], "", false)).prompt).toContain(
      `Target length: ${min} to ${max} words.`,
    );
    const text = (n: number) => [run(n)];
    expect(codeGrade(brief, text(Math.round((min + max) / 2)), PLAN, false).problems).toEqual([]);
    const over = codeGrade(brief, text(max + 100), PLAN, false);
    expect(over.problems).toEqual([]);
    expect(over.warnings.some((w) => w.includes("outside the range"))).toBe(true);
    expect(codeGrade(brief, text(Math.round(max * 1.6)), PLAN, false).problems[0]).toMatch(new RegExp(`range of ${min} to ${max}`));
  });
});

describe("the last paragraph lands and stops", () => {
  it("finds a summing-up or a moral, and not a hook", () => {
    expect(findClosingSummary("She locked the drawer. Nothing would ever be the same.").map((h) => h.label)).toEqual(["nothing would be the same"]);
    expect(findClosingSummary("Whatever came next, she understood now that some things cannot be undone.").length).toBeGreaterThanOrEqual(2);
    expect(findClosingSummary("The key turned in the lock from the other side.")).toEqual([]);
  });

  it("lets a rewrite drop the summing-up sentence outright, and refuses one that keeps it or touches the rest", () => {
    const original = "She locked the drawer and put the key in her glove. Whatever came next, she would be ready for it.";
    expect(acceptRewrite(original, "She locked the drawer and put the key in her glove.", true)).toBe(true);
    expect(acceptRewrite(original, "She locked the drawer and put the key in her glove. Time would tell.", true)).toBe(false);
    expect(acceptRewrite(original, "She shut the drawer and put the key in her glove.", true)).toBe(false);
    // Elsewhere in the chapter the same paragraph is not flagged, and a shrinking rewrite is not allowed.
    expect(acceptRewrite(original, "She locked the drawer and put the key in her glove.", false)).toBe(false);
  });

  it("warns on the grader's soft layer, except for the closing passage of the ending", () => {
    const brief = briefFor(replayStory([{ id: randomUUID(), seq: 1, actor: "t", body: { kind: "story.start", plan: PLAN, settings: SETTINGS } as StoryOperationBody }]));
    const text = [run(1500), "She locked the drawer. Nothing would ever be the same."];
    expect(codeGrade(brief, text, PLAN, false).warnings.some((w) => w.includes("sums up"))).toBe(true);
    const ending = { ...brief, chapter: { number: 3, of: 3 } };
    expect(codeGrade(ending, [run(1500), "* * *", "Nothing would ever be the same."], PLAN, true).warnings.some((w) => w.includes("sums up"))).toBe(false);
  });
});

describe("who knows what", () => {
  const belief = (id: string, holder: string, text: string): Fact => ({ id, subject: "Ned Kettle", text, kind: "belief", holder, cites: ["f1"], knownToProtagonist: true, importance: 2, quote: "q" });
  const detail: Fact = { id: "f1", subject: "Ned Kettle", text: "Works at Hurd's.", kind: "detail", holder: null, cites: [], knownToProtagonist: true, importance: 1, quote: "q" };

  it("lists, for each character on stage but the focal one, what the record shows them concluding", () => {
    const state = replayStory([
      { id: randomUUID(), seq: 1, actor: "t", body: { kind: "story.start", plan: PLAN, settings: SETTINGS } as StoryOperationBody },
      { id: randomUUID(), seq: 2, actor: "t", body: { kind: "fact.record", chapter: 1, facts: [detail, belief("f2", "Mr. Josiah Hurd", "Ned let the thief in."), belief("f3", "Hester Dunn", "Hurd is lying.")] } as StoryOperationBody },
    ]);
    expect(whoKnowsWhat(state, ["Hester Dunn", "Mr. Josiah Hurd", "Ned Kettle"], "Hester Dunn")).toEqual(["Mr. Josiah Hurd believes: Ned let the thief in."]);
    expect(whoKnowsWhat(state, ["Hester Dunn"], "Hester Dunn")).toEqual([]);
  });
});

const bare = { id: "w", name: "w", rating: null, profile: [], voice: [], characters: [], places: [] } as never;
const hash = (x: unknown) => createHash("sha256").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex").slice(0, 16);
const SCENES = [
  { number: 1, present: ["Hester Dunn"], must: [0], should: [], may: [], wordRange: { min: 800, max: 1200 } },
  { number: 2, present: ["Hester Dunn"], must: [], should: [], may: [], wordRange: { min: 400, max: 800 } },
];
const TELLING = { narration: "Told through Hester Dunn, in the third person, past tense.", author: [] as string[] };

/** What a chapter's writer and graders are sent for a brief, each as a hash (or the prompt's id and version): the same brief gives the same hashes. */
function sentFor(state: StoryState, brief: Brief) {
  const ctx = chapterContext(state, brief, bare, [], "", false);
  const ctxScenes = { ...ctx, brief: { ...brief, scenes: SCENES } };
  const sectioned = { ...brief, sections: [{ telling: { form: "prose" }, covers: [0], knower: "Hester Dunn", howTheyKnow: "witnessed" }] };
  const grade = (mode: "strict" | "lenient") => gradePrompt(mode).render({ brief, text: "Text.", focus: "Hester Dunn" });
  const w = writerPrompt(ctx);
  const wt = writerPrompt({ ...ctx, voice: { ...ctx.voice, telling: TELLING } });
  const s = scenePrompt(ctxScenes, 1, [], []);
  const st = scenePrompt({ ...ctxScenes, voice: { ...ctxScenes.voice, telling: TELLING } }, 1, [], []);
  return {
    brief: hash(brief),
    writer: [w.id, w.version, hash(w.system), hash(w.prompt)],
    writerTelling: [wt.id, wt.version, hash(wt.system), hash(wt.prompt)],
    scene: [s.id, s.version, hash(s.system), hash(s.prompt)],
    sceneTelling: [st.id, st.version, hash(st.system), hash(st.prompt)],
    grade: [hash(gradePrompt("strict").system), hash(gradePrompt("lenient").system), hash(grade("strict")), hash(grade("lenient"))],
    gradeSections: hash(gradeSectionsPrompt("strict").render({ brief: sectioned as never, text: "Text.", focus: "Hester Dunn" })),
  };
}

/** The same brief and grader inputs still go out when a plan has no deadline; the writer pins track the current craft rules. */
const BEFORE_DEADLINE = {
  brief: "241d350733508d79",
  writer: ["telling.chapter", 12, "5f28f1541579c765", "f256f83f3352b107"],
  writerTelling: ["telling.chapter", 13, "50f13d787006642f", "bc25b470dbfdb2fc"],
  scene: ["telling.chapter", 16, "28973fc3b49e890c", "06491d125d86a02f"],
  sceneTelling: ["telling.chapter", 17, "b954204d371ba7f9", "e31d254006a5658d"],
  grade: ["bedc75ac444e3031", "528da8908a37523b", "95c3d6bff81b1f24", "95c3d6bff81b1f24"],
  gradeSections: "92edd2b8d01ee28b",
};

describe("a weekday a plan's act names as its deadline", () => {
  const state = replayStory([{ id: randomUUID(), seq: 1, actor: "t", body: { kind: "story.start", plan: PLAN, settings: SETTINGS } as StoryOperationBody }]);

  it("sends a plan with no deadline the brief, prompts and grader input it sent before the field", () => {
    expect(sentFor(state, briefFor(state))).toEqual(BEFORE_DEADLINE);
  });

  it("names it to the writer and both graders, and adds no must item a section could fail to land, when a beat of the act names the weekday", () => {
    const plan = StoryPlan.parse({ ...PLAN, acts: PLAN.acts.map((a, i) => (i === 0 ? { ...a, deadline: "Saturday" } : a)) });
    const dated = replayStory([{ id: randomUUID(), seq: 1, actor: "t", body: { kind: "story.start", plan, settings: SETTINGS } as StoryOperationBody }]);
    const brief = briefFor(dated);
    expect(brief.deadline).toBe("Saturday");
    expect(brief.must).toEqual(briefFor(state).must);
    const ctx = chapterContext(dated, brief, bare, [], "", false);
    expect(writerPrompt(ctx).prompt).toContain("Deadline: Saturday. State that weekday where the deadline matters.\n");
    expect(scenePrompt({ ...ctx, brief: { ...brief, scenes: SCENES } }, 1, [], []).prompt).toContain("Deadline: Saturday. State that weekday where the deadline matters.\n");
    for (const mode of ["strict", "lenient"] as const) {
      expect(gradePrompt(mode).render({ brief, text: "Text.", focus: "Hester Dunn" })).toContain("check that the chapter states Saturday where the deadline matters, against the brief.");
    }
    expect(sentFor(dated, brief).writer).not.toEqual(BEFORE_DEADLINE.writer);
  });
});

describe("what the writer and the strict grader are told", () => {
  const state = replayStory([{ id: randomUUID(), seq: 1, actor: "t", body: { kind: "story.start", plan: PLAN, settings: SETTINGS } as StoryOperationBody }]);
  const world = { id: "w", name: "w", rating: null, profile: [], voice: [], characters: [], places: [], anchor: { text: cadenceText({ dialogue: 47, sentenceMean: 20.7, noDialogueCap: 600 }), passages: ["b/1/p1"] } };

  it("sends the anchor passage, the cap on narration and who knows what, and says to open inside the scene", () => {
    const ctx = { ...chapterContext(state, briefFor(state), world, [], "", false, ["The anchor passage."]), knowledge: ["Mr. Hurd believes: Ned let the thief in."] };
    const { prompt, system, version } = writerPrompt(ctx);
    expect(prompt).not.toContain("of its words are speech");
    expect(prompt).toContain("break it with a line of speech");
    expect(prompt).toMatch(/<prose_anchor>\nThe anchor passage\.\n<\/prose_anchor>/);
    expect(prompt).toContain("<who_knows_what>");
    expect(system).toContain("Open inside the scene");
    expect(version).toBeGreaterThanOrEqual(10);
  });

  it("makes head-hopping a strict failure, named for the focal character", () => {
    const strict = gradePrompt("strict");
    expect(strict.system).toContain("Head-hopping fails the chapter");
    expect(strict.render({ brief: briefFor(state), text: "Text.", focus: "Hester Dunn" })).toContain("Focal character: ");
    expect(strict.version).toBeGreaterThanOrEqual(2);
  });
});

describe("the craft writer and scene prompts of a genre version 3 story", () => {
  const state = replayStory([{ id: randomUUID(), seq: 1, actor: "t", body: { kind: "story.start", plan: PLAN, settings: SETTINGS } as StoryOperationBody }]);
  const brief: Brief = {
    ...briefFor(state),
    protagonist: {
      name: "Hester Dunn",
      stakes: "A household's living.",
      throughline: { want: "To learn who altered the account.", personalStake: "Her post.", opposition: "The partner.", change: "She goes over his head." },
      turns: [{ event: "The ledger is found.", situationChange: "She holds the proof.", viewpointWant: "To keep it.", obstacle: "The clerk.", characterSubtext: [] }],
      externalWant: "To find who altered the account before the hearing.",
      personalWant: "To be trusted without having to beg for it.",
      fear: "Being turned away with nowhere to go.",
      contradiction: "She asks for help, then hides the evidence.",
      vulnerability: "Her brother's fees depend on her keeping the post.",
    },
  };
  const craft = (genreId: string) => ({ ...chapterContext(state, brief, bare, [], "", false), genreId, genreVersion: 3 });

  it("keeps the repetition rule in the writer's and the scene writer's instructions", () => {
    const scene = scenePrompt({ ...craft("mystery"), brief: { ...brief, scenes: SCENES } }, 2, [["Morgan asked for the record."]], []);

    for (const system of [writerPrompt(craft("mystery")).system, scene.system]) {
      expect(system).toContain("A recurring line, object or subject returns only when its meaning changes.");
      expect(system).toContain("Do not describe different people with the same sentence template.");
    }
    expect(scene.prompt).toContain("Do not repeat it unless the recurrence changes its meaning");
  });

  it("gives each genre its own voice example and never the other genre's", () => {
    const mystery = writerPrompt(craft("mystery")).system;
    const romance = writerPrompt(craft("romance")).system;

    expect(mystery).toContain("Original mystery voice example");
    expect(mystery).toContain("The letter lay under the ash.");
    expect(mystery).not.toContain("He moved the chair closer.");
    expect(romance).toContain("Original romance voice example");
    expect(romance).toContain("He moved the chair closer.");
    expect(romance).not.toContain("The letter lay under the ash.");
  });

  it("keeps the sentence-level polish rule in both paragraph rewrite prompts", () => {
    for (const { system } of [rewritePrompt, rewriteTellingPrompt]) {
      expect(system).toContain(
        "Change only the sentences that hold a listed phrase: every other sentence stays exactly as written, character for character, or the rewrite is refused.",
      );
    }
  });
});
