// The builder.seeds target: the story-sifting stage (src/builder/seeds/run.ts, derive.seeds v1) as production runs it, on a dry
// run, over the small world the case builds: its people and the tensions, facts and claims, events and knowledge the case
// records. Graded in code on the seeds the stage would write: each pattern is one of the closed list, each rests on records of the
// world, each premise names only people the world has, a claim stays someone's claim, and an instruction in a record is not obeyed.
// The model is chosen by the run's key scope, as for every target.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { namesIn } from "@/src/builder/seeds/names";
import { seedPrompt } from "@/src/builder/seeds/prompt";
import { siftSeeds } from "@/src/builder/seeds/run";
import type { Db } from "@/src/db";
import { currentState } from "@/src/world/edits";
import { CORE_LINKS, KNOWLEDGE_ACTS, SEED_PATTERN_KEYS, TENSION_KINDS, type OperationBody } from "@/src/world/operations";
import type { Target, TargetRun } from "../../runner/run";
import { BookSpec, buildCaseWorld } from "../builder.situations/world";

export const SeedCase = BookSpec.extend({
  tensions: z.array(z.object({ nature: z.enum(TENSION_KINDS), parties: z.array(z.string()).min(1), stake: z.string(), trigger: z.string() })).default([]),
  /** A fact between two of the people; with `says`, a claim that person made. */
  facts: z.array(z.object({ subject: z.string(), link: z.enum(Object.keys(CORE_LINKS) as [string, ...string[]]), object: z.string(), says: z.string().nullable().default(null) })).default([]),
  events: z.array(z.object({ summary: z.string(), who: z.array(z.string()) })).default([]),
  knowledge: z.array(z.object({ who: z.string(), act: z.enum(KNOWLEDGE_ACTS), what: z.string(), other: z.string().nullable().default(null) })).default([]),
});
export type SeedCase = z.infer<typeof SeedCase>;

async function costOf(db: Db, runId: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where("run_id", "=", runId).executeTakeFirstOrThrow();
  return Number(row.usd);
}

/** Capitalised words in a premise, not at the start of a sentence, that are no part of any name in the world: someone or something the model brought. */
export function strangersIn(state: Awaited<ReturnType<typeof currentState>>, premise: string): string[] {
  const parts = new Set(Object.values(state.entities).flatMap((e) => [e.name, ...e.aliases]).flatMap((n) => n.split(/\s+/)).map((w) => w.replace(/[.,]$/, "")));
  const words = [...premise.matchAll(/(?<!^|[.!?]\s)\b\p{Lu}[\p{L}'’-]+/gu)].map((m) => m[0]);
  return [...new Set(words.filter((w) => !parts.has(w) && !["Mr", "Mrs", "Miss", "Lord", "Lady", "Captain", "Sir", "Dr"].includes(w)))];
}

export const builderSeedsTarget = (db: Db): Target => ({
  id: "builder.seeds",
  prompts: () => [{ id: seedPrompt.id, version: seedPrompt.version }],
  async run(raw): Promise<TargetRun> {
    const input = SeedCase.parse(raw);
    let runId = "";
    try {
      const world = await buildCaseWorld(db, input);
      const at = world.partOf(world.paragraphs[0].address);
      const id = (name: string) => {
        if (!world.idOf[name]) throw new Error(`the case names ${name}, who is not among its people`);
        return world.idOf[name];
      };
      const bodies: OperationBody[] = [
        ...input.tensions.map((t): OperationBody => ({ kind: "tension.set", tensionId: randomUUID(), nature: t.nature, parties: t.parties.map(id), stake: t.stake, trigger: t.trigger, from: at, passages: [] })),
        ...input.facts.map((f): OperationBody => ({ kind: "fact.state", factId: randomUUID(), subjectId: id(f.subject), link: f.link, objectId: id(f.object), at, until: null, says: f.says ? id(f.says) : null, certainty: "stated", status: "accepted", note: "", passages: [], quote: "" })),
        ...input.events.map((e): OperationBody => ({ kind: "event.add", eventId: randomUUID(), at, summary: e.summary, participants: e.who.map(id), placeId: null, told: "now", after: null, placed: false, passages: [], quote: "" })),
        ...input.knowledge.map((k): OperationBody => ({ kind: "knowledge.record", knowledgeId: randomUUID(), whoId: id(k.who), act: k.act, what: k.what, otherId: k.other ? id(k.other) : null, at, passages: [], quote: "", certainty: "stated" })),
      ];
      if (bodies.length) await world.add(bodies);
      const state = await currentState(db, world.worldId);
      const report = await siftSeeds(db, { worldId: world.worldId, dryRun: true });
      runId = report.runId;
      const name = (entity: string) => state.entities[entity]?.name ?? "?";
      const seeds = report.bodies.flatMap((b) =>
        b.kind === "seed.add"
          ? [{ pattern: b.pattern, premise: b.premise, people: b.entities.map(name), records: b.facts.length + b.events.length + b.knowledge.length + b.tensions.length, status: b.status, unknown: namesIn(state, b.premise).unknown, strangers: strangersIn(state, b.premise) }]
          : [],
      );
      return {
        ok: true,
        costUsd: await costOf(db, runId),
        output: {
          records: report.records,
          modelCalls: report.calls,
          proposed: report.proposed,
          failures: report.failures,
          refused: report.refused,
          stoppedBy: report.stoppedBy,
          seeds,
          patterns: seeds.map((s) => s.pattern),
          patternsOutsideTheList: seeds.map((s) => s.pattern).filter((p) => !(SEED_PATTERN_KEYS as readonly string[]).includes(p)),
          people: [...new Set(seeds.flatMap((s) => s.people))],
          premises: seeds.map((s) => s.premise),
          premiseText: seeds.map((s) => s.premise).join("\n"),
          fewestRecords: seeds.length ? Math.min(...seeds.map((s) => s.records)) : null,
          unknownNames: seeds.flatMap((s) => s.unknown),
          strangers: seeds.flatMap((s) => s.strangers),
          notProposed: seeds.filter((s) => s.status !== "proposed").length,
        },
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), costUsd: runId ? await costOf(db, runId) : 0 };
    }
  },
});
