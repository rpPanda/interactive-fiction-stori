import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN, PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { acceptFact, acceptFinding, acceptNarrowFinding, CALLS_PER_JOB, findContradictions, MEMORY_CALLS, MEMORY_CALLS_PER_CHAPTER, RECORDER_EFFORT, recorderChoice } from "@/src/story/memory/record";
import { recall as recallFacts } from "@/src/story/memory/recall";
import { headlessRun, TEMPERAMENTS } from "@/src/story/bots";
import { codeGrade } from "@/src/story/grade";
import { chapterContext } from "@/src/story/telling/context";
import { endsStory } from "@/src/story/telling/write";
import { currentFacts, replayStory, StoryOperationRejected, takeAction, type Fact, type StoryOperation, type StoryOperationBody } from "@/src/story/state";

vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));
vi.mock("@/src/story/memory/recall", async (original) => ({ ...(await original<typeof import("@/src/story/memory/recall")>()), recall: vi.fn() }));

const structuredCall = vi.mocked(callStructured);
const recall = vi.mocked(recallFacts);
const ops = (...bodies: StoryOperationBody[]): StoryOperation[] => bodies.map((body, i) => ({ id: randomUUID(), seq: i + 1, body, actor: "test" }));
const start: StoryOperationBody = { kind: "story.start", plan: PLAN, settings: SETTINGS };
const fact = (id: string, over: Partial<Fact> = {}): Fact => ({
  id,
  subject: "Mr. Josiah Hurd",
  text: "Keeps his day-book in green ink.",
  kind: "detail",
  holder: null,
  cites: [],
  knownToProtagonist: true,
  importance: 2,
  quote: "Hurd closed the day-book.",
  ...over,
});

beforeEach(() => {
  structuredCall.mockReset();
  recall.mockReset();
});

describe("the ledger", () => {
  it("records each chapter once, retires facts that stop being true, and keeps beliefs tied to their facts", () => {
    const state = replayStory(
      ops(
        start,
        { kind: "fact.record", chapter: 1, facts: [fact("f1"), fact("f2", { subject: "Ned Kettle", text: "Works at Hurd's.", kind: "status" })] },
        { kind: "chapter.open", number: 2 },
        { kind: "fact.retire", chapter: 2, id: "f2", by: null },
        { kind: "fact.record", chapter: 2, facts: [fact("f3", { kind: "belief", holder: "Hester Dunn", text: "Ned let the thief in.", cites: ["f1"] })] },
        { kind: "finding.record", chapter: 2, findings: [] },
      ),
    );
    expect(currentFacts(state).map((f) => f.id)).toEqual(["f1", "f3"]);
    expect(state.facts.f2.retiredIn).toBe(2);
    expect(state.recorded).toEqual([1, 2]);
    expect(state.findings[2]).toEqual([]);

    // Facts logged before quotes were kept still replay.
    const legacy = { ...fact("f1"), quote: undefined } as unknown as Fact;
    expect(replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [legacy] })).facts.f1.quote).toBe("");
    const again = () => replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [] }, { kind: "fact.record", chapter: 1, facts: [] }));
    expect(again).toThrow(/already recorded/);
    const looseBelief = () => replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [fact("f1", { kind: "belief", holder: "Hester Dunn" })] }));
    expect(looseBelief).toThrow(StoryOperationRejected);
    const future = () => replayStory(ops(start, { kind: "fact.record", chapter: 2, facts: [] }));
    expect(future).toThrow(/not been reached/);
    const early = () =>
      replayStory(ops(start, { kind: "chapter.open", number: 2 }, { kind: "fact.record", chapter: 2, facts: [fact("f1")] }, { kind: "fact.retire", chapter: 1, id: "f1", by: null }));
    expect(early).toThrow(/cannot be retired/);
    const badCite = () => replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [fact("f1", { cites: ["f9"] })] }));
    expect(badCite).toThrow(/unknown f9/);
  });
});

