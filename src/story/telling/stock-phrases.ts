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
  { label: "a wave of relief / guilt / …", pattern: /\ba wave of (?:relief|guilt|nausea|panic|fear|dizziness)\b/gi },
  { label: "time stood still", pattern: /\btime (?:seemed to )?(?:stood still|stand still|slowed|slow down)\b/gi },
  { label: "heart pounded in her chest", pattern: /\b(?:his|her|my|their) heart (?:pounded|hammered|raced|thundered) (?:in|against) (?:his|her|my|their) (?:chest|ribs)\b/gi },
  { label: "a pang of …", pattern: /\ba pang of\b/gi },
  { label: "a knot formed in …", pattern: /\ba knot (?:formed|tightened|settled) in\b/gi },
  { label: "her mind raced", pattern: /\b(?:his|her|my|their) mind raced\b/gi },
  { label: "steeled herself", pattern: /\bsteeled (?:himself|herself|myself|themselves)\b/gi },
  { label: "the world seemed to tilt", pattern: /\bthe world (?:seemed to )?(?:tilt|tilted|narrow|narrowed|fall away|fell away)\b/gi },
  { label: "a sense of dread settled", pattern: /\b(?:a|the) (?:sense|feeling) of (?:dread|unease) (?:settled|crept|washed)\b/gi },
  { label: "eyes sparkled with …", pattern: /\beyes (?:that )?(?:sparkled|danced) with\b/gi },
  { label: "couldn't help but", pattern: /\bcouldn['\u2019]t help but\b/gi },
  { label: "a smile tugged at …", pattern: /\ba smile (?:tugged|played) at\b/gi },
  { label: "her voice laced with …", pattern: /\b(?:his|her|my|their) voice (?:was )?laced with\b/gi },
  { label: "the air crackled", pattern: /\bthe (?:very )?air (?:crackled|shimmered)\b/gi },
  { label: "a symphony of …", pattern: /\ba symphony of\b/gi },
  { label: "in the grand scheme of things", pattern: /\bin the (?:grand )?scheme of things\b/gi },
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

// The last paragraph of a chapter lands the hook and stops. These are the ways a machine-written one sums up or points a moral
// instead, checked in code on that paragraph only (polish.ts): elsewhere in a chapter, reflection is the writer's to use.
const CLOSING: { label: string; pattern: RegExp }[] = [
  { label: "nothing would be the same", pattern: /\bnothing (?:would|will|could) (?:ever )?be the same\b|\b(?:would|will) never (?:again )?be the same\b/gi },
  { label: "whatever came next", pattern: /\bwhatever (?:came|lay|happened|was to come|the (?:morning|night|day|days|future|hours) (?:held|brought|might bring))\b/gi },
  { label: "time would tell", pattern: /\b(?:only )?time (?:would|will|alone could) (?:tell|show|reveal)\b/gi },
  { label: "what lay ahead", pattern: /\bwhat (?:lay|waited|was waiting|was coming|was to come) (?:ahead|beyond|for (?:him|her|them|you|me))\b|\bthe (?:days|weeks|hours) (?:ahead|to come)\b/gi },
  { label: "a lesson or truth stated", pattern: /\b(?:the )?(?:real |true |hard |simple )?(?:lesson|moral) (?:was|is|of)\b|\bsome things (?:are|were|cannot|could not|must|had to)\b/gi },
  { label: "understood at last", pattern: /\b(?:understood|realised|realized|knew|saw) (?:now|at last|then),? (?:that|what|how|why)\b|\bnow (?:s?he|you|I|they) (?:understood|knew|saw) (?:that|what|how|why)\b/gi },
  { label: "in the end", pattern: /\bin the end,|\bafter all, (?:it|that|this) (?:was|is)\b/gi },
  { label: "a reminder that", pattern: /\ba (?:quiet |gentle |small |sharp )?reminder (?:that|of)\b/gi },
];

/** Summing-up or moralising in a paragraph, by pattern. */
export function findClosingSummary(text: string): StockHit[] {
  const hits: StockHit[] = [];
  for (const { label, pattern } of CLOSING) {
    const examples = [...text.matchAll(pattern)].map((m) => m[0]);
    if (examples.length) hits.push({ label, count: examples.length, examples: [...new Set(examples)].slice(0, 3) });
  }
  return hits;
}
