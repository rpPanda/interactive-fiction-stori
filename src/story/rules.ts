// The rule language (plan/book-engine/b-story-core-and-packs.md, B4): a closed union that packs and plans write as data
// and pure code evaluates over what a story has established so far. It reads; it never changes anything, and it never
// calls out. A new kind of rule is a code change with tests, so packs cannot grow into a programming language.
import { z } from "zod";
import { AXES, STANDINGS, type Axis } from "@/src/world/operations";

/** A short lowercase key, as the plan uses for cast, clues, actions and flags. */
export const Key = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "a short lowercase key, such as hurd or green-ink");

/** What the protagonist named for a thread, set against the thread's hidden answer: the answer, someone else, or no one. */
export const NAMED = ["answer", "other", "none"] as const;
export type Named = (typeof NAMED)[number];

export type Rule =
  | { kind: "all"; rules: Rule[] }
  | { kind: "any"; rules: Rule[] }
  | { kind: "not"; rule: Rule }
  | { kind: "named"; thread: string; as: Named }
  | { kind: "revealed"; thread: string; atLeast: number | "proof" }
  | { kind: "flag"; key: string }
  | { kind: "costs"; atLeast: number }
  | { kind: "standing"; a: string; b: string; axis: Axis; atLeast: string }
  | { kind: "outcome"; thread: string; key: string };

/** A standing word is one of its axis's words, from lowest to highest (STANDINGS). */
const wordOnAxis = (r: { axis: Axis; atLeast: string }) => (STANDINGS[r.axis] as readonly string[]).includes(r.atLeast);

export const Rule: z.ZodType<Rule> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("all"), rules: z.array(Rule).min(1) }),
    z.strictObject({ kind: z.literal("any"), rules: z.array(Rule).min(1) }),
    z.strictObject({ kind: z.literal("not"), rule: Rule }),
    z.strictObject({ kind: z.literal("named"), thread: Key, as: z.enum(NAMED) }),
    z.strictObject({ kind: z.literal("revealed"), thread: Key, atLeast: z.union([z.number().int().min(1).max(20), z.literal("proof")]) }),
    z.strictObject({ kind: z.literal("flag"), key: Key }),
    z.strictObject({ kind: z.literal("costs"), atLeast: z.number().int().min(1).max(50) }),
    z
      .strictObject({ kind: z.literal("standing"), a: Key, b: Key, axis: z.enum(AXES), atLeast: z.string() })
      .refine(wordOnAxis, { message: "atLeast is not a word of that axis (see STANDINGS)", path: ["atLeast"] }),
    z.strictObject({ kind: z.literal("outcome"), thread: Key, key: Key }),
  ]),
);

/** What a thread has shown so far, as a rule reads it. */
export interface ThreadReading {
  /** Every reveal the thread has, with whether it points toward the truth (proof) rather than away from it. */
  reveals: readonly { key: string; proof: boolean }[];
  /** The keys of the reveals the protagonist has come upon. */
  found: readonly string[];
  /** How many proof reveals count as having pieced the truth together. */
  proofNeeded: number;
  /** The hidden answer, a cast key, or null where the answer is not a person. Read by code only, never put in a prompt. */
  answer: string | null;
  /** Whom the protagonist named for this thread: a cast key, or null for no one. Absent until they have decided. */
  named?: string | null;
  /** The key of the outcome the thread came to, once it has. */
  outcome?: string;
}

/** One word of how one character stands toward another on an axis; the latest recorded wins. */
export interface StandingReading {
  from: string;
  toward: string;
  axis: Axis;
  word: string;
}

/** What a standing rule calls the protagonist, who is not in the cast and so has no cast key of their own. */
export const PROTAGONIST = "protagonist";

/** Everything a rule can read; src/story/state.ts builds it from a story. */
export interface RuleContext {
  threads: Readonly<Record<string, ThreadReading>>;
  flags: readonly string[];
  /** The costs paid so far. */
  costs: number;
  /** In the order they were recorded. */
  standings: readonly StandingReading[];
  /**
   * The role each cast member has in the genre, by cast key. A standing rule names a cast key, or a role key, which stands
   * for whoever has the role: a genre's rules cannot know the keys one plan gives its people ("love-interest", not "darcy").
   */
  roles?: Readonly<Record<string, string>>;
}

/** The reveals of a thread that have been found. */
export const foundIn = (t: ThreadReading) => t.reveals.filter((r) => t.found.includes(r.key));
/** The found reveals that point toward the truth. */
export const proofIn = (t: ThreadReading) => foundIn(t).filter((r) => r.proof).length;

function namedAs(t: ThreadReading, as: Named): boolean {
  if (t.named === undefined) return false;
  if (as === "none") return t.named === null;
  return t.named !== null && (as === "answer") === (t.named === t.answer);
}

/** The thread keys a rule reads, for checking that a pack's rules name threads it has. */
export function threadsRead(rule: Rule): string[] {
  switch (rule.kind) {
    case "all":
    case "any":
      return [...new Set(rule.rules.flatMap(threadsRead))];
    case "not":
      return threadsRead(rule.rule);
    case "named":
    case "revealed":
    case "outcome":
      return [rule.thread];
    default:
      return [];
  }
}

