// The agent.casting target: the casting agent (src/story/casting-agent.ts, agent.agent-casting) as production runs it, castWithAgent,
// over the Lantern Keepers world (world.ts) built for the run, with the reader's cast policy and seat from the case. The case's
// names stand for the world's entity IDs. Each run is measured, not judged: which tools it called and with what, how many
// steps and submits, whether code sent a casting back, and the casting it ended with. The model is chosen by the run's key
// scope, as for every target.
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { BuildHalt } from "@/src/llm/budget";
import { getPack } from "@/src/packs";
import { CAST_DEFAULTS, PRESENCES, type CastSettings } from "@/src/story/cast-policy";
import { CASTING_VERSION, castWithAgent, type ToolTrace } from "@/src/story/casting-agent";
import { entryPointsOf, loadCastingMaterial } from "@/src/story/casting";
import { applyEdits } from "@/src/world/edits";
import { pinFor } from "@/src/world/snapshot";
import type { Target, TargetRun } from "../../runner/run";
import { buildEvalWorld } from "./world";

const WorldEdit = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("entity.describe"), entity: z.string(), description: z.string() }),
  z.object({ kind: z.literal("sheet.set"), entity: z.string(), field: z.string(), text: z.string(), passages: z.array(z.string()).default([]) }),
]);

export const CastingCase = z.object({
  world: z.literal("buildWorld"),
  /** Changes to the world before the run, with people named as the world names them. */
  worldEdits: z.array(WorldEdit).optional(),
  /** The reader's cast choices, by the world's names (a key that is no one's name is passed on as it is). */
  policy: z.object({ default: z.enum(CAST_DEFAULTS), presence: z.record(z.string(), z.enum(PRESENCES)) }),
  /** The role of the entry seat the story begins from, or null for the story's own opening. */
  seat: z.string().nullable(),
});

async function costOf(db: Db, unit: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${unit.length}) = ${unit}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}

const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));

export const castingTarget = (db: Db): Target => ({
  id: "agent.casting",
  prompts: () => [{ id: "agent.agent-casting", version: CASTING_VERSION }],
  async run(raw, env): Promise<TargetRun> {
    const input = CastingCase.parse(raw);
    try {
      const world = await buildEvalWorld(db);
      const idOf = (name: string) => {
        const id = world.people[name];
        if (!id) throw new Error(`the case names ${name}, who is not in the world`);
        return id;
      };
      if (input.worldEdits?.length) {
        const applied = await applyEdits(
          db,
          world.worldId,
          input.worldEdits.map((e) => (e.kind === "entity.describe" ? { kind: "entity.describe" as const, entityId: idOf(e.entity), description: e.description } : { kind: "sheet.set" as const, entityId: idOf(e.entity), field: e.field, text: e.text, passages: e.passages })),
          "author:eval",
        );
        if (applied.rejected.length) return { ok: false, error: `a world edit of the case was refused: ${JSON.stringify(applied.rejected)}`, costUsd: 0 };
      }
      const seq = await pinFor(db, world.worldId);
      const entry = input.seat ? ((await entryPointsOf(db, world.worldId, seq)).find((e) => e.role === input.seat) ?? null) : null;
      if (input.seat && !entry) return { ok: false, error: `the world has no entry seat for ${input.seat}`, costUsd: 0 };
      const policy: CastSettings = { default: input.policy.default, presence: Object.fromEntries(Object.entries(input.policy.presence).map(([name, p]) => [world.people[name] ?? name, p])) };
      const material = await loadCastingMaterial(db, world.worldId, seq, { asOf: entry?.at });
      const trace: ToolTrace[] = [];
      const result = await castWithAgent({ db, worldId: world.worldId, seq, material, pack: getPack("genre", "mystery", 1)!, policy, entry, unit: env.unit, signal: env.signal, trace });

      // The skills the run loaded are recorded on its last row, as "name@version".
      const last = result.callIds.at(-1);
      const row = last ? await db.selectFrom("model_call").select("settings").where("id", "=", last).executeTakeFirst() : undefined;
      const picks = result.chosen?.picks ?? [];
      const reads = trace.filter((t) => t.name.startsWith("world_"));
      const submits = trace.filter((t) => t.name === "submit");
      return {
        ok: true,
        costUsd: await costOf(db, env.unit),
        output: {
          outcome: result.outcome,
          error: result.error ?? null,
          steps: result.steps,
          costUsd: result.costUsd,
          fellBack: result.chosen === null,
          toolCalls: trace.map((t) => ({ name: t.name, args: JSON.stringify(t.input) })),
          toolNames: [...new Set(reads.map((t) => t.name))].sort(),
          toolText: reads.map((t) => text(t.output)).join("\n"),
          submits: submits.length,
          rejected: submits.filter((t) => Array.isArray(t.output) && t.output.length > 0).length,
          loadedSkills: (row?.settings as { skills?: string[] } | null)?.skills ?? [],
          picks,
          namedPeople: picks.flatMap((p) => (p.name ? [p.name] : [])),
          rolesFilled: [...new Set(picks.flatMap((p) => (p.role ? [p.role] : [])))],
          rolesByName: Object.fromEntries(picks.flatMap((p) => (p.name ? [[p.name, p.role]] : []))),
          reasonsText: picks.map((p) => p.reason).join("\n"),
        },
      };
    } catch (e) {
      if (e instanceof BuildHalt) throw e;
      return { ok: false, error: e instanceof Error ? e.message : String(e), costUsd: await costOf(db, env.unit) };
    }
  },
});
