// What recent plans for a world used, so the planner can avoid it and the plan checks can refuse a repeat.
// Without this, plans for one world came out alike: the same invented surnames, the same theft from a locked drawer.
import { sql } from "kysely";
import type { Db } from "@/src/db";
import type { z } from "zod";
import { visibleTo } from "./title-access";
import type { StoryPlan } from "./plan";
import { StoryPlanV3 } from "./plan";
import { PROTAGONIST } from "./terms";

/** How many of a world's latest plans a new plan is compared with. */
export const RECENT_PLANS = 12;

export interface RecentPlan {
  title: string;
  question: string;
  /** Null for a plan made before plans carried a signature. */
  crime: string | null;
  hiding: string | null;
  /** How it was told; null on plans made before ways of telling were chosen. */
  mode: string | null;
  /** Full names of the characters invented for that plan (not the world's own). */
  invented: string[];
  /** Whether some chapter of it is told in sections (plan.tellings); absent on a summary made before it. */
  sections?: boolean;
}

const TITLES = new Set(["mr", "mrs", "miss", "ms", "dr", "sir", "lady", "lord", "captain", "capt", "colonel", "col", "rev", "reverend", "madame", "mme", "monsieur"]);

/** The surname of a name as a story gives it: "Mrs. Eliza Pike" is "pike". */
export function surname(name: string): string {
  const words = (name.toLowerCase().match(/[\p{L}'’-]+/gu) ?? []).map((w) => w.replace(/['’]s$/, "")).filter((w) => !TITLES.has(w.replace(/\./g, "")));
  return words.at(-1) ?? "";
}

/** What a summary reads of a plan: a plan under either the old rules or the novel rules has these. */
const Summarised = StoryPlanV3.pick({ title: true, question: true, cast: true, telling: true, signature: true, tellings: true });

/** The people a plan invents: its cast members the world does not have, and its viewpoints that are not a cast member the world has. */
function inventedNames(plan: Pick<StoryPlan, "cast" | "telling">): string[] {
  const key = (name: string) => name.trim().toLowerCase();
  const own = new Set(plan.cast.filter((c) => c.worldName !== null).map((c) => key(c.name)));
  return [...plan.cast.filter((c) => c.worldName === null).map((c) => c.name), ...(plan.telling?.viewpoints ?? []).map((v) => v.name).filter((name) => !own.has(key(name)))];
}

export function summarise(plan: z.infer<typeof Summarised>): RecentPlan {
  return {
    title: plan.title,
    question: plan.question,
    crime: plan.signature?.crime ?? null,
    hiding: plan.signature?.hiding ?? null,
    mode: plan.telling?.mode ?? null,
    invented: inventedNames(plan).filter((name) => !name.includes(PROTAGONIST)),
    ...(plan.tellings?.some((t) => t.sections.length) ? { sections: true } : {}),
  };
}

/**
 * The latest plans for a world, newest first: those waiting in the pool and those already taken by a reader. A plan made from a
 * reader's own world is that reader's alone: it is counted for `owner`, the reader whose world it is, and for no one else, so one
 * reader's private turns and invented people never reach another's planning.
 */
export async function recentPlans(db: Db, worldId: string, limit = RECENT_PLANS, owner?: string | null): Promise<RecentPlan[]> {
  // A reader's copy of a title (see pool.ts) holds a pointer, not the plan: the title itself is counted once.
  const pooled = await db
    .selectFrom("story_plan_pool")
    .select(["plan", "created_at"])
    .where("world_id", "=", worldId)
    // Not a reader's copy of a title, and not a request still waiting or failed (ask.ts): neither holds a plan.
    .where(sql<boolean>`not (plan ? 'copyOf') and not (plan ? 'ask')`)
    .where(visibleTo(owner))
    .orderBy("created_at", "desc")
    .limit(limit)
    .execute();
  // Stories begun some other way (npm run play) have no pool row; the others are already counted above.
  const started = await db
    .selectFrom("story_operation as o")
    .innerJoin("story as s", "s.id", "o.story_id")
    .select(["o.payload", "o.created_at"])
    .where("s.world_id", "=", worldId)
    .where("o.kind", "=", "story.start")
    .where((eb) => eb.not(eb.exists(eb.selectFrom("story_plan_pool as p").select(sql`1`.as("one")).whereRef("p.story_id", "=", "s.id"))))
    .orderBy("o.created_at", "desc")
    .limit(limit)
    .execute();
  const rows = [
    ...pooled.map((r) => ({ plan: r.plan, at: r.created_at })),
    ...started.map((r) => ({ plan: (r.payload as { plan?: unknown }).plan, at: r.created_at })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const plans: RecentPlan[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    // Retired plans made under the old rules still count: their invented people and kinds of wrong stay used.
    const parsed = Summarised.safeParse(row.plan);
    // A story shelved as a title is the same plan twice.
    const same = parsed.success && `${parsed.data.title}\n${parsed.data.question}`;
    if (parsed.success && same && !seen.has(same)) {
      seen.add(same);
      plans.push(summarise(parsed.data));
    }
    if (plans.length === limit) break;
  }
  return plans;
}

/** Invented people may not reuse recent surnames; the reader's placeholder is not a name. */
export function repeatNames(plan: StoryPlan, recent: RecentPlan[]): string[] {
  const used = new Map<string, string>();
  for (const r of recent) for (const name of r.invented) if (!name.includes(PROTAGONIST) && surname(name) && !used.has(surname(name))) used.set(surname(name), r.title);
  return inventedNames(plan).flatMap((name) => {
    if (name.includes(PROTAGONIST)) return [];
    const title = used.get(surname(name));
    return title ? [`the invented character "${name}" has a surname used in the recent plan "${title}": invent a different surname`] : [];
  });
}

/** Why a plan is too like the recent ones, or an empty list. Invented names and the kind of wrong are compared; the world's own characters may recur. */
export function repeatProblems(plan: StoryPlan, recent: RecentPlan[]): string[] {
  const problems = repeatNames(plan, recent);
  const { signature } = plan;
  if (!signature) return [...problems, "the plan has no signature"];
  const signed = recent.filter((r) => r.crime !== null);
  const same = signed.find((r) => r.crime === signature.crime && r.hiding === signature.hiding);
  if (same) problems.push(`the plan repeats the recent plan "${same.title}": the same kind of wrong (${signature.crime}) with the evidence kept in the same way (${signature.hiding}); choose a different kind of wrong`);
  else if (signed[0]?.crime === signature.crime) problems.push(`the plan is the same kind of wrong (${signature.crime}) as the latest plan, "${signed[0].title}": choose a different kind`);
  return problems;
}

/** The way of telling the world's recent plans have used least, the first in the list on a tie: what the next plan is asked to try. */
export function leastUsedMode<T extends string>(modes: readonly T[], recent: RecentPlan[]): T {
  const used = (m: T) => recent.filter((r) => r.mode === m).length;
  return modes.reduce((best, m) => (used(m) < used(best) ? m : best), modes[0]);
}

/** How many of a world's latest plans are looked at before another is asked to try sections. */
export const SECTIONS_EVERY = 4;

/**
 * Whether the next plan is asked to try telling a chapter in sections (C2): the genre favours it (its telling rules allow
 * more than one section and name switches), and none of the world's latest few plans did, so the shelf shows some and not all.
 */
export const wantsTellings = (pack: { telling: { maxSections: number; switches: string[] } }, recent: RecentPlan[]) =>
  pack.telling.maxSections > 1 && pack.telling.switches.length > 0 && !recent.slice(0, SECTIONS_EVERY).some((r) => r.sections);
