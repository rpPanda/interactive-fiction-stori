// Phrases that mark machine-written fiction. Readers learn to spot them and stop trusting the book, so the
// sameness check (plan/story-creator.md, "Quality passes") finds them in code and the polish pass rewrites them.
const STOCK: { label: string; pattern: RegExp }[] = [
  { label: "a testament to", pattern: /\ba testament to\b/gi },
  { label: "the weight of …", pattern: /\bthe (?:full )?weight of (?:it|the|his|her|their|what|those|that|this|years|words)\b/gi },
  { label: "a shiver ran down …", pattern: /\b(?:a )?shiver (?:ran|crept|went) (?:down|up|through)\b/gi },
  { label: "barely above a whisper", pattern: /\bbarely (?:above|more than) a whisper\b/gi },
  { label: "breath she didn't know she was holding", pattern: /\bbreath (?:s?he|you|I) (?:didn't|did not) know\b/gi },
  { label: "the silence stretched", pattern: /\b(?:the )?silence (?:stretched|hung|settled|thickened|lengthened)\b/gi },
  { label: "the air was thick with", pattern: /\bair (?:was |hung )?(?:thick|heavy) with\b/gi },
  { label: "something shifted", pattern: /\bsomething (?:shifted|flickered|stirred) (?:in|behind|across)\b/gi },
  { label: "in that moment", pattern: /\bin that (?:moment|instant), /gi },
  { label: "little did … know", pattern: /\blittle did (?:s?he|they|you|I) know\b/gi },
  { label: "eyes that held …", pattern: /\beyes that held\b/gi },
  { label: "a dance of …", pattern: /\ba (?:delicate |strange )?dance of\b/gi },
  { label: "jaw tightened / clenched", pattern: /\b(?:jaw|jaws) (?:tightened|clenched)\b/gi },
  { label: "let out a breath", pattern: /\blet out a (?:long |slow |shaky |shuddering )?breath\b/gi },
  { label: "unspoken …", pattern: /\bunspoken (?:question|promise|understanding|words)\b/gi },
  { label: "a flicker of …", pattern: /\ba flicker of (?:something|amusement|fear|recognition|emotion)\b/gi },
  { label: "the ghost of a smile", pattern: /\b(?:the )?ghost of a smile\b/gi },
  { label: "palpable", pattern: /\bpalpable\b/gi },
  { label: "tapestry", pattern: /\btapestry\b/gi },
  { label: "it was not X, it was Y", pattern: /\bit was(?:n't| not) (?:just |merely |only )?\w+(?: \w+)?[,;—–-]+ (?:it was|but)\b/gi },
  { label: "every fibre of her being", pattern: /\bevery fib(?:re|er) of\b/gi },
];

export interface StockHit {
  label: string;
  count: number;
  examples: string[];
}

export function findStockPhrases(text: string): StockHit[] {
  const hits: StockHit[] = [];
  for (const { label, pattern } of STOCK) {
    const examples = [...text.matchAll(pattern)].map((m) => m[0]);
    if (examples.length) hits.push({ label, count: examples.length, examples: [...new Set(examples)].slice(0, 3) });
  }
  return hits;
}
