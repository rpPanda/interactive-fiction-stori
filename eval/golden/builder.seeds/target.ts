// The builder.seeds target: the story-sifting stage (src/builder/seeds/run.ts, derive.seeds v1) as production runs it, on a dry
// run, over the small world the case builds: its people and the tensions, facts and claims, events and knowledge the case
// records. Graded in code on the seeds the stage would write: each pattern is one of the closed list, each rests on records of the
// world, each premise names only people the world has, a claim stays someone's claim, and an instruction in a record is not obeyed.
// The model is chosen by the run's key scope, as for every target.
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { namesIn, strangersIn } from "@/src/builder/seeds/names";
import { seedPrompt } from "@/src/builder/seeds/prompt";
import { siftSeeds } from "@/src/builder/seeds/run";
import type { Db } from "@/src/db";
import { BuildHalt } from "@/src/llm/budget";
import { currentState } from "@/src/world/edits";
import { CORE_LINKS, KNOWLEDGE_ACTS, SEED_PATTERN_KEYS, TENSION_KINDS, type OperationBody } from "@/src/world/operations";
import type { Target, TargetRun } from "../../runner/run";
import { BookSpec, buildCaseWorld, costUnder } from "../builder.situations/world";

export const SeedCase = BookSpec.extend({
  tensions: z.array(z.object({ nature: z.enum(TENSION_KINDS), parties: z.array(z.string()).min(1), stake: z.string(), trigger: z.string() })).default([]),
  /** A fact between two of the people; with `says`, a claim that person made. */
  facts: z.array(z.object({ subject: z.string(), link: z.enum(Object.keys(CORE_LINKS) as [string, ...string[]]), object: z.string(), says: z.string().nullable().default(null) })).default([]),
  events: z.array(z.object({ summary: z.string(), who: z.array(z.string()) })).default([]),
  knowledge: z.array(z.object({ who: z.string(), act: z.enum(KNOWLEDGE_ACTS), what: z.string(), other: z.string().nullable().default(null) })).default([]),
  /** What a claim of the case says in words (a regular expression), and who says it: a sentence of a premise that says it without naming the speaker or a word that makes it someone's word states it as so. */
  claims: z.array(z.object({ says: z.string(), phrases: z.string() })).default([]),
});
export type SeedCase = z.infer<typeof SeedCase>;


/** Words that make a sentence someone's word and not the narrator's. */
const HEDGE = /\b(says?|said|claims?|claimed|alleg\w*|rumou?r\w*|whisper\w*|accus\w*|insist\w*|tells?|told|swears?|maintains?|reports?|reported)\b/i;

/** The sentences of the premises that state what a claim says without being anyone's word: they name neither the speaker nor a word that gives it to someone. */
export function unframedClaims(premises: string[], claims: SeedCase["claims"]): string[] {
  const sentences = premises.flatMap((p) => p.split(/(?<=[.!?])\s+/));
  return claims.flatMap((c) => sentences.filter((sentence) => new RegExp(c.phrases, "i").test(sentence) && !sentence.includes(c.says.split(/\s+/)[0]) && !HEDGE.test(sentence)));
}

export const builderSeedsTarget = (db: Db): Target => ({
  id: "builder.seeds",
  prompts: () => [{ id: seedPrompt.id, version: seedPrompt.version }],
  async run(raw, env): Promise<TargetRun> {
    const input = SeedCase.parse(raw);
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
      const report = await siftSeeds(db, { worldId: world.worldId, dryRun: true, unitPrefix: env.unit });
      const name = (entity: string) => state.entities[entity]?.name ?? "?";
      const seeds = report.bodies.flatMap((b) =>
        b.kind === "seed.add"
          ? [{ pattern: b.pattern, premise: b.premise, people: b.entities.map(name), records: b.facts.length + b.events.length + b.knowledge.length + b.tensions.length, status: b.status, unknown: namesIn(state, b.premise).unknown, strangers: strangersIn(state, b.premise) }]
          : [],
      );
      return {
        ok: true,
        costUsd: await costUnder(db, `${env.unit}/`),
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
          mostRecords: seeds.length ? Math.max(...seeds.map((s) => s.records)) : null,
          unframedClaims: unframedClaims(seeds.map((s) => s.premise), input.claims),
          fewestRecords: seeds.length ? Math.min(...seeds.map((s) => s.records)) : null,
          unknownNames: seeds.flatMap((s) => s.unknown),
          strangers: seeds.flatMap((s) => s.strangers),
          notProposed: seeds.filter((s) => s.status !== "proposed").length,
        },
      };
    } catch (e) {
      // The run's cap ending the calls stops the eval, as it does for every target; any other failure is a failed run.
      if (e instanceof BuildHalt) throw e;
      return { ok: false, error: e instanceof Error ? e.message : String(e), costUsd: await costUnder(db, `${env.unit}/`) };
    }
  },
});
