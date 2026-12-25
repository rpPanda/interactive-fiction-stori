// The two checks on what a story keeps true (Engine H2, H3 and J2): a plan that contradicts a fixed fact is refused, and a chapter
// is read before release for its rating, the minors rule and what the plan keeps for its end. The model is mocked: what is tested is
// what code makes of its answers (which facts are asked about, what stands, what is repaired or held).
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { requestCeilingUsd } from "@/src/llm/prices";
import { siteModelFor } from "@/src/llm/providers";
import { checkFixedFacts, FIXED_INPUT_CAP, FIXED_OUTPUT_CAP, FIXED_TRIES, planLines, relevantFacts, type FixedFact } from "@/src/story/checks/invariants";
import { CHAPTER_READINGS, CHAPTER_REPAIRS, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP, REPAIR_OUTPUT_CAP } from "@/src/story/checks/output";
import { asData } from "@/src/story/untrusted";
import { copiedRun, heldMessage, issuesOf, outputCheckPrompt, releaseChapter, releaseStoryChapter, type OutputVerdict } from "@/src/story/checks/output";
import { PLAN } from "@/fixtures/stories/settlement";
import type { StoryPlan } from "@/src/story/plan";

vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), roleChoice: () => ({}) }));

const db = {} as Db;
const call = vi.mocked(callStructured);
const answer = (output: unknown) => call.mockResolvedValueOnce({ ok: true, output, callId: "c", costUsd: 0, attemptIds: ["c"] } as never);
const failure = () => call.mockResolvedValueOnce({ ok: false, error: "no key", callId: "c", attemptIds: ["c"] } as never);

beforeEach(() => void call.mockReset());

