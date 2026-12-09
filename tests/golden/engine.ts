// What the golden test asks of an engine, so the frozen old one (tests/golden/old) and the ported one (src/story) answer
// the same questions. Everything an engine returns is plain data (strings, numbers, arrays), compared as JSON.
import type { Brief } from "@/src/story/brief";
import type { Settings } from "@/src/story/state";

export interface Walked {
  chapter: number;
  /** The tone of the ending, or null before the story ends. */
  ending: string | null;
}

export interface Engine<S> {
  name: string;
  /** The engine's own state at the start of the plan, from the plan as it was stored (version 2 JSON). */
  start(stored: unknown, settings: Settings): S;
  walked(state: S): Walked;
  legal(state: S): string[];
  take(state: S, action: string): S;
  brief(state: S): Brief;
  /** checkOffer's verdict on offering exactly these actions: the message it refuses with, or null. */
  offer(state: S, offered: string[]): string | null;
  /** hopeLeft's verdict on the offer: why it shows too little hope, or null. */
  hope(state: S, offered: string[]): string | null;
  /** The offers acceptedOffers gives, in order, as action keys. */
  accepted(state: S): string[][];
  /** The first offer that also leaves hope open (hopefulOffer), as action keys, or null. */
  hopeful(state: S): string[] | null;
  endingsReachable(state: S): string[];
  hopefulRoutes(state: S): number;
  signature(state: S): string;
  maxChoices(state: S): number;
  /** Why the story ended as it did, for a state that has ended: tone, the costs paid, whom was named, whether the protagonist pieced it together. */
  reckoning(state: S): { tone: string; costs: string[]; named: string | null; understood: boolean };
  /** Whole-plan checks: what validatePlan, hopeProblems and castSheetProblems find, and the plan's public text. */
  problems(state: S): { validate: string[]; hope: string[]; sheets: string[]; publicFields: string[] };
  /** exploreStates on the plan, as data. */
  explore(state: S): unknown;
  /** allRoutes for a plan short enough to list, as data; null for a longer one. */
  routes(state: S): unknown;
  chapters(state: S): number;
}
