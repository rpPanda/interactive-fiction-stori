// Resolving a choice in six ordered stages (plan/book-engine/b-story-core-and-packs.md, B4; Inform 7's rulebooks).
// Core code supplies carry out; a pack adds rules at the other five, so a genre extends how a choice resolves without
// a code change. Pure: no I/O, no clock, no randomness. The caller's reducer applies the effects this returns.
import { z } from "zod";
import { AXES, STANDINGS } from "@/src/world/operations";
import { Key, Rule, evaluate, type RuleContext } from "./rules";

/** In the order they run. */
export const STAGES = ["before", "instead", "check", "carry-out", "after", "report"] as const;
export type Stage = (typeof STAGES)[number];

/** What a pack may add rules at: carry out is the core's. */
export const PACK_STAGES = ["before", "instead", "check", "after", "report"] as const;

const word = z.string().trim().min(1).max(40);

export const StandingEffect = z
  .strictObject({ from: Key, toward: Key, axis: z.enum(AXES), word })
  .refine((s) => (STANDINGS[s.axis] as readonly string[]).includes(s.word), { message: "word is not a word of that axis (see STANDINGS)", path: ["word"] });
export type StandingEffect = z.infer<typeof StandingEffect>;

/**
 * What taking an action changes, as plan v3 will word it (B3): the reveals the protagonist comes upon, the flags set,
 * what it costs (felt in later chapters, never shown), whom it names for a thread (a cast key, or null for no one), and
 * how it moves one character's standing toward another.
 */
export const Effects = z.strictObject({
  reveals: z.array(Key),
  flags: z.array(Key),
  cost: z.string().trim().min(1).max(600).nullable(),
  names: z.strictObject({ thread: Key, target: Key.nullable() }).optional(),
  standings: z.array(StandingEffect).optional(),
});
export type Effects = z.infer<typeof Effects>;

/** What a rule of a pack may add or put in place: reveals, flags and standings, never a cost or a naming. */
export const RuleEffects = z.strictObject({
  reveals: z.array(Key).default([]),
  flags: z.array(Key).default([]),
  standings: z.array(StandingEffect).default([]),
});
export type RuleEffects = z.infer<typeof RuleEffects>;

const Does = z.discriminatedUnion("kind", [
  /** Stops the choice, with the reason. */
  z.strictObject({ kind: z.literal("refuse"), reason: z.string().trim().min(1).max(300) }),
  /** Puts these effects in place of the action's own (instead). */
  z.strictObject({ kind: z.literal("replace"), effects: RuleEffects }),
  /** Adds these effects to the action's (before, after). */
  z.strictObject({ kind: z.literal("add"), effects: RuleEffects }),
  /** Adds a line for the brief to carry (report). */
  z.strictObject({ kind: z.literal("note"), text: z.string().trim().min(1).max(300) }),
]);

/** Which kinds of change each stage allows. */
const ALLOWED: Record<(typeof PACK_STAGES)[number], readonly z.infer<typeof Does>["kind"][]> = {
  before: ["refuse", "add"],
  instead: ["replace", "refuse"],
  check: ["refuse"],
  after: ["add"],
  report: ["note"],
};

export const StageRule = z
  .strictObject({
    key: Key,
    stage: z.enum(PACK_STAGES),
    /** The rule applies when this holds; always, when absent. */
    when: Rule.optional(),
    does: Does,
  })
  .refine((r) => ALLOWED[r.stage].includes(r.does.kind), { message: "that kind of change is not allowed at this stage", path: ["does"] });
export type StageRule = z.infer<typeof StageRule>;

export interface ResolveInput {
  /** The action taken: its key and what it does by itself. */
  action: { key: string; effects: Effects };
  /** The story as it stands before the action. */
  ctx: RuleContext;
}

/** The core's carry out: turns the effects the earlier stages settled on into the effects the reducer applies (for instance, dropping a flag nothing can read). */
export type CarryOut = (effects: Effects, ctx: RuleContext) => Effects;

