// The agent.showrunner target: the showrunner (src/story/showrunner, agent.agent-showrunner) as production runs it, planPartWithShowrunner,
// on one part of the medium fixture story (spine.ts) set in the Lantern Keepers world (the casting set's world.ts) built for the run.
// The case chooses the part, the reader's cast choices and seat, edits to the world, and a beat added to a chapter of the spine.
// Each run is measured, not judged: which tools it called and with what, how many steps and submits, whether code sent a part back,
// whether the continuity reviewer caught anything, the part it ended with, and whether that part passes code's checks on its own, and which invented people
// it brings on stage for the first time and which return (the bot-run report's measure of new people: src/botrun/report.ts peopleByAct).
// A case may instead plan an act at an act break (`actBreak`): then the story is read, in the same world, to the last chapter of the act before, with the acts
// before it planned as the fixture plans them and the author's intentions (the case's) set on the world, and the act is planned as production plans it
// (src/story/showrunner/acts.ts: the agent on its own model and limits, the part planner as the fallback, the ledger's and the openings' checks, the act.plan
// operation); its output adds the openings, the ledger, and how the story ends when it is played out. The models are chosen by the run's key scope, as for every target.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { z } from "zod";
import { SETTINGS } from "@/fixtures/stories/long";
import type { Db } from "@/src/db";
import { isOfferedModel } from "@/src/llm/catalog";
import { roleChoice, SITE_EFFORTS, siteModelFor, type ModelChoice } from "@/src/llm/providers";
import { currentKeyScope, withKeyScope } from "@/src/llm/scope";
import { CAST_DEFAULTS, PRESENCES, type CastSettings } from "@/src/story/cast-policy";
import { entryPointsOf, loadCastingMaterial, type CastingMaterial } from "@/src/story/casting";
import { validatePlan } from "@/src/story/headless";
import { breakOf, awaitsAct } from "@/src/story/plan-acts";
import { acceptedOffer, type Settings } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory, loadStoryOperations } from "@/src/story/store";
import { planAct } from "@/src/story/showrunner/acts";
import { planningProblems, castRulesOf, type PlannerInput } from "@/src/story/planner";
import { BuildHalt } from "@/src/llm/budget";
import { getPack } from "@/src/packs";
import { mysteryForm, spineActsOf, type PartOutputWithTurns } from "@/src/story/planner-long";
import { planPartWithShowrunner, showrunnerPrompt, type PartAgentInput } from "@/src/story/showrunner";
import { checkPart } from "@/src/story/showrunner/checks";
import type { ToolTrace } from "@/src/story/showrunner/tools";
import { peopleByAct } from "@/src/botrun/report";
import { applyEdits } from "@/src/world/edits";
import type { OperationBody } from "@/src/world/operations";
import { pinFor } from "@/src/world/snapshot";
import type { Target, TargetRun } from "../../runner/run";
import { buildEvalWorld } from "../agent.casting/world";
import { evalStory } from "./spine";

/** The ten-chapter fixture is an existing version-1 story; new medium stories use version 3's shorter count. */
const FORM = mysteryForm(getPack("genre", "mystery", 1)!);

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
  /** Plan act `part` (from 2) at its act break, with the author's intentions the world has, instead of part `part` of the spine. `playOut` goes on to the story's end, to see where the threads' ledger stands. */
  actBreak: z
    .object({
      intentions: z.object({ text: z.string().min(1).max(1200), acts: z.array(z.object({ act: z.number().int().min(1).max(6), note: z.string().max(300).default(""), pace: z.enum(["build", "ease"]).optional() })).max(6).optional() }).optional(),
      playOut: z.boolean().default(false),
    })
    .optional(),
});

/**
 * The model the sub-agents (research, continuity) run on: the site's small model at the site's effort, on the run's own key, as production runs them. The run names one model for every
 * role, the strong role's, and a sub-agent on it costs about ten times what it does in production; its worst case against its own cap is also more than the cap, so it would not run.
 * Undefined (the run's model for every role) where the run's provider is not OpenAI's, which the site's small model is on.
 */
