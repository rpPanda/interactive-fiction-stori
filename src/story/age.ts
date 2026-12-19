export type Age = "adult" | "minor" | "unknown";

export const ADULT_LEAD_REFUSAL = "This story is for adult characters: say in your character’s description that you are 18 or older";
export const SHELF_ADULT_ABOUT = "A protagonist aged twenty-five.";

const UNITS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 } as const;
const TEENS = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 } as const;
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 } as const;
const keys = (words: Record<string, number>) => Object.keys(words).join("|");
const NUMBER = `(?:(?:${keys(UNITS)})[-\\s]and[-\\s](?:${keys(TENS)})|(?:${keys(TENS)})(?:[-\\s](?:${keys(UNITS)}))?|(?:${keys(TEENS)})|\\d{1,3})`;
const NUMBER_PATTERN = new RegExp(`\\b${NUMBER}\\b`, "gi");
const NO_AGE = /^\s*(unknown|not (stated|given|known)|no age|the book (gives|states) no)/i;
const ADULT_WORDS = /\b(adult|widow|widower|married|middle-aged|elderly|grown)\b/i;
const MINOR_WORDS = /\b(minor|underage|child|infant|baby|toddler|schoolboy|schoolgirl|at school|juvenile|teenager|adolescent|youth)\b/i;
const AGE_QUALIFIER_TAIL = String.raw`(?:\s+(?:to be|is|was|am|are|aged?|age))?\s*$`;
const LOWER_PREFIX = new RegExp(String.raw`\b(?:over|above|more than|older than|at least)${AGE_QUALIFIER_TAIL}`, "i");
const APPROX_PREFIX = new RegExp(String.raw`\b(?:about|approximately|around|roughly)${AGE_QUALIFIER_TAIL}`, "i");
const NEAR_PREFIX = new RegExp(String.raw`\b(?:nearly|almost)${AGE_QUALIFIER_TAIL}`, "i");
const UPPER_PREFIX = new RegExp(String.raw`\b(?:under|below|younger than|less than|at most|not yet|not quite)${AGE_QUALIFIER_TAIL}`, "i");
const UNCERTAIN_PREFIX = new RegExp(String.raw`\b(?:maybe|perhaps|believed|thought|supposed|reported|rumou?red|whether|feigned|faked|falsely|apparently)${AGE_QUALIFIER_TAIL}`, "i");
const LOWER_SUFFIX = /^\s*(?:years?\s+(?:old|of age)\s*)?(?:[,;:]?\s*)?(?:or\s+(?:older|more)|and\s+(?:older|over|above)|\+)/i;
const APPROX_SUFFIX = /^\s*(?:years?\s+(?:old|of age)\s*)?(?:[,;:]?\s*)?or\s+(?:so|thereabouts)\b/i;
const UPPER_SUFFIX = /^\s*(?:years?\s+(?:old|of age)\s*)?(?:[,;:]?\s*)?(?:or\s+(?:under|younger|less)|to\s+\S+|[-–—]\s*\d)/i;
const UNCERTAIN_SUFFIX = /^\s*[,;:]?\s*(?:maybe|perhaps)\b/i;
const AGE_PREFIX = /\b(?:age(?:d)?|is|was|am|are|at)\s*(?::|=)?\s*$/i;
const PERSON_OF = /\b(?:a|an|the)\s+(?:(?:young|old)\s+)?(?:girl|boy|man|woman|person|lady|gentleman|child|youth|heiress|fellow|daughter|son)\s+of\s*$/i;
const NUMBERED_RELATION = /\b(?:eldest|oldest|youngest|one|two|three|four|five|six|seven|eight|nine|several|many|mother|father|parent|family|brother|sister|sibling|son|daughter)\s+of\s*$/i;
const COUNT_AFTER = /^\s*(?:siblings?|children|brothers?|sisters?|sons?|daughters?|cousins?|years?\s+(?:of|in)\s+(?:service|prison|work))\b/i;
const BARE_AGE_END = /^\s*(?:[,;:.!?—]|$)/;
const AGE_RANGE = new RegExp(String.raw`\b(?:(?:between|from)\s+(${NUMBER})\s+(?:and|to)\s+(${NUMBER})|(${NUMBER})\s*(?:to|[-–—])\s*(${NUMBER}))\b`, "gi");

function numberValue(raw: string): number {
  const normalized = raw.toLowerCase().replace(/[-\s]+/g, " ").trim();
  if (/^\d+$/.test(normalized)) return Number(normalized);
  const [first, second, third] = normalized.split(" ");
  if (first in UNITS && second === "and" && third in TENS) return UNITS[first as keyof typeof UNITS] + TENS[third as keyof typeof TENS];
  if (first in TENS) return TENS[first as keyof typeof TENS] + (second && second in UNITS ? UNITS[second as keyof typeof UNITS] : 0);
  if (normalized in TEENS) return TEENS[normalized as keyof typeof TEENS];
  return UNITS[normalized as keyof typeof UNITS];
}

