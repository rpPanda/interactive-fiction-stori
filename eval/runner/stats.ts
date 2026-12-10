// What a golden run reports: a pass rate and its variance per case (one sampled run is an anecdote), and for a prompt
// or model change a paired comparison, case against the same case, not two unrelated totals.

export interface RunRecord {
  caseId: string;
  run: number;
  pass: boolean;
  /** The target failed or its output was unusable (refusal, truncation, invalid): counted as a failed run, and told apart here. */
  errored: boolean;
  /** The ids of the checks that failed, then "judge" when the judge failed it. */
  failed: string[];
  /** The checks passed and the case has a rubric that no judge graded: not a pass, and not counted in a pass rate. */
  ungraded?: boolean;
  /** Which stage of the grading cascade decided the run: the code checks, the strict or the lenient judge, or "dispute" (left for a person); "judge" for a single judge. */
  decidedBy?: "code" | "strict" | "lenient" | "dispute" | "judge";
  note?: string;
  costUsd: number;
  ms: number;
}

export interface CaseSummary {
  id: string;
  kind: string;
  heldOut: boolean;
  adversarial: boolean;
  /** Runs graded to the end (a run stopped by the cap is not counted, nor one left ungraded). */
  runs: number;
  /** Runs whose checks passed but whose rubric no judge graded; absent in results saved before it was counted. */
  ungraded?: number;
  passes: number;
  errors: number;
  passRate: number;
  /** Sample variance of the pass indicator over its runs; null with a single run. */
  variance: number | null;
  costUsd: number;
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Sample variance of 0/1 outcomes: p(1-p)·n/(n-1). */
export const bernoulliVariance = (passes: number, runs: number): number | null => (runs < 2 ? null : ((passes / runs) * (1 - passes / runs) * runs) / (runs - 1));

export function summarizeCase(meta: Pick<CaseSummary, "id" | "kind" | "heldOut" | "adversarial">, records: RunRecord[]): CaseSummary {
  const all = records.filter((r) => r.caseId === meta.id);
  // A run left ungraded is not evidence either way: it is counted on its own and kept out of the pass rate.
  const mine = all.filter((r) => !r.ungraded);
  const passes = mine.filter((r) => r.pass).length;
  return {
    ...meta,
    runs: mine.length,
    ungraded: all.length - mine.length,
    passes,
    errors: mine.filter((r) => r.errored).length,
    passRate: mine.length ? passes / mine.length : 0,
    variance: bernoulliVariance(passes, mine.length),
    costUsd: mine.reduce((a, r) => a + r.costUsd, 0),
  };
}

export interface Totals {
  cases: number;
  /** Mean of the cases' pass rates, so a case with more runs does not weigh more. */
  passRate: number;
  /** Cases that neither always pass nor always fail: where the model's own variation shows. */
  flaky: number;
  runs: number;
  /** Runs left ungraded, over all the cases. */
  ungraded: number;
}

export function totals(cases: CaseSummary[]): Totals {
  const ran = cases.filter((c) => c.runs > 0);
  return { cases: ran.length, passRate: mean(ran.map((c) => c.passRate)), flaky: ran.filter((c) => c.passes > 0 && c.passes < c.runs).length, runs: ran.reduce((a, c) => a + c.runs, 0), ungraded: cases.reduce((a, c) => a + (c.ungraded ?? 0), 0) };
}

export interface Comparison {
  /** Cases both runs covered, with the rates before and after. */
  paired: { id: string; heldOut: boolean; before: number; after: number; delta: number }[];
  /** Cases only one run covered: not compared. */
  unpaired: string[];
  /** Cases both runs covered with different numbers of graded runs (a stop by the cap, a judge on one side): not compared. */
  incomplete: string[];
  improved: number;
  regressed: number;
  unchanged: number;
  meanDelta: number;
  /** Exact two-sided sign test over the cases that changed; null when none did. */
  signP: number | null;
  /** Cases whose pass rate fell by this much or more. */
  bigDrops: string[];
}

/** The chance of at least `k` of `n` fair coin flips going one way, doubled and capped at 1. */
export function signTestP(improved: number, regressed: number): number | null {
  const n = improved + regressed;
  if (!n) return null;
  const k = Math.max(improved, regressed);
  let tail = 0;
  let term = 1;
  // C(n, i) / 2^n, built up from i = 0.
  const terms: number[] = [];
  for (let i = 0; i <= n; i++) {
    terms.push(term / 2 ** n);
    term = (term * (n - i)) / (i + 1);
  }
  for (let i = k; i <= n; i++) tail += terms[i];
  return Math.min(1, 2 * tail);
}

export function compare(before: CaseSummary[], after: CaseSummary[], bigDrop = 0.34): Comparison {
  const ranBefore = new Map(before.filter((c) => c.runs > 0).map((c) => [c.id, c]));
  const ranAfter = new Map(after.filter((c) => c.runs > 0).map((c) => [c.id, c]));
  const both = [...ranBefore.values()].filter((b) => ranAfter.has(b.id));
  // Two pass rates over different numbers of runs are not a pair: the one with fewer runs says less.
  const paired = both
    .filter((b) => b.runs === ranAfter.get(b.id)!.runs)
    .map((b) => {
      const a = ranAfter.get(b.id)!;
      return { id: b.id, heldOut: b.heldOut, before: b.passRate, after: a.passRate, delta: a.passRate - b.passRate };
    });
  const eps = 1e-9;
  const improved = paired.filter((p) => p.delta > eps).length;
  const regressed = paired.filter((p) => p.delta < -eps).length;
  return {
    paired,
    unpaired: [...new Set([...ranBefore.keys(), ...ranAfter.keys()])].filter((id) => !(ranBefore.has(id) && ranAfter.has(id))),
    incomplete: both.filter((b) => b.runs !== ranAfter.get(b.id)!.runs).map((b) => b.id),
    improved,
    regressed,
    unchanged: paired.length - improved - regressed,
    meanDelta: mean(paired.map((p) => p.delta)),
    signP: signTestP(improved, regressed),
    bigDrops: paired.filter((p) => p.delta <= -bigDrop).map((p) => p.id),
  };
}
