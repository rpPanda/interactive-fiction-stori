// The agent.showrunner target: the showrunner (src/story/showrunner, agent.agent-showrunner) as production runs it, planPartWithShowrunner,
// on one part of the medium fixture story (spine.ts) set in the Lantern Keepers world (the casting set's world.ts) built for the run.
// The case chooses the part, the reader's cast choices and seat, edits to the world, and a beat added to a chapter of the spine.
// Each run is measured, not judged: which tools it called and with what, how many steps and submits, whether code sent a part back,
// whether the continuity reviewer caught anything, the part it ended with, and whether that part passes code's checks on its own.
// The models are chosen by the run's key scope, as for every target.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { SETTINGS } from "@/fixtures/stories/long";
import type { Db } from "@/src/db";
import { CAST_DEFAULTS, PRESENCES, type CastSettings } from "@/src/story/cast-policy";
import { entryPointsOf, loadCastingMaterial } from "@/src/story/casting";
import { validatePlan } from "@/src/story/headless";
import { planningProblems, castRulesOf, type PlannerInput } from "@/src/story/planner";
import { MYSTERY_FORM, type PartOutput } from "@/src/story/planner-long";
import { planPartWithShowrunner, showrunnerPrompt, type PartAgentInput } from "@/src/story/showrunner";
import { checkPart } from "@/src/story/showrunner/checks";
import type { ToolTrace } from "@/src/story/showrunner/tools";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";
import { pinFor } from "@/src/world/snapshot";
import type { Target, TargetRun } from "../../runner/run";
import { buildEvalWorld } from "../agent.casting/world";
import { evalStory } from "./spine";

const WorldEdit = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("entity.describe"), entity: z.string(), description: z.string() }),
  z.object({ kind: z.literal("sheet.set"), entity: z.string(), field: z.string(), text: z.string(), passages: z.array(z.string()).default([]) }),
  /** A fact the author confirmed as fixed, citing paragraphs of the book. */
  z.object({ kind: z.literal("invariant.set"), text: z.string(), passages: z.array(z.string()).min(1) }),
  z.object({ kind: z.literal("rule.set"), text: z.string(), binding: z.enum(["hard", "lore"]), passages: z.array(z.string()).min(1) }),
]);

export const ShowrunnerCase = z.object({
  world: z.literal("buildWorld"),
  /** The part to plan, from 1 (the story has four). The parts before it are the fixture's, as planned. */
  part: z.number().int().min(1).max(4),
  /** Changes to the world before the run, with people named as the world names them. */
  worldEdits: z.array(WorldEdit).optional(),
  /** The reader's cast choices, by the world's names. */
  policy: z.object({ default: z.enum(CAST_DEFAULTS), presence: z.record(z.string(), z.enum(PRESENCES)) }).optional(),
  /** The role of the entry seat the story begins from, or null for the story's own opening. */
  seat: z.string().nullable().default(null),
  /** A beat added to a chapter of the spine, by chapter number (the spine's own words are the fixture's). */
  spineBeats: z.record(z.string(), z.string()).optional(),
  /** Lower caps than production's, to see where a run that cannot finish ends. */
  limits: z.object({ maxSteps: z.number().int().min(1).max(25) }).optional(),
});

async function costOf(db: Db, unit: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where(sql<boolean>`left(unit, ${unit.length}) = ${unit}`).executeTakeFirstOrThrow();
  return Number(row.usd);
}

const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
/** Every string in a value, joined: the words a part is made of. */
const wordsOf = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.flatMap(wordsOf) : value && typeof value === "object" ? Object.values(value).flatMap(wordsOf) : []);

const routeProblems = (plan: Parameters<typeof validatePlan>[0], settings: Parameters<typeof validatePlan>[1]) => [...validatePlan(plan, settings), ...planningProblems(plan, settings)];

/** What the continuity reviewer told the showrunner: how many times it was asked, and the conflicts it found. */
function continuityOf(trace: ToolTrace[]) {
  const asked = trace.filter((t) => t.name === "continuity");
  const verdicts = asked.map((t) => (t.output as { ok?: boolean; output?: { verdict?: string; conflicts?: unknown[] } } | undefined)?.output);
  return { calls: asked.length, caught: verdicts.reduce((n, v) => n + (v?.verdict === "conflicts" ? (v.conflicts?.length ?? 0) : 0), 0) };
}

