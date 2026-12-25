import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { consistencyCheck, consistencyPrompt, type Route } from "@/src/story/telling/gate";
import type { Target, TargetRun } from "../../runner/run";

const CAST = [
  { name: "Aro Vey", part: "the courier" },
  { name: "Sura Oran", part: "the glasswright" },
  { name: "Dema Korr", part: "the tide clerk" },
  { name: "Ilven Rusk", part: "the lift keeper" },
  { name: "Velo Marr", part: "the signal keeper" },
  { name: "Mave Tern", part: "the archive guide" },
];

export const ConsistencyCase = z.object({
  place: z.string().default("the Bellglass Archive above the Silt Reach"),
  time: z.string().default("the 9th of Cinderwane at second tide"),
  present: z.array(z.string()).default(CAST.map(({ name }) => name)),
  cast: z.array(z.object({ name: z.string(), part: z.string() })).default(CAST),
  protagonist: z.string().default("Aro Vey"),
  earlier: z.string().default(""),
  untaken: z.array(z.string()).default([]),
  paragraphs: z.array(z.string()).min(1),
});

export type ConsistencyCase = z.infer<typeof ConsistencyCase>;

async function costOf(db: Db, unit: string): Promise<number> {
  const row = await db
    .selectFrom("model_call")
    .select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"))
    .where("unit", "=", unit)
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

export const consistencyTarget = (db: Db): Target => ({
  id: "check.consistency",
  prompts: () => [{ id: consistencyPrompt.id, version: consistencyPrompt.version }],
  async run(raw, env): Promise<TargetRun> {
    const input = ConsistencyCase.parse(raw);
    const route = {
      number: 2,
      brief: {
        setting: { place: input.place, time: input.time },
        present: input.present,
        deadline: null,
      } as unknown as Route["brief"],
      plan: { cast: input.cast } as Route["plan"],
      protagonist: { name: input.protagonist, about: "" },
      earlier: input.earlier,
      untaken: input.untaken,
    } satisfies Route;
    const findings = await consistencyCheck(db, route, input.paragraphs, env.unit, env.signal);
    const costUsd = await costOf(db, env.unit);
    if (findings === null) return { ok: false, error: "the consistency check could not be read", costUsd };
    return {
      ok: true,
      costUsd,
      output: {
        findingCount: findings.length,
        findings: findings.map(({ kind, quote, earlier }) => ({ kind, quote, earlier })),
      },
    };
  },
});
