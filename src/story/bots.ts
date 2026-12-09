// Reader bots (plan/story-creator.md, "Testing stories"): scripted readers with temperaments, choosing among what is
// offered. Headless they test the plot's shape for nothing; with prose they make full runs for grading.
import { namedBy, type Action, type StoryPlan } from "./plan";
import { legalActions, takeAction, type Settings, type StoryState, emptyStory } from "./state";
import { fallbackPick } from "./telling/choices";

export const TEMPERAMENTS = ["cautious", "reckless", "cruel", "completionist", "staller"] as const;
export type Temperament = (typeof TEMPERAMENTS)[number];

const byScore = (score: (a: Action) => number) => (offered: Action[]) => [...offered].sort((a, b) => score(b) - score(a))[0];
const costs = (a: Action) => (a.effects.cost ? 1 : 0);
const names = (a: Action) => (namedBy(a) ? 1 : 0);

/** How each temperament picks from the actions offered. Ties go to the first offered. */
const PICK: Record<Temperament, (offered: Action[]) => Action> = {
  // Whatever costs nothing, and no accusation unless nothing else is left.
  cautious: byScore((a) => -costs(a) * 10 - names(a)),
  // Whatever costs something, and an accusation if there is one.
  reckless: byScore((a) => costs(a) * 10 + names(a)),
  // Accuses someone at the first chance, whoever it is.
  cruel: byScore((a) => names(a) * 10 + costs(a)),
  // Whatever finds the most; then the accusation that names someone.
  completionist: byScore((a) => a.effects.reveals.length * 10 + names(a)),
  // Whatever commits to least: no accusation, no cost, no new requirement met.
  staller: byScore((a) => -(names(a) * 10) - costs(a) - a.effects.reveals.length),
};

export function botChoose(temperament: Temperament, state: StoryState, offered: string[]): string {
  const actions = legalActions(state).filter((a) => offered.includes(a.key));
  return PICK[temperament](actions).key;
}

/** A headless run: the bot reads the plot alone, offered code's own menus, to the end. */
export function headlessRun(plan: StoryPlan, settings: Settings, temperament: Temperament) {
  let state: StoryState = { ...emptyStory(), plan, settings };
  const made: string[] = [];
  while (!state.ending) {
    const offered = fallbackPick(state).map((a) => a.key);
    if (!offered.length) throw new Error(`no choice after chapter ${state.chapter}`);
    const pick = botChoose(temperament, state, offered);
    made.push(pick);
    state = takeAction(state, pick);
  }
  return { made, ending: state.ending, chapters: state.chapter };
}
