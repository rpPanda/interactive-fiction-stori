// How a pack's tone rules read an ending: pure, over a RuleContext (src/story/rules.ts).
import { evaluate, type RuleContext } from "@/src/story/rules";
import type { Length } from "@/src/story/terms";
import type { ToneRules } from "./schema";

/** The shades the rules that apply to a story of this length add up to. */
export function shadesOf(rules: ToneRules, ctx: RuleContext, length: Length): number {
  return rules.darken.filter((d) => (!d.lengths || d.lengths.includes(length)) && evaluate(d.when, ctx)).reduce((sum, d) => sum + d.shades, 0);
}

/** The tone of the ending: the first tone whose upTo the shades do not pass, or the last. */
export function toneOf(rules: ToneRules, ctx: RuleContext, length: Length): string {
  const shades = shadesOf(rules, ctx, length);
  return (rules.tones.find((t) => t.upTo === undefined || shades <= t.upTo) ?? rules.tones.at(-1)!).key;
}
