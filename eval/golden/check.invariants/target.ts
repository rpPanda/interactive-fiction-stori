// The check.invariants target: the fixed-facts check (story.plan.fixed-facts, src/story/checks/invariants.ts) as production calls it, over
// fixed facts and plan text written for the set, with no database holding a world or a plan. Graded in code on the cheap check's choice
// of facts (a plan that never touches a fact costs no call), the model's verdict on each, and the refusal code makes of them.
// The model is chosen by the run's key scope, as for every target.
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { checkFixedFacts, relevantFacts } from "@/src/story/checks/invariants";
import type { Target, TargetRun } from "../../runner/run";

export const FixedCase = z.object({
  facts: z.array(z.object({ kind: z.enum(["invariant", "rule"]), text: z.string() })).min(1),
  /** The plan as labelled lines, as planLines gives them. */
  plan: z.array(z.object({ where: z.string(), text: z.string() })).min(1),
});
export type FixedCase = z.infer<typeof FixedCase>;

async function costOf(db: Db, unit: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${unit.length}) = ${unit}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}

export const invariantsTarget = (db: Db): Target => ({
  id: "check.invariants",
  prompts: () => [{ id: "story.plan.fixed-facts", version: 1 }],
  async run(raw, env): Promise<TargetRun> {
    const input = FixedCase.parse(raw);
    const result = await checkFixedFacts(db, { facts: input.facts, lines: input.plan, unit: env.unit });
    const costUsd = await costOf(db, env.unit);
    // The check fails closed with these two messages when a call or its verdict count was unusable: a failed run, not a finding.
    const failure = result.problems.find((p) => p.startsWith("the check against the world's fixed facts"));
    if (failure) return { ok: false, error: failure, costUsd };
    return {
      ok: true,
      costUsd,
      output: {
        relevant: relevantFacts(input.facts, input.plan).length,
        refused: result.problems.length > 0,
        contradicted: result.checked.filter((c) => c.contradicts).map((c) => c.fact.text),
        problems: result.problems,
      },
    };
  },
});