export async function productionSmall(): Promise<ModelChoice | undefined> {
  const scope = currentKeyScope();
  const model = siteModelFor("small");
  if (!scope || scope.provider !== "openai" || !isOfferedModel("openai", model)) return undefined;
  return withKeyScope({ ...scope, models: { ...scope.models, small: model }, efforts: { ...scope.efforts, small: SITE_EFFORTS.small } }, async () => roleChoice("small", "low"));
}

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

/** The fixture's parts with the keys of their parts, as the planner writes them. */
const prefixed = (planned: PartOutputWithTurns[]): PartOutputWithTurns[] => planned.map((p, i) => ({ ...p, actions: p.actions.map((a) => ({ ...a, key: `p${i + 1}-${a.key}`, label: a.label.replace("takes her doubts of Mr. Lisle to Mr. Farrant", "names Mr. Lisle to Mr. Farrant") })) }));

/**
 * A story of the fixture in the eval world, begun on its spine with the first act in detail and read as a reader would to the break before act `act` (from 2), the acts
 * before it planned as the fixture plans them; returns its id. Each step is an operation of the story's log, checked as the engine checks it.
 */
async function storyAtBreak(db: Db, worldId: string, settings: Settings, casting: CastingMaterial, act: number, story: ReturnType<typeof evalStory>) {
  const parts = prefixed(story.planned);
  const nulls = parts.map(() => null);
  const first = FORM.assemble(story.spine, [parts[0], ...nulls.slice(1)], casting, settings, "medium");
  const whole = FORM.assemble(story.spine, parts, casting, settings, "medium");
  const plan = { ...first, spine: { acts: spineActsOf(first, "medium", { by: "planner", actions: parts[0].actions }), form: story.spine } };
  const storyId = await createStory(db, worldId, { kind: "story.start", plan, settings }, "eval");
  const append = (ops: Parameters<typeof appendStoryOperations>[2]) => appendStoryOperations(db, storyId, ops, "eval");
  /** Reads on, a chapter at a time, planning the acts before `act` as the fixture has them, until the story waits for act `act` (or, with `to`, ends). */
  const readOn = async (to: "break" | "end") => {
    for (;;) {
      const state = await loadStory(db, storyId);
      if (state.ending) return state;
      const waiting = awaitsAct(state.plan!, state.chapter);
      if (waiting === act - 1 && to === "break") return state;
      if (waiting !== null) {
        const n = waiting + 1;
        const range = state.plan!.spine!.acts[waiting];
        const breaking = state.plan!.actions.filter((a) => a.after === state.plan!.spine!.acts[waiting - 1].to);
        await append([{ kind: "act.plan", act: n, chapters: whole.acts.filter((c) => c.number >= range.from && c.number <= range.to), actions: whole.actions.filter((a) => a.key.startsWith(`p${n}-`)), openings: breaking.map((a) => ({ action: a.key, outcome: a.outcome, place: a.place, present: a.present })), run: { by: "planner", role: null, effort: null, model: null, outcome: "fixture", steps: 0, costUsd: null, seconds: 0, attempt: 1 } }]);
        continue;
      }
      const offer = acceptedOffer(state);
      if (!offer) throw new Error(`the story stands at chapter ${state.chapter} with no offer to make`);
      await append([{ kind: "choice.offer", after: state.chapter, choices: offer.map((a) => ({ action: a.key, label: a.label, told: a.label, title: `Chapter ${state.chapter + 1}` })) }]);
      const crossing = breakOf(state.plan!, state.chapter);
      await append([{ kind: "choice.make", after: state.chapter, action: offer[0].key }, ...(crossing !== null ? [{ kind: "gate.open" as const, act: crossing + 1 }] : [])]);
    }
  };
  await readOn("break");
  return { storyId, readOn };
}

