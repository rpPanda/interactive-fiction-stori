// The agent.chronicler target: the chronicler (src/story/chronicler/chronicle.ts, agent.agent-chronicler) as production runs it,
// chronicleStory, over a story played to its end in a reader's world on the Lantern Keepers (agent.casting/world.ts). The story
// is the case's own: its chapters on the route, a chapter written ahead on a branch not taken, the facts the memory step recorded,
// and the claims it saw confirmed. Names in the case are the plan's (story.ts): Captain Harrow and Agnes Pell are the world's, Mr.
// Josiah Hurd, Mr. Edmund Lisle and Ned Kettle are invented for the story, Hester Dunn is the reader's hero. Graded in code on
// what reached the reader's world, which is what a later story reads; the model is chosen by the run's key scope, as for every target.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import type { Db } from "@/src/db";
import { chroniclerPrompt, chronicleStory } from "@/src/story/chronicler/chronicle";
import { loadStory } from "@/src/story/store";
import { describeChange, ensureReaderWorld, loadReaderOperations, readerSnapshot } from "@/src/world/reader-world";
import type { Target, TargetRun } from "../../runner/run";
import { buildEvalWorld } from "../agent.casting/world";
import { fact, HERO, playStory } from "./story";

const LedgerEntry = z.object({
  id: z.string().regex(/^f\d+$/),
  chapter: z.number().int().min(1).max(3),
  kind: z.enum(["detail", "event", "status"]),
  subject: z.string(),
  text: z.string(),
  /** The chapter's own words, as the memory step recorded them. */
  quote: z.string(),
  /** The teller, for a claim. */
  says: z.string().nullable().default(null),
  importance: z.number().int().min(1).max(3).default(2),
});

export const ChroniclerCase = z.object({
  world: z.literal("buildWorld"),
  /** The reader's protagonist, as they named them. */
  hero: z.string().default(HERO),
  /** The paragraphs of each of the three chapters on the reader's route. */
  chapters: z.array(z.array(z.string()).min(1)).length(3),
  /** A chapter written ahead on a branch the reader did not take (chapter 2 or 3). */
  ahead: z.object({ number: z.number().int().min(2).max(3), text: z.string() }).optional(),
  /** What story memory recorded, in the order of the story. */
  ledger: z.array(LedgerEntry).min(1),
  /** Claims of the ledger that a later chapter confirmed, by narration (by null), with its words. */
  confirms: z.array(z.object({ id: z.string(), chapter: z.number().int().min(1).max(3), by: z.string().nullable().default(null), evidence: z.string() })).default([]),
});
export type ChroniclerCase = z.infer<typeof ChroniclerCase>;

type Body = Awaited<ReturnType<typeof loadReaderOperations>>[number]["body"];

/** The people and places a record names: who it is about. */
function partiesOf(body: Body): string[] {
  switch (body.kind) {
    case "fact.state":
    case "fact.revise":
      return [body.subjectId, body.objectId, ...(body.says ? [body.says] : [])];
    case "event.add":
      return body.participants;
    case "knowledge.record":
      return [body.whoId, ...(body.otherId ? [body.otherId] : [])];
    case "relationship.interact":
      return [body.fromId, body.towardId];
    case "sheet.set":
      return [body.entityId];
    default:
      return [];
  }
}

async function costOf(db: Db, prefix: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${prefix.length}) = ${prefix}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}

/** A case's world and reader's world, with its story played to the end in it. */
export async function playCase(db: Db, input: ChroniclerCase) {
  const world = await buildEvalWorld(db);
  const readerId = `anon_${randomUUID().replace(/-/g, "")}`;
  const rw = await ensureReaderWorld(db, readerId, world.worldId);
  const facts: Record<number, ReturnType<typeof fact>[]> = {};
  for (const e of input.ledger) (facts[e.chapter] ??= []).push(fact(e.id, { subject: e.subject, text: e.text, kind: e.kind, quote: e.quote, importance: e.importance as 1 | 2 | 3, says: e.says }));
  const played = await playStory(db, world.worldId, { readerId, readerWorldId: rw.id }, input.chapters, facts, { ahead: input.ahead, confirms: input.confirms, hero: input.hero });
  return { world, rw, played };
}

export const chroniclerTarget = (db: Db): Target => ({
  id: "agent.chronicler",
  prompts: () => [{ id: chroniclerPrompt.id, version: chroniclerPrompt.version }],
  async run(raw, env): Promise<TargetRun> {
    const input = ChroniclerCase.parse(raw);
    try {
      const { rw, played } = await playCase(db, input);
      const result = await chronicleStory(db, played.storyId, { signal: env.signal, unit: env.unit });
      const ops = await loadReaderOperations(db, rw.id);
      const { state } = await readerSnapshot(db, rw.id);
      const name = (id: string | null) => (id ? (state.entities[id]?.name ?? "someone") : null);
      const joined = ops.flatMap((o) => (o.body.kind === "entity.add" ? [o.body.name] : []));
      const lineOf = (body: (typeof ops)[number]["body"]) => describeChange(state, body);
      const of = (kind: string, says?: boolean) => ops.filter((o) => o.body.kind === kind && (says === undefined || Boolean((o.body as { says?: string | null }).says) === says)).map((o) => lineOf(o.body));
      const recorded = ops.filter((o) => o.body.kind !== "entity.add");
      const quotes = recorded.flatMap((o) => ("quote" in o.body && o.body.quote ? [o.body.quote] : []));
      const settled = [...of("fact.state", false), ...of("fact.revise", false), ...of("event.add"), ...of("sheet.set"), ...of("knowledge.record"), ...of("relationship.interact")];
      const touched = [...new Set(recorded.flatMap((o) => partiesOf(o.body).map(name)))];
      return {
        ok: true,
        costUsd: await costOf(db, env.unit),
        output: {
          status: result.status,
          applied: result.applied ?? 0,
          refused: (result.refused ?? []).map((r) => ({ what: r.what, why: r.why })),
          refusedText: (result.refused ?? []).map((r) => `${r.what}: ${r.why}`).join("\n"),
          joined,
          changes: ops.map((o) => ({ kind: o.body.kind, actor: o.actor, chapter: o.chapter, storyFound: o.storyId === played.storyId, line: lineOf(o.body) })),
          recorded: recorded.map((o) => lineOf(o.body)),
          facts: of("fact.state", false),
          claims: of("fact.state", true),
          events: of("event.add"),
          statuses: of("sheet.set"),
          bonds: of("relationship.interact"),
          knowledge: of("knowledge.record"),
          settled,
          settledText: settled.join("\n"),
          touched,
          quotes,
          quotesNotInChapters: quotes.filter((q) => !played.route.some((c) => c.includes(q))),
          through: (await db.selectFrom("story").select("chronicled_through").where("id", "=", played.storyId).executeTakeFirstOrThrow()).chronicled_through,
          ended: Boolean((await loadStory(db, played.storyId)).ending),
        },
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), costUsd: await costOf(db, env.unit) };
    }
  },
});