describe("code's checks on what the recorder and checker propose", () => {
  const names = [SETTINGS.protagonist.name, ...PLAN.cast.map((c) => c.name)];
  const chapter = "Hurd closed the day-book. Outside, the lamplighter Tom Pike went by.";
  const proposed = { quote: "Hurd closed the day-book.", subject: "Hurd", text: "Closed his day-book.", kind: "event" as const, holder: null, cites: ["f1", "f99"], knownToProtagonist: true, importance: 5 };

  it("keeps facts about people the story or the chapter names, with real citations only", () => {
    expect(acceptFact(proposed, "f2", new Set(["f1"]), names, chapter)).toEqual({ ...fact("f2"), subject: "Hurd", text: "Closed his day-book.", kind: "event", cites: ["f1"], importance: 3 });
    expect(acceptFact({ ...proposed, subject: "Tom Pike" }, "f2", new Set(), names, chapter)?.subject).toBe("Tom Pike");
    expect(acceptFact({ ...proposed, subject: "Lady Vane" }, "f2", new Set(), names, chapter)).toBeNull();
    expect(acceptFact({ ...proposed, kind: "belief", holder: "Hester Dunn", cites: ["f99"] }, "f2", new Set(["f1"]), names, chapter)).toBeNull();
    expect(acceptFact({ ...proposed, quote: "Hurd burned the day-book." }, "f2", new Set(), names, chapter)).toBeNull();
    // A fact may restate its evidence, never add a time, number, colour or name to it.
    expect(acceptFact({ ...proposed, text: "Closed his day-book at six." }, "f2", new Set(), names, chapter)).toBeNull();
    expect(acceptFact({ ...proposed, text: "Closed his green day-book." }, "f2", new Set(), names, chapter)).toBeNull();
    expect(acceptFact({ ...proposed, quote: "“Hurd closed the day-book.”" }, "f2", new Set(), names, chapter)?.quote).toBe("Hurd closed the day-book.");
    // The writer gets the chapter's sentence, dialogue marks and attribution included, not the model's copy of it.
    const said = "Rain fell. “I never touched the ledger,” Hurd said. He went out.";
    expect(acceptFact({ ...proposed, quote: "I never touched the ledger", text: "Says he never touched the ledger." }, "f2", new Set(), names, said)?.quote).toBe(
      "“I never touched the ledger,” Hurd said.",
    );
    const long = "Rain fell. “I was out. I never touched the ledger,” Hurd said. He went out.";
    expect(acceptFact({ ...proposed, quote: "I never touched the ledger", text: "Says he never touched the ledger." }, "f2", new Set(), names, long)?.quote).toBe(
      "“I was out. I never touched the ledger,” Hurd said.",
    );
    const ends = "Rain fell. Hurd said, “I never touched the ledger. I was out.” He went out.";
    expect(acceptFact({ ...proposed, quote: "I never touched the ledger", text: "Says he never touched the ledger." }, "f2", new Set(), names, ends)?.quote).toBe(
      "Hurd said, “I never touched the ledger. I was out.”",
    );
    const lie = "Rain fell. “I stole the ledger!” Hurd lied. He went out.";
    expect(acceptFact({ ...proposed, quote: "I stole the ledger!", text: "Said he stole the ledger." }, "f2", new Set(), names, lie)?.quote).toBe("“I stole the ledger!” Hurd lied.");
    const endless = `Hurd said, “${"I was out. ".repeat(50)}I never touched the ledger.”`;
    expect(acceptFact({ ...proposed, quote: "I never touched the ledger", text: "Says he never touched the ledger." }, "f2", new Set(), names, endless)).toBeNull();
    const denied = "Hurd did not steal the ledger.";
    expect(acceptFact({ ...proposed, quote: denied, text: "Stole the ledger." }, "f2", new Set(), names, denied)).toBeNull();
    expect(acceptFact({ ...proposed, quote: denied, text: "Did not steal the ledger." }, "f2", new Set(), names, denied)).not.toBeNull();
    const wound = "Hurd said it was an old wound. Nothing to alarm anyone.";
    expect(acceptFact({ ...proposed, quote: wound, text: "Has an old wound." }, "f2", new Set(), names, wound)).not.toBeNull();
    // The secret check reads the quote as well as the note, as the writer would.
    const hidden = "Hurd closed the day-book over the seal.";
    expect(acceptFact({ ...proposed, quote: hidden }, "f2", new Set(), names, hidden, (t) => t.includes("seal"))).toBeNull();
    // Names with apostrophes and hyphens are matched as text, not as patterns.
    for (const name of ["Mr. O’Brien", "Anne-Marie Hurd", "Hurd (the clerk)"]) {
      expect(() => acceptFact({ ...proposed, subject: name }, "f2", new Set(), [...names, name], chapter)).not.toThrow();
    }
    expect(acceptFact({ ...proposed, subject: "Anne-Marie Hurd" }, "f2", new Set(), [...names, "Anne-Marie Hurd"], chapter)?.subject).toBe("Anne-Marie Hurd");
    const apart = `${chapter}\n\nRain.\n\nIt was late, and the shop was shut for the night.`;
    expect(acceptFact({ ...proposed, quote: "the shop was shut for the night" }, "f2", new Set(), names, apart)).toBeNull();
    expect(acceptFact({ ...proposed, subject: SETTINGS.protagonist.name, quote: "the shop was shut for the night" }, "f2", new Set(), names, apart)).not.toBeNull();
    expect(acceptFact(proposed, "f2", new Set(), names, chapter, (t) => t.includes("day-book"))).toBeNull();
  });

  it("keeps a contradiction only when its fact is current and its quote is in the chapter", () => {
    const state = replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [fact("f1")] }));
    const found = { factId: "f1", quote: "Hurd closed the day-book.", explanation: "x" };
    expect(acceptFinding(found, state, chapter)).toEqual({ kind: "contradiction", ...found });
    expect(acceptFinding({ ...found, quote: "Hurd wrote in blue." }, state, chapter)).toBeNull();
    expect(acceptFinding({ ...found, factId: "f7" }, state, chapter)).toBeNull();
    // A quote shortened with an ellipsis counts when its pieces are in one paragraph, in order.
    expect(acceptFinding({ ...found, quote: "Hurd closed ... Tom Pike went by." }, state, chapter)?.quote).toBe(chapter);
    expect(acceptFinding({ ...found, quote: "Tom Pike ... Hurd closed" }, state, chapter)).toBeNull();
    const two = `Hurd closed the shop.\n\n${chapter}`;
    expect(acceptFinding({ ...found, quote: "Hurd closed ... Tom Pike went by." }, state, two)?.quote).toBe(chapter);
  });
});

