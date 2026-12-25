// The saved result of a golden run, and how it reads on a screen: per case pass rate and variance; for two runs of one set a
// paired before/after comparison, and whether that pair is evidence for approving a change. Held-out cases appear only as one
// aggregate: their cases, records and answers are neither printed nor saved, so the detail never guides tuning.
import { z } from "zod";
import { compare, totals, type CaseSummary, type Comparison, type RunRecord } from "./stats";

/** What a group of cases produced, counted apart. `missing`: runs with no code verdict, a target error or a run the cap kept from starting. */
export const Tally = z.object({
  cases: z.number(),
  runs: z.number(),
  passes: z.number(),
  fails: z.number(),
  errors: z.number(),
  ungraded: z.number(),
  mandatoryFails: z.number(),
  missing: z.number(),
  costUsd: z.number(),
});
export type Tally = z.infer<typeof Tally>;

export const GoldenResult = z.object({
  format: z.literal(1),
  set: z.string(),
  setVersion: z.number(),
  label: z.string(),
  startedAt: z.string(),
  model: z.string(),
  judge: z.string().nullable(),
  prompts: z.array(z.object({ id: z.string(), version: z.number() })),
  runsPerCase: z.number(),
  capUsd: z.number(),
  spentUsd: z.number(),
  halted: z.object({ reason: z.enum(["cap", "stopped"]), message: z.string() }).nullable(),
  cases: z.array(z.custom<CaseSummary>()),
  records: z.array(z.custom<RunRecord>()),
  // Recorded from AR-B4 on. A result saved before has none of these: they are unknown, and a comparison says so.
  /** The commit the code ran at; null when the tree had uncommitted changes. */
  revision: z.string().nullable().optional(),
  split: z.enum(["no", "only", "also"]).optional(),
  /** The reasoning effort each role ran at, for the model under test. */
  efforts: z.record(z.string(), z.string()).optional(),
  judgeEffort: z.string().nullable().optional(),
  /** Calls whose cost is not priced: their spend is unknown, and spentUsd leaves them out. */
  unpricedCalls: z.number().int().nonnegative().optional(),
  /** The held-out cases as one aggregate; present when they ran. */
  heldOut: Tally.optional(),
});
export type GoldenResult = z.infer<typeof GoldenResult>;

/**
 * What the code runs today: the set's version, its development and held-out cases, the prompt versions its targets read, and
 * the commit it is at (null when it has uncommitted changes, or git is unavailable). A stored result is stale against it.
 */
