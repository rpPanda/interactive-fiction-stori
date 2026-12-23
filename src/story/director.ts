// The director: turns the plan and the state into the brief for a chapter. Pure code in S1.
// Each thread's hidden answer and what its reveals mean reach the brief only in the chapter that resolves the thread
// (every route's last chapter, which always tells the truth); until then the genre's spoiler rules keep it from the
// writer. What earlier choices cost reaches later briefs, to be felt in the prose.
import type { GenrePack, MARKERS } from "@/src/packs/schema";
import type { Brief } from "./brief";
import { directed, type Callback, type Scene } from "./callbacks";
import { midWords, wordRange } from "./playbooks/words";
import { actorOf, cannotTell, chapterTelling, genreOf, kindOf, lastChoice, namedBy, partOf, revealsOf, sameName, tellerOf, threadOfReveal, type Action, type Bond, type BriefSection, type CoverRef, type ItemRef, type Reveal, type StoryPlan, type Thread } from "./plan";
import { paceOfAct, type ReadIntentions } from "./intentions";
import { actionsTaken, directorOf, reckoning, type Settings, type StoryState } from "./state";
import { PROTAGONIST as PROTAGONIST_KEY, type StandingReading } from "./rules";
import { chapterWords, inScenes, splitScenes } from "./scenes";
import { PROTAGONIST } from "./terms";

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

const castMemberForStanding = (plan: StoryPlan, key: string) => plan.cast.find((c) => c.key === key) ?? plan.cast.find((c) => c.role === key);
const standingPersonKey = (plan: StoryPlan, key: string) => (key === PROTAGONIST_KEY ? key : (castMemberForStanding(plan, key)?.key ?? key));
const standingPersonName = (plan: StoryPlan, protagonist: string, key: string) =>
  key === PROTAGONIST_KEY ? protagonist : (castMemberForStanding(plan, key)?.name ?? key);
const standingSignature = ({ from, toward, axis }: Pick<StandingReading, "from" | "toward" | "axis">) => `${from}\0${toward}\0${axis}`;

/** The latest choice-driven standings for people in the given passage, with role and protagonist keys resolved. */
function currentStoryStandings(plan: StoryPlan, protagonist: string, present: string[], standings: StandingReading[]): StandingReading[] {
  const current = new Map<string, StandingReading>();
  for (const standing of standings) {
    const normalized = { ...standing, from: standingPersonKey(plan, standing.from), toward: standingPersonKey(plan, standing.toward) };
    current.set(standingSignature(normalized), normalized);
  }
  return [...current.values()]
    .filter((standing) => present.includes(standingPersonName(plan, protagonist, standing.from)) && present.includes(standingPersonName(plan, protagonist, standing.toward)));
}

/** A choice-driven standing takes precedence over the book's account of the same pair and axis. */
function bookBondLines(plan: StoryPlan, bonds: Bond[], standings: StandingReading[]): string[] {
  const replaced = new Set(standings.map(standingSignature));
  return bonds.flatMap((bond) => {
    const from = standingPersonKey(plan, bond.from);
    const toward = standingPersonKey(plan, bond.toward);
    const remaining = bond.standings.filter((standing) => !replaced.has(standingSignature({ from, toward, axis: standing.axis })));
    return remaining.length ? [bondLine(plan, { ...bond, standings: remaining })] : [];
  });
}

function storyStandingLine(plan: StoryPlan, protagonist: string, standing: StandingReading, final: boolean): string {
  const from = standingPersonName(plan, protagonist, standing.from);
  const toward = standingPersonName(plan, protagonist, standing.toward);
  const ending = final ? " and preserve it in the closing passage" : "";
  return `In this story, show how ${from} regards ${toward}: ${standing.word}. Their current relationship reflects the reader's choices; let it show through action${ending}, never state it as a rating.`;
}

function endingStandingLine(plan: StoryPlan, protagonist: string, standing: StandingReading): string {
  const from = standingPersonName(plan, protagonist, standing.from);
  const toward = standingPersonName(plan, protagonist, standing.toward);
  return `As the story closes, keep how ${from} regards ${toward}: ${standing.word}. Let that relationship shape where the story leaves them through what they do or say, never as a rating.`;
}