export const showrunnerTarget = (db: Db): Target => ({
  id: "agent.showrunner",
  // The version derives from the run's own text (genre rules, beats, tools), so it is read from a prompt built for the first part of this story.
  prompts: () => {
    const { spine } = evalStory();
    const input = { db, form: FORM, spine, index: 0, outputs: [], given: { world: { id: "-", name: "-", rating: "teens" as const, profile: [], voice: [], characters: [], places: [] }, settings: SETTINGS, length: "medium" as const }, casting: { candidates: [], bonds: [] }, length: "medium" as const, unit: "-", options: { seq: 0 }, routeProblems };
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
        for (const p of story.spine.parts) for (const c of p.chapters) if (c.number === Number(chapter)) c.turns.push({
          event: beat,
          situationChange: beat,
          viewpointWant: story.spine.stakes ?? story.spine.hook,
          obstacle: story.spine.question,
          characterSubtext: [],
        });
      }
      if (input.actBreak) {
        if (input.part < 2) return { ok: false, error: "an act at a break is act 2 or later", costUsd: 0 };
        if (input.actBreak.intentions) {
          const applied = await applyEdits(db, world.worldId, [{ kind: "world.controls.set", controls: { intentions: input.actBreak.intentions } }], "author:eval");
          if (applied.rejected.length) return { ok: false, error: `the intentions of the case were refused: ${JSON.stringify(applied.rejected)}`, costUsd: 0 };
        }
        return await actBreakRun(db, input, world.worldId, settings, casting, story, env);
      }
      const index = input.part - 1;
      const given: PlannerInput = { world: { id: world.worldId, name: "Lantern Keepers (eval)", rating: "teens", profile: [], voice: [], characters: [], places: [] }, settings, casting, recent: [], length: "medium", entry };
      const trace: ToolTrace[] = [];
      const run: PartAgentInput<typeof story.spine, PartOutputWithTurns> = { db, form: FORM, spine: story.spine, index, outputs: story.planned.slice(0, index), given, casting, length: "medium", unit: env.unit, options: { seq, signal: env.signal, trace, smallChoice: await productionSmall(), ...(input.limits ? { limits: input.limits } : {}) }, routeProblems };
      const result = await planPartWithShowrunner(run);

      // The part as the agent ended with it, checked again by code on its own: a part that was accepted must pass here as well.
      const part = result.output;
      const checkAgain = part ? checkPart({ form: FORM, spine: story.spine, index, prior: run.outputs, casting, settings, length: "medium", rules: castRulesOf(given, FORM.pack), routeProblems }, { part, beats: result.beats }) : [];
      // The skills the run's own steps loaded: their settings carry them, and the last call of the run may be a sub-agent's, which carries none.
      const rows = result.callIds.length ? await db.selectFrom("model_call").select("settings").where("id", "in", result.callIds).execute() : [];
      const proposes = trace.filter((t) => t.name === "proposePart");
      const reads = trace.filter((t) => t.name.startsWith("world_"));
      const firstOf = (name: string) => trace.findIndex((t) => t.name === name);
      const continuity = continuityOf(trace);
      const people = peopleByAct({ cast: story.spine.cast, acts: [...run.outputs.flatMap((p) => p?.chapters ?? []), ...(part?.chapters ?? [])], actions: [...run.outputs.flatMap((p) => p?.actions ?? []), ...(part?.actions ?? [])], parts: story.spine.parts.slice(0, index + 1) })[index];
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
          // The showrunner's own calls: a sub-agent's reads (research.*, continuity.*) are traced too, and are not its calls.
          ownToolCalls: trace.filter((t) => !t.name.includes(".")).length,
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
          loadedSkills: [...new Set(rows.flatMap((r) => (r.settings as { skills?: string[] } | null)?.skills ?? []))],
          problemsAfter: checkAgain,
          chapters: part?.chapters.length ?? 0,
          actions: part?.actions.length ?? 0,
          partText: part ? wordsOf({ chapters: part.chapters, actions: part.actions }).join("\n") : "",
          firstChapterText: part ? wordsOf(part.chapters[0]).join("\n") : "",
          newPeople: part ? (people?.fresh ?? []) : [],
          returningPeople: part ? (people?.returning ?? []) : [],
          beats: result.beats,
          beatKeys: result.beats.map((b) => b.key),
          part,
        },
      };
    } catch (e) {
      if (e instanceof BuildHalt) throw e;
      return { ok: false, error: e instanceof Error ? e.message : String(e), costUsd: await costOf(db, env.unit) };
    }
  },
});

