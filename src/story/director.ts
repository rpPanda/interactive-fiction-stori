// The director: turns the plan and the state into the brief for a chapter. Pure code in S1.
// Each thread's hidden answer and what its reveals mean reach the brief only in the chapter that resolves the thread
// (every route's last chapter, which always tells the truth); until then the genre's spoiler rules keep it from the
// writer. What earlier choices cost reaches later briefs, to be felt in the prose.
import type { GenrePack } from "@/src/packs/schema";
import type { Brief } from "./brief";
import { midWords, wordRange } from "./playbooks/words";
import { actorOf, genreOf, kindOf, namedBy, partOf, revealsOf, tellerOf, threadOfReveal, type Action, type Bond, type StoryPlan, type Thread } from "./plan";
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

/** A line of the pack's with the names in braces filled in: {hero}, {text} and the like. */
const fill = (template: string, vars: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (!(name in vars)) throw new Error(`the brief line "${template}" has no ${name} to fill in`);
    return vars[name];
  });

const kindOfThread = (pack: GenrePack, thread: Thread) => {
  const kind = kindOf(pack, thread);
  if (!kind) throw new Error(`thread "${thread.key}" is of kind "${thread.kind}", which the ${pack.label} genre does not have`);
  return kind;
};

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

  const pack = genreOf(plan);
  const reveals = revealsOf(plan);
  const newReveals = action ? reveals.filter((r) => action.effects.reveals.includes(r.key)) : [];
  const knownReveals = reveals.filter((r) => state.reveals.includes(r.key) && !newReveals.includes(r));
  const kindOfReveal = (revealKey: string) => kindOfThread(pack, threadOfReveal(plan, revealKey)!);
  const stage = [...new Set([...act.present, ...(action?.present ?? [])])];
  const on = [hero, protagonist, ...(teller ? [teller] : []), ...names(plan, stage)];
  const present = [...new Set(on)];
  const stageKeys = new Set(plan.cast.filter((c) => present.includes(c.name)).map((c) => c.key));
  const gap = plan.telling?.mode === "time-jumps" && number > 1;

  const must = [
    ...(action ? [action.outcome] : []),
    ...newReveals.map((r) => fill(kindOfReveal(r.key).briefs.reveal, { hero, text: r.text })),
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
    const end = reckoning(state);
    must.push(...act.beats);
    // Each thread is resolved as the outcome it came to: what the hero found, or how the truth comes to light without it.
    for (const t of plan.threads) {
      const outcome = t.outcomes.find((o) => o.key === end.threads[t.key].outcome);
      const template = outcome && kindOfThread(pack, t).briefs.outcomes[outcome.key];
      if (outcome && template) must.push(fill(template, { hero, question: t.question, truth: t.answer.text, line: outcome.line }));
    }
    for (const t of plan.threads) {
      const named = end.threads[t.key].named;
      if (named && named !== t.answer.target) must.push(fill(kindOfThread(pack, t).briefs.namedOther, { name: names(plan, [named])[0], hero }));
    }
    if (end.costs.length) must.push(`What the story cost along the way is part of where it leaves ${hero}: ${end.costs.join(" ")}`);
    must.push(`As the story closes: ${plan.endings[end.tone]}`);
    // Only the people this route brought onto the page: on stage in an act or a choice taken, the one named, the culprit,
    // and whoever the last chapter's own brief names (the truth, the reveal, what the choices cost): not someone the reader never meets.
    const met = new Set([
      ...plan.acts.flatMap((a) => a.present),
      ...taken.flatMap((a) => a.present),
      ...taken.flatMap((a) => namedBy(a) ?? []),
      ...plan.threads.flatMap((t) => t.answer.target ?? []),
    ]);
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
    // Until a thread resolves, the genre keeps its answer and what its reveals mean from the writer.
    for (const t of plan.threads) if (number < t.resolvesIn) mustNot.push(...pack.spoilers.filter((s) => s.thread === t.kind).flatMap((s) => s.mustNot));
  }
  should.push(...state.notes);

  const range = wordRange(pack, final);
  return {
    chapter: { number, of: plan.acts.length },
    ...(inPart ? { part: { title: inPart.part.title, number: inPart.index + 1, of: plan.parts!.length, purpose: inPart.part.purpose } } : {}),
    setting: { place: action?.place ?? act.place, time: act.time },
    present,
    must,
    should,
    may: knownReveals.map((r) => fill(kindOfReveal(r.key).briefs.recall, { hero, text: r.text })),
    mustNot,
    hook: final ? "The story ends here, on the closing passage. No hook to another chapter." : act.hook!,
    targetWords: midWords(range),
    wordRange: range,
  };
}