/** What a misreading looks like in a section's brief: the teller's error, carried and never corrected there, and never the answer. */
const misreadingLine = (teller: string, reveal: Reveal, how: string) =>
  `${teller} misreads what this shows (${reveal.text.replace(/[.!]+$/, "")}): ${how.replace(/[.!]+$/, "")}. Let the account carry the error without correcting it or hinting that it is wrong.`;

/**
 * The sections of a chapter's brief, from the plan's telling for it (C2): each planned section with the must items it
 * lands, found by their place in `must`. A cover that is nothing on this route (a reveal not found) lands nothing; a
 * section whose covers all land nothing is left out. The opening outcome no section claims goes to the first section,
 * every other unclaimed item to the last, so every must item is landed by someone.
 */
function sectionsFor(
  plan: StoryPlan,
  pack: GenrePack,
  number: number,
  where: { outcome: number | null; beats: number[]; reveals: Map<string, number>; cost: number | null; musts: number },
  items: ItemRef[],
  must: string[],
  found: Reveal[],
  protagonist: string,
): BriefSection[] | null {
  const ct = chapterTelling(plan, number);
  if (!ct) return null;
  const minWords = pack.telling.minSectionWords;
  // An outcome is the action's own: a section that names another action's has nothing to land on the route taken.
  const taken = where.outcome === null ? null : ((items[where.outcome] as { action?: string }).action ?? null);
  const indexOf = (ref: CoverRef): number | null =>
    ref.kind === "outcome" ? (ref.action && ref.action !== taken ? null : where.outcome) : ref.kind === "beat" ? (where.beats[ref.index] ?? null) : (where.reveals.get(ref.key) ?? null);
  const knower = (t: BriefSection["telling"]["narrator"]["teller"]) => (t.kind === "protagonist" ? protagonist : t.name);
  const all = Array.from({ length: where.musts }, (_, i) => i);
  if (ct.telling && !ct.sections.length) {
    const t = ct.telling.narrator.teller;
    return [{ telling: ct.telling, covers: all, knower: knower(t), howTheyKnow: t.howTheyKnow, mark: { kind: "form", text: null }, minWords, foreshadow: [], may: [] }];
  }
  const planned = ct.sections
    .map((s) => ({ s, covers: s.covers.flatMap((c) => indexOf(c) ?? []) }))
    .filter((x) => !x.s.covers.length || x.covers.length);
  if (!planned.length) return null;
  const claimed = new Set(planned.flatMap((x) => x.covers));
  // What no section claims goes to a section whose teller could tell it: the opening outcome to the first such, anything else to the last. An item no teller could tell stays unlanded, which the route's check refuses.
  const tells = (x: (typeof planned)[number], i: number) => cannotTell(plan, protagonist, ct, number, x.s.telling.narrator.teller, items[i]) === null;
  for (const i of all) {
    if (claimed.has(i)) continue;
    const taker = i === where.outcome ? planned.find((x) => tells(x, i)) : planned.findLast((x) => tells(x, i));
    taker?.covers.push(i);
  }
  return planned.map(({ s, covers }) => {
    const t = s.telling.narrator.teller;
    const own = (m: NonNullable<StoryPlan["misreadings"]>[number]) => t.name !== null && sameName(t.name, m.teller) && number < m.correctedIn && found.some((r) => r.key === m.reveal);
    const may = (plan.misreadings ?? []).filter(own).map((m) => misreadingLine(m.teller, found.find((r) => r.key === m.reveal)!, m.how));
    return { telling: s.telling, covers: [...new Set(covers)].sort((a, b) => a - b), knower: knower(t), howTheyKnow: t.howTheyKnow, mark: s.mark, minWords, foreshadow: s.foreshadow, may };
  });
}