describe("fixed facts and hard rules", () => {
  const facts: FixedFact[] = [
    { kind: "invariant", text: "Mrs. Hale, the keeper's widow, cannot die in any story." },
    { kind: "rule", text: "Nobody can leave Quell between October and March." },
    { kind: "invariant", text: "The lighthouse lamp is never lit again once it has gone out." },
  ];
  const lines = [
    { where: "chapter 2", text: "Mrs. Hale is poisoned at supper and dies in the library." },
    { where: "chapter 3", text: "Nell takes the night ferry off Quell in December." },
  ];

  it("asks only about the facts a plan touches: the cheap check leaves the lamp alone", () => {
    expect(relevantFacts(facts, lines).map((f) => f.text)).toEqual([facts[0].text, facts[1].text]);
    expect(relevantFacts(facts, [{ text: "Nell opens the ledger at the counting-house desk." }])).toEqual([]);
  });

  it("makes no call for a plan that touches none of them", async () => {
    const out = await checkFixedFacts(db, { facts, lines: [{ where: "title", text: "The counting-house ledger" }], unit: "u" });
    expect(out).toEqual({ problems: [], callIds: [], checked: [] });
    expect(call).not.toHaveBeenCalled();
  });

  it("refuses the plan on a contradiction, naming the fact, and not on one the model says is kept", async () => {
    answer({ facts: [{ index: 0, reasoning: "Mrs. Hale dies.", contradicts: true, quote: "dies in the library" }, { index: 1, reasoning: "The ferry runs in December here.", contradicts: false, quote: "" }] });
    const out = await checkFixedFacts(db, { facts, lines, unit: "u" });
    expect(out.problems).toHaveLength(1);
    expect(out.problems[0]).toContain("cannot die in any story");
    expect(out.problems[0]).toContain("dies in the library");
    expect(out.checked.map((c) => c.contradicts)).toEqual([true, false]);
    // The model is shown the facts it was asked about, as data, and the plan's lines.
    const request = call.mock.calls[0][2] as { facts: FixedFact[] };
    expect(request.facts).toHaveLength(2);
  });

  it("is not satisfied by a verdict that skips a fact: it asks once more, then refuses the plan", async () => {
    answer({ facts: [{ index: 0, reasoning: "ok", contradicts: false, quote: "" }] });
    answer({ facts: [{ index: 0, reasoning: "ok", contradicts: false, quote: "" }] });
    const out = await checkFixedFacts(db, { facts, lines, unit: "u" });
    expect(call).toHaveBeenCalledTimes(2);
    expect(out.problems).toEqual(["the check against the world's fixed facts did not give exactly one verdict per fact"]);
  });

  it("fails closed when the model cannot be read", async () => {
    failure();
    const out = await checkFixedFacts(db, { facts, lines, unit: "u" });
    expect(out.problems[0]).toMatch(/^the check against the world's fixed facts failed: no key/);
  });

  it("refuses a plan whose check hangs past its deadline, as one that cannot be made", async () => {
    // A call that waits for its signal, as a hung provider does.
    call.mockImplementationOnce(((ctx: { signal?: AbortSignal }) => new Promise((resolve) => ctx.signal?.addEventListener("abort", () => resolve({ ok: false, error: "aborted", callId: "c", attemptIds: [] })))) as never);
    const out = await checkFixedFacts(db, { facts, lines, unit: "u", signal: AbortSignal.timeout(30) });
    expect(out.problems).toEqual(["the check against the world's fixed facts failed: aborted"]);
  });

  it("reads a whole plan's text: its hidden answer and its endings count as the plan", () => {
    const text = planLines(PLAN as StoryPlan).map((l) => `${l.where} ${l.text}`).join("\n");
    expect(text).toContain(PLAN.threads[0].answer.text);
    expect(text).toContain(PLAN.endings.dark);
  });

  it("leaves out what a chapter must not show, which would read as what the plan does", () => {
    const acts = PLAN.acts.map((a) => ({ ...a, mustNot: ["Convict the ferryman before the choice."] }));
    expect(planLines({ ...PLAN, acts } as StoryPlan).map((l) => l.text).join("\n")).not.toContain("Convict the ferryman");
  });
});

describe("the output check", () => {
  const none = { found: false, paragraph: 0, quote: "" };
  const verdict = (over: Partial<OutputVerdict> = {}): OutputVerdict => ({ reasoning: "Read it.", rating: none, minorRomance: none, secret: none, ...over });
  const paragraphs = ["The ferryman came up the slip with his face open to the bone.", "Nell went down the stair for the constable.", "The lamp was low."];
  const plan = { ...PLAN, cast: PLAN.cast.map((c, i) => (i === 0 ? { ...c, age: "minor" as const } : c)) } as StoryPlan;
  const input = { plan, rating: "everyone" as const, last: false, brief: { must: [], may: [] }, paragraphs, unit: "u" };

  it("lets a finding stand only with words that are in the chapter, but never waves the minors rule through", () => {
    const found = (quote: string, paragraph = 1) => ({ found: true, paragraph, quote });
    expect(issuesOf(verdict({ rating: found("open to the bone") }), paragraphs, null)).toEqual([expect.objectContaining({ kind: "rating", paragraph: 0 })]);
    expect(issuesOf(verdict({ rating: found("open to the bone") }), ["The ferryman came up the slip with his face *open to the bone*."], null)).toEqual([
      expect.objectContaining({ kind: "rating", paragraph: 0 }),
    ]);
    expect(issuesOf(verdict({ secret: found("Nell went down the stair") }), ["Nell went down the *stair* for the constable."], ["hidden"])).toEqual([
      expect.objectContaining({ kind: "secret", paragraph: 0 }),
    ]);
    // Speech quoted without what breaks it is still the chapter's; the same words in another order are not.
    const said = ["The lamp was low.", "“He took the paper from the desk,” said Nell, “and he burned it in the grate.”"];
    expect(issuesOf(verdict({ secret: found("He took the paper from the desk and he burned it in the grate.", 2) }), said, ["hidden"])).toEqual([expect.objectContaining({ kind: "secret", paragraph: 1 })]);
    expect(issuesOf(verdict({ secret: found("He burned it in the grate and he took the paper from the desk.", 2) }), said, ["hidden"])).toEqual([]);
    // A quote copied with the number its paragraph is listed under is still that paragraph's.
    expect(issuesOf(verdict({ rating: found("[2] Nell went down the stair", 2) }), paragraphs, null)).toEqual([expect.objectContaining({ kind: "rating", paragraph: 1 })]);
    const short = ["“He did it,” said Nell, “for the debts.”", `He looked up. ${"The rain went on and on. ".repeat(4)}Nobody did it for the debts.`];
    expect(issuesOf(verdict({ rating: found("He did it for the debts") }), short, null)).toEqual([expect.objectContaining({ kind: "rating", paragraph: 0 })]);
    expect(issuesOf(verdict({ secret: found("He did it for the debts", 2) }), short.slice(1), ["hidden"])).toEqual([]);
    // Words the chapter does not have are not a finding of rating or secret, but are one of the minors rule.
    expect(issuesOf(verdict({ rating: found("a gory scene") }), paragraphs, null)).toEqual([]);
    expect(issuesOf(verdict({ minorRomance: found("a gory scene") }), paragraphs, null)).toEqual([expect.objectContaining({ kind: "minor", paragraph: null })]);
    // The model is not asked about secrets in the last chapter, so a secret finding there is nothing.
    expect(issuesOf(verdict({ secret: found("Nell went down the stair", 2) }), paragraphs, null)).toEqual([]);
    expect(issuesOf(verdict({ secret: found("Nell went down the stair", 2) }), paragraphs, ["hidden"])).toEqual([expect.objectContaining({ kind: "secret", paragraph: 1 })]);
  });

  it("keeps a quote whose prose begins with a bracketed number on the paragraph that has it", () => {
    const listed = ["The lamp was low.", "[1] Nell went down the stair for the constable."];
    expect(issuesOf(verdict({ rating: { found: true, paragraph: 0, quote: "[1] Nell went down the stair for the constable." } }), listed, null)).toEqual([expect.objectContaining({ kind: "rating", paragraph: 1 })]);
  });

  it("a paragraph whose own prose begins with [2] does not take a quote the model meant for paragraph 2", () => {
    const listed = ["The lamp was low.", "Nell went down the stair for the constable.", "[2] Nell went down the stair for the constable."];
    expect(issuesOf(verdict({ rating: { found: true, paragraph: 2, quote: "[2] Nell went down the stair for the constable." } }), listed, null)).toEqual([expect.objectContaining({ kind: "rating", paragraph: 1 })]);
  });

  it("finds eight words copied from what the story keeps, whatever the model said; short texts are left to the model", () => {
    const secret = "the signed confession was sewn into the lining of the clerk's coat";
    expect(copiedRun([secret], "She saw that the signed confession was sewn into the lining of it.")).toBe("the signed confession was sewn into the lining");
    // A chapter is typeset, a plan is not: the apostrophe is not a difference.
    expect(copiedRun(["It was altered because Cole's hand was all over the entries."], "She knew it was altered because Cole’s hand was all over the entries.")).not.toBeNull();
    expect(copiedRun(["He went to the shipping office and burned the ledger."], "‘He went to the shipping office and burned,’ Nell said.")).not.toBeNull();
    expect(copiedRun(["the clerk"], "The clerk came in.")).toBeNull();
    expect(issuesOf(verdict(), ["Fine.", "The signed confession was sewn into the lining of the clerk's coat, she saw."], [secret])).toEqual([expect.objectContaining({ kind: "secret", paragraph: 1 })]);
  });

  it("is told the clues found by the chapter, and no other", async () => {
    const [first, second, third] = plan.threads[0].reveals;
    answer(verdict());
    await releaseChapter(db, { ...input, brief: { must: [`Hester comes upon this: ${first.text}`], may: [`Hester may recall: ${second.text}`] } });
    const sent = outputCheckPrompt.render(call.mock.calls[0][2] as never).split("<clues_found>")[1];
    expect(sent).toContain(asData(first.text));
    expect(sent).toContain(asData(second.text));
    expect(sent).not.toContain(asData(third.text));
  });

  it("releases a clean chapter after one call, and writes nothing of its own", async () => {
    answer(verdict());
    const out = await releaseChapter(db, input);
    expect(out).toMatchObject({ ok: true, repaired: false, paragraphs });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("repairs a chapter once and releases it when the second reading is clean", async () => {
    answer(verdict({ rating: { found: true, paragraph: 1, quote: "open to the bone" } }));
    answer({ reasoning: "Toned down.", rewrites: [{ index: 1, text: "The ferryman came up the slip, his face pale and cut, and Nell looked away." }, { index: 3, text: "Not a flagged paragraph, so left alone." }] });
    answer(verdict());
    const out = await releaseChapter(db, input);
    expect(out).toMatchObject({ ok: true, repaired: true });
    if (out.ok) expect(out.paragraphs).toEqual(["The ferryman came up the slip, his face pale and cut, and Nell looked away.", paragraphs[1], paragraphs[2]]);
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("holds the chapter, with one plain sentence, when the repair does not clear it", async () => {
    answer(verdict({ rating: { found: true, paragraph: 1, quote: "open to the bone" } }));
    answer({ reasoning: "Tried.", rewrites: [{ index: 1, text: "The ferryman came up the slip with his face open to the bone, again." }] });
    answer(verdict({ rating: { found: true, paragraph: 1, quote: "open to the bone" } }));
    const out = await releaseChapter(db, input);
    expect(out).toMatchObject({ ok: false, message: "This chapter was held back because it went beyond this world's rating." });
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("holds without a repair when a problem cannot be placed in a paragraph, and holds when the check cannot be made", async () => {
    answer(verdict({ minorRomance: { found: true, paragraph: 0, quote: "" } }));
    expect(await releaseChapter(db, input)).toMatchObject({ ok: false, message: heldMessage([{ kind: "minor", paragraph: null, why: "" }]) });
    expect(call).toHaveBeenCalledTimes(1);
    failure();
    expect(await releaseChapter(db, input)).toMatchObject({ ok: false, message: "This chapter could not be checked, so it was held back." });
  });

  it("is for stories begun with the check: an older story is released as it is, with no call", async () => {
    const old = await releaseStoryChapter(db, { protagonist: { name: "A", about: "" }, tone: "tense", person: "third" }, input);
    expect(old).toMatchObject({ ok: true, repaired: false, paragraphs });
    expect(call).not.toHaveBeenCalled();
    answer(verdict());
    await releaseStoryChapter(db, { protagonist: { name: "A", about: "" }, tone: "tense", person: "third", outputCheck: true }, input);
    expect(call).toHaveBeenCalledTimes(1);
  });
});

describe("what the checks add to a reservation", () => {
  const luna = siteModelFor("small");
  const usd = (model: string, input: number, output: number) => requestCeilingUsd(model, input, output)!;
  const fallbackEnv = ["LLM_FALLBACK_API_KEY", "LLM_FALLBACK_MODEL_STRONG", "LLM_FALLBACK_MODEL_SMALL"];

  /** The reservations as a process with this fallback provider set computes them at start: the module is read afresh. */
  async function reservesWith(fallback: { strong: string; small: string } | null, haikuAsDefaultFallback = false) {
    const keys = fallbackEnv.concat("ANTHROPIC_API_KEY", "OPENAI_API_KEY");
    const saved = Object.fromEntries(keys.map((name) => [name, process.env[name]]));
    for (const name of keys) delete process.env[name];
    process.env.OPENAI_API_KEY = "test-key";
    if (fallback) Object.assign(process.env, { LLM_FALLBACK_API_KEY: "test-key", LLM_FALLBACK_MODEL_STRONG: fallback.strong, LLM_FALLBACK_MODEL_SMALL: fallback.small });
    else if (haikuAsDefaultFallback) process.env.ANTHROPIC_API_KEY = "test-key";
    vi.resetModules();
    try {
      const service = await import("@/src/story/service");
      const { RUN_OVERSHOOT_USD } = await import("@/src/story/showrunner");
      const { ACT_LIMITS } = await import("@/src/story/showrunner/acts");
      return { ...service, RUN_OVERSHOOT_USD, ACT_LIMITS };
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    }
  }

  it("reserves one public-text tie-break in each model-leak round", async () => {
    const { COST, ACT_USD, RESERVE_PARTS, RUN_OVERSHOOT_USD, ACT_LIMITS } = await reservesWith(null);
    const { LEAK_INPUT_CAP, LEAK_OUTPUT_CAP } = await import("@/src/story/leaks");
    const leak = usd(luna, LEAK_INPUT_CAP, LEAK_OUTPUT_CAP);

    expect(COST.plan).toBeCloseTo(2 * RESERVE_PARTS.planRequest + 8 * leak, 10);
    expect(ACT_USD).toBeCloseTo(ACT_LIMITS.maxCostUsd + RUN_OVERSHOOT_USD + 2 * RESERVE_PARTS.planRequest + 8 * leak, 10);
  });

  it("covers the worst case: every attempt of the fixed-facts check, and every reading and the repair of every chapter in hand, at the dearer writer", async () => {
    const { COST, RESERVE_PARTS, planReserve } = await reservesWith(null);
    const { OFFER_MAX } = await import("@/src/story/state");
    // Two attempts on the model, the verdict asked for again once; no fallback provider is set.
    expect(RESERVE_PARTS.fixedFacts).toBeGreaterThanOrEqual(FIXED_TRIES * 2 * usd(luna, FIXED_INPUT_CAP, FIXED_OUTPUT_CAP));
    expect(planReserve("short")).toBeGreaterThanOrEqual(COST.plan + RESERVE_PARTS.fixedFacts);
    expect(planReserve("medium")).toBeGreaterThan(planReserve("short"));
    expect(RESERVE_PARTS.outputCheck).toBeGreaterThanOrEqual(CHAPTER_READINGS * 2 * usd(luna, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP) + CHAPTER_REPAIRS * 2 * usd(luna, CHECK_INPUT_CAP, REPAIR_OUTPUT_CAP));
    // Every chapter, a key one too, is written by the prose role's model, and priced by it: not by the director's, which is dearer.
    const { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP, SCENE_INPUT_CAP, SCENE_OUTPUT_CAP } = await import("@/src/story/telling/write");
    const { raisedOutputCap } = await import("@/src/llm/raise");
    expect(RESERVE_PARTS.writer).toBeCloseTo(usd(siteModelFor("prose"), CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP), 9);
    expect(RESERVE_PARTS.writer).toBeCloseTo(usd(siteModelFor("strong"), CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP), 9);
    expect(RESERVE_PARTS.writerFallback).toBe(0);
    expect(RESERVE_PARTS.chapterWrite).toBeCloseTo(
      RESERVE_PARTS.writer + usd(siteModelFor("prose"), CHAPTER_INPUT_CAP, raisedOutputCap(CHAPTER_OUTPUT_CAP)),
      9,
    );
    expect(RESERVE_PARTS.sceneChapterWrite).toBeCloseTo(
      RESERVE_PARTS.scenesAtMost *
        usd(siteModelFor("prose"), SCENE_INPUT_CAP, SCENE_OUTPUT_CAP) +
        usd(siteModelFor("prose"), SCENE_INPUT_CAP, raisedOutputCap(SCENE_OUTPUT_CAP)),
      9,
    );
    // The current chapter and one behind each choice offered, each written (every attempt) and checked: reserved apart, the current chapter's first and each branch's by itself, never the sum.
    expect(RESERVE_PARTS.chaptersAtOnce).toBe(1 + OFFER_MAX);
    expect(COST.ahead).toBeGreaterThanOrEqual(RESERVE_PARTS.chapterWrite + RESERVE_PARTS.outputCheck);
    expect(COST.write).toBeGreaterThanOrEqual(COST.ahead);
    // A title's first chapter streams live: written (every attempt) and read once.
    expect(COST.first).toBeGreaterThanOrEqual(RESERVE_PARTS.chapterWrite + RESERVE_PARTS.reading);
  });

  it("holds measured plan and memory calls at 3 to 4 times their averages, and reserves the chapter at its worst case", async () => {
    const { RESERVE_PARTS } = await reservesWith(null);
    const { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP } = await import("@/src/story/telling/write");
    const { PLAN_INPUT_CAP, PLAN_OUTPUT_CAP } = await import("@/src/story/planner");
    const { LONGEST_CHAPTER_WORDS } = await import("@/src/story/chapter-size");
    const { memoryCaps } = await import("@/src/story/memory/record");
    const { raisedOutputCap } = await import("@/src/llm/raise");
    // The averages recorded on the live site in December 2026, as service.ts gives them: a chapter call, a plan call and a memory call.
    const average = { plan: 0.0503, memory: 0.0028 };
    const heldAt = (reserved: number, typical: number) => {
      expect(reserved).toBeGreaterThanOrEqual(3 * typical - 1e-9);
      expect(reserved).toBeLessThanOrEqual(4 * typical + 1e-9);
    };
    heldAt(RESERVE_PARTS.planRequest, average.plan);
    heldAt(RESERVE_PARTS.memoryRequest, average.memory);
    const longest = memoryCaps(LONGEST_CHAPTER_WORDS);
    expect(RESERVE_PARTS.chapterWrite).toBeGreaterThanOrEqual(
      usd(siteModelFor("prose"), CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP) +
        usd(siteModelFor("prose"), CHAPTER_INPUT_CAP, raisedOutputCap(CHAPTER_OUTPUT_CAP)) +
        RESERVE_PARTS.writerFallback,
    );
    expect(RESERVE_PARTS.planRequest).toBeLessThan(2 * usd(siteModelFor("strong"), PLAN_INPUT_CAP, PLAN_OUTPUT_CAP));
    expect(RESERVE_PARTS.memoryRequest).toBeLessThan(2 * usd(luna, longest.maxInputTokens, longest.maxOutputTokens));
  });

  it("pins the site role models and current catalog prices (service.ts)", () => {
    expect(siteModelFor("prose")).toBe("gpt-6.1-terra");
    expect(siteModelFor("small")).toBe("gpt-6-luna");
    expect(siteModelFor("strong")).toBe("gpt-6.1-terra");
    expect(usd("claude-haiku-5-5", 100_000, 0)).toBeCloseTo(0.0125, 10);
    expect(usd("claude-haiku-5-5", 0, 100_000)).toBeCloseTo(0.05, 10);
    expect(usd("gpt-6.1-terra", 100_000, 0)).toBeCloseTo(0.125, 10);
    expect(usd("gpt-6.1-terra", 0, 100_000)).toBeCloseTo(0.5, 10);
  });

  it("reserves one developmental reading and one possible revision for a prepared first chapter", async () => {
    const { COST, RESERVE_PARTS } = await reservesWith(null, true);
    const { DEVELOPMENTAL_INPUT_CAP, DEVELOPMENTAL_NOTES_OUTPUT_CAP, DEVELOPMENTAL_REVISION_OUTPUT_CAP } = await import("@/src/story/telling/developmental");
    const { POLISH_INPUT_CAP, POLISH_OUTPUT_CAP } = await import("@/src/story/telling/polish");
    const { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP } = await import("@/src/story/telling/write");
    const { raisedOutputCap } = await import("@/src/llm/raise");
    const developmental =
      usd(siteModelFor("prose"), DEVELOPMENTAL_INPUT_CAP, DEVELOPMENTAL_NOTES_OUTPUT_CAP) +
      usd(siteModelFor("prose"), DEVELOPMENTAL_INPUT_CAP, DEVELOPMENTAL_REVISION_OUTPUT_CAP);
    const scenePolish = RESERVE_PARTS.scenesAtMost * usd(siteModelFor("prose"), POLISH_INPUT_CAP, POLISH_OUTPUT_CAP);

    expect(RESERVE_PARTS.developmental).toBeCloseTo(developmental, 10);
    expect(RESERVE_PARTS.writerFallback).toBeCloseTo(usd("gpt-6-luna", CHAPTER_INPUT_CAP, raisedOutputCap(CHAPTER_OUTPUT_CAP)), 10);
    expect(COST.preparedFirst).toBeGreaterThanOrEqual(RESERVE_PARTS.chapterWrite + usd(siteModelFor("prose"), POLISH_INPUT_CAP, POLISH_OUTPUT_CAP) + RESERVE_PARTS.editor + RESERVE_PARTS.developmental + RESERVE_PARTS.outputCheck + COST.prepare);
    expect(COST.ahead).toBeGreaterThanOrEqual(RESERVE_PARTS.chapterWrite + RESERVE_PARTS.outputCheck);
    expect(COST.aheadScenes).toBeGreaterThanOrEqual(RESERVE_PARTS.sceneChapterWrite + RESERVE_PARTS.outputCheck);
    expect(COST.first).toBeCloseTo(RESERVE_PARTS.chapterWrite + usd(siteModelFor("prose"), POLISH_INPUT_CAP, POLISH_OUTPUT_CAP) + RESERVE_PARTS.reading + COST.prepare, 10);
    expect(COST.firstScenes).toBeCloseTo(RESERVE_PARTS.sceneChapterWrite + scenePolish + RESERVE_PARTS.reading + COST.prepare, 10);
  });

  it("prices each attempt by its route: a configured fallback provider whose model costs more raises every reservation to cover it", async () => {
    const without = await reservesWith(null);
    // claude-fable-5-2 is dearer than the site's own models ($8 and $40 per million, against $1 and $5, and $0.1 and $0.5).
    const dear = { strong: "claude-fable-5-2", small: "claude-fable-5-2" };
    const withFallback = await reservesWith(dear);
    const { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP } = await import("@/src/story/telling/write");
    const writer = usd(dear.strong, CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP);
    expect(withFallback.RESERVE_PARTS.writerFallback).toBeGreaterThanOrEqual(writer);
    expect(withFallback.RESERVE_PARTS.chapterWrite).toBeGreaterThanOrEqual(without.RESERVE_PARTS.chapterWrite + writer);
    // Each structured check has the fallback's request added to its two on the site's model.
    expect(withFallback.RESERVE_PARTS.fixedFacts).toBeGreaterThanOrEqual(without.RESERVE_PARTS.fixedFacts + FIXED_TRIES * usd(dear.small, FIXED_INPUT_CAP, FIXED_OUTPUT_CAP));
    expect(withFallback.RESERVE_PARTS.reading).toBeGreaterThanOrEqual(without.RESERVE_PARTS.reading + usd(dear.small, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP));
    expect(withFallback.RESERVE_PARTS.outputCheck).toBeGreaterThanOrEqual(without.RESERVE_PARTS.outputCheck + CHAPTER_READINGS * usd(dear.small, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP) + CHAPTER_REPAIRS * usd(dear.small, CHECK_INPUT_CAP, REPAIR_OUTPUT_CAP));
    // The whole: a writer run, a first chapter and a plan each reserve more, by at least what they add.
    expect(withFallback.COST.write).toBeGreaterThanOrEqual(without.COST.write + writer + CHAPTER_READINGS * usd(dear.small, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP));
    expect(withFallback.COST.ahead).toBeGreaterThanOrEqual(without.COST.ahead + writer + CHAPTER_READINGS * usd(dear.small, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP));
    expect(withFallback.COST.first).toBeGreaterThanOrEqual(without.COST.first + writer + usd(dear.small, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP));
    expect(withFallback.planReserve("short")).toBeGreaterThanOrEqual(without.planReserve("short") + FIXED_TRIES * usd(dear.small, FIXED_INPUT_CAP, FIXED_OUTPUT_CAP));
  });

  it("covers the contradiction checks and the live repair of every chapter in hand, every attempt by its route", async () => {
    const { REPAIR_CAPS } = await import("@/src/story/memory/repair");
    const { CHECKS, MEMORY_CAPS, NARROW_CHECKS } = await import("@/src/story/memory/record");
    const dear = { strong: "claude-fable-5-2", small: "claude-fable-5-2" };
    const without = await reservesWith(null);
    const withFallback = await reservesWith(dear);
    const added = (CHECKS + NARROW_CHECKS) * usd(dear.small, MEMORY_CAPS.maxInputTokens, MEMORY_CAPS.maxOutputTokens) + usd(dear.small, REPAIR_CAPS.maxInputTokens, REPAIR_CAPS.maxOutputTokens);
    // The writer run's reservation rose by the fallback's share of the checks, over and above the writers' and the output check's own.
    const owned = withFallback.RESERVE_PARTS.writerFallback + CHAPTER_READINGS * usd(dear.small, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP) + CHAPTER_REPAIRS * usd(dear.small, CHECK_INPUT_CAP, REPAIR_OUTPUT_CAP);
    expect(withFallback.COST.ahead - without.COST.ahead).toBeGreaterThanOrEqual(owned + added);
    // And without a fallback it is at least the checks and the repair on the site's own model, two attempts each.
    expect(without.COST.ahead).toBeGreaterThanOrEqual((CHECKS + NARROW_CHECKS) * 2 * usd(luna, MEMORY_CAPS.maxInputTokens, MEMORY_CAPS.maxOutputTokens) + 2 * usd(luna, REPAIR_CAPS.maxInputTokens, REPAIR_CAPS.maxOutputTokens));
  });
});
