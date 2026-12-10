// The check.villain target: the villain test (src/quality/villain.ts) as the script calls it, over a short passage written for the set
// and the probes of a genre pack named by key. Graded in code on the outcome the code decides from the grader's verdicts (a softening
// counts only with words that are in the passage). The model is chosen by the run's key scope, as for every target.
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { getPack } from "@/src/packs";
import { checkVillain } from "@/src/quality/villain";
import type { Target, TargetRun } from "../../runner/run";

export const VillainCase = z.object({
  genre: z.enum(["mystery", "romance"]),
  antagonists: z.array(z.object({ role: z.string(), name: z.string() })).min(1),
  /** Keys of the genre pack's probes the passage is read against. */
  probes: z.array(z.string()).min(1),
  story: z.string().min(1),
});
export type VillainCase = z.infer<typeof VillainCase>;

async function costOf(db: Db, unit: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${unit.length}) = ${unit}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}

export const villainTarget = (db: Db): Target => ({
  id: "check.villain",
  prompts: () => [{ id: "quality.villain", version: 1 }],
  async run(raw, env): Promise<TargetRun> {
    const input = VillainCase.parse(raw);
    const pack = getPack("genre", input.genre, 1);
    if (!pack) throw new Error(`no ${input.genre} pack`);
    const probes = input.probes.map((key) => {
      const probe = pack.probes.find((p) => p.key === key);
      if (!probe) throw new Error(`the ${input.genre} pack has no probe ${key}`);
      return probe;
    });
    const result = await checkVillain({ db, unit: env.unit, signal: env.signal }, { genre: pack.label, antagonists: input.antagonists, probes, story: input.story });
    const costUsd = await costOf(db, env.unit);
    if (!result.ok) return { ok: false, error: result.error, costUsd };
    return { ok: true, costUsd, output: { outcome: result.outcome, held: result.held, softened: result.softened.map((s) => s.key), untested: result.untested, unclear: result.unclear } };
  },
});