describe("the narrow check", () => {
  const said = fact("f1", { subject: "Mrs. Hudson", text: "Mrs. Hudson said the account was square.", quote: "“The account is square,” said Mrs. Hudson." });
  const state = replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [said] }));
  const chapter = "Tench shut the book.\n\n“The account is square,” said Mr. Tench.";
  const found = { factId: "f1", kind: "wrong speaker" as const, quote: "The account is square,” said Mr. Tench.", recordSays: "Mrs. Hudson", chapterSays: "Mr. Tench", explanation: "x" };

  it("keeps words credited to the wrong person only when both people are real and differ", () => {
    expect(acceptNarrowFinding(found, state, chapter)).toEqual({ kind: "contradiction", factId: "f1", quote: found.quote, explanation: "x" });
    expect(acceptNarrowFinding({ ...found, chapterSays: "Mrs. Hudson" }, state, chapter)).toBeNull();
    expect(acceptNarrowFinding({ ...found, chapterSays: "Dr. Watson" }, state, chapter)).toBeNull();
    expect(acceptNarrowFinding({ ...found, recordSays: "Holmes" }, state, chapter)).toBeNull();
    expect(acceptNarrowFinding({ ...found, recordSays: null }, state, chapter)).toBeNull();
    expect(acceptNarrowFinding({ ...found, factId: "f7" }, state, chapter)).toBeNull();
    expect(acceptNarrowFinding({ ...found, quote: "The account is square,” said Mr. Pike." }, state, chapter)).toBeNull();
    // A change off the page needs only a current fact and the chapter's own words.
    const off = { ...found, kind: "off the page" as const, quote: "Tench shut the book.", recordSays: null, chapterSays: null };
    expect(acceptNarrowFinding(off, state, chapter)?.quote).toBe("Tench shut the book.");
  });

  it("is counted in the calls a chapter's memory may make, and two whole jobs still fit under the cap", () => {
    expect(MEMORY_CALLS.structured).toBe(4);
    // A job's most is every structured call on all three routes (two site attempts, one fallback) and every embedding twice.
    expect(CALLS_PER_JOB).toBe(3 * MEMORY_CALLS.structured + 2 * MEMORY_CALLS.embeds);
    expect(2 * CALLS_PER_JOB).toBeLessThanOrEqual(MEMORY_CALLS_PER_CHAPTER);
  });
});

