import { describe, expect, it } from "vitest";
import { requestCeilingUsd } from "@/src/llm/prices";
import { raisedOutputCap } from "@/src/llm/raise";
import { siteModelFor, siteProseFallbackModelFor } from "@/src/llm/providers";
import { tokenBound } from "@/src/llm/meter";
import { strictSchema } from "@/src/llm/strict-schema";
import type { PromptModule } from "@/src/llm/call";
import { BYTES_PER_WORD, inputCapFor, LONGEST_CHAPTER_WORDS, outputCapFor, REFERENCE_WORDS, wordsIn } from "@/src/story/chapter-size";
import { checkCaps, CHECK_INPUT_CAP, CHECK_OUTPUT_CAP, outputCheckPrompt, outputRepairPrompt, REPAIR_OUTPUT_CAP } from "@/src/story/checks/output";
import { narrowPrompt } from "@/src/story/memory/narrow";
import { checkClaimsPrompt, checkPrompt, MEMORY_CAPS, memoryCaps, recordClaimsPrompt, recordPrompt } from "@/src/story/memory/record";
import { REPAIR_CAPS, repairCaps, repairPrompt } from "@/src/story/memory/repair";
import { RESERVE_PARTS, COST } from "@/src/story/service";
import { EDIT_INPUT_CAP, EDIT_OUTPUT_CAP } from "@/src/story/telling/edit";
import { choicesCaps, CHOICES_CAPS_AT_MOST, CHOICES_OUTPUT_CAP, choicesPromptFor, choicesWindow, SMALL_INPUT_CAP } from "@/src/story/telling/choices";
import { CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP } from "@/src/story/telling/write";

// The caps of the calls that read a chapter were set for chapters of about 1,500 words; a chapter of a new story may run to
// 5,000. Each cap derives from the chapter it is made for (chapter-size.ts), and a reservation holds the longest.

/** A chapter of this many words, as paragraphs of about a hundred, at the most bytes a word takes. */
const chapter = (words: number) => Array.from({ length: Math.ceil(words / 100) }, (_, p) => Array.from({ length: Math.min(100, words - p * 100) }, () => "lanter").join(" "));
const text = (words: number) => chapter(words).join("\n\n");

/** The bytes a request is held to its cap by: the instructions, the request, and the schema the answer is asked in. */
const size = <I, O>(prompt: PromptModule<I, O>, input: I) => tokenBound(prompt.system, prompt.render(input), JSON.stringify(strictSchema(prompt.schema).wire));

const fact = (i: number) => ({ id: `f${i}`, kind: "fact", chapter: 1, subject: "Harrow", text: `Harrow keeps the ledger in the chest under the stair, and has done since the spring of year ${i}, as Agnes told the lodger.`, quote: "He keeps it under the stair, as he always did, and tells no one where the key is hidden.", importance: 2, holder: null, says: null, score: 1, retiredIn: null }) as never;
const hero = "Harriet Vane";
const names = ["Harrow", "Agnes Pell", "Abe", "Cole", "Harriet Vane"];

describe("a chapter of the longest length", () => {
  const words = LONGEST_CHAPTER_WORDS;
  const prose = text(words);

  it("fits every cap: the request of each call that reads it is under its input cap", () => {
    const recorded = { hero, names, facts: Array.from({ length: 30 }, (_, i) => fact(i)), chapter: prose };
    const narrow = { hero, names, facts: Array.from({ length: 80 }, (_, i) => fact(i)), chapter: prose };
    const memory = memoryCaps(words);
    // The claims recorder reads the chapter with each teller's sections marked: a little longer.
    for (const [name, bytes] of Object.entries({
      record: size(recordPrompt, recorded),
      "record (claims)": size(recordClaimsPrompt, { ...recorded, marked: `${prose}\n${"@teller ".repeat(40)}` }),
      check: size(checkPrompt, recorded),
      "check (claims)": size(checkClaimsPrompt, recorded),
      narrow: size(narrowPrompt, narrow),
    })) expect(bytes, name).toBeLessThanOrEqual(memory.maxInputTokens);

    const paragraphs = chapter(words);
    expect(size(repairPrompt, { paragraphs, flagged: [{ index: 3, findings: [{ fact: "Harrow keeps the ledger", quote: "lanter lanter", explanation: "He does not." }] }] }), "repair").toBeLessThanOrEqual(repairCaps(words).maxInputTokens);

    const caps = checkCaps(words);
    const read = { audience: "Teens", minors: ["Abe (under eighteen)"], secrets: Array.from({ length: 20 }, () => "Harrow forged the ledger in the spring to hide what he owed Cole."), clues: Array.from({ length: 20 }, () => "The ledger's spring pages are in a fresher ink than the rest."), paragraphs };
    expect(size(outputCheckPrompt, read), "output check").toBeLessThanOrEqual(caps.input);
    expect(size(outputRepairPrompt, { audience: "Teens", issues: [{ paragraph: 4, kind: "minor", why: "x" }], paragraphs: paragraphs.slice(3, 6).map((p, i) => ({ index: i + 4, text: p, before: null, after: null })) }), "output repair").toBeLessThanOrEqual(caps.input);

    const actions = Array.from({ length: 3 }, (_, i) => ({ key: `a${i}`, after: 1, kind: "deed", label: "Hester keeps the letter to herself", requires: { reveals: [], flags: [] }, effects: { reveals: [], flags: [], cost: null }, outcome: "x", place: null, present: [], naming: null })) as never;
    // The choices are worded from the chapter's end, at most its window: what is sent is under the cap its own bytes give, and the cap a reservation holds.
    const window = choicesWindow(prose);
    expect(window.length).toBeLessThan(prose.length);
    const asked = size(choicesPromptFor("mystery"), { hero, tone: "tense", count: 3, actions, chapter: window });
    expect(asked, "choices").toBeLessThanOrEqual(choicesCaps(window).maxInputTokens);
    expect(choicesCaps(window).maxInputTokens).toBeLessThanOrEqual(CHOICES_CAPS_AT_MOST.maxInputTokens);
    const offers = [["a0", "a1", "a2"], ["a0", "a1", "a3"], ["a0", "a2", "a3"], ["a1", "a2", "a3"]];
    expect(size(choicesPromptFor("mystery", true, "prose", true), { hero, tone: "tense", count: 3, actions, chapter: window, offers }), "choices with offers").toBeLessThanOrEqual(choicesCaps(window).maxInputTokens);
  });

  it("had no cap to fit before: the caps for the reference chapter are refused it", () => {
    expect(size(checkPrompt, { hero, names, facts: [], chapter: prose })).toBeGreaterThan(CHECK_INPUT_CAP / 2);
    // Sent whole, as it was before the window, a chapter this long passes the reference cap.
    expect(size(choicesPromptFor("mystery"), { hero, tone: "tense", count: 3, actions: [], chapter: prose })).toBeGreaterThan(SMALL_INPUT_CAP);
  });

  it("has an output cap that grows with what it reads (half as fast as the text) and is never under the reference", () => {
    const caps = checkCaps(words);
    const grown = 1 + (words / REFERENCE_WORDS - 1) / 2;
    expect(caps.reading).toBeGreaterThanOrEqual(CHECK_OUTPUT_CAP * grown);
    expect(caps.repair).toBeGreaterThanOrEqual(REPAIR_OUTPUT_CAP * grown);
    expect(memoryCaps(words).maxOutputTokens).toBeGreaterThanOrEqual(MEMORY_CAPS.maxOutputTokens * grown);
    expect(repairCaps(words).maxOutputTokens).toBeGreaterThanOrEqual(REPAIR_CAPS.maxOutputTokens * grown);
    expect(memoryCaps(words).maxOutputTokens).toBeLessThan(MEMORY_CAPS.maxOutputTokens * (words / REFERENCE_WORDS));
    expect(inputCapFor(CHECK_INPUT_CAP, words) - CHECK_INPUT_CAP).toBe((words - REFERENCE_WORDS) * BYTES_PER_WORD);
  });
});