/** The people a rule's standings name, as cast keys or role keys (the protagonist as PROTAGONIST), for checking that a pack's rules name roles it has. */
export function standingsNamed(rule: Rule): string[] {
  switch (rule.kind) {
    case "all":
    case "any":
      return [...new Set(rule.rules.flatMap(standingsNamed))];
    case "not":
      return standingsNamed(rule.rule);
    case "standing":
      return [...new Set([rule.a, rule.b])];
    default:
      return [];
  }
}

/** One standing a rule reads: how `a` stands toward `b` on an axis, each a cast key or a role key (or PROTAGONIST). */
export interface StandingRef {
  a: string;
  b: string;
  axis: Axis;
}

/** The standings a rule reads, each once. */
export function standingRefs(rule: Rule): StandingRef[] {
  const all = (rules: Rule[]) => rules.flatMap(standingRefs);
  const refs = rule.kind === "all" || rule.kind === "any" ? all(rule.rules) : rule.kind === "not" ? standingRefs(rule.rule) : rule.kind === "standing" ? [{ a: rule.a, b: rule.b, axis: rule.axis }] : [];
  return refs.filter((r, i) => refs.findIndex((x) => x.a === r.a && x.b === r.b && x.axis === r.axis) === i);
}

/** The latest word recorded of how `a` stands toward `b` on an axis, where `a` and `b` are cast keys or role keys (whoever has the role, by `roles`). */
export function latestStanding(standings: readonly StandingReading[], roles: Readonly<Record<string, string>> | undefined, ref: StandingRef): string | undefined {
  const is = (key: string, wanted: string) => key === wanted || roles?.[key] === wanted;
  return standings.findLast((s) => is(s.from, ref.a) && is(s.toward, ref.b) && s.axis === ref.axis)?.word;
}

/** What a rule reads of a story, beyond which threads it names: everything its answer can depend on. */
export interface Reads {
  /** The flags it asks for. */
  flags: string[];
  /** The largest cost count it compares with (0 if it reads none). */
  costs: number;
  /** Whether it reads standings. */
  standings: boolean;
  /** For each thread, the largest number of reveals it counts, however they point (a rule that asks for proof reads only the proof ones). */
  counts: Record<string, number>;
  /** The threads whose naming it reads. */
  named: string[];
  /** The threads whose outcome it reads. */
  outcomes: string[];
}

const NOTHING: Reads = { flags: [], costs: 0, standings: false, counts: {}, named: [], outcomes: [] };

function merge(reads: Reads[]): Reads {
  const counts: Record<string, number> = {};
  for (const r of reads) for (const [thread, n] of Object.entries(r.counts)) counts[thread] = Math.max(counts[thread] ?? 0, n);
  return {
    flags: [...new Set(reads.flatMap((r) => r.flags))],
    costs: Math.max(0, ...reads.map((r) => r.costs)),
    standings: reads.some((r) => r.standings),
    counts,
    named: [...new Set(reads.flatMap((r) => r.named))],
    outcomes: [...new Set(reads.flatMap((r) => r.outcomes))],
  };
}

/** What a rule reads of a story. A state may be merged with another (walks over a long plan visit one state for every signature) only if they agree on everything the genre's and the plan's rules read here. */
export function readsOf(rule: Rule): Reads {
  switch (rule.kind) {
    case "all":
    case "any":
      return merge(rule.rules.map(readsOf));
    case "not":
      return readsOf(rule.rule);
    case "flag":
      return { ...NOTHING, flags: [rule.key] };
    case "costs":
      return { ...NOTHING, costs: rule.atLeast };
    case "standing":
      return { ...NOTHING, standings: true };
    case "revealed":
      return typeof rule.atLeast === "number" ? { ...NOTHING, counts: { [rule.thread]: rule.atLeast } } : NOTHING;
    case "named":
      return { ...NOTHING, named: [rule.thread] };
    case "outcome":
      return { ...NOTHING, outcomes: [rule.thread] };
  }
}

/** The reads of a number of rules together. */
export const readsOfAll = (rules: Rule[]): Reads => merge(rules.map(readsOf));

/** Whether a rule holds. Anything it names that the context does not have (a thread, a flag, a standing) does not hold. */
export function evaluate(rule: Rule, ctx: RuleContext): boolean {
  switch (rule.kind) {
    case "all":
      return rule.rules.every((r) => evaluate(r, ctx));
    case "any":
      return rule.rules.some((r) => evaluate(r, ctx));
    case "not":
      return !evaluate(rule.rule, ctx);
    case "named": {
      const t = ctx.threads[rule.thread];
      return t !== undefined && namedAs(t, rule.as);
    }
    case "revealed": {
      const t = ctx.threads[rule.thread];
      if (!t) return false;
      return rule.atLeast === "proof" ? proofIn(t) >= t.proofNeeded : foundIn(t).length >= rule.atLeast;
    }
    case "flag":
      return ctx.flags.includes(rule.key);
    case "costs":
      return ctx.costs >= rule.atLeast;
    case "standing": {
      const latest = latestStanding(ctx.standings, ctx.roles, rule);
      if (!latest) return false;
      const ladder: readonly string[] = STANDINGS[rule.axis];
      const at = ladder.indexOf(latest);
      return at >= 0 && at >= ladder.indexOf(rule.atLeast);
    }
    case "outcome":
      return ctx.threads[rule.thread]?.outcome === rule.key;
  }
}