/** Who must be on stage for the chapter's tellers to have witnessed it: the people the plan's telling for it has witnessing, and a third party the reader chose to tell the whole story. */
function witnessesOf(plan: StoryPlan, number: number, chosen?: { kind: string; name: string | null }): string[] {
  const ct = chapterTelling(plan, number);
  const tellers = [...(ct?.telling ? [ct.telling] : []), ...(ct?.sections.map((s) => s.telling) ?? [])].map((t) => t.narrator.teller);
  return [...tellers.flatMap((t) => (t.howTheyKnow === "witnessed" && t.kind !== "protagonist" && t.name ? [t.name] : [])), ...(chosen?.kind === "third-party" && chosen.name ? [chosen.name] : [])];
}

/** The protagonist as the writer is given them: the reader's settings, or, where they still hold the placeholder, the plan's own first viewpoint. */
export function protagonistOf(plan: StoryPlan, { protagonist }: Settings): Settings["protagonist"] {
  const own = plan.telling?.viewpoints[0];
  if (protagonist.name !== PROTAGONIST || !own || own.name.includes(PROTAGONIST)) return protagonist;
  return { name: own.name, about: protagonist.about || own.about.replaceAll(PROTAGONIST, own.name) };
}

/** Who is on stage in a chapter, by name and by cast key, and whose chapter it is: the protagonist, or the second viewpoint in the chapters an alternating story gives them. */
function onStage(plan: StoryPlan, settings: Settings, number: number, action: Action | undefined) {
  const protagonist = protagonistOf(plan, settings).name;
  const hero = actorOf(plan.telling, protagonist, number);
  const teller = tellerOf(plan.telling);
  const stage = [...new Set([...plan.acts[number - 1].present, ...(action?.present ?? [])])];
  const on = [hero, protagonist, ...(teller ? [teller] : []), ...witnessesOf(plan, number, settings.narration?.teller), ...names(plan, stage)];
  const present = [...new Set(on)];
  return { hero, present, stageKeys: new Set(plan.cast.filter((c) => present.includes(c.name)).map((c) => c.key)) };
}

type Marker = (typeof MARKERS)[number];

/** Where in the story a chapter falls, as the pack's pacing names it. */
function markersOf(plan: StoryPlan, number: number): Marker[] {
  const inPart = partOf(plan, number);
  const markers: Marker[] = [];
  if (number === 1) markers.push("first");
  if (inPart && inPart.index > 0 && number === inPart.part.from) markers.push("part-open");
  if (inPart && inPart.index < plan.parts!.length - 1 && number === inPart.part.to) markers.push("part-close");
  if (number === lastChoice(plan)) markers.push("last-choice");
  if (number === plan.acts.length) markers.push("last");
  return markers;
}

/**
 * How the pack's pacing profile for the story's length asks a chapter to go: tighten (what the part was for lands) or rest; null for neither.
 * Tightening wins where both ask. Where the profile asks for neither, the author's pace for the act the chapter is in (their intentions, E5: a
 * closed choice, build or ease, never their words) is what it asks: build tightens, ease rests; the pack's own pace is never overridden by it.
 */
export function paceOf(plan: StoryPlan, number: number, intentions?: Pick<ReadIntentions, "acts"> | null): "tighten" | "rest" | null {
  const { tighten, rest } = genreOf(plan).pacing[plan.length ?? "short"];
  const markers = markersOf(plan, number);
  if (markers.some((m) => tighten.includes(m))) return "tighten";
  if (markers.some((m) => rest.includes(m))) return "rest";
  const wanted = intentions && plan.spine ? paceOfAct(intentions, (partOf(plan, number)?.index ?? -1) + 1) : null;
  return wanted === "build" ? "tighten" : wanted === "ease" ? "rest" : null;
}

/** Whether the pack's pacing profile makes a chapter a key one, which earns the strong model for its writer. */
export function isKeyChapter(plan: StoryPlan, number: number): boolean {
  const { key } = genreOf(plan).pacing[plan.length ?? "short"];
  return markersOf(plan, number).some((m) => key.includes(m));
}

const PACE_LINE = {
  tighten: "Keep this chapter tight: fewer scenes, each pressing toward what the story has been building. Let what matters land without circling.",
  rest: "Let this chapter breathe: a quieter turn, room for the people and the place, nothing pushed ahead of itself.",
} as const;

