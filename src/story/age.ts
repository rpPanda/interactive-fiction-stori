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
const BOUND_PREFIX = /\b(?:about|approximately|nearly|almost|believed|thought|supposed|reported|rumou?red|whether|feigned|faked|falsely|apparently|over|above|more than|older than|younger than|less than|under|below|not yet|not quite|at least|at most|between|from|maybe|perhaps)(?:\s+(?:to be|is|was|am|are|aged?|age))?\s*$/i;
const BOUND_SUFFIX = /^\s*(?:[,;:]?\s*)?(?:or\s+(?:older|younger|more|less|so)|and\s+(?:older|over|above)|\+|to\s+\S+|[-–—]\s*\d|(?:maybe|perhaps|about|around|roughly|approximately|nearly|almost|at least|at most|over|above|under|below|more than|less than)\b|years?\s+(?:old|of age)\s+(?:or\s+so|maybe|perhaps|about|around)\b)/i;
const AGE_PREFIX = /\b(?:age(?:d)?|is|was|am|are|at)\s*(?::|=)?\s*$/i;
const PERSON_OF = /\b(?:a|an|the)\s+(?:(?:young|old)\s+)?(?:girl|boy|man|woman|person|lady|gentleman|child|youth|heiress|fellow|daughter|son)\s+of\s*$/i;
const NUMBERED_RELATION = /\b(?:eldest|oldest|youngest|one|two|three|four|five|six|seven|eight|nine|several|many|mother|father|parent|family|brother|sister|sibling|son|daughter)\s+of\s*$/i;
const COUNT_AFTER = /^\s*(?:siblings?|children|brothers?|sisters?|sons?|daughters?|cousins?|years?\s+(?:of|in)\s+(?:service|prison|work))\b/i;
const BARE_AGE_END = /^\s*(?:[,;:.!?—]|$)/;

function numberValue(raw: string): number {
  const normalized = raw.toLowerCase().replace(/[-\s]+/g, " ").trim();
  if (/^\d+$/.test(normalized)) return Number(normalized);
  const [first, second, third] = normalized.split(" ");
  if (first in UNITS && second === "and" && third in TENS) return UNITS[first as keyof typeof UNITS] + TENS[third as keyof typeof TENS];
  if (first in TENS) return TENS[first as keyof typeof TENS] + (second && second in UNITS ? UNITS[second as keyof typeof UNITS] : 0);
  if (normalized in TEENS) return TEENS[normalized as keyof typeof TEENS];
  return UNITS[normalized as keyof typeof UNITS];
}

function ageNumbers(text: string): { value: number; bounded: boolean; underEighteen: boolean }[] {
  const matches = [...text.matchAll(NUMBER_PATTERN)];
  const found: { value: number; bounded: boolean; underEighteen: boolean }[] = [];
  for (const match of matches) {
    const index = match.index ?? 0;
    const end = index + match[0].length;
    const clauseStart = Math.max(text.lastIndexOf(".", index), text.lastIndexOf(";", index), text.lastIndexOf("!", index), text.lastIndexOf("?", index)) + 1;
    const clauseEndCandidates = [text.indexOf(".", end), text.indexOf(";", end), text.indexOf("!", end), text.indexOf("?", end)].filter((at) => at >= 0);
    const clauseEnd = clauseEndCandidates.length ? Math.min(...clauseEndCandidates) : text.length;
    const before = text.slice(clauseStart, index);
    const after = text.slice(end, clauseEnd);
    if (NUMBERED_RELATION.test(before) || COUNT_AFTER.test(after)) continue;

    const boundPrefix = BOUND_PREFIX.test(before);
    const boundSuffix = BOUND_SUFFIX.test(after);
    const explicit = AGE_PREFIX.test(before) || PERSON_OF.test(before) || /\byears?\s+(?:old|of age)\b/i.test(after) || /\byears?[-\s]old\b/i.test(after);
    const bare = index === text.search(/\S/) && BARE_AGE_END.test(after);
    if (!explicit && !bare && !boundPrefix && !boundSuffix) continue;

    const value = numberValue(match[0]);
    found.push({
      value,
      bounded: boundPrefix || boundSuffix,
      underEighteen: value <= 18 && /\b(?:under|below|less than|younger than|not yet|not quite|almost|nearly)\b/i.test(before),
    });
  }
  return found;
}

/**
 * Reads only an exact age as adulthood evidence. Bounds, contradictory age numbers, and minor words fail closed.
 * Bare numbers count only when the line is itself an age or opens with one; family counts such as "eldest of five" do not.
 */
export function ageOf(ageText: string | null | undefined): Age {
  const text = (ageText ?? "").replace(/[‐-―]/g, "-").trim().toLowerCase();
  if (!text) return "unknown";
  if (MINOR_WORDS.test(text)) return "minor";

  const numbers = ageNumbers(NO_AGE.test(text) ? "" : text);
  if (numbers.some(({ value, underEighteen }) => (value > 0 && value < 18) || underEighteen)) return "minor";
  if (new Set(numbers.map(({ value }) => value)).size > 1) return "unknown";
  if (numbers.length) return numbers.every(({ value, bounded }) => value >= 18 && value < 120 && !bounded) ? "adult" : "unknown";
  if (BOUND_PREFIX.test(text) || BOUND_SUFFIX.test(text)) return "unknown";
  return ADULT_WORDS.test(text) ? "adult" : "unknown";
}