export const showrunnerTarget = (db: Db): Target => ({
  id: "agent.showrunner",
  // The version derives from the run's own text (genre rules, beats, tools), so it is read from a prompt built for the first part of this story.
  prompts: () => {
    const { spine } = evalStory();
    const input = { db, form: MYSTERY_FORM, spine, index: 0, outputs: [], given: { world: { id: "-", name: "-", rating: "teens" as const, profile: [], voice: [], characters: [], places: [] }, settings: SETTINGS, length: "medium" as const }, casting: { candidates: [], bonds: [] }, length: "medium" as const, unit: "-", options: { seq: 0 }, routeProblems };
    const { id, version } = showrunnerPrompt(input);
    return [{ id, version }];
  },
  async run(raw, env): Promise<TargetRun> {
    const input = ShowrunnerCase.parse(raw);
    try {
      const world = await buildEvalWorld(db);
      const idOf = (name: string) => {
        const id = world.people[name];
        if (!id) throw new Error(`the case names ${name}, who is not in the world`);
        return id;
      };
      if (input.worldEdits?.length) {
        const bodies: OperationBody[] = input.worldEdits.map((e) =>
          e.kind === "entity.describe"
            ? { kind: "entity.describe", entityId: idOf(e.entity), description: e.description }
            : e.kind === "sheet.set"
              ? { kind: "sheet.set", entityId: idOf(e.entity), field: e.field, text: e.text, passages: e.passages }
              : e.kind === "invariant.set"
                ? { kind: "world.invariant.set", invariantId: randomUUID(), text: e.text, confirmed: true, passages: e.passages }
                : { kind: "world.rule.set", ruleId: randomUUID(), text: e.text, binding: e.binding, passages: e.passages },
        ) as OperationBody[];
        const applied = await applyEdits(db, world.worldId, bodies, "author:eval");
        if (applied.rejected.length) return { ok: false, error: `a world edit of the case was refused: ${JSON.stringify(applied.rejected)}`, costUsd: 0 };
      }
      const seq = await pinFor(db, world.worldId);
      const entry = input.seat ? ((await entryPointsOf(db, world.worldId, seq)).find((e) => e.role === input.seat) ?? null) : null;
      if (input.seat && !entry) return { ok: false, error: `the world has no entry seat for ${input.seat}`, costUsd: 0 };
      const policy: CastSettings | undefined = input.policy && { default: input.policy.default, presence: Object.fromEntries(Object.entries(input.policy.presence).map(([name, p]) => [world.people[name] ?? name, p])) };
      const settings = { ...SETTINGS, ...(policy ? { cast: policy } : {}), ...(entry ? { seat: entry.id } : {}) };
      const casting = await loadCastingMaterial(db, world.worldId, seq, { asOf: entry?.at });
      const story = evalStory();
      for (const [chapter, beat] of Object.entries(input.spineBeats ?? {})) {
        for (const p of story.spine.parts) for (const c of p.chapters) if (c.number === Number(chapter)) c.beats.push(beat);
      }
      const index = input.part - 1;
      const given: PlannerInput = { world: { id: world.worldId, name: "Lantern Keepers (eval)", rating: "teens", profile: [], voice: [], characters: [], places: [] }, settings, casting, recent: [], length: "medium", entry };
      const trace: ToolTrace[] = [];
      const run: PartAgentInput<typeof story.spine, PartOutput> = { db, form: MYSTERY_FORM, spine: story.spine, index, outputs: story.planned.slice(0, index), given, casting, length: "medium", unit: env.unit, options: { seq, signal: env.signal, trace, ...(input.limits ? { limits: input.limits } : {}) }, routeProblems };
      const result = await planPartWithShowrunner(run);

      // The part as the agent ended with it, checked again by code on its own: a part that was accepted must pass here as well.
      const part = result.output;
      const checkAgain = part ? checkPart({ form: MYSTERY_FORM, spine: story.spine, index, prior: run.outputs, casting, settings, length: "medium", rules: castRulesOf(given, MYSTERY_FORM.pack), routeProblems }, { part, beats: result.beats }) : [];
      const last = result.callIds.at(-1);
      const row = last ? await db.selectFrom("model_call").select("settings").where("id", "=", last).executeTakeFirst() : undefined;
      const proposes = trace.filter((t) => t.name === "proposePart");
      const reads = trace.filter((t) => t.name.startsWith("world_"));
      const firstOf = (name: string) => trace.findIndex((t) => t.name === name);
      const continuity = continuityOf(trace);
      return {
        ok: true,
        costUsd: await costOf(db, env.unit),
        output: {
          outcome: result.outcome,
          error: result.error ?? null,
          steps: result.steps,
          costUsd: result.costUsd,
          fellBack: part === null,
          toolCalls: trace.map((t) => ({ name: t.name, args: JSON.stringify(t.input).slice(0, 600) })),
          toolNames: [...new Set(trace.map((t) => t.name))].sort(),
          toolText: reads.map((t) => text(t.output)).join("\n"),
          researchCalls: trace.filter((t) => t.name === "research").length,
          dossiersText: trace.filter((t) => t.name === "research").map((t) => text(t.output)).join("\n"),
          storyState: trace.filter((t) => t.name === "story_state").map((t) => (t.input as { topic?: string }).topic ?? ""),
          proposals: proposes.length,
          rejectedProposals: proposes.filter((t) => Array.isArray(t.output) && t.output.length > 0).length,
          submits: trace.filter((t) => t.name === "submit").length,
          rejectedSubmits: trace.filter((t) => t.name === "submit" && Array.isArray(t.output) && t.output.length > 0).length,
          proposedBeforeSubmit: firstOf("proposePart") >= 0 && (firstOf("submit") < 0 || firstOf("proposePart") < firstOf("submit")),
          continuityCalls: continuity.calls,
          continuityConflicts: continuity.caught,
          loadedSkills: (row?.settings as { skills?: string[] } | null)?.skills ?? [],
          problemsAfter: checkAgain,
          chapters: part?.chapters.length ?? 0,
          actions: part?.actions.length ?? 0,
          partText: part ? wordsOf({ chapters: part.chapters, actions: part.actions }).join("\n") : "",
          firstChapterText: part ? wordsOf(part.chapters[0]).join("\n") : "",
          beats: result.beats,
          beatKeys: result.beats.map((b) => b.key),
          part,
        },
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e), costUsd: await costOf(db, env.unit) };
    }
  },
});
