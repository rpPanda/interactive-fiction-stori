// One-time migration of stored story plans to the typed-turn shape (plan version 3, src/story/plan.ts). Each old chapter's
// beats become its turns: one turn per beat, whose event is the beat's own text. A version-2 plan first goes through the
// whodunit transform the engine already applies on read (fromV2, copied from HEAD below), so every migrated plan is a
// version-3 plan that reads as before, apart from the turns. Of the database only two columns are written: story_operation's
// story.start payload.plan (that row only) and story_plan_pool.plan. Chapter text, choices and progress are not written. No model
// calls unless --fill: then one plan-filling call (src/story/planner-fill.ts) for each plan without the hero fields, and a plan whose
// fill is refused is kept as converted, with the refusal reported.
//
// Dry run, the default, writes nothing:   ./node_modules/.bin/tsx scripts/migrate-stories.ts
// Apply, one transaction per story, only on eoo_ab or eoo_migrate_proof:   ... scripts/migrate-stories.ts --apply
// With the plan-filling step (model calls; a dry run with --fill makes them too, and writes nothing):   ... scripts/migrate-stories.ts --fill
import { sql } from "kysely";
import { parseArgs } from "node:util";
import { z } from "zod";
import { createDb, type Db } from "@/src/db";
import { lockToLocalDatabase } from "@/src/db/local-only";
import { StoryPlanV3, type Action, type StoryPlan, type Thread } from "@/src/story/plan";
import { Blurb, BookMaterial, CastMember, MAX_CHAPTERS, Part, PlotTurn, ProtagonistThroughline, Signature, Stakes, Telling, key, line, lines } from "@/src/story/plan-parts";
import type { Rule } from "@/src/story/rules";
import { CANONS, DEFAULT_TONE, LENGTHS } from "@/src/story/terms";
import { SCENES_VERSION, type Settings } from "@/src/story/state";
import { fillPlan } from "@/src/story/planner-fill";

/** A chapter as HEAD stored it: its beats, and no turns (HEAD's src/story/plan-parts.ts, Act). */
const OldAct = z.object({
  number: z.number().int().min(1).max(MAX_CHAPTERS),
  place: line,
  time: line,
  present: z.array(key),
  beats: lines,
  mustNot: lines,
  hook: line.nullable(),
});

/** HEAD's version-2 plan, the whodunit planning form (src/story/plan-v2.ts). */
const Clue = z.object({ key, text: line, meaning: line, pointsTo: z.enum(["culprit", "motive", "means", "false-suspect"]) });
const ActionV2 = z.object({
  key,
  after: z.number().int().min(1).max(23),
  kind: z.enum(["deed", "course"]),
  label: line,
  accuses: key.nullable(),
  requires: z.object({ clues: z.array(key), flags: z.array(key) }),
  effects: z.object({ clues: z.array(key), flags: z.array(key), cost: line.nullable() }),
  outcome: line,
  place: line.nullable(),
  present: z.array(key),
});
const StoryPlanV2 = z.object({
  title: z.string().trim().min(1).max(80),
  hook: line,
  question: line,
  stakes: Stakes.nullable().default(null),
  blurb: Blurb.nullable().default(null),
  telling: Telling.nullable().default(null),
  cast: z.array(CastMember).min(2).max(8),
  secrets: z.object({ culprit: key, motive: line, means: line, truth: z.string().trim().min(1).max(1500) }),
  suspects: z.array(key).min(2),
  clues: z.array(Clue).min(3).max(8),
  acts: z.array(OldAct).min(3).max(24),
  parts: z.array(Part).min(2).max(8).optional(),
  actions: z.array(ActionV2).min(6).max(80),
  proofNeeded: z.number().int().min(1).max(6),
  reveal: line,
  endings: z.object({ hopeful: line, bittersweet: line, dark: line }),
  signature: Signature.nullable().default(null),
  book: BookMaterial.optional(),
  length: z.enum(LENGTHS).optional(),
  canon: z.enum(CANONS).optional(),
});

const WHODUNIT = "whodunit";
const MYSTERY = { id: "mystery", version: 1 } as const;
const PROOF: Rule = { kind: "revealed", thread: WHODUNIT, atLeast: "proof" };

