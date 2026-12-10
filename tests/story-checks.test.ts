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
import { copiedRun, heldMessage, issuesOf, releaseChapter, releaseStoryChapter, type OutputVerdict } from "@/src/story/checks/output";
import { PLAN } from "@/fixtures/stories/settlement";
import type { StoryPlan } from "@/src/story/plan";

vi.mock("@/src/llm/call", async (original) => ({ ...(await original<typeof import("@/src/llm/call")>()), callStructured: vi.fn() }));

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
});

describe("the output check", () => {
  const none = { found: false, paragraph: 0, quote: "" };
  const verdict = (over: Partial<OutputVerdict> = {}): OutputVerdict => ({ reasoning: "Read it.", rating: none, minorRomance: none, secret: none, ...over });
  const paragraphs = ["The ferryman came up the slip with his face open to the bone.", "Nell went down the stair for the constable.", "The lamp was low."];
  const plan = { ...PLAN, cast: PLAN.cast.map((c, i) => (i === 0 ? { ...c, age: "minor" as const } : c)) } as StoryPlan;
  const input = { plan, rating: "everyone" as const, last: false, paragraphs, unit: "u" };

  it("lets a finding stand only with words that are in the chapter, but never waves the minors rule through", () => {
    const found = (quote: string, paragraph = 1) => ({ found: true, paragraph, quote });
    expect(issuesOf(verdict({ rating: found("open to the bone") }), paragraphs, null)).toEqual([expect.objectContaining({ kind: "rating", paragraph: 0 })]);
    // Words the chapter does not have are not a finding of rating or secret, but are one of the minors rule.
    expect(issuesOf(verdict({ rating: found("a gory scene") }), paragraphs, null)).toEqual([]);
    expect(issuesOf(verdict({ minorRomance: found("a gory scene") }), paragraphs, null)).toEqual([expect.objectContaining({ kind: "minor", paragraph: null })]);
    // The model is not asked about secrets in the last chapter, so a secret finding there is nothing.
    expect(issuesOf(verdict({ secret: found("Nell went down the stair", 2) }), paragraphs, null)).toEqual([]);
    expect(issuesOf(verdict({ secret: found("Nell went down the stair", 2) }), paragraphs, ["hidden"])).toEqual([expect.objectContaining({ kind: "secret", paragraph: 1 })]);
  });

  it("finds eight words copied from what the story keeps, whatever the model said; short texts are left to the model", () => {
    const secret = "the signed confession was sewn into the lining of the clerk's coat";
    expect(copiedRun([secret], "She saw that the signed confession was sewn into the lining of it.")).toBe("the signed confession was sewn into the lining");
    expect(copiedRun(["the clerk"], "The clerk came in.")).toBeNull();
    expect(issuesOf(verdict(), ["Fine.", "The signed confession was sewn into the lining of the clerk's coat, she saw."], [secret])).toEqual([expect.objectContaining({ kind: "secret", paragraph: 1 })]);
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
  it("covers the worst case: every attempt of the fixed-facts check, and every reading and the repair of every chapter in hand, at the dearer writer", async () => {
    const { COST, RESERVE_PARTS, planReserve } = await import("@/src/story/service");
    const { OFFER_MAX } = await import("@/src/story/state");
    // Three attempts at a request (two on the model, one on the fallback), the verdict asked for again once.
    expect(RESERVE_PARTS.fixedFacts).toBeGreaterThanOrEqual(FIXED_TRIES * 3 * usd(luna, FIXED_INPUT_CAP, FIXED_OUTPUT_CAP));
    expect(planReserve("short")).toBeGreaterThanOrEqual(COST.plan + RESERVE_PARTS.fixedFacts);
    expect(planReserve("medium")).toBeGreaterThan(planReserve("short"));
    expect(RESERVE_PARTS.outputCheck).toBeGreaterThanOrEqual(CHAPTER_READINGS * 3 * usd(luna, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP) + CHAPTER_REPAIRS * 3 * usd(luna, CHECK_INPUT_CAP, REPAIR_OUTPUT_CAP));
    // A key chapter is written by the strong model: no chapter is priced under it.
    const { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP } = await import("@/src/story/telling/write");
    expect(RESERVE_PARTS.writer).toBeGreaterThanOrEqual(usd(siteModelFor("strong"), CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP));
    expect(RESERVE_PARTS.writer).toBeGreaterThanOrEqual(usd(siteModelFor("prose"), CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP));
    // The current chapter and one behind each choice offered, each written (every attempt) and checked.
    expect(RESERVE_PARTS.chaptersAtOnce).toBe(1 + OFFER_MAX);
    expect(COST.write).toBeGreaterThanOrEqual(RESERVE_PARTS.chaptersAtOnce * (RESERVE_PARTS.writerAttempts * RESERVE_PARTS.writer + RESERVE_PARTS.outputCheck));
    // A title's first chapter streams live: written (every attempt) and read once.
    expect(COST.first).toBeGreaterThanOrEqual(RESERVE_PARTS.writerAttempts * RESERVE_PARTS.writer + RESERVE_PARTS.reading);
  });
});
