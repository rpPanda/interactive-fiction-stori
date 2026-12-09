// The engine in src/story, as the golden test asks of an engine.
import { briefFor } from "@/src/story/director";
import { allRoutes, castSheetProblems, exploreStates, hopeProblems, publicFields, validatePlan } from "@/src/story/headless";
import type { StoryPlan } from "@/src/story/plan";
import {
  acceptedOffers,
  actionsTaken,
  checkOffer,
  emptyStory,
  endingsReachable,
  hopefulOffer,
  hopefulRoutes,
  hopeLeft,
  legalActions,
  maxChoices,
  reckoning,
  stateSignature,
  StoryOperationRejected,
  takeAction,
  type StoryState,
} from "@/src/story/state";
import type { Engine } from "./engine";

const keys = (actions: { key: string }[]) => actions.map((a) => a.key);

export const newEngine: Engine<StoryState> = {
  name: "new",
  start: (stored, settings) => ({ ...emptyStory(), plan: stored as StoryPlan, settings }),
  walked: (s) => ({ chapter: s.chapter, ending: s.ending }),
  legal: (s) => keys(legalActions(s)),
  take: (s, action) => takeAction(s, action),
  brief: briefFor,
  offer: (s, offered) => {
    try {
      checkOffer(s, offered);
      return null;
    } catch (e) {
      if (!(e instanceof StoryOperationRejected)) throw e;
      return e.message;
    }
  },
  hope: hopeLeft,
  accepted: (s) => [...acceptedOffers(s)].map(keys),
  hopeful: (s) => {
    const offer = hopefulOffer(s);
    return offer && keys(offer);
  },
  endingsReachable: (s) => [...endingsReachable(s)].sort(),
  hopefulRoutes,
  signature: stateSignature,
  maxChoices: (s) => maxChoices(s.plan!),
  reckoning: (s) => {
    const r = reckoning(s.plan!, actionsTaken(s), s.clues);
    return { tone: r.tone, costs: r.costs, named: r.named, understood: r.understood };
  },
  problems: (s) => ({
    validate: validatePlan(s.plan!, s.settings!),
    hope: hopeProblems(s.plan!, s.settings!),
    sheets: castSheetProblems(s.plan!),
    publicFields: publicFields(s.plan!),
  }),
  explore: (s) => {
    const found = exploreStates(s.plan!, s.settings!);
    return { ...found, reachable: [...found.reachable].sort(), tones: [...found.tones].sort() };
  },
  routes: (s) => {
    if (s.plan!.acts.length > 4) return null;
    const found = allRoutes(s.plan!, s.settings!);
    return { ...found, reachable: [...found.reachable].sort() };
  },
  chapters: (s) => s.plan!.acts.length,
};