/** HEAD's fromV2 (src/story/plan-v2.ts): a version-2 plan as the version-3 plan the engine reads. */
function fromV2(old: z.infer<typeof StoryPlanV2>): StoryPlan {
  const { secrets, suspects, clues, proofNeeded, reveal, actions, cast, ...rest } = old;
  const last = old.acts.length - 1;
  const roleOf = (k: string) => (k === secrets.culprit ? "culprit" : suspects.includes(k) ? "false-suspect" : null);
  const thread: Thread = {
    key: WHODUNIT,
    kind: WHODUNIT,
    question: old.question,
    answer: {
      target: secrets.culprit,
      text: secrets.truth,
      details: [
        { key: "motive", text: secrets.motive },
        { key: "means", text: secrets.means },
      ],
    },
    suspects,
    reveals: clues.map((c) => ({ key: c.key, text: c.text, meaning: c.meaning, pointsTo: c.pointsTo })),
    proofNeeded,
    opensIn: 1,
    resolvesIn: old.acts.length,
    outcomes: [
      { key: "pieced-together", when: PROOF, line: "" },
      { key: "by-events", when: { kind: "not", rule: PROOF }, line: reveal },
    ],
  };
  return {
    genre: MYSTERY,
    ...rest,
    cast: cast.map((c) => ({ ...c, role: roleOf(c.key) })),
    threads: [thread],
    actions: actions.map(({ accuses, requires, effects, ...a }): Action => ({
      ...a,
      requires: { reveals: requires.clues, flags: requires.flags },
      effects: { reveals: effects.clues, flags: effects.flags, cost: effects.cost, ...(a.after === last || accuses !== null ? { names: { thread: WHODUNIT, target: accuses } } : {}) },
    })),
  };
}

const isVersion2 = (stored: unknown): boolean => typeof stored === "object" && stored !== null && "secrets" in stored;

/**
 * The turns an old chapter's beats become: one per beat. Its event, and its situation change, are the beat's own text. The
 * viewpoint's want and the obstacle are not in an old plan: they take the stand-ins that the planner's form of an old plan
 * derives (planner-generic.ts, plannedFrom), the story's stakes (or hook) and its question. Characters' subtext is empty.
 */
function turnsOf(beats: string[], plan: Pick<StoryPlan, "stakes" | "hook" | "question">): PlotTurn[] {
  const viewpointWant = plan.stakes ?? plan.hook;
  return beats.map((event) => ({ event, situationChange: event, viewpointWant, obstacle: plan.question, characterSubtext: [] }));
}

/**
 * The throughline an old chapter has, as the engine's planner form gives a plan with none (planner-generic.ts, plannedFrom): the
 * story's stakes (or hook) as the want and the personal stake, its question as the opposition, and the chapter's hook (or its last
 * beat) as the change. The director reads a chapter's turns only with a throughline.
 */
function throughlineOf(act: { hook: string | null; beats: string[]; place: string }, plan: Pick<StoryPlan, "stakes" | "hook" | "question">): ProtagonistThroughline {
  const want = plan.stakes ?? plan.hook;
  return { want, personalStake: want, opposition: plan.question, change: act.hook ?? act.beats.at(-1) ?? act.place };
}

/**
 * A stored plan in the typed-turn shape, validated by StoryPlanV3. Chapters that already have a throughline or turns keep them, and
 * a plan already in the shape comes back as it is (idempotent: converting its output again changes nothing).
 */
export function convertPlan(stored: unknown): StoryPlan {
  const plan = isVersion2(stored) ? fromV2(StoryPlanV2.parse(stored)) : StoryPlanV3.parse(stored);
  const acts = plan.acts.map((act) => ({ ...act, throughline: act.throughline ?? throughlineOf(act, plan), turns: act.turns ?? turnsOf(act.beats, plan) }));
  return StoryPlanV3.parse({ ...plan, acts });
}

const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v));

const reasonOf = (error: unknown): string => (error instanceof z.ZodError ? error.issues.slice(0, 2).map((i) => `${i.path.join(".") || "plan"}: ${i.message}`).join("; ") : String(error));

type Verdict =
  | { status: "copy"; of: string }
  | { status: "cannot"; reason: string }
  | { status: "unchanged" }
  | { status: "convert"; plan: StoryPlan; version: 2 | 3; shape: "old" | "mixed" | "typed"; chapters: number; beats: number };

export function verdict(stored: unknown): Verdict {
  if (typeof stored === "object" && stored !== null && "copyOf" in stored) return { status: "copy", of: String(stored.copyOf) };
  let plan: StoryPlan;
  try {
    plan = convertPlan(stored);
  } catch (error) {
    return { status: "cannot", reason: reasonOf(error) };
  }
  const acts = (stored as { acts: { turns?: unknown; throughline?: unknown; beats: string[] }[] }).acts;
  const fresh = acts.filter((act) => act.turns === undefined);
  const unthroughlined = acts.filter((act) => act.throughline === undefined);
  if (!isVersion2(stored) && fresh.length === 0 && unthroughlined.length === 0) return { status: "unchanged" };
  if (canonical(plan) === canonical(stored)) return { status: "unchanged" };
  return {
    status: "convert",
    plan,
    version: isVersion2(stored) ? 2 : 3,
    shape: fresh.length === acts.length ? "old" : fresh.length === 0 ? "typed" : "mixed",
    chapters: unthroughlined.length,
    beats: fresh.reduce((n, act) => n + act.beats.length, 0),
  };
}

