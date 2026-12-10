// How a pack's tone rules read an ending: pure, over a RuleContext (src/story/rules.ts).
import { evaluate, type Rule, type RuleContext } from "@/src/story/rules";
import type { Length } from "@/src/story/terms";
import type { GenrePack, ToneRules } from "./schema";

/** The tone rules that darken an ending of a story of this length, as the story stands: why it is not the best tone. */
export function darkenedBy(rules: ToneRules, ctx: RuleContext, length: Length): ToneRules["darken"] {
  return rules.darken.filter((d) => (!d.lengths || d.lengths.includes(length)) && evaluate(d.when, ctx));
}

/** The shades the rules that apply to a story of this length add up to. */
export function shadesOf(rules: ToneRules, ctx: RuleContext, length: Length): number {
  return darkenedBy(rules, ctx, length).reduce((sum, d) => sum + d.shades, 0);
}

/** The tone of the ending: the first tone whose upTo the shades do not pass, or the last. */
export function toneOf(rules: ToneRules, ctx: RuleContext, length: Length): string {
  const shades = shadesOf(rules, ctx, length);
  return (rules.tones.find((t) => t.upTo === undefined || shades <= t.upTo) ?? rules.tones.at(-1)!).key;
}

/** Every rule of a genre that reads the story as it stands: tone rules, offer rules and stage rules (a plan's own rules are read with them by the caller). */
export function packRules(pack: Pick<GenrePack, "toneRules" | "offerRules" | "stageRules">, length: Length): Rule[] {
  return [
    ...pack.toneRules.darken.filter((d) => !d.lengths || d.lengths.includes(length)).map((d) => d.when),
    ...pack.offerRules.flatMap((o) => (o.kind === "includes" ? [o.rule] : [])),
    ...pack.stageRules.flatMap((s) => (s.when ? [s.when] : [])),
  ];
}

/** The costs at which the genre's tone rules for a story of this length first darken the ending, or null where none read costs. */
export function heavyCostsOf(rules: ToneRules, length: Length): number | null {
  const found = rules.darken.filter((d) => d.when.kind === "costs" && (!d.lengths || d.lengths.includes(length))).map((d) => (d.when as { atLeast: number }).atLeast);
  return found.length ? Math.min(...found) : null;
}