/** Plans act `input.part` of the fixture at its break, as production does, and measures the run and the plan it left in the story's log. */
async function actBreakRun(db: Db, input: z.infer<typeof ShowrunnerCase>, worldId: string, settings: Settings, casting: CastingMaterial, story: ReturnType<typeof evalStory>, env: { unit: string; signal?: AbortSignal }): Promise<TargetRun> {
  const act = input.part;
  const { storyId, readOn } = await storyAtBreak(db, worldId, settings, casting, act, story);
  const trace: ToolTrace[] = [];
  const result = await planAct(db, storyId, act, { attempt: 1, signal: env.signal, trace, smallChoice: await productionSmall(), ...(input.limits ? { limits: input.limits } : {}) });
  let state = await loadStory(db, storyId);
  /** The ledger as the act is planned, before the story goes on. */
  const atBreak = state.ledger ?? null;
  if (result.ok === true && input.actBreak?.playOut) state = await readOn("end");
  const op = (await loadStoryOperations(db, storyId)).find((o) => o.body.kind === "act.plan" && o.body.act === act)?.body;
  const planned = op && op.kind === "act.plan" ? op : null;
  const proposes = trace.filter((t) => t.name === "proposePart");
  const firstOf = (name: string) => trace.findIndex((t) => t.name === name);
  const continuity = continuityOf(trace);
  const by = result.ok === true ? result.run.by : null;
  const people = planned && state.plan ? peopleByAct(state.plan)[act - 1] : undefined;
  return {
    ok: true,
    costUsd: await costOf(db, `story/${storyId}`),
    output: {
      outcome: result.ok === true ? result.run.outcome : result.ok === false ? result.outcome : "skipped",
      error: result.ok === false ? result.error : result.ok === "skipped" ? result.why : null,
      steps: result.ok === true ? result.run.steps : 0,
      costUsd: result.ok === true ? result.run.costUsd : null,
      model: result.ok === true ? result.run.model : null,
      effort: result.ok === true ? result.run.effort : null,
      seconds: result.ok === true ? result.run.seconds : null,
      fellBack: by === "planner",
      toolCalls: trace.map((t) => ({ name: t.name, args: JSON.stringify(t.input).slice(0, 600) })),
      toolNames: [...new Set(trace.map((t) => t.name))].sort(),
      toolText: trace.filter((t) => t.name.startsWith("world_")).map((t) => text(t.output)).join("\n"),
      researchCalls: trace.filter((t) => t.name === "research").length,
      storyState: trace.filter((t) => t.name === "story_state").map((t) => (t.input as { topic?: string }).topic ?? ""),
      proposals: proposes.length,
      rejectedProposals: proposes.filter((t) => Array.isArray(t.output) && t.output.length > 0).length,
      submits: trace.filter((t) => t.name === "submit").length,
      rejectedSubmits: trace.filter((t) => t.name === "submit" && Array.isArray(t.output) && t.output.length > 0).length,
      proposedBeforeSubmit: firstOf("proposePart") >= 0 && (firstOf("submit") < 0 || firstOf("proposePart") < firstOf("submit")),
      continuityCalls: continuity.calls,
      continuityConflicts: continuity.caught,
      // The reducer checked the act again when it was appended: an act that is in the log passes code's checks on its own.
      problemsAfter: planned ? [] : result.ok === false ? [result.error] : ["the act was not planned"],
      chapters: planned?.chapters.length ?? 0,
      actions: planned?.actions.length ?? 0,
      openings: planned?.openings ?? [],
      partText: planned ? wordsOf({ chapters: planned.chapters, actions: planned.actions, openings: planned.openings }).join("\n") : "",
      firstChapterText: planned ? wordsOf(planned.chapters[0]).join("\n") : "",
      newPeople: people?.fresh ?? [],
      returningPeople: people?.returning ?? [],
      ledger: atBreak,
      ended: state.ending,
      ledgerClosedAtEnd: state.ending ? (state.ledger?.closed ?? []) : [],
      ledgerOpenAtEnd: state.ending ? (state.ledger?.open ?? []) : [],
    },
  };
}