type StartRow = { id: string; storyId: string; schemaVersion: number; plan: unknown; settings: Settings };
type PoolRow = { id: string; storyId: string | null; plan: unknown };

/** The settings a new story starts with (shelf.ts) for a plan no story has yet: the chapter form is what sets a chapter's words. */
const newStorySettings = (telling: Telling): Settings => ({
  protagonist: { name: telling.viewpoints[0].name, about: telling.viewpoints[0].about },
  tone: DEFAULT_TONE,
  person: telling.person,
  scenes: SCENES_VERSION,
});

/** The verdict of a plan with the plan-filling step's fields: its conversion, then a fill where it has no hero yet. A refused fill keeps the plan as converted, and says why. */
async function filledVerdict(db: Db, stored: unknown, settings: Settings | null, unit: string): Promise<Verdict> {
  const v = verdict(stored);
  if (v.status === "copy" || v.status === "cannot") return v;
  const plan = v.status === "convert" ? v.plan : convertPlan(stored);
  if (plan.hero?.pronouns && plan.hero.standing && plan.hero.fear) return v;
  const refused = (why: string): Verdict => {
    console.log(`the fill of ${unit} is refused, so the plan stays as converted: ${why}`);
    return v;
  };
  if (!plan.telling) return refused("the plan does not say whose story it is");
  const result = await fillPlan(db, plan, settings ?? newStorySettings(plan.telling), unit);
  if (!result.ok) return refused(result.problems.slice(0, 3).join("; "));
  return { status: "convert", plan: result.plan, version: isVersion2(stored) ? 2 : 3, shape: v.status === "convert" ? v.shape : "typed", chapters: v.status === "convert" ? v.chapters : 0, beats: v.status === "convert" ? v.beats : 0 };
}

/** One story's writes (or one free pool plan's), in one transaction. story_operation is append-only (db/migrations/0038_world_cascade.sql): its guard is lifted for this transaction only, and enabled again before the commit. */
async function writeRows(db: Db, start: { id: string; v: Verdict } | undefined, pool: { id: string; v: Verdict }[]): Promise<{ operations: number; pools: number }> {
  return db.transaction().execute(async (trx) => {
    const counts = { operations: 0, pools: 0 };
    const current = start?.v;
    if (start && current?.status === "convert") {
      await sql`ALTER TABLE story_operation DISABLE TRIGGER story_operation_append_only`.execute(trx);
      await sql`UPDATE story_operation SET payload = jsonb_set(payload, '{plan}', ${JSON.stringify(current.plan)}::jsonb) WHERE id = ${start.id}::uuid AND kind = 'story.start'`.execute(trx);
      await sql`ALTER TABLE story_operation ENABLE TRIGGER story_operation_append_only`.execute(trx);
      counts.operations++;
    }
    for (const row of pool) {
      if (row.v.status !== "convert") continue;
      await sql`UPDATE story_plan_pool SET plan = ${JSON.stringify(row.v.plan)}::jsonb WHERE id = ${row.id}::uuid`.execute(trx);
      counts.pools++;
    }
    return counts;
  });
}

function report(label: string, v: Verdict): string {
  if (v.status === "copy") return `skip ${label}: a copy of plan ${v.of}, which holds no plan of its own`;
  if (v.status === "cannot") return `CANNOT ${label}: ${v.reason}`;
  if (v.status === "unchanged") return `unchanged ${label}`;
  const { beats: b, chapters: c } = v;
  return `${label} "${v.plan.title}": v${v.version} ${v.shape}, ${c} chapters, ${b} beats -> v3 | derivable ${2 * b} | safely empty ${b + c} | needs a model call ${2 * b}`;
}

