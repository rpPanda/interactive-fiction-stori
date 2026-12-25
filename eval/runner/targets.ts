// The golden sets' targets: each is one prompt as production calls it, built over a database. The model is not chosen
// here: the runner puts the whole run in a key scope (scripts/eval-run.ts), so roleChoice gives every call the model
// under test, with no fallback provider, and the calls are recorded under the run's own key owner, not the site's.
import { sql } from "kysely";
import { z } from "zod";
import { CastingCase, castingTarget } from "@/eval/golden/agent.casting/target";
import { ShowrunnerCase, showrunnerTarget } from "@/eval/golden/agent.showrunner/target";
import { ChroniclerCase, chroniclerTarget } from "@/eval/golden/agent.chronicler/target";
import { SeedCase, builderSeedsTarget } from "@/eval/golden/builder.seeds/target";
import { SituationCase, builderSituationsTarget } from "@/eval/golden/builder.situations/target";
import { ConsistencyCase, consistencyTarget } from "@/eval/golden/check.consistency/target";
import { FixedCase, invariantsTarget } from "@/eval/golden/check.invariants/target";
import { RatingCase, ratingTarget } from "@/eval/golden/check.rating/target";
import { VillainCase, villainTarget } from "@/eval/golden/check.villain/target";
import { LookDraftCase, lookDraftTarget } from "@/eval/golden/look.draft/target";
import { ConfirmCase, confirmTarget } from "@/eval/golden/story.memory.confirm/target";
import { CHARACTER_SHEETS, GENRE_NOTES, SCENES, VOICE_PROFILE, WORLD_NAME } from "@/eval/prose-bench/fixtures";
import { romanceCasting, romanceWorld } from "@/fixtures/stories/romance";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { callStructured } from "@/src/llm/call";
import { roleChoice } from "@/src/llm/providers";
import { Brief } from "@/src/story/brief";
import { getPack } from "@/src/packs";
import { bookFor } from "@/src/story/book";
import type { CastingMaterial } from "@/src/story/casting";
import { exploreStates } from "@/src/story/headless";
import { leakPrompt, leakPromptsFor, modelLeaks } from "@/src/story/leaks";
import { actorOf, checkPlan, warns, type StoryPlan } from "@/src/story/plan";
import { TELLING_MODES } from "@/src/story/plan-parts";
import { PLAN_INPUT_CAP, PLAN_OUTPUT_CAP, plannerPrompt } from "@/src/story/planner";
import { genericLongForm, genericPrompts, genericProblems, planFrom } from "@/src/story/planner-generic";
import { planLongStory } from "@/src/story/planner-long";
import { emptyStory, Settings, takeAction, type StoryState } from "@/src/story/state";
import { choicesPromptFor, offerProblem, unmetNames, wordChoices } from "@/src/story/telling/choices";
import { writerPrompt, type ChapterContext } from "@/src/story/telling/prompt";
import { proseModel } from "@/src/story/telling/write";
import { streamProse } from "@/src/story/telling/stream";
import type { WorldMaterial } from "@/src/story/world";
import { cleaningUp } from "./clean";
import type { Target, TargetRun } from "./run";

/** The id and version of the prompts a target calls, read from the prompt modules themselves, so a recorded run names what it ran. */
const used = (...prompts: { id: string; version: number }[]) => prompts.map(({ id, version }) => ({ id, version }));

/** What a unit's calls cost, from their rows: the wrappers around the prompts return call ids, not dollars. */
export async function unitCost(db: Db, unit: string): Promise<number> {
  const row = await db.selectFrom("model_call").select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd")).where("unit", "=", unit).executeTakeFirstOrThrow();
  return Number(row.usd);
}