type AgeBasis = "exact" | "lower" | "approximate" | "near" | "upper" | "uncertain" | "range";
type AgeEvidence = { value: number; basis: AgeBasis; underEighteen: boolean };

function ageNumbers(text: string): AgeEvidence[] {
  const found: AgeEvidence[] = [];
  const ranges = [...text.matchAll(AGE_RANGE)].map((match) => {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const clauseStart = Math.max(text.lastIndexOf(".", start), text.lastIndexOf(";", start), text.lastIndexOf("!", start), text.lastIndexOf("?", start)) + 1;
    const before = text.slice(clauseStart, start);
    const after = text.slice(end);
    if (!NUMBERED_RELATION.test(before) && !COUNT_AFTER.test(after)) {
      const low = numberValue(match[1] ?? match[3]);
      const high = numberValue(match[2] ?? match[4]);
      found.push({ value: low, basis: high >= low ? "range" : "uncertain", underEighteen: false });
    }
    return { start, end };
  });

  const strictMinorPrefix = new RegExp(String.raw`\b(?:under|below|younger than|less than|not yet|not quite)${AGE_QUALIFIER_TAIL}`, "i");
  const matches = [...text.matchAll(NUMBER_PATTERN)];
  for (const match of matches) {
    const index = match.index ?? 0;
    const end = index + match[0].length;
    if (ranges.some((range) => index >= range.start && end <= range.end)) continue;
    const clauseStart = Math.max(text.lastIndexOf(".", index), text.lastIndexOf(";", index), text.lastIndexOf("!", index), text.lastIndexOf("?", index)) + 1;
    const clauseEndCandidates = [text.indexOf(".", end), text.indexOf(";", end), text.indexOf("!", end), text.indexOf("?", end)].filter((at) => at >= 0);
    const clauseEnd = clauseEndCandidates.length ? Math.min(...clauseEndCandidates) : text.length;
    const before = text.slice(clauseStart, index);
    const after = text.slice(end, clauseEnd);
    if (NUMBERED_RELATION.test(before) || COUNT_AFTER.test(after)) continue;

    const lower = LOWER_PREFIX.test(before) || LOWER_SUFFIX.test(after);
    const approximate = APPROX_PREFIX.test(before) || APPROX_SUFFIX.test(after);
    const near = NEAR_PREFIX.test(before);
    const upper = UPPER_PREFIX.test(before) || UPPER_SUFFIX.test(after);
    const uncertain = UNCERTAIN_PREFIX.test(before) || UNCERTAIN_SUFFIX.test(after);
    const explicit = AGE_PREFIX.test(before) || PERSON_OF.test(before) || /\byears?\s+(?:old|of age)\b/i.test(after) || /\byears?[-\s]old\b/i.test(after);
    const bare = index === text.search(/\S/) && BARE_AGE_END.test(after);
    if (!lower && !approximate && !near && !upper && !uncertain && !explicit && !bare) continue;

    const value = numberValue(match[0]);
    const basis: AgeBasis = uncertain ? "uncertain" : upper ? "upper" : lower ? "lower" : near ? "near" : approximate ? "approximate" : "exact";
    found.push({
      value,
      basis,
      underEighteen: value <= 18 && ((basis === "near") || (basis === "upper" && strictMinorPrefix.test(before))),
    });
  }
  return found;
}

/**
 * Reads exact adult ages, qualifying lower bounds, and safe approximations as adulthood evidence.
 * Contradictory ages, uncertain or upper bounds, and minor words fail closed.
 * Bare numbers count only when the line is itself an age or opens with one; family counts such as "eldest of five" do not.
 */
export function ageOf(ageText: string | null | undefined): Age {
  const text = (ageText ?? "").replace(/[‐-―]/g, "-").trim().toLowerCase();
  if (!text) return "unknown";
  if (MINOR_WORDS.test(text)) return "minor";

  const numbers = ageNumbers(NO_AGE.test(text) ? "" : text);
  if (numbers.some(({ value, basis, underEighteen }) => underEighteen || (value < 18 && basis !== "lower" && basis !== "range"))) return "minor";
  if (new Set(numbers.filter(({ basis }) => basis !== "range").map(({ value }) => value)).size > 1) return "unknown";
  if (numbers.length) {
    const isAdultEvidence = ({ value, basis }: AgeEvidence) =>
      value >= 18 &&
      value < 120 &&
      (basis === "exact" || basis === "lower" || (basis === "approximate" && value >= 21) || (basis === "near" && value >= 20) || basis === "range");
    return numbers.every(isAdultEvidence) ? "adult" : "unknown";
  }
  return ADULT_WORDS.test(text) ? "adult" : "unknown";
}