async function main(): Promise<void> {
  // First: before an argument is read or a pool is opened (src/db/local-only.ts).
  const url = lockToLocalDatabase();
  const { values } = parseArgs({ options: { apply: { type: "boolean", default: false }, fill: { type: "boolean", default: false } } });
  const name = new URL(url).pathname;
  if (values.apply && !/\/(eoo_ab|eoo_migrate_proof)$/.test(name)) throw new Error(`--apply refuses the database ${name}: it writes only eoo_ab and its proof copy eoo_migrate_proof`);
  const db = createDb();
  try {
    const starts = (await db.selectFrom("story_operation").select(["id", "story_id", "schema_version", "payload"]).where("kind", "=", "story.start").orderBy("story_id").execute()).map(
      (row): StartRow => ({ id: row.id, storyId: row.story_id, schemaVersion: row.schema_version, plan: (row.payload as unknown as { plan?: unknown }).plan, settings: (row.payload as unknown as { settings: Settings }).settings }),
    );
    const pool = (await db.selectFrom("story_plan_pool").select(["id", "story_id", "plan"]).orderBy("id").execute()).map((row): PoolRow => ({ id: row.id, storyId: row.story_id, plan: row.plan }));

    const storyVerdicts: { s: StartRow; v: Verdict }[] = [];
    for (const s of starts) storyVerdicts.push({ s, v: values.fill ? await filledVerdict(db, s.plan, s.settings, `migrate-fill/story-${s.storyId}`) : verdict(s.plan) });
    const poolVerdicts: { p: PoolRow; v: Verdict }[] = [];
    for (const p of pool) poolVerdicts.push({ p, v: values.fill ? await filledVerdict(db, p.plan, starts.find((s) => s.storyId === p.storyId)?.settings ?? null, `migrate-fill/pool-${p.id}`) : verdict(p.plan) });
    const startStories = new Set(starts.map((s) => s.storyId));

    for (const { s, v } of storyVerdicts) {
      const closed = s.schemaVersion === 1 ? " (closed by its log, read as written)" : "";
      console.log(`${report(`story ${s.storyId.slice(0, 8)}`, v)}${closed}`);
    }
    for (const { p, v } of poolVerdicts) console.log(report(`pool ${p.id.slice(0, 8)}`, v));

    const all = [...storyVerdicts.map((x) => x.v), ...poolVerdicts.map((x) => x.v)];
    const converted = all.filter((v): v is Extract<Verdict, { status: "convert" }> => v.status === "convert");
    const sum = (f: (v: Extract<Verdict, { status: "convert" }>) => number) => converted.reduce((n, v) => n + f(v), 0);
    const beats = sum((v) => v.beats);
    const chapters = sum((v) => v.chapters);
    console.log(`\nstories ${starts.length}: convert ${storyVerdicts.filter((x) => x.v.status === "convert").length}, unchanged ${storyVerdicts.filter((x) => x.v.status === "unchanged").length}, cannot ${storyVerdicts.filter((x) => x.v.status === "cannot").length}, closed by log ${starts.filter((s) => s.schemaVersion === 1).length} (left as written)`);
    console.log(`pool ${pool.length}: convert ${poolVerdicts.filter((x) => x.v.status === "convert").length}, cannot ${poolVerdicts.filter((x) => x.v.status === "cannot").length}, copies ${poolVerdicts.filter((x) => x.v.status === "copy").length}`);
    console.log(`fields over ${chapters} chapters and ${beats} beats: derivable ${2 * beats} (event, situationChange), safely empty ${beats + chapters} (characterSubtext, throughline absent), stand-ins for viewpointWant and obstacle ${2 * beats}`);
    if (values.fill) {
      console.log("model calls made: one plan-filling call per plan without a hero (see the verdicts above); a refused fill keeps its plan as converted");
    } else {
      const basis = await sql<{ model: string; calls: number; avg_usd: number }>`SELECT model, count(*)::int AS calls, avg(cost_usd)::float8 AS avg_usd FROM model_call WHERE stage = 'story-plan' AND cost_usd IS NOT NULL GROUP BY model ORDER BY calls DESC`.execute(db);
      const fills = converted.filter((v) => v.beats > 0).length;
      console.log(`model calls not made: ${fills}, one fill per plan with a model-call field`);
      for (const row of basis.rows) console.log(`  estimate $${(fills * row.avg_usd).toFixed(2)}: ${fills} x $${row.avg_usd.toFixed(6)}, the average of ${row.calls} story-plan calls on ${row.model} in this copy (an upper bound: a fill returns two fields per turn, far less than a plan)`);
    }

    if (!values.apply) {
      console.log("\ndry run: nothing written");
      return;
    }
    let operations = 0;
    let pools = 0;
    for (const { s, v } of storyVerdicts) {
      const counts = await writeRows(db, { id: s.id, v }, poolVerdicts.filter(({ p }) => p.storyId === s.storyId).map(({ p, v: pv }) => ({ id: p.id, v: pv })));
      operations += counts.operations;
      pools += counts.pools;
    }
    for (const { p, v } of poolVerdicts.filter(({ p: row }) => row.storyId === null || !startStories.has(row.storyId))) {
      pools += (await writeRows(db, undefined, [{ id: p.id, v }])).pools;
    }
    console.log(`\napplied: story.start plans ${operations}, pool plans ${pools}`);
  } finally {
    await db.destroy();
  }
}

if (process.argv[1]?.endsWith("migrate-stories.ts")) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
