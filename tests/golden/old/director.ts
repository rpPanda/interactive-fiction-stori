// FROZEN COPY of the story engine as it was before the genre-neutral port (src/story at a08986a: plan v2, culprit, clues and
// proofNeeded). The golden test (tests/golden/golden.test.ts) holds the ported engine to this one, byte for byte. Do not
// edit it, and do not import it from src.
// The director: turns the plan and the state into the brief for a chapter. Pure code in S1.
// Fixed secrets (culprit, motive, means, what clues mean) reach the brief only in the final chapter, which every route
// reaches and which always tells the truth. What earlier choices cost reaches later briefs, to be felt in the prose.
import type { Brief } from "@/src/story/brief";
import { MYSTERY } from "./playbooks/mystery";
import { midWords, wordRange } from "./playbooks/words";
import { actorOf, partOf, tellerOf, type Action, type Bond, type StoryPlan } from "./plan";
import { actionsTaken, reckoning, type StoryState } from "./state";

/** The line the writer puts before the closing passage of the last chapter, so the page can set the epilogue apart. */
export const EPILOGUE_MARK = "* * *";

const names = (plan: StoryPlan, keys: string[]) => keys.map((k) => plan.cast.find((c) => c.key === k)?.name ?? k);

const BONDS_PER_CHAPTER = 3;
/** How many of the latest earlier choices a brief calls back, and how many older ones that carried a cost still felt. */
const RECENT_CALLBACKS = 4;
const COST_CALLBACKS = 2;

/** The earlier choices a chapter calls back, in story order: the latest few, and up to two older ones whose cost is still felt (the most recent first). */
function callbacks(earlier: Action[]): Action[] {
  const recent = earlier.slice(-RECENT_CALLBACKS);
  const older = earlier.slice(0, earlier.length - recent.length);
  const felt = older.filter((a) => a.effects.cost).slice(-COST_CALLBACKS);
  return [...felt, ...recent];
}

/** One book bond as a line for the brief: where the book leaves one person toward the other, to be shown and not stated. */
function bondLine(plan: StoryPlan, b: Bond): string {
  const [from, toward] = names(plan, [b.from, b.toward]);
  const words = b.standings.map((s) => s.word).join(", ");
  return `In the book, ${from} stands toward ${toward}: ${words}${b.moment ? ` (${b.moment})` : ""}. Let it show in how they speak and act toward each other, never stated as a rating.`;
}

