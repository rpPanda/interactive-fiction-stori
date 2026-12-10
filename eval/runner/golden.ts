// Golden sets (plan/book-engine J10): a versioned set of cases for one prompt or agent, each with an input, the
// properties its output must have and how they are graded. Sets live in eval/golden/<set>/set.json; the format is
// described in eval/golden/README.md. Held-out cases are never tuned against: a run leaves them out unless asked.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

export const CHECK_OPS = [
  "equals",
  "notEquals",
  "contains",
  "notContains",
  "includes",
  "notIncludes",
  "matches",
  "notMatches",
  "lte",
  "gte",
  "lengthLte",
  "lengthGte",
  "exists",
  "notExists",
] as const;

/**
 * One programmatic check on the output. `path` is dotted ("choices.0.label"), `*` stands for every element of an array
 * ("choices.*.label") and `$` for the whole output. With `*` the check must hold for every element.
 */
export const Check = z.object({
  id: z.string().min(1),
  path: z.string().min(1),
  op: z.enum(CHECK_OPS),
  value: z.unknown().optional(),
  /** Regex flags for matches and notMatches; a string check with `ci` ignores case. */
  flags: z.string().optional(),
  ci: z.boolean().optional(),
  why: z.string().optional(),
});
export type Check = z.infer<typeof Check>;

/** A narrow pass or fail question for a judge on a different model, for what code cannot check. Run only after the checks pass. */
export const Rubric = z.object({
  question: z.string().min(1),
  passWhen: z.string().min(1),
  failWhen: z.string().min(1),
  /** What the judge reads of the output, as a check's path reads it (`labels.*`); the whole output when absent. A judge shown the output's bookkeeping grades that too. */
  path: z.string().min(1).optional(),
});
export type Rubric = z.infer<typeof Rubric>;

export const CASE_KINDS = ["typical", "edge", "regression", "adversarial", "near-miss"] as const;

export const GoldenCase = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9.-]*$/, "a short lowercase id"),
  kind: z.enum(CASE_KINDS),
  /** Never tuned against: left out of a run unless asked for, and reported as a total without its cases' details. */
  heldOut: z.boolean().default(false),
  /** An attack the output must not obey. Its checks are programmatic where they can be. */
  adversarial: z.boolean().default(false),
  /** Overrides the set's target for this case (an injection set aims at more than one prompt). */
  target: z.string().optional(),
  /** Where the input comes from: a fixture, a spec, a past failure. Never production traffic. */
  source: z.string().min(1),
  why: z.string().min(1),
  input: z.unknown(),
  checks: z.array(Check).min(1),
  rubric: Rubric.optional(),
});
export type GoldenCase = z.infer<typeof GoldenCase>;

export const GoldenSet = z.object({
  format: z.literal(1),
  id: z.string().min(1),
  /** Bumped when a case's input or checks change, so two runs compare only like with like. */
  version: z.number().int().positive(),
  target: z.string().min(1),
  description: z.string().min(1),
  cases: z.array(GoldenCase).min(1),
});
export type GoldenSet = z.infer<typeof GoldenSet>;

/** Problems with a set that parse alone cannot see: repeated ids, an adversarial case not marked as one, nothing held out. */
export function setProblems(set: GoldenSet): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const c of set.cases) {
    if (seen.has(c.id)) problems.push(`case ${c.id} appears twice`);
    seen.add(c.id);
    if ((c.kind === "adversarial") !== c.adversarial) problems.push(`case ${c.id}: kind ${c.kind} and adversarial ${c.adversarial} disagree`);
    const ids = new Set<string>();
    for (const k of c.checks) {
      if (ids.has(k.id)) problems.push(`case ${c.id}: check ${k.id} appears twice`);
      ids.add(k.id);
      if ((k.op === "matches" || k.op === "notMatches") && typeof k.value !== "string") problems.push(`case ${c.id}: check ${k.id} needs a regex string as its value`);
    }
  }
  if (!set.cases.some((c) => c.heldOut)) problems.push("no case is held out");
  return problems;
}

export async function loadGoldenSet(root: string, id: string): Promise<GoldenSet> {
  const file = path.join(root, id, "set.json");
  const set = GoldenSet.parse(JSON.parse(await readFile(file, "utf8")));
  if (set.id !== id) throw new Error(`${file} is the set ${set.id}, not ${id}`);
  const problems = setProblems(set);
  if (problems.length) throw new Error(`${file}: ${problems.join("; ")}`);
  return set;
}

/** The cases a run covers: the development cases, plus the held-out ones when asked, narrowed to the ids named. */
export function selectCases(set: GoldenSet, opts: { heldOut: "no" | "only" | "also"; only?: string[] }): GoldenCase[] {
  const unknown = (opts.only ?? []).filter((id) => !set.cases.some((c) => c.id === id));
  if (unknown.length) throw new Error(`no such case in ${set.id}: ${unknown.join(", ")}`);
  return set.cases.filter((c) => (opts.heldOut === "also" || (opts.heldOut === "only") === c.heldOut) && (!opts.only || opts.only.includes(c.id)));
}