describe("past partial events recalled with a different outcome", () => {
  const cases = [
    {
      fact: fact("f1", {
        subject: "Nell",
        text: "During the flood, the rescue party turned back before reaching the mill.",
        kind: "event",
        quote: "During the flood, the rescue party turned back before reaching the mill.",
      }),
      chapter: "Years later, Nell remembered that flood. The rescue party had reached the mill before dawn.",
      quote: "The rescue party had reached the mill before dawn.",
    },
    {
      fact: fact("f2", {
        subject: "Mara",
        text: "The expedition was abandoned at the lower pass, before anyone reached the summit.",
        kind: "event",
        quote: "The expedition was abandoned at the lower pass, before anyone reached the summit.",
      }),
      chapter: "Mara thought of the first expedition. They had stood together on the summit before turning home.",
      quote: "They had stood together on the summit before turning home.",
    },
    {
      fact: fact("f3", {
        subject: "the choir",
        text: "At the spring fête, the choir sang the closing hymn.",
        kind: "event",
        quote: "At the spring fête, the choir sang the closing hymn.",
      }),
      chapter: "At the harvest fair, the choir sang the opening hymn.",
      quote: null,
    },
  ];

  it("flags two retellings that complete an earlier event, but not a new occasion", async () => {
    structuredCall.mockImplementation(async (_context, prompt, input) => {
      const chapter = (input as { chapter: string }).chapter;
      const scenario = cases.find((candidate) => candidate.chapter === chapter);
      const contradictions =
        prompt.id === "story.memory.check" && scenario?.quote
          ? [{ factId: scenario.fact.id, quote: scenario.quote, explanation: "The recollection changes how the earlier event ended." }]
          : [];
      const output = prompt.id === "story.memory.check" ? { reasoning: "Compare the recalled event with the ledger.", contradictions } : { reasoning: "No narrow finding.", findings: [] };
      return { ok: true, output, callId: "mock", costUsd: 0, attemptIds: ["mock"] } as never;
    });

    for (const scenario of cases) {
      structuredCall.mockClear();
      const state = replayStory(ops(start, { kind: "fact.record", chapter: 1, facts: [scenario.fact] }));
      recall.mockResolvedValueOnce([{ ...scenario.fact, chapter: 1, score: 1 }]);

      const findings = await findContradictions({} as Db, "test-story", state, scenario.chapter, "test-memory-check");

      expect(findings?.map(({ factId, quote }) => ({ factId, quote }))).toEqual(
        scenario.quote ? [{ factId: scenario.fact.id, quote: scenario.quote }] : [],
      );
      expect(structuredCall).toHaveBeenCalledTimes(3);

      const generalRequests = structuredCall.mock.calls.filter(([, prompt]) => prompt.id === "story.memory.check");
      expect(generalRequests).toHaveLength(2);
      for (const [, prompt, input] of generalRequests) {
        const promptModule = prompt as { system: string; render(input: unknown): string };
        const rendered = promptModule.render(input);
        expect(promptModule.system).toContain("event told differently");
        expect(rendered).toContain(scenario.fact.quote);
        expect(rendered).toContain(scenario.chapter);
      }
    }
  });
});

describe("reader bots", () => {
  it("every temperament reads the fixture through all its chapters to an ending, and they do not all end alike", () => {
    const runs = TEMPERAMENTS.map((t) => ({ t, ...headlessRun(PLAN, SETTINGS, t) }));
    for (const r of runs) expect([r.chapters, r.ending === null]).toEqual([PLAN.acts.length, false]);
    expect(new Set(runs.map((r) => r.ending)).size).toBeGreaterThan(1);
    expect(runs.find((r) => r.t === "staller")!.ending).toBe("bittersweet");
    expect(runs.find((r) => r.t === "cruel")!.made[1]).toMatch(/^accuse|green-ink/);
  });
});

