import { MockLanguageModelV4 } from "ai/test";
import type { ChroniclerAnswer } from "@/src/story/chronicler/chronicle";
import { A, B, C, fact, HERO } from "@/eval/golden/agent.chronicler/story";
import type { ModelChoice } from "@/src/llm/providers";

export { A, B, C, fact, HERO, plan, playStory, type Played } from "@/eval/golden/agent.chronicler/story";

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };

/**
 * A model that answers each call with the next object, as the text of a structured answer; `seen` collects the prompts it was sent.
 * `before` runs as each call begins, standing for whatever happens in the world while a model is working.
 */
export function answeringAfter(before: (() => Promise<void>) | null, ...answers: (object | ((prompt: string) => object))[]) {
  let i = 0;
  const seen: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      seen.push(prompt);
      await before?.();
      const next = answers[Math.min(i++, answers.length - 1)];
      const body = typeof next === "function" ? next(options.prompt.map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => ("text" in c ? c.text : "")).join(""))).join("\n")) : next;
      return { content: [{ type: "text" as const, text: JSON.stringify(body) }], finishReason: { unified: "stop" as const, raw: undefined }, usage, warnings: [] };
    },
  });
  return { model, choice: choiceOf(model), seen };
}

export const answering = (...answers: (object | ((prompt: string) => object))[]) => answeringAfter(null, ...answers);

export const choiceOf = (languageModel: MockLanguageModelV4): ModelChoice => ({ provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null, languageModel });

/** The first story of the flow tests, as three chapters on the reader's route, what story memory recorded in them, and what a model proposes of them. */

export const chapters = [
  [`${A.name} knocked twice at the door of the Blue Lantern, and ${B.name} let him in without a word.`, `“${C.name} took the ledger from the shelf,” ${B.name} said to the room, though no one had asked.`],
  [`${A.name} read the entry in his own hand and went white.`, `${B.name} would not look at ${A.name}, and ${HERO} saw it.`],
  [`${C.name} confessed that he had carried the ledger in. ${A.name} sailed with the tide.`],
];
export const facts = {
  1: [
    fact("f1", { kind: "event", subject: A.name, text: `${A.name} came to the Blue Lantern`, importance: 3, quote: `${A.name} knocked twice at the door of the Blue Lantern` }),
    fact("f2", { kind: "detail", subject: C.name, text: `${C.name} took the ledger`, says: B.name, quote: `“${C.name} took the ledger from the shelf,” ${B.name} said to the room` }),
  ],
  2: [
    fact("f3", { kind: "event", subject: B.name, text: `${B.name} turned away from ${A.name}`, importance: 3, quote: `${B.name} would not look at ${A.name}` }),
    fact("f4", { kind: "belief", subject: B.name, holder: B.name, text: "He cannot be trusted", cites: ["f3"], quote: "" }),
  ],
  3: [fact("f5", { kind: "status", subject: C.name, text: `${C.name} confessed`, importance: 3, quote: `${C.name} confessed that he had carried the ledger in` })],
};
export const refs = (prompt: string, name: string) => new RegExp(`(p\\d+): ${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).exec(prompt)?.[1] ?? "p0";
export const placeRef = (prompt: string, name: string) => new RegExp(`(l\\d+): ${name}`).exec(prompt)?.[1] ?? "l0";
export const chronicle = (prompt: string): ChroniclerAnswer => ({
  reasoning: "The turns of the story.",
  facts: [
    { cites: ["f2"], subject: refs(prompt, C.name), link: "located_at", object: placeRef(prompt, "Blue Lantern"), note: "Tench took the ledger from the shelf", ended: false, quote: `${C.name} took the ledger from the shelf` },
    { cites: ["f1"], subject: refs(prompt, A.name), link: "located_at", object: placeRef(prompt, "Blue Lantern"), note: "Harrow came to the Blue Lantern", ended: false, quote: `${A.name} knocked twice at the door of the Blue Lantern` },
  ],
  events: [{ cites: ["f3"], summary: `${B.name} would not look at ${A.name}`, participants: [refs(prompt, B.name), refs(prompt, A.name), refs(prompt, HERO)], place: placeRef(prompt, "Blue Lantern"), quote: `${B.name} would not look at ${A.name}` }],
  bonds: [{ cites: ["f3"], from: refs(prompt, B.name), toward: refs(prompt, A.name), standings: [{ axis: "trust", word: "distrusts" }], summary: "She turns from him", quote: `${B.name} would not look at ${A.name}` }],
  knowledge: [],
  statuses: [{ cites: ["f5"], who: refs(prompt, C.name), text: "has confessed to carrying the ledger in", quote: `${C.name} confessed that he had carried the ledger in` }],
});
