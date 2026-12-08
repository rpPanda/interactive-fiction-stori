// Headless runs: every route through a plan, with no prose (plan/story-creator.md, "Checking a plan without writing a word").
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
export function allRoutes(plan: StoryPlan, settings: Settings): { routes: Route[]; deadEnds: string[] } {
  const routes: Route[] = [];
  const deadEnds: string[] = [];
  const walk = (state: StoryState, actions: string[]) => {
    briefFor(state);
    if (state.ending) {
      routes.push({ actions, ending: state.ending, chapters: state.chapter });
      return;
    }
    const legal = legalActions(state);
    if (legal.length < 2) deadEnds.push(`after chapter ${state.chapter} via [${actions.join(", ")}]: ${legal.length} legal action(s)`);
    for (const a of legal) walk(takeAction(state, a.key), [...actions, a.key]);
  };
  walk({ ...emptyStory(), plan, settings }, []);
  return { routes, deadEnds };
}

/** Rule checks, then headless runs. Empty means the plan is fit to play. */
export function validatePlan(plan: StoryPlan, settings: Settings): string[] {
  const problems = checkPlan(plan);
  const hero = settings.protagonist.name.trim().toLowerCase();
  if (plan.cast.some((c) => c.name.trim().toLowerCase() === hero)) problems.push("the protagonist is in the cast; the cast is everyone else");
  if (problems.length) return problems;
  const { routes, deadEnds } = allRoutes(plan, settings);
  problems.push(...deadEnds);
  for (const r of routes) if (r.chapters > plan.acts.length) problems.push(`route [${r.actions.join(", ")}] runs to ${r.chapters} chapters`);
  const reached = new Set(routes.map((r) => r.ending));
  if (!reached.has("solved")) problems.push("no route solves the mystery: it is not fair");
  if (![...reached].some((k) => k !== "solved")) problems.push("no route can fail");
  return problems;
}