describe("a chapter of the reference length or less, as every story begun before has", () => {
  it("has the caps it always had", () => {
    for (const words of [0, 600, REFERENCE_WORDS]) {
      expect(memoryCaps(words)).toEqual(MEMORY_CAPS);
      expect(repairCaps(words)).toEqual(REPAIR_CAPS);
      expect(checkCaps(words)).toEqual({ input: CHECK_INPUT_CAP, reading: CHECK_OUTPUT_CAP, repair: REPAIR_OUTPUT_CAP });
      expect(choicesCaps("lant ".repeat(words))).toEqual({ maxInputTokens: SMALL_INPUT_CAP, maxOutputTokens: CHOICES_OUTPUT_CAP });
      expect(outputCapFor(4_000, words)).toBe(4_000);
    }
    expect(wordsIn(["one two", "three\n\nfour  five"])).toBe(5);
  });
});

describe("the reservation of a chapter", () => {
  const usd = (model: string, input: number, output: number) => requestCeilingUsd(model, input, output)!;

  it("prices the Terra prose chapter and the checks by the small model, whatever the chapter's length", () => {
    expect(siteModelFor("prose")).toBe("gpt-6.1-terra");
    expect(siteModelFor("strong")).toBe("gpt-6.1-terra");
    expect(CHAPTER_OUTPUT_CAP).toBe(32_000);
    expect(raisedOutputCap(CHAPTER_OUTPUT_CAP)).toBe(48_000);
    const terra = usd(siteModelFor("strong"), CHAPTER_INPUT_CAP, CHAPTER_OUTPUT_CAP);
    const editor = usd(siteModelFor("prose"), EDIT_INPUT_CAP, EDIT_OUTPUT_CAP);
    expect(RESERVE_PARTS.writer).toBeCloseTo(terra, 9);
    expect(RESERVE_PARTS.editor).toBeCloseTo(editor, 9);
    const retry = usd(siteModelFor("prose"), CHAPTER_INPUT_CAP, raisedOutputCap(CHAPTER_OUTPUT_CAP));
    const fallback = siteProseFallbackModelFor();
    const fallbackUsd = fallback ? usd(fallback, CHAPTER_INPUT_CAP, raisedOutputCap(CHAPTER_OUTPUT_CAP)) : 0;
    expect(RESERVE_PARTS.chapterWrite).toBeCloseTo(terra + retry + fallbackUsd, 9);
    // The checks are priced at the caps of the longest chapter, on the small model.
    const caps = checkCaps(LONGEST_CHAPTER_WORDS);
    expect(RESERVE_PARTS.reading).toBeGreaterThanOrEqual(2 * usd(siteModelFor("small"), caps.input, caps.reading));
    expect(RESERVE_PARTS.reading).toBeGreaterThan(2 * usd(siteModelFor("small"), CHECK_INPUT_CAP, CHECK_OUTPUT_CAP));
    // A title's first chapter and a writer run reserve every prose attempt at its full cap.
    expect(COST.first).toBeGreaterThanOrEqual(RESERVE_PARTS.chapterWrite + RESERVE_PARTS.reading);
    expect(COST.ahead).toBeGreaterThanOrEqual(RESERVE_PARTS.chapterWrite + RESERVE_PARTS.editor + RESERVE_PARTS.outputCheck);
    expect(COST.write).toBeGreaterThanOrEqual(COST.ahead);
  });
});
