// The saved result of a golden run, and how it reads on a screen: per case pass rate and variance, and for two runs of
// one set a paired before/after comparison. Held-out cases appear as one total without their cases, so the detail never
// guides tuning.
import { z } from "zod";
import { compare, totals, type CaseSummary, type Comparison, type RunRecord } from "./stats";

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
});
export type GoldenResult = z.infer<typeof GoldenResult>;

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const usd = (x: number) => `$${x.toFixed(x < 1 ? 3 : 2)}`;

export function renderReport(r: GoldenResult, opts: { showHeldOut?: boolean } = {}): string {
  const dev = r.cases.filter((c) => !c.heldOut);
  const held = r.cases.filter((c) => c.heldOut);
  const lines = [
    `${r.set} v${r.setVersion} · ${r.label} · ${r.model}${r.judge ? ` · judge ${r.judge}` : ""}`,
    `prompts: ${r.prompts.map((p) => `${p.id} v${p.version}`).join(", ") || "none"} · ${r.runsPerCase} runs per case · spent ${usd(r.spentUsd)} of ${usd(r.capUsd)}`,
  ];
  if (r.halted) lines.push(`STOPPED (${r.halted.reason}): ${r.halted.message}. Cases below have fewer runs than asked; compare only cases with equal runs.`);
  const row = (c: CaseSummary) =>
    `${c.id.padEnd(34)} ${c.adversarial ? "adv " : "    "}${`${c.passes}/${c.runs}`.padStart(5)} ${pct(c.passRate).padStart(5)}  var ${c.variance === null ? "  - " : c.variance.toFixed(2)}${c.errors ? `  errors ${c.errors}` : ""}${c.ungraded ? `  UNGRADED ${c.ungraded}` : ""}`;
  for (const c of [...dev, ...(opts.showHeldOut ? held : [])]) {
    lines.push(row(c));
    for (const rec of r.records.filter((x) => x.caseId === c.id && !x.pass && !x.ungraded).slice(0, 2)) lines.push(`    run ${rec.run}: ${rec.note ?? rec.failed.join(", ")}`);
  }
  const t = totals(dev);
  lines.push(`development: ${t.cases} cases, mean pass rate ${pct(t.passRate)}, ${t.flaky} flaky, ${t.runs} runs`);
  const ungraded = totals(r.cases);
  if (ungraded.ungraded) lines.push(`UNGRADED: ${ungraded.ungraded} runs passed their checks but have a rubric and no judge graded them (${r.judge ? "the judge" : "no --judge given"}); they are not in any pass rate above. Run again with --judge for their verdicts.`);
  const disputed = r.records.filter((x) => x.decidedBy === "dispute").length;
  if (disputed) lines.push(`DISPUTED: ${disputed} of those runs split the strict and the lenient judge, or the lenient one could not answer; a person decides them (see the notes in the saved result).`);
  if (held.length) {
    const h = totals(held);
    lines.push(`held out: ${h.cases} cases, mean pass rate ${pct(h.passRate)}, ${h.flaky} flaky, ${h.runs} runs`);
  }
  const adversarial = totals(r.cases.filter((c) => c.adversarial));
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

export function renderComparison(before: GoldenResult, after: GoldenResult): string {
  const problems = pairingProblems(before, after);
  if (problems.length) return `Not comparable: ${problems.join("; ")}`;
  const model = before.model === after.model ? before.model : `${before.model} → ${after.model}`;
  const versions = (r: GoldenResult) => r.prompts.map((p) => `${p.id} v${p.version}`).join(", ");
  const c: Comparison = compare(before.cases, after.cases);
  const lines = [
    `${after.set} v${after.setVersion} · ${model}`,
    ...[before, after].filter((r) => r.halted).map((r) => `${r.label} was STOPPED (${r.halted!.reason}); only cases with the same number of graded runs on both sides are compared.`),
    `before: ${before.label} (${versions(before)}) · after: ${after.label} (${versions(after)})`,
    `cost: ${usd(before.spentUsd)} → ${usd(after.spentUsd)}`,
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
  lines.push(`all paired: mean change ${(c.meanDelta * 100).toFixed(1)} points${c.signP === null ? "" : `, sign test p = ${c.signP.toFixed(3)}`}`);
  // Held-out cases are named nowhere, so what is read here never guides tuning.
  const heldIds = new Set([...before.cases, ...after.cases].filter((x) => x.heldOut).map((x) => x.id));
  const drops = c.bigDrops.filter((id) => !heldIds.has(id));
  if (drops.length) lines.push(`large drops (a third or more): ${drops.join(", ")}`);
  if (c.bigDrops.length > drops.length) lines.push("a held-out case dropped by a third or more");
  const unpaired = c.unpaired.filter((id) => !heldIds.has(id));
  if (unpaired.length) lines.push(`not paired (run on one side only): ${unpaired.join(", ")}`);
  const incomplete = c.incomplete.filter((id) => !heldIds.has(id));
  if (c.incomplete.length) lines.push(`not compared, unequal graded runs (a stop by the cap, or ungraded runs): ${incomplete.join(", ")}${c.incomplete.length > incomplete.length ? ` and ${c.incomplete.length - incomplete.length} held out` : ""}`);
  return lines.join("\n");
}
