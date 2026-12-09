// Headless runs: every route through a plan, with no prose (plan/story-creator.md, "Checking a plan without writing a word").
import type { Brief } from "./brief";
import { briefFor } from "./director";
import { checkPlan, type EndingKind, type StoryPlan } from "./plan";
import { emptyStory, legalActions, takeAction, type Settings, type StoryState } from "./state";

export interface Route {
  actions: string[];
  ending: EndingKind;
  /** The number of chapters the reader reads. */
  chapters: number;
}

/** Every route a reader could take if every legal action were offered: the widest the choices can ever be. */
export function allRoutes(
  plan: StoryPlan,
  settings: Settings,
): { routes: Route[]; deadEnds: string[]; reachable: Set<string>; briefs: Brief[]; failed: Brief[] } {
  const routes: Route[] = [];
  const deadEnds: string[] = [];
  const reachable = new Set<string>();
  const briefs: Brief[] = [];
  /** The last chapter of every route the protagonist fails, which must not tell the truth either. */
  const failed: Brief[] = [];
  const walk = (state: StoryState, actions: string[]) => {
    const brief = briefFor(state);
    briefs.push(brief);
    if (state.ending && state.ending !== "solved") failed.push(brief);
    if (state.ending) {
      routes.push({ actions, ending: state.ending, chapters: state.chapter });
      return;
    }
    const legal = legalActions(state);
    if (legal.length < 2) deadEnds.push(`after chapter ${state.chapter} via [${actions.join(", ")}]: ${legal.length} legal action(s)`);
    for (const a of legal) {
      reachable.add(a.key);
      walk(takeAction(state, a.key), [...actions, a.key]);
    }
  };
  walk({ ...emptyStory(), plan, settings }, []);
  return { routes, deadEnds, reachable, briefs, failed };
}

/** Rule checks, then headless runs. Empty means the plan is fit to play. */
export function validatePlan(plan: StoryPlan, settings: Settings): string[] {
  const problems = checkPlan(plan);
  const hero = settings.protagonist.name.trim().toLowerCase();
  if (plan.cast.some((c) => c.name.trim().toLowerCase() === hero)) problems.push("the protagonist is in the cast; the cast is everyone else");
  if (problems.length) return problems;
  const { routes, deadEnds, reachable, briefs } = allRoutes(plan, settings);
  problems.push(...deadEnds);
  for (const a of plan.actions) if (!reachable.has(a.key)) problems.push(`action "${a.key}" can never be offered: its requirements are never met`);
  problems.push(...copiedSecrets(plan, briefs.filter((b) => b.chapter.number < b.chapter.of)));
  for (const r of routes) if (r.chapters > plan.acts.length) problems.push(`route [${r.actions.join(", ")}] runs to ${r.chapters} chapters`);
  const reached = new Set(routes.map((r) => r.ending));
  if (!reached.has("solved")) problems.push("no route solves the mystery: it is not fair");
  if (![...reached].some((k) => k !== "solved")) problems.push("no route can fail");
  return problems;
}

/**
 * Checks made when a plan is made, not when a stored one is replayed: the last chapter of a failed story may not copy a
 * fixed secret either, since the protagonist never learns it. Paraphrase is the model leak check's job (leaks.ts).
 */
export function failedEndingProblems(plan: StoryPlan, settings: Settings): string[] {
  return copiedSecrets(plan, allRoutes(plan, settings).failed).map((p) => `in a story the protagonist fails, ${p}`);
}

/** The writer is sent each character's public sheet beside the brief, and the reader sees each action's label and risk, so none may copy a fixed secret either. Plan time only. */
export function castSheetProblems(plan: StoryPlan): string[] {
  const sheets: Brief = {
    chapter: { number: 1, of: 3 },
    setting: { place: "", time: "" },
    present: [],
    must: [...plan.cast.flatMap((c) => [c.part, c.sheet]), ...plan.actions.flatMap((a) => [a.label, a.risk])],
    should: [],
    may: [],
    mustNot: [],
    hook: "",
    targetWords: 1,
  };
  return copiedSecrets(plan, [sheets]).map((p) => p.replace("the brief for chapter 1", "a cast sheet or an action's label or risk"));
}

const SHINGLE = 8;
/** Every string value inside a brief, so escapes in serialised JSON cannot split a word. */
const strings = (v: unknown): string[] =>
  typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];
const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];

/**
 * Code's share of the spoiler check: a brief before the last chapter may not repeat eight words in a row from a
 * fixed secret or a clue's meaning, or a whole secret shorter than that. Paraphrase is the model leak check's job (planner.ts).
 */
/** Whether a text repeats a fixed secret as copiedSecrets judges it, for text that is not a brief (a cast sheet, a fact). */
export const repeatsSecret = (plan: StoryPlan, text: string) =>
  copiedSecrets(plan, [{ chapter: { number: 1, of: 2 }, setting: { place: "", time: "" }, present: [], must: [text], should: [], may: [], mustNot: [], hook: "", targetWords: 1 }]).length > 0;

export function copiedSecrets(plan: StoryPlan, briefs: Brief[]): string[] {
  const secrets = [plan.secrets.truth, plan.secrets.motive, plan.secrets.means, ...plan.clues.map((c) => c.meaning)];
  // Eight words in a row, or the whole secret when it is shorter than that.
  const shingles = new Set(
    secrets.flatMap((t) => {
      const w = words(t);
      const n = Math.min(SHINGLE, w.length);
      return w.slice(0, w.length - n + 1).map((_, i) => w.slice(i, i + n).join(" "));
    }),
  );
  const sizes = [...new Set([...shingles].map((x) => x.split(" ").length))];
  const problems = new Set<string>();
  for (const b of briefs) {
    const w = words(strings(b).join(" "));
    for (const n of sizes) {
      for (let i = 0; i + n <= w.length; i++) {
        const run = w.slice(i, i + n).join(" ");
        if (shingles.has(run)) problems.add(`the brief for chapter ${b.chapter.number} repeats a fixed secret: "${run}"`);
      }
    }
  }
  return [...problems];
}
