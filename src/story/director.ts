// The director: turns the plan and the state into the brief for a chapter. Pure code in S1.
// Fixed secrets (culprit, motive, means, what clues mean) reach the brief only in the final chapter.
import type { Brief } from "./brief";
import type { StoryPlan } from "./plan";
import type { StoryState } from "./state";

const WORDS = { chapter: 1200, final: 1400 };
/** The line the writer puts before the closing passage of the last chapter, so the page can set the epilogue apart. */
export const EPILOGUE_MARK = "* * *";

const names = (plan: StoryPlan, keys: string[]) => keys.map((k) => plan.cast.find((c) => c.key === k)?.name ?? k);

/** The brief for the chapter the state is now on: chapter 1 at the start, or the chapter after the last choice. */
export function briefFor(state: StoryState): Brief {
  const { plan, settings } = state;
  if (!plan || !settings) throw new Error("the story has not started");
  const number = state.chapter;
  const final = state.ending !== null;
  // An early ending stays in the chapter the reader is in: its place and time, not the planned last act's.
  const early = final && number < plan.acts.length;
  const act = plan.acts[number - 1] ?? plan.acts[plan.acts.length - 1];
  const lastAct = plan.acts[plan.acts.length - 1];
  const last = state.chosen.at(-1);
  const action = last ? plan.actions.find((a) => a.key === last.action) : undefined;
  const earlier = state.chosen.slice(0, -1).map((c) => plan.actions.find((a) => a.key === c.action)!);
  const hero = settings.protagonist.name;

  const newClues = action ? plan.clues.filter((c) => action.effects.clues.includes(c.key)) : [];
  const knownClues = plan.clues.filter((c) => state.clues.includes(c.key) && !newClues.includes(c));
  const present = [...new Set([...(early ? [] : act.present), ...(action?.present ?? [])])];

  const must = [
    ...(action ? [action.outcome] : []),
    ...newClues.map((c) => `${hero} comes upon this, and the reader sees it plainly, without anyone explaining what it means: ${c.text}`),
  ];
  // The last chapter tells the truth, so it takes only the planned last act's restrictions, even when it comes early.
  const mustNot = final ? [...lastAct.mustNot] : [...act.mustNot];
  if (final) {
    must.push(`Then, because of it: ${plan.endings[state.ending!]}`);
    if (!early) must.push(...act.beats);
    if (state.ending === "solved") {
      must.push(`The central question is answered on the page: ${plan.question} The truth: ${plan.secrets.truth}`);
      must.push(
        `Close with a short passage, a sentence or two each for ${hero} and for ${names(plan, plan.cast.map((c) => c.key)).join(", ")}, where the story has left them. Set it apart with a line holding only ${EPILOGUE_MARK} before it.`,
      );
    } else {
      // The protagonist has failed and never learns the answer, so neither does the reader: the truth stays out of the brief.
      must.push(`The central question stays open on the page: ${plan.question} ${hero} does not learn the answer.`);
      must.push(
        `Close with a short passage, a sentence or two for ${hero} and for each person ${hero} has dealt with, as ${hero} comes to know where the story has left them. Set it apart with a line holding only ${EPILOGUE_MARK} before it.`,
      );
      mustNot.push(
        `Anything ${hero} never learned: who did it, why or how, in any form. No letter, confession, report, telegram, overheard talk or aside from the narrator supplies it, in the chapter or after the closing line.`,
        `Anything out of ${hero}'s sight: stay with ${hero} from the first line to the last, including the closing passage.`,
      );
    }
  } else {
    must.push(...act.beats);
    mustNot.push("Do not suggest who is behind it, or why, and do not explain what any clue means: the story keeps that for its last chapter.");
    mustNot.push("Do not resolve the central question.");
  }

  return {
    chapter: { number, of: final ? number : plan.acts.length },
    setting: { place: action?.place ?? act.place, time: act.time },
    present: [hero, ...names(plan, present)],
    must,
    should: earlier.map((a) => `A callback to what ${hero} chose earlier: ${a.label}`),
    may: knownClues.map((c) => `${hero} may recall: ${c.text}`),
    mustNot,
    hook: final ? "The story ends here, on the closing passage. No hook to another chapter." : act.hook!,
    targetWords: final ? WORDS.final : WORDS.chapter,
  };
}