describe("code's grading layer", () => {
  const brief = { chapter: { number: 2, of: 3 }, setting: { place: "p", time: "t" }, present: ["Hester Dunn"], must: ["m"], should: [], may: [], mustNot: [], hook: "h", targetWords: 100 };
  const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");

  it("fails a chapter that is far off length, marks an epilogue early, leaves the placeholder or repeats a secret", () => {
    expect(codeGrade(brief, [words(100)], PLAN, false)).toMatchObject({ pass: true, problems: [] });
    expect(codeGrade(brief, [words(20)], PLAN, false).problems[0]).toMatch(/20 words/);
    expect(codeGrade(brief, [words(100), "* * *"], PLAN, false).problems).toContain("an epilogue mark before the last chapter");
    expect(codeGrade(brief, [words(100), "{{protagonist}} left."], PLAN, false).problems).toContain("the protagonist placeholder is in the prose");
    expect(codeGrade(brief, [words(60), PLAN_V2.secrets.means], PLAN, false).problems.some((p) => p.includes("repeats a fixed secret"))).toBe(true);
    expect(codeGrade({ ...brief, chapter: { number: 3, of: 3 } }, [words(100)], PLAN, false).problems).toContain("the last chapter has 0 epilogue marks, not one");
    // Only a last chapter may give the answer, and every last chapter does.
    const last = { ...brief, chapter: { number: 3, of: 3 } };
    expect(codeGrade(last, [words(60), PLAN_V2.secrets.means, "* * *"], PLAN, false).problems.some((p) => p.includes("repeats a fixed secret"))).toBe(true);
    expect(codeGrade(last, [words(60), PLAN_V2.secrets.means, "* * *"], PLAN, true).problems.some((p) => p.includes("repeats a fixed secret"))).toBe(false);
  });
});

describe("the writer's cast sheets", () => {
  it("leave out a sheet that repeats a fixed secret unless the chapter ends the story", () => {
    const plan = { ...PLAN, cast: PLAN.cast.map((c, i) => (i === 0 ? { ...c, sheet: `${c.sheet} ${PLAN_V2.secrets.truth}` } : c)) };
    const state = { ...replayStory(ops(start)), plan };
    const name = plan.cast[0].name;
    const brief = (number: number) => ({ chapter: { number, of: 3 }, setting: { place: "", time: "" }, present: [name], must: [], should: [], may: [], mustNot: [], hook: "", targetWords: 100 });
    const world = { id: "w", name: "w", rating: null, profile: [], voice: [], characters: [], places: [] };
    expect(chapterContext(state, brief(1), world, [], "", false).characters[0].sheet).toBe(name);
    expect(chapterContext(state, brief(3), world, [], "", true).characters[0].sheet).toContain(PLAN_V2.secrets.truth);
  });
});

describe("which chapter may show the answer", () => {
  it("only the chosen branch's last chapter, never a sibling written ahead or a chapter before the last", () => {
    const ended = { ...replayStory(ops(start)), chapter: 3, ending: "dark" as const, chosen: [{ after: 1, action: "a" }, { after: 2, action: "named" }] } as never;
    expect(endsStory(ended, { storyId: "s", number: 3, branch: "named" })).toBe(true);
    expect(endsStory(ended, { storyId: "s", number: 3, branch: "sibling" })).toBe(false);
    const two = takeAction({ ...replayStory(ops(start)) }, "follow-ned");
    expect(endsStory(two, { storyId: "s", number: 2, branch: "follow-ned" })).toBe(false);
    expect(endsStory(two, { storyId: "s", number: 3, branch: "wait-holmes" })).toBe(true);
  });
});

describe("the recorder's reasoning effort", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is asked one step below the site's xhigh, on the site's small model, where the checks keep the site's own", () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    expect(RECORDER_EFFORT).toBe("high");
    expect(recorderChoice()).toMatchObject({ provider: "openai", model: "gpt-6-luna", reasoningEffort: "high" });
  });

  it("holds in a scope that mirrors the site's efforts (an eval, a bot run), and keeps that scope's model and billing owner", async () => {
    const { withKeyScope } = await import("@/src/llm/scope");
    const scope = { owner: "reader-1", provider: "openai" as const, apiKey: "test-key", models: { strong: "gpt-6.1-terra", prose: "gpt-6-luna", small: "gpt-6-luna" }, efforts: { small: "xhigh" } };
    await expect(withKeyScope(scope, async () => recorderChoice())).resolves.toMatchObject({ model: "gpt-6-luna", reasoningEffort: "high", keyOwner: "reader-1" });
  });
});