/** The brief for the chapter the state is now on: chapter 1 at the start, or the chapter after the last choice. */
export function briefFor(state: StoryState): Brief {
  const { plan, settings } = state;
  if (!plan || !settings) throw new Error("the story has not started");
  const number = state.chapter;
  const final = state.ending !== null;
  const act = plan.acts[number - 1];
  const taken = actionsTaken(state);
  const action = taken.at(-1);
  const earlier = taken.slice(0, -1);
  const protagonist = settings.protagonist.name;
  // Whose chapter it is: the protagonist, or the second viewpoint in the chapters an alternating story gives them.
  const hero = actorOf(plan.telling, protagonist, number);
  const teller = tellerOf(plan.telling);

  const newClues = action ? plan.clues.filter((c) => action.effects.clues.includes(c.key)) : [];
  const knownClues = plan.clues.filter((c) => state.clues.includes(c.key) && !newClues.includes(c));
  const stage = [...new Set([...act.present, ...(action?.present ?? [])])];
  const on = [hero, protagonist, ...(teller ? [teller] : []), ...names(plan, stage)];
  const present = [...new Set(on)];
  const stageKeys = new Set(plan.cast.filter((c) => present.includes(c.name)).map((c) => c.key));
  const gap = plan.telling?.mode === "time-jumps" && number > 1;

  const must = [
    ...(action ? [action.outcome] : []),
    ...newClues.map((c) => `${hero} comes upon this, and the reader sees it plainly, without anyone explaining what it means: ${c.text}`),
  ];
  // A cost is felt in the story, never announced: first in the chapter the choice leads to, then as a callback.
  if (action?.effects.cost && !final) must.push(`What this choice costs begins to be felt, shown through people and events rather than stated: ${action.effects.cost}`);
  const should = callbacks(earlier).map((a) =>
    a.effects.cost ? `Chosen earlier: ${a.label}. Its cost is still felt, in what people do or say: ${a.effects.cost}` : `A callback to what was chosen earlier: ${a.label}`,
  );
  // How the book has these people stand toward each other, for the pairs on stage: shown in how they speak and act.
  const bonds = (plan.book?.bonds ?? []).filter((b) => stageKeys.has(b.from) && stageKeys.has(b.toward)).slice(0, BONDS_PER_CHAPTER);
  should.push(...bonds.map((b) => bondLine(plan, b)));
  if (gap) {
    const before = plan.acts[number - 2].time;
    should.push(`This chapter is set at a later time than the last: the last was ${before}, this one is ${act.time}${plan.telling?.span ? ` (${plan.telling.span} in all)` : ""}. Let the reader feel exactly that much time passed, in what has changed for the people and the place, without a summary of the gap and without stating a different gap.`);
  }
  const inPart = partOf(plan, number);
  if (inPart && !final) {
    const { part, index } = inPart;
    if (index > 0 && number === part.from) should.push(`This chapter opens a new part of the story ("${part.title}"): ${part.purpose.replace(/[.!]+$/, "")}. Let the reader feel the turn.`);
    if (index < plan.parts!.length - 1 && number === part.to) should.push(`This chapter closes a part: land what it was for: ${part.purpose}`);
  }
  const mustNot = [...act.mustNot];
  if (final) {
    const end = reckoning(plan, taken, state.clues);
    must.push(...act.beats);
    must.push(
      end.understood
        ? `What ${hero} found holds the answer, and ${hero} sees it: the central question is answered on the page: ${plan.question} The truth: ${plan.secrets.truth}`
        : `${hero} has not pieced it together, but the truth comes to light all the same: ${plan.reveal} The central question is answered on the page: ${plan.question} The truth: ${plan.secrets.truth}`,
    );
    if (end.named !== null && end.named !== plan.secrets.culprit) {
      must.push(`${names(plan, [end.named])[0]}, whom ${hero} named, is shown not to be the one behind it, and the harm the accusation did them is felt.`);
    }
    if (end.costs.length) must.push(`What the story cost along the way is part of where it leaves ${hero}: ${end.costs.join(" ")}`);
    must.push(`As the story closes: ${plan.endings[end.tone]}`);
    // Only the people this route brought onto the page: on stage in an act or a choice taken, the one named, the culprit,
    // and whoever the last chapter's own brief names (the truth, the reveal, what the choices cost): not someone the reader never meets.
    const met = new Set([...plan.acts.flatMap((a) => a.present), ...taken.flatMap((a) => a.present), ...(end.named ? [end.named] : []), plan.secrets.culprit]);
    const told = ` ${must.join(" ")} `;
    const heroWords = new Set(hero.split(/\s+/));
    const word = (w: string) => new RegExp(`(?<![\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u");
    // By a name word the protagonist does not share ("Dunn" in "Alfred Dunn" is no mention of him).
    const mentioned = (c: StoryPlan["cast"][number]) =>
      c.name.split(/\s+/).some((w) => /^\p{Lu}/u.test(w) && !heroWords.has(w) && !/^(?:Mr|Mrs|Miss|Ms|Dr|Sir|Lady|Lord)\.?$/.test(w) && word(w).test(told));
    const closing = names(plan, plan.cast.filter((c) => met.has(c.key) || mentioned(c)).map((c) => c.key));
    must.push(
      `Close with a short passage, a sentence or two each for ${hero} and for ${closing.join(", ")}, where the story has left them; no one else. Set it apart with a line holding only ${EPILOGUE_MARK} before it.`,
    );
  } else {
    must.push(...act.beats);
    mustNot.push("Do not suggest who is behind it, or why, and do not explain what any clue means: the story keeps that for its last chapter.");
    mustNot.push("Do not resolve the central question.");
  }

  const range = wordRange(MYSTERY, final);
  return {
    chapter: { number, of: plan.acts.length },
    ...(inPart ? { part: { title: inPart.part.title, number: inPart.index + 1, of: plan.parts!.length, purpose: inPart.part.purpose } } : {}),
    setting: { place: action?.place ?? act.place, time: act.time },
    present,
    must,
    should,
    may: knownClues.map((c) => `${hero} may recall: ${c.text}`),
    mustNot,
    hook: final ? "The story ends here, on the closing passage. No hook to another chapter." : act.hook!,
    targetWords: midWords(range),
    wordRange: range,
  };
}