/** The callback as a line for the brief: an essential or specific one goes in `should`, general colour in `may`. */
const callbackLine = (c: Callback) =>
  c.tier === "colour"
    ? `A touch of what was chosen earlier, if it fits: ${c.action.label}`
    : c.action.effects.cost
      ? `Chosen earlier: ${c.action.label}. Its cost is still felt, in what people do or say: ${c.action.effects.cost}`
      : `A callback to what was chosen earlier: ${c.action.label}`;

/** The brief for the chapter the state is now on: chapter 1 at the start, or the chapter after the last choice. `intentions` are the author's, for a story with a spine: they reach the brief only as the pace of an act. */
export function briefFor(state: StoryState, intentions?: Pick<ReadIntentions, "acts"> | null): Brief {
  const { plan, settings } = state;
  if (!plan || !settings) throw new Error("the story has not started");
  const number = state.chapter;
  const final = state.ending !== null;
  const act = plan.acts[number - 1];
  const taken = actionsTaken(state);
  const action = taken.at(-1);
  const earlier = taken.slice(0, -1);
  const protagonist = protagonistOf(plan, settings).name;
  const v2 = directorOf(settings) >= 2;
  const v3 = directorOf(settings) >= 3;
  const v4 = directorOf(settings) >= 4;

  const pack = genreOf(plan);
  const reveals = revealsOf(plan);
  const newReveals = action ? reveals.filter((r) => action.effects.reveals.includes(r.key)) : [];
  const knownReveals = reveals.filter((r) => state.reveals.includes(r.key) && !newReveals.includes(r));
  const kindOfReveal = (revealKey: string) => kindOfThread(pack, threadOfReveal(plan, revealKey)!);
  const { hero, present, stageKeys } = onStage(plan, settings, number, action);
  const gap = plan.telling?.mode === "time-jumps" && number > 1;

  const must = [
    ...(action ? [action.outcome] : []),
    ...newReveals.map((r) => fill(kindOfReveal(r.key).briefs.reveal, { hero, text: r.text })),
  ];
  // A cost is felt in the story, never announced: first in the chapter the choice leads to, then as a callback.
  const where = { outcome: action ? 0 : null, beats: [] as number[], reveals: new Map(newReveals.map((r, i) => [r.key, (action ? 1 : 0) + i])), cost: null as number | null, musts: 0 };
  if (action?.effects.cost && !final) where.cost = must.length;
  if (action?.effects.cost && !final) must.push(`What this choice costs begins to be felt, shown through people and events rather than stated: ${action.effects.cost}`);
  // The director of version 2 scores what to call back and which bonds to show, and keeps the route's earlier picks from coming up again.
  const scored = v2
    ? directed(plan, taken, number, (n, a): Scene => ({ number: n, place: a?.place ?? plan.acts[n - 1].place, stage: onStage(plan, settings, n, a).stageKeys, action: a }))
    : null;
  const should = scored
    ? scored.callbacks.filter((c) => c.tier !== "colour").map(callbackLine)
    : callbacks(earlier).map((a) =>
        a.effects.cost ? `Chosen earlier: ${a.label}. Its cost is still felt, in what people do or say: ${a.effects.cost}` : `A callback to what was chosen earlier: ${a.label}`,
      );
  const currentStandings = v4 ? currentStoryStandings(plan, protagonist, present, state.standings) : [];
  // How the book has these people stand toward each other, for the pairs on stage: shown in how they speak and act.
  const bonds = scored ? scored.bonds : (plan.book?.bonds ?? []).filter((b) => stageKeys.has(b.from) && stageKeys.has(b.toward)).slice(0, BONDS_PER_CHAPTER);
  should.push(...bookBondLines(plan, bonds, currentStandings));
  if (v4) should.push(...currentStandings.map((standing) => storyStandingLine(plan, protagonist, standing, final)));
  const pace = v2 ? paceOf(plan, number, intentions) : null;
  if (pace) should.push(PACE_LINE[pace]);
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
  let closingPeople: string[] = [];
  if (final) {
    const end = reckoning(state);
    where.beats = act.beats.map((_, i) => must.length + i);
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
    closingPeople = [hero, ...closing];
    must.push(
      `Close with a short passage, a sentence or two each for ${hero} and for ${closing.join(", ")}, where the story has left them; no one else. Set it apart with a line holding only ${EPILOGUE_MARK} before it.`,
    );
  } else {
    where.beats = act.beats.map((_, i) => must.length + i);
    must.push(...act.beats);
    // Until a thread resolves, the genre keeps its answer and what its reveals mean from the writer.
    for (const t of plan.threads) if (number < t.resolvesIn) mustNot.push(...pack.spoilers.filter((s) => s.thread === t.kind).flatMap((s) => s.mustNot));
  }
  if (v4 && final) {
    const onStage = new Set(currentStandings.map(standingSignature));
    const inClosing = currentStoryStandings(plan, protagonist, closingPeople, state.standings);
    should.push(...inClosing.filter((standing) => !onStage.has(standingSignature(standing))).map((standing) => endingStandingLine(plan, protagonist, standing)));
  }
  should.push(...state.notes);
  // A misreading is corrected in the chapter the plan says: the account's error is shown for what it was, never the answer.
  for (const m of plan.misreadings ?? []) {
    const wrong = [...newReveals, ...knownReveals].find((r) => r.key === m.reveal);
    if (wrong && m.correctedIn === number) should.push(`${m.teller}'s earlier account of this (${wrong.text.replace(/[.!]+$/, "")}) was mistaken: ${m.teller} took it to mean ${m.how.replace(/[.!]+$/, "")}. Let the story show it was mistaken.`);
  }

  // A story begun with the scene form has the chapter length of the pack's pacing; one begun before it, the playbook's.
  const range = inScenes(settings) ? chapterWords(pack, plan.length) : wordRange(pack, final);
  where.musts = must.length;
  const items: ItemRef[] = must.map((_, i) => {
    if (i === where.outcome) return { kind: "outcome", action: action!.key };
    if (i === where.cost) return { kind: "cost" };
    const beat = where.beats.indexOf(i);
    if (beat >= 0) return { kind: "beat", index: beat };
    const reveal = [...where.reveals].find(([, at]) => at === i)?.[0];
    return reveal ? { kind: "reveal", key: reveal } : { kind: "other" };
  });
  const sections = sectionsFor(plan, pack, number, where, items, must, [...newReveals, ...knownReveals], protagonist);
  const brief: Brief = {
    chapter: { number, of: plan.acts.length },
    ...(pace ? { pace } : {}),
    ...(inPart ? { part: { title: inPart.part.title, number: inPart.index + 1, of: plan.parts!.length, purpose: inPart.part.purpose } } : {}),
    setting: { place: action?.place ?? act.place, time: act.time },
    present,
    ...(v3 && plan.stakes && act.throughline && act.turns?.length
      ? {
          protagonist: {
            name: protagonist,
            stakes: plan.stakes,
            throughline: act.throughline,
            turns: act.turns,
            ...plan.hero,
            ...(settings.protagonist.pronouns
              ? { pronouns: settings.protagonist.pronouns === "he" ? "he/him" : "she/her" }
              : {}),
          },
        }
      : {}),
    must,
    should,
    may: [...knownReveals.map((r) => fill(kindOfReveal(r.key).briefs.recall, { hero, text: r.text })), ...(scored?.callbacks.filter((c) => c.tier === "colour").map(callbackLine) ?? [])],
    mustNot,
    hook: final ? "The story ends here, on the closing passage. No hook to another chapter." : act.hook!,
    targetWords: midWords(range),
    wordRange: range,
    ...(act.deadline ? { deadline: act.deadline } : {}),
    ...(sections ? { sections, items } : {}),
  };
  const scenes = inScenes(settings) ? splitScenes(brief, pack, plan.length) : [];
  return scenes.length ? { ...brief, scenes } : brief;
}