export interface Resolution {
  /** Why the choice was stopped, when it was. Nothing then changes. */
  refused?: string;
  /** What the reducer applies; none when refused. */
  effects: Effects;
  /** What the report stage adds for the brief to carry. */
  notes: string[];
  /** The rules that applied, in the order they did. */
  fired: { stage: Stage; rule: string }[];
}

const NO_EFFECTS: Effects = { reveals: [], flags: [], cost: null };
const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];

const toEffects = (e: RuleEffects): Effects => ({ reveals: e.reveals, flags: e.flags, cost: null, ...(e.standings.length ? { standings: e.standings } : {}) });

/** The effects with a rule's additions: reveals and flags as sets, standings in order. The action's cost and naming stay. */
function add(effects: Effects, more: RuleEffects): Effects {
  const standings = [...(effects.standings ?? []), ...more.standings];
  return { ...effects, reveals: union(effects.reveals, more.reveals), flags: union(effects.flags, more.flags), ...(standings.length ? { standings } : {}) };
}

/** The context once effects have taken place. */
export function applyEffects(ctx: RuleContext, effects: Effects): RuleContext {
  const threads = Object.fromEntries(
    Object.entries(ctx.threads).map(([key, t]) => {
      const found = union(t.found, effects.reveals.filter((r) => t.reveals.some((x) => x.key === r)));
      return [key, { ...t, found, ...(effects.names?.thread === key ? { named: effects.names.target } : {}) }];
    }),
  );
  return { ...ctx, threads, flags: union(ctx.flags, effects.flags), costs: ctx.costs + (effects.cost ? 1 : 0), standings: [...ctx.standings, ...(effects.standings ?? [])] };
}

/**
 * Runs the six stages over one action. A rule's `when` is read against the story as it stood before the action for
 * before, instead and check, and as it stands once the action has taken place for after and report.
 * - before: a rule may refuse the choice or add effects to it.
 * - instead: the first rule that applies puts its effects in place of the action's, or refuses.
 * - check: the first rule that applies refuses the choice.
 * - carry out: the core's function settles the effects.
 * - after: every rule that applies adds effects.
 * - report: every rule that applies adds a note for the brief.
 * A refusal ends it there: no effects, no notes.
 */
export function resolve(input: ResolveInput, stageRules: readonly StageRule[], carryOut: CarryOut = (effects) => effects): Resolution {
  const fired: Resolution["fired"] = [];
  const applying = (stage: Stage, ctx: RuleContext) => stageRules.filter((r) => r.stage === stage && (!r.when || evaluate(r.when, ctx)));
  const refusal = (stage: Stage, rule: StageRule, reason: string): Resolution => {
    fired.push({ stage, rule: rule.key });
    return { refused: reason, effects: NO_EFFECTS, notes: [], fired };
  };

  const before = input.ctx;
  let effects = input.action.effects;

  for (const rule of applying("before", before)) {
    if (rule.does.kind === "refuse") return refusal("before", rule, rule.does.reason);
    if (rule.does.kind === "add") effects = add(effects, rule.does.effects);
    fired.push({ stage: "before", rule: rule.key });
  }

  const instead = applying("instead", before)[0];
  if (instead?.does.kind === "refuse") return refusal("instead", instead, instead.does.reason);
  if (instead?.does.kind === "replace") {
    effects = toEffects(instead.does.effects);
    fired.push({ stage: "instead", rule: instead.key });
  }

  const check = applying("check", before)[0];
  if (check?.does.kind === "refuse") return refusal("check", check, check.does.reason);

  effects = carryOut(effects, before);
  const settled = applyEffects(before, effects);
  let after = settled;

  for (const rule of applying("after", settled)) {
    if (rule.does.kind !== "add") continue;
    effects = add(effects, rule.does.effects);
    after = applyEffects(after, toEffects(rule.does.effects));
    fired.push({ stage: "after", rule: rule.key });
  }

  const notes: string[] = [];
  for (const rule of applying("report", after)) {
    if (rule.does.kind !== "note") continue;
    notes.push(rule.does.text);
    fired.push({ stage: "report", rule: rule.key });
  }
  return { effects, notes, fired };
}