export interface Current {
  setVersion: number;
  prompts: { id: string; version: number }[];
  revision: string | null;
  devCases: string[];
  heldOutCases: number;
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const usd = (x: number) => `$${x.toFixed(x < 1 ? 3 : 2)}`;

/** A run the code checks gave a verdict on. A judge that failed leaves the checks' verdict standing; a target that failed leaves none. */
const hasCodeVerdict = (r: RunRecord) => !r.errored || r.failed.includes("judge");
/** A run a code check failed: a mandatory failure. A judge's failure is subjective, not this. */
const codeFailed = (r: RunRecord) => !r.pass && !r.errored && !r.ungraded && !r.failed.includes("judge");

export function tally(cases: CaseSummary[], records: RunRecord[], runsPerCase: number): Tally {
  const ids = new Set(cases.map((c) => c.id));
  const mine = records.filter((r) => ids.has(r.caseId));
  const graded = mine.filter((r) => !r.ungraded);
  return {
    cases: cases.length,
    runs: graded.length,
    passes: graded.filter((r) => r.pass).length,
    fails: graded.filter((r) => !r.pass && !r.errored).length,
    errors: graded.filter((r) => r.errored).length,
    ungraded: mine.length - graded.length,
    mandatoryFails: mine.filter(codeFailed).length,
    missing: cases.length * runsPerCase - mine.filter(hasCodeVerdict).length,
    costUsd: mine.reduce((a, r) => a + r.costUsd, 0),
  };
}

/** The held-out aggregate of a result: as saved, or counted from the held-out cases it ran in memory. */
export function heldOutOf(r: GoldenResult): Tally | null {
  if (r.heldOut) return r.heldOut;
  const held = r.cases.filter((c) => c.heldOut);
  return held.length ? tally(held, r.records, r.runsPerCase) : null;
}

/** The result as it is saved: held-out cases, their records and answers, replaced by their aggregate. */
export function forSaving(r: GoldenResult): GoldenResult {
  const held = r.cases.filter((c) => c.heldOut);
  if (!held.length) return r;
  const ids = new Set(held.map((c) => c.id));
  return { ...r, cases: r.cases.filter((c) => !c.heldOut), records: r.records.filter((x) => !ids.has(x.caseId)), heldOut: tally(held, r.records, r.runsPerCase) };
}

/** Spend that no per-case record holds: a halted run's calls, made after its last record. */
export function unrecordedUsd(r: GoldenResult): number {
  const held = new Set(r.cases.filter((c) => c.heldOut).map((c) => c.id));
  const recorded = r.records.filter((x) => !held.has(x.caseId)).reduce((a, x) => a + x.costUsd, 0) + (heldOutOf(r)?.costUsd ?? 0);
  return Math.max(0, r.spentUsd - recorded);
}

const spend = (r: GoldenResult) => `${usd(r.spentUsd)}${r.unpricedCalls === undefined ? " (unpriced calls not recorded)" : r.unpricedCalls ? ` + ${r.unpricedCalls} unpriced calls, cost unknown` : ""}`;

/** The rubric cases a person or the judge decided: judge verdicts, and the runs left for a person, with what those runs cost. */
function subjectiveOf(r: GoldenResult) {
  const human = r.records.filter((x) => x.ungraded);
  return {
    judged: r.records.filter((x) => x.decidedBy === "strict" || x.decidedBy === "lenient" || x.decidedBy === "judge").length,
    ungraded: human.length,
    disputed: human.filter((x) => x.decidedBy === "dispute").length,
    humanUsd: human.reduce((a, x) => a + x.costUsd, 0),
  };
}

export function renderReport(r: GoldenResult): string {
  const dev = r.cases.filter((c) => !c.heldOut);
  const held = heldOutOf(r);
  const lines = [
    `${r.set} v${r.setVersion} · ${r.label} · ${r.model}${r.judge ? ` · judge ${r.judge}` : ""} · revision ${r.revision ?? "unknown"}`,
    `prompts: ${r.prompts.map((p) => `${p.id} v${p.version}`).join(", ") || "none"} · ${r.runsPerCase} runs per case · spent ${spend(r)} of ${usd(r.capUsd)}`,
  ];
  if (r.halted) lines.push(`STOPPED (${r.halted.reason}): ${r.halted.message}. Cases below have fewer runs than asked; compare only cases with equal runs. ${usd(unrecordedUsd(r))} of the spend is in no record: the halted run's calls.`);
  const row = (c: CaseSummary) =>
    `${c.id.padEnd(34)} ${c.adversarial ? "adv " : "    "}${`${c.passes}/${c.runs}`.padStart(5)} ${pct(c.passRate).padStart(5)}  var ${c.variance === null ? "  - " : c.variance.toFixed(2)}${c.errors ? `  errors ${c.errors}` : ""}${c.ungraded ? `  UNGRADED ${c.ungraded}` : ""}`;
  for (const c of dev) {
    lines.push(row(c));
    for (const rec of r.records.filter((x) => x.caseId === c.id && !x.pass && !x.ungraded).slice(0, 2)) lines.push(`    run ${rec.run}: ${rec.note ?? rec.failed.join(", ")}`);
  }
  const t = totals(dev);
  const d = tally(dev, r.records, r.runsPerCase);
  lines.push(`development: ${t.cases} cases, mean pass rate ${pct(t.passRate)}, ${t.flaky} flaky, ${t.runs} runs; ${d.passes} passed, ${d.fails} failed, ${d.errors} errors, ${d.ungraded} ungraded`);
  const ungraded = d.ungraded + (held?.ungraded ?? 0);
  if (ungraded) lines.push(`UNGRADED: ${ungraded} runs passed their checks but have a rubric and no judge graded them (${r.judge ? "the judge" : "no --judge given"}); they are not in any pass rate above. Run again with --judge for their verdicts.`);
  const disputed = r.records.filter((x) => x.decidedBy === "dispute").length;
  if (disputed) lines.push(`DISPUTED: ${disputed} of those runs split the strict and the lenient judge, or the lenient one could not answer; a person decides them (see the notes in the saved result).`);
  if (held) lines.push(`held out, aggregate only: ${held.cases} cases · ${held.passes} passed, ${held.fails} failed, ${held.errors} errors, ${held.ungraded} ungraded · ${held.mandatoryFails} mandatory failures, ${held.missing} missing mandatory verdicts`);
  const adversarial = totals(dev.filter((c) => c.adversarial));
  if (adversarial.cases) lines.push(`adversarial: ${adversarial.cases} cases, mean pass rate ${pct(adversarial.passRate)}`);
  return lines.join("\n");
}

/** Whether two results can be paired: the same set at the same version, with the same number of runs per case. */
export function pairingProblems(before: GoldenResult, after: GoldenResult): string[] {
  const problems: string[] = [];
  if (before.set !== after.set) problems.push(`different sets: ${before.set} and ${after.set}`);
  else if (before.setVersion !== after.setVersion) problems.push(`the set changed from v${before.setVersion} to v${after.setVersion}; its cases are not the same`);
  if (before.runsPerCase !== after.runsPerCase) problems.push(`runs per case differ: ${before.runsPerCase} and ${after.runsPerCase}`);
  // A rubric's verdict comes from the judge, so two judges (or one and none) grade it differently.
  if (before.judge !== after.judge) problems.push(`the judge differs: ${before.judge ?? "none"} and ${after.judge ?? "none"}`);
  return problems;
}

const promptsKey = (prompts: { id: string; version: number }[]) => [...new Set(prompts.map((p) => `${p.id}@${p.version}`))].sort().join(", ");
const runsOf = (r: GoldenResult, id: string) => r.records.filter((x) => x.caseId === id);
const missingOf = (r: GoldenResult, id: string) => r.runsPerCase - runsOf(r, id).filter(hasCodeVerdict).length;
const codeFailsOf = (r: GoldenResult, id: string) => runsOf(r, id).filter(codeFailed).length;
const devIds = (r: GoldenResult) => r.cases.filter((c) => !c.heldOut).map((c) => c.id);

/**
 * Why a pair is not evidence for approving a change (none when it is): a stop; a revision that is unknown, uncommitted or not
 * the commit the code is at now; a split, prompts or judge effort that are unknown or differ; a result stale against the set or
 * prompts today; a run that does not cover every development case (or the held-out cases, when its split ran them); a case short
 * of its code verdicts; or a new mandatory failure (a code check that fails where it did not). Judged results are not here: a
 * person reads them. Nothing here promotes a model.
 */
export function promotionProblems(before: GoldenResult, after: GoldenResult, current?: Current): string[] {
  if (!current) return ["nothing says what the code runs today, so no run can be checked against it"];
  const problems: string[] = [];
  for (const r of [before, after]) if (r.halted) problems.push(`${r.label} was STOPPED (${r.halted.reason})`);
  if (!current.revision) problems.push("the code's revision is unknown or uncommitted");
  if (!before.revision || !after.revision) problems.push("the code revision is unknown for a run (not recorded, or uncommitted changes)");
  else if (before.revision !== after.revision) problems.push(`the code revisions differ: ${before.revision} and ${after.revision}`);
  for (const r of [before, after]) if (current.revision && r.revision && r.revision !== current.revision) problems.push(`${r.label} is stale: run at ${r.revision}, the code is at ${current.revision}`);
  if (!before.split || !after.split) problems.push("the held-out split is unknown for a run");
  else if (before.split !== after.split) problems.push(`the split differs: ${before.split} and ${after.split}`);
  if (promptsKey(before.prompts) !== promptsKey(after.prompts)) problems.push(`the prompts differ: ${promptsKey(before.prompts)} and ${promptsKey(after.prompts)}`);
  if (before.judge || after.judge) {
    if (!before.judgeEffort || !after.judgeEffort) problems.push("the judge effort is unknown for a run that had a judge");
    else if (before.judgeEffort !== after.judgeEffort) problems.push(`the judge effort differs: ${before.judgeEffort} and ${after.judgeEffort}`);
  }
  for (const r of [before, after]) {
    if (r.setVersion !== current.setVersion) problems.push(`${r.label} is stale: set v${r.setVersion}, the code has v${current.setVersion}`);
    for (const p of r.prompts) {
      // One id can name several prompts (story.choices has two), so a prompt is current only as its id and version together.
      if (current.prompts.some((q) => q.id === p.id && q.version === p.version)) continue;
      const now = current.prompts.filter((q) => q.id === p.id).map((q) => `v${q.version}`);
      problems.push(`${r.label} is stale: ${p.id} v${p.version}, the code has ${now.join(", ") || "no such prompt"}`);
    }
  }
  for (const r of [before, after]) {
    const notRun = current.devCases.filter((id) => !devIds(r).includes(id));
    if (notRun.length) problems.push(`${r.label} does not cover the set's development cases: ${notRun.join(", ")}`);
    const held = heldOutOf(r);
    if (r.split && r.split !== "no" && (held?.cases ?? 0) !== current.heldOutCases) problems.push(`${r.label} does not cover the set's held-out cases: ${held?.cases ?? 0} of ${current.heldOutCases}`);
  }
  const paired = devIds(before).filter((id) => devIds(after).includes(id));
  const newFails = paired.filter((id) => codeFailsOf(after, id) > codeFailsOf(before, id));
  if (newFails.length) problems.push(`new mandatory failures: ${newFails.join(", ")}`);
  const short = paired.filter((id) => missingOf(before, id) > 0 || missingOf(after, id) > 0);
  if (short.length) problems.push(`missing mandatory verdicts: ${short.join(", ")}`);
  const hb = heldOutOf(before);
  const ha = heldOutOf(after);
  if (Boolean(hb) !== Boolean(ha)) problems.push("held-out cases were run on one side only");
  else if (hb && ha) {
    if (ha.mandatoryFails > hb.mandatoryFails) problems.push(`new held-out mandatory failures: ${hb.mandatoryFails} → ${ha.mandatoryFails} (aggregate)`);
    if (hb.missing || ha.missing) problems.push(`held-out mandatory verdicts missing: ${hb.missing} and ${ha.missing} (aggregate)`);
  }
  return problems;
}

export function renderComparison(before: GoldenResult, after: GoldenResult, current?: Current): string {
  const problems = pairingProblems(before, after);
  if (problems.length) return `Not comparable: ${problems.join("; ")}`;
  const model = before.model === after.model ? before.model : `${before.model} → ${after.model}`;
  const versions = (r: GoldenResult) => r.prompts.map((p) => `${p.id} v${p.version}`).join(", ");
  const c: Comparison = compare(before.cases, after.cases);
  const gate = promotionProblems(before, after, current);
  const lines = [
    `${after.set} v${after.setVersion} · ${model}`,
    gate.length ? `Not promotion evidence: ${gate.join("; ")}.` : "Promotion evidence: meets the approval gate (the current clean revision and set, every development case, no new mandatory failures, no missing mandatory verdicts). The owner decides; nothing is promoted automatically.",
    ...[before, after].filter((r) => r.halted).map((r) => `${r.label} was STOPPED (${r.halted!.reason}), with ${usd(unrecordedUsd(r))} spent in no record; only cases with the same number of graded runs on both sides are compared.`),
    `before: ${before.label} (${versions(before)}) · after: ${after.label} (${versions(after)})`,
    `cost: ${spend(before)} → ${spend(after)}`,
  ];
  const dev = c.paired.filter((p) => !p.heldOut);
  for (const p of dev.filter((x) => Math.abs(x.delta) > 1e-9)) lines.push(`${p.id.padEnd(34)} ${pct(p.before).padStart(5)} → ${pct(p.after).padStart(5)}  ${p.delta > 0 ? "+" : ""}${pct(p.delta)}`);
  const all = (xs: typeof c.paired) => ({ up: xs.filter((p) => p.delta > 1e-9).length, down: xs.filter((p) => p.delta < -1e-9).length, same: xs.filter((p) => Math.abs(p.delta) <= 1e-9).length });
  const d = all(dev);
  lines.push(`development (${dev.length} paired cases): ${d.up} improved, ${d.down} regressed, ${d.same} unchanged`);
  const held = c.paired.filter((p) => p.heldOut);
  if (held.length) {
    const h = all(held);
    lines.push(`held out (${held.length} paired cases): ${h.up} improved, ${h.down} regressed, ${h.same} unchanged; mean change ${(held.reduce((a, p) => a + p.delta, 0) / held.length * 100).toFixed(0)} points`);
  }
  const hb = heldOutOf(before);
  const ha = heldOutOf(after);
  if (hb && ha) lines.push(`held out, aggregate only: passed ${hb.passes}/${hb.runs} → ${ha.passes}/${ha.runs}; mandatory failures ${hb.mandatoryFails} → ${ha.mandatoryFails}; missing mandatory verdicts ${hb.missing} → ${ha.missing}`);
  lines.push(`all paired: mean change ${(c.meanDelta * 100).toFixed(1)} points${c.signP === null ? "" : `, sign test p = ${c.signP.toFixed(3)}`}`);
  // Held-out cases are named nowhere, so what is read here never guides tuning.
  const heldIds = new Set([...before.cases, ...after.cases].filter((x) => x.heldOut).map((x) => x.id));
  const sb = subjectiveOf(before);
  const sa = subjectiveOf(after);
  if (sb.judged + sa.judged + sb.ungraded + sa.ungraded) lines.push(`rubric cases: judge verdicts ${sb.judged} → ${sa.judged}; for a person ${sb.ungraded} (${sb.disputed} disputed) → ${sa.ungraded} (${sa.disputed} disputed), costing ${usd(sb.humanUsd)} → ${usd(sa.humanUsd)}`);
  const drops = c.bigDrops.filter((id) => !heldIds.has(id));
  if (drops.length) lines.push(`large drops (a third or more): ${drops.join(", ")}`);
  if (c.bigDrops.length > drops.length) lines.push("a held-out case dropped by a third or more");
  const unpaired = c.unpaired.filter((id) => !heldIds.has(id));
  if (unpaired.length) lines.push(`not paired (run on one side only): ${unpaired.join(", ")}`);
  const incomplete = c.incomplete.filter((id) => !heldIds.has(id));
  if (c.incomplete.length) lines.push(`not compared, unequal graded runs (a stop by the cap, or ungraded runs): ${incomplete.join(", ")}${c.incomplete.length > incomplete.length ? ` and ${c.incomplete.length - incomplete.length} held out` : ""}`);
  return lines.join("\n");
}