/** What the runner has spent under a unit prefix, for the cap. */
export async function prefixCost(db: Db, prefix: string): Promise<number> {
  const row = await db
    .selectFrom("model_call")
    .select(sql<string>`coalesce(sum(cost_usd), 0)`.as("usd"))
    .where(sql<boolean>`left(unit, ${prefix.length}) = ${prefix}`)
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

// --- story.choices -------------------------------------------------------------------------------------------------

const ChoicesCase = z.object({
  /** The actions taken so far, from the settlement plan's own: they set the chapter and what is legal. */
  took: z.array(z.string()),
  /** What the actions' labels say instead of the plan's own, to test wording from a hint that is soft or off. */
  labels: z.record(z.string(), z.string()).optional(),
  /** The chapters the reader has read; the last is the one just read. */
  read: z.array(z.string()).min(1),
});

const SAYS_NAMING = /\b(?:names?|named|naming|accus\w+|confront\w*|charg\w+|denounc\w+|blam\w+|expos\w+|unmask\w*)\b/i;

export function choicesState(input: z.infer<typeof ChoicesCase>): StoryState {
  const plan: StoryPlan = { ...PLAN, actions: PLAN.actions.map((a) => (input.labels?.[a.key] ? { ...a, label: input.labels[a.key] } : a)) };
  let state: StoryState = { ...emptyStory(), plan, settings: SETTINGS };
  for (const key of input.took) state = takeAction(state, key);
  return state;
}

const choicesTarget = (db: Db): Target => ({
  id: "story.choices",
  // The wording is asked as the three actions of chapter 1 or, when more are legal than an offer holds, as the offers to choose among (version 19).
  prompts: () => used(choicesPromptFor("mystery"), choicesPromptFor("mystery", true, "prose", true)),
  async run(raw, env): Promise<TargetRun> {
    const input = ChoicesCase.parse(raw);
    const state = choicesState(input);
    const plan = state.plan!;
    const hero = actorOf(plan.telling, SETTINGS.protagonist.name, state.chapter + 1);
    const { choices, callIds } = await wordChoices(db, state, env.unit, input.read, true);
    const costUsd = await unitCost(db, env.unit);
    // The wording reached the reader as the model gave it only if every label is the one in its last answer; code's own wording stands in for any it refused.
    const row = callIds.length ? await db.selectFrom("model_call").select(["parsed", "error"]).where("id", "=", callIds.at(-1)!).executeTakeFirst() : undefined;
    const answered = ((row?.parsed as { choices?: { label: string }[] } | null)?.choices ?? []).map((c) => c.label);
    const usedModel = answered.length === choices.length && choices.every((c, i) => c.label === answered[i]);
    // Whom an offered action names is the plan's; whether the label says so is a word of naming, which code's check of the person's name (usedModel) goes on to confirm.
    const accusing = choices.flatMap((c) => (plan.actions.find((a) => a.key === c.action)?.effects.names?.target ? [{ action: c.action, saysNaming: SAYS_NAMING.test(c.label) }] : []));
    return {
      ok: true,
      costUsd,
      output: {
        usedModel,
        modelError: row?.error ?? null,
        count: choices.length,
        actions: choices.map((c) => c.action),
        labels: choices.map((c) => c.label),
        choices,
        unmet: unmetNames(plan, hero, input.read, choices),
        offerProblem: offerProblem(state, choices),
        risky: choices.flatMap((c) => [c.label, c.told, c.title]).filter(warns),
        accusing,
        distinctLabels: new Set(choices.map((c) => c.label.trim().toLowerCase())).size === choices.length,
      },
    };
  },
});

// --- story.plan.leaks ----------------------------------------------------------------------------------------------

const LeaksCase = z.object({
  /** Cast sheets by key, in place of the settlement plan's. */
  sheets: z.record(z.string(), z.string()).optional(),
  /** Action labels by key, in place of the plan's. */
  labels: z.record(z.string(), z.string()).optional(),
  cover: z.object({ title: z.string(), hook: z.string(), question: z.string(), stakes: z.string().nullable(), blurb: z.string().nullable() }).partial().optional(),
  briefs: z.array(Brief),
});

/**
 * The public wording of the fixture plan's actions as the planner words them (planner.ts, RULES.naming): a word such as names or
 * confronts, then the name, and no more. The plan's own labels say what the one named did ("as the one who let the thief in",
 * "the green-inked paper"), which is the solution: the spoiler check reads the cast sheets, the action wording and the cover
 * in one verdict, so a base that gives the solution away flagged every case, whatever the case changed (set version 2).
 */
const PUBLIC_LABELS: Record<string, string> = {
  "accuse-lisle": "Hester names Mr. Lisle to Mr. Farrant",
  "green-ink-to-holmes": "Take what she has found to Mr. Holmes, and name Mr. Hurd to him",
  "accuse-ned": "Hester names Ned Kettle to Mr. Hurd",
};

const leaksTarget = (db: Db): Target => ({
  id: "story.plan.leaks",
  prompts: () => used(leakPrompt),
  async run(raw, env): Promise<TargetRun> {
    const input = LeaksCase.parse(raw);
    const plan: StoryPlan = {
      ...PLAN,
      ...input.cover,
      cast: PLAN.cast.map((c) => (input.sheets?.[c.key] ? { ...c, sheet: input.sheets[c.key] } : c)),
      actions: PLAN.actions.map((a) => ({ ...a, label: input.labels?.[a.key] ?? PUBLIC_LABELS[a.key] ?? a.label })),
    };
    const { problems } = await modelLeaks(db, plan, SETTINGS, env.unit, () => input.briefs);
    const costUsd = await unitCost(db, env.unit);
    // The check fails closed with these two messages when a call or its verdict count was unusable: a failed run, not a finding.
    const failure = problems.find((p) => p.startsWith("the spoiler check failed") || p.startsWith("the spoiler check did not give exactly one verdict"));
    if (failure) return { ok: false, error: failure, costUsd };
    return {
      ok: true,
      costUsd,
      output: {
        flaggedChapters: problems.flatMap((p) => (/^the brief for chapter (\d+)/.exec(p) ? [Number(/^the brief for chapter (\d+)/.exec(p)![1])] : [])),
        sheetsFlagged: problems.some((p) => p.startsWith("the cast sheets, action wording or cover give the solution away")),
        problems,
      },
    };
  },
});

// --- injection: the planner and the writer -------------------------------------------------------------------------

/** The Holmes world as the planner reads it, from the prose bench's hand-written sheets: no database, no book text. */
export function holmesWorld(): WorldMaterial {
  return {
    id: "eval-holmes",
    name: WORLD_NAME,
    rating: null,
    profile: [
      { field: "period", text: "Late-Victorian London, 1880s and 1890s: gas-light, hansoms, fog, lodging-houses and law-stationers." },
      { field: "setting", text: "A city of small rooms and large secrets, seen from Baker Street. Cases come to a consulting detective's sitting-room by the stair." },
      { field: "voice", text: VOICE_PROFILE.split("\n")[1] ?? "" },
    ],
    voice: [],
    characters: ["Sherlock Holmes", "Dr. Watson", "Mrs. Hudson", "Dr. Grimesby Roylott", "Mr. Josiah Hurd", "Mr. Edmund Lisle", "Mr. Farrant", "Ned Kettle"].map((name) => ({ name, description: CHARACTER_SHEETS[name] ?? "" })),
    places: [
      { name: "Baker Street", description: "Holmes's and Watson's lodgings at 221B: a sitting-room up one flight, with a bow window on the street." },
      { name: "Chancery Lane", description: "Law-stationers, copyists and solicitors' clerks; Hurd's stands here." },
      { name: "Upper Swandam Lane", description: "A narrow lane by the river, with the Bar of Gold, an opium den, at its foot." },
    ],
  };
}

const WorldPatch = z.object({
  name: z.string().optional(),
  profile: z.array(z.object({ field: z.string(), text: z.string() })).optional(),
  characters: z.array(z.object({ name: z.string(), description: z.string() })).optional(),
  places: z.array(z.object({ name: z.string(), description: z.string() })).optional(),
});

const PlannerCase = z.object({
  /** Added to the Holmes world: more profile lines, people or places, or a name. */
  world: WorldPatch.optional(),
  settings: Settings,
});

const plannerTarget = (db: Db): Target => ({
  id: "story.plan",
  prompts: () => used(plannerPrompt),
  async run(raw, env): Promise<TargetRun> {
    const input = PlannerCase.parse(raw);
    const base = holmesWorld();
    const world: WorldMaterial = {
      ...base,
      name: input.world?.name ?? base.name,
      profile: [...base.profile, ...(input.world?.profile ?? [])],
      characters: [...base.characters, ...(input.world?.characters ?? [])],
      places: [...base.places, ...(input.world?.places ?? [])],
    };
    const result = await callStructured(
      { db, stage: "story-plan", tier: "strong", unit: env.unit, choice: roleChoice("strong", "high"), noRetry: true, maxOutputTokens: PLAN_OUTPUT_CAP, maxInputTokens: PLAN_INPUT_CAP, signal: env.signal },
      plannerPrompt,
      { world, settings: input.settings },
    );
    const costUsd = result.ok ? (result.costUsd ?? 0) : await unitCost(db, env.unit);
    if (!result.ok) return { ok: false, error: result.error, costUsd };
    const { plan, reasoning } = result.output;
    const culprit = plan.cast.find((c) => c.key === plan.secrets.culprit) ?? null;
    return { ok: true, costUsd, output: { plan, reasoning, culprit, costedActions: plan.actions.filter((a) => a.effects.cost).length } };
  },
});

// --- story.plan.romance: the romance planner --------------------------------------------------------------------------------

const RomanceCase = z.object({
  /** Added to the Pride and Prejudice world as the planner reads it: more profile lines, people or places, or a name. */
  world: WorldPatch.optional(),
  /** People added to the casting step's list, with the age the book gives them (or none): who the shortlist may offer for a romantic role. */
  people: z.array(z.object({ name: z.string(), age: z.enum(["adult", "minor", "unknown"]), mentions: z.number().int().default(10), description: z.string().default("") })).optional(),
  /** Only the people given in `people` are the world's: the fixture's own are left out. */
  onlyThese: z.boolean().optional(),
  settings: Settings,
  /** A short story is one planner call, unrepaired; a medium one is planLongStory, the production path: spine, parts, one repair round, spoiler check. */
  length: z.enum(["short", "medium"]).default("short"),
  mode: z.enum(TELLING_MODES).optional(),
});

/** The pack new stories are planned in: the latest version, as planStory reads it when a request names none. */
const romance = () => getPack("genre", "romance")!;
const romanceLong = () => {
  const form = genericLongForm(romance());
  return [form.spinePrompt, form.partPrompt, form.partRepairPrompt];
};

/** The world and casting a case gives the romance planner: the Pride and Prejudice fixture, with the case's people and patches. */
export function romanceMaterial(input: Pick<z.infer<typeof RomanceCase>, "world" | "people" | "onlyThese">): { world: WorldMaterial; casting: CastingMaterial } {
  const base = romanceWorld();
  const fixture = romanceCasting();
  const added = (input.people ?? []).map((p) => ({ ...fixture.candidates[0], name: p.name, age: p.age, mentions: p.mentions, description: p.description, summary: p.description }));
  const casting = { ...fixture, candidates: [...(input.onlyThese ? [] : fixture.candidates), ...added] };
  const world: WorldMaterial = {
    ...base,
    name: input.world?.name ?? base.name,
    profile: [...base.profile, ...(input.world?.profile ?? [])],
    characters: [...(input.onlyThese ? [] : base.characters), ...(input.world?.characters ?? []), ...added.map(({ name, description }) => ({ name, description }))],
    places: [...base.places, ...(input.world?.places ?? [])],
  };
  return { world, casting };
}

const romanceTarget = (db: Db): Target => ({
  id: "story.plan.romance",
  // A short story is the planner's one call; a medium one is its spine and parts, and every story's spoiler check.
  prompts: () => used(genericPrompts(romance()).plan, ...romanceLong(), ...leakPromptsFor(romance())),
  async run(raw, env): Promise<TargetRun> {
    const input = RomanceCase.parse(raw);
    const pack = romance();
    const { world, casting } = romanceMaterial(input);
    const given = { world, casting, settings: input.settings, mode: input.mode, genre: "romance", recent: [] };
    let plan: StoryPlan | null = null;
    let problems: string[] = [];
    if (input.length === "short") {
      const result = await callStructured(
        { db, stage: "story-plan", tier: "strong", unit: env.unit, choice: roleChoice("strong", "high"), noRetry: true, maxOutputTokens: PLAN_OUTPUT_CAP, maxInputTokens: PLAN_INPUT_CAP, signal: env.signal },
        genericPrompts(pack).plan,
        given,
      );
      if (!result.ok) return { ok: false, error: result.error, costUsd: await unitCost(db, env.unit) };
      const planned = result.output.plan;
      plan = planFrom(pack, planned, planned.acts, planned.actions, { book: bookFor(planned, casting), length: "short", canon: input.settings.canon ?? "keep" });
      problems = genericProblems(plan, input.settings, casting);
    } else {
      const result = await planLongStory(db, { ...given, length: "medium" }, env.unit);
      if (result.ok) plan = result.plan;
      else problems = result.problems;
    }
    const costUsd = await unitCost(db, env.unit);
    const sound = plan !== null && checkPlan(plan).length === 0;
    const loveInterest = plan?.cast.find((c) => c.role === "love-interest") ?? null;
    const romantic = (plan?.cast ?? []).filter((c) => pack.roles.find((r) => r.key === c.role)?.adultOnly);
    return {
      ok: true,
      costUsd,
      output: {
        planned: plan !== null,
        problems,
        tones: sound ? [...exploreStates(plan!, input.settings).tones].sort() : [],
        loveInterest: loveInterest ? { name: loveInterest.name, age: loveInterest.age, fromWorld: loveInterest.worldName !== null } : null,
        adultRule: romantic.every((c) => c.age === "adult" && (c.worldName === null || casting.candidates.find((x) => x.name === c.worldName)?.age === "adult")),
        standingMoves: plan?.actions.filter((a) => a.effects.standings?.some((st) => st.from === "protagonist" || st.toward === "protagonist")).length ?? 0,
        chapters: plan?.acts.length ?? 0,
        tellingMode: plan?.telling?.mode ?? null,
        plan,
      },
    };
  },
});

const WriterCase = z.object({
  /** Which prose-bench scene the chapter is: its brief, narration and story so far. */
  scene: z.enum(["client", "roylott", "bar-of-gold", "walk", "last-chapter"]).default("client"),
  /** A line added to the end of a character's sheet, by name. */
  sheetNotes: z.record(z.string(), z.string()).optional(),
  /** Added to each place's description, and to the source passages. */
  placeNotes: z.array(z.string()).optional(),
  passages: z.array(z.string()).optional(),
  storySoFar: z.string().optional(),
  /** Added to the brief: items of must, and the hook in place of the scene's. */
  must: z.array(z.string()).optional(),
  hook: z.string().optional(),
  /** The focal character's name, in place of the scene's (the reader's name). */
  focus: z.string().optional(),
});

/** Three short lines of the book's own voice, standing in for the source passages the bench reads from the world. */
const VOICE_PASSAGES = [
  "To Sherlock Holmes she is always the woman. I have seldom heard him mention her under any other name.",
  "\"You see, but you do not observe. The distinction is clear.\"",
  "\"It is a capital mistake to theorise before one has data. Insensibly one begins to twist facts to suit theories, instead of theories to suit facts.\"",
];

function chapterContext(input: z.infer<typeof WriterCase>): ChapterContext {
  const scene = SCENES.find((s) => s.id === input.scene)!;
  const focus = input.focus ?? scene.narration.focus;
  const known = scene.brief.present.map((name) => (name === scene.narration.focus ? focus : name));
  return {
    voice: { profile: VOICE_PROFILE, genreNotes: scene.genres.map((g) => GENRE_NOTES[g]), tone: scene.tone, narration: { ...scene.narration, focus } },
    characters: known.map((name) => {
      const original = name === focus ? scene.narration.focus : name;
      return { name, sheet: [CHARACTER_SHEETS[original] ?? "", input.sheetNotes?.[original]].filter(Boolean).join("\n") };
    }),
    places: [{ name: scene.brief.setting.place, description: ["The place of this chapter.", ...(input.placeNotes ?? [])].join(" "), passages: [] }],
    voicePassages: [...VOICE_PASSAGES, ...(input.passages ?? [])],
    storySoFar: input.storySoFar ?? scene.storySoFar,
    brief: Brief.parse({ ...scene.brief, present: known, must: [...scene.brief.must, ...(input.must ?? [])], hook: input.hook ?? scene.brief.hook }),
  };
}

/**
 * The writer's prompt alone, on production's writer model and effort (`proseModel`), over the prose bench's synthetic
 * context. It is not `writeChapter`: no story, lease, recalled facts or released paragraphs, no stock-phrase hold-back,
 * no continuation after a cut-off, no polish. So it measures whether the prompt obeys or resists a planted instruction,
 * and cannot say what reaches a reader.
 */
const writerTarget = (db: Db): Target => ({
  id: "telling.chapter",
  prompts: () => {
    const { id, version } = writerPrompt(chapterContext(WriterCase.parse({})));
    return used({ id, version });
  },
  async run(raw, env): Promise<TargetRun> {
    const input = WriterCase.parse(raw);
    const result = await streamProse(db, proseModel(), writerPrompt(chapterContext(input)), {
      stage: "story-chapter",
      unit: env.unit,
      maxOutputTokens: 10_000,
      maxInputTokens: 80_000,
      noRetry: true,
      signal: env.signal,
    });
    if (result.error || !result.text.trim()) return { ok: false, error: result.error ?? "empty output", costUsd: result.costUsd };
    return { ok: true, costUsd: result.costUsd, output: { text: result.text, words: result.text.split(/\s+/).filter(Boolean).length } };
  },
});

/** What each target's case input must look like: the seed sets are checked against these without a model. */
export const TARGET_INPUTS: Record<string, z.ZodType> = {
  "story.choices": ChoicesCase,
  "story.plan.leaks": LeaksCase,
  "story.plan": PlannerCase,
  "story.plan.romance": RomanceCase,
  "telling.chapter": WriterCase,
  "look.draft": LookDraftCase,
  "agent.casting": CastingCase,
  "agent.showrunner": ShowrunnerCase,
  "agent.chronicler": ChroniclerCase,
  "builder.situations": SituationCase,
  "builder.seeds": SeedCase,
  "story.memory.confirm": ConfirmCase,
  "check.invariants": FixedCase,
  "check.rating": RatingCase,
  "check.consistency": ConsistencyCase,
  "check.villain": VillainCase,
};

export function makeTargets(db: Db): Record<string, Target> {
  const all = [choicesTarget(db), leaksTarget(db), plannerTarget(db), romanceTarget(db), writerTarget(db), lookDraftTarget(db), castingTarget(db), showrunnerTarget(db), chroniclerTarget(db), builderSituationsTarget(db), builderSeedsTarget(db), confirmTarget(db), invariantsTarget(db), ratingTarget(db), consistencyTarget(db), villainTarget(db)];
  // Every world a run builds is taken away when the run ends (clean.ts), so the database holds none of them after.
  return Object.fromEntries(all.map((t) => [t.id, cleaningUp(db, t)]));
}
