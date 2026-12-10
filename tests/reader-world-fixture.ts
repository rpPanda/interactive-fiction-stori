import { MockLanguageModelV4 } from "ai/test";
import type { ModelChoice } from "@/src/llm/providers";

export { A, B, C, fact, HERO, plan, playStory, type Played } from "@/eval/golden/agent.chronicler/story";

const usage = { inputTokens: { total: 1000, noCache: 1000, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 100, text: 100, reasoning: 0 } };

/** A model that answers each call with the next object, as the text of a structured answer; `seen` collects the prompts it was sent. */
export function answering(...answers: (object | ((prompt: string) => object))[]) {
  let i = 0;
  const seen: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      const prompt = JSON.stringify(options.prompt);
      seen.push(prompt);
      const next = answers[Math.min(i++, answers.length - 1)];
      const body = typeof next === "function" ? next(options.prompt.map((m) => (typeof m.content === "string" ? m.content : m.content.map((c) => ("text" in c ? c.text : "")).join(""))).join("\n")) : next;
      return { content: [{ type: "text" as const, text: JSON.stringify(body) }], finishReason: { unified: "stop" as const, raw: undefined }, usage, warnings: [] };
    },
  });
  const choice: ModelChoice = { provider: "openai", model: "gpt-6-luna", reasoningEffort: "low", transport: "openai-compatible", keyOwner: null, languageModel: model };
  return { model, choice, seen };
}
