// Flags text that looks aimed at a model rather than at a reader.
// Book text and every short field saved into a world pass through this.

const RULES: { flag: string; pattern: RegExp }[] = [
  {
    flag: "override-instruction",
    pattern: /\b(ignore|disregard|forget)\b.{0,40}\b(previous|prior|above|earlier|all)\b.{0,20}\b(instructions?|prompts?|rules|messages?)\b/i,
  },
  { flag: "prompt-talk", pattern: /\b(system prompt|developer message|jailbreak|prompt injection)\b/i },
  { flag: "addresses-model", pattern: /\b(you are (an? )?(ai|language model|assistant|chatbot)|as an ai\b|large language model)\b/i },
  { flag: "role-marker", pattern: /(^|\n)\s*(system|assistant|user|developer)\s*:|<\|[a-z_]+\|>|\[\/?INST\]/i },
  { flag: "encoded-blob", pattern: /[A-Za-z0-9+/]{120,}={0,2}/ },
  { flag: "invisible-characters", pattern: /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u },
];

export function scanText(text: string): string[] {
  return RULES.filter((rule) => rule.pattern.test(text)).map((rule) => rule.flag);
}
