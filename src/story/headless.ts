// Headless runs: every state a plan can reach, with no prose (plan/story-creator.md, "Checking a plan without writing a word").
// A short story's routes can be listed; a longer story's cannot, so plans are checked on the state graph (plan/s3-long.md).
import type { ToneRules } from "@/src/packs/schema";
import { darkenedBy } from "@/src/packs/tone";
import type { Brief } from "./brief";
import { briefFor } from "./director";
import { briefSectionProblems, checkPlan, routeSectionProblems, ENDING_KINDS, genreOf, hiddenTexts, isProof, kindOf, lastChoice, revealsOf, tellingLine, type Action, type EndingKind, type StoryPlan } from "./plan";
import { plannedThrough, spineActProblems } from "./plan-acts";
import { evaluate, latestStanding, readsOf, type Rule } from "./rules";
import { acceptedOffer, actionsTaken, emptyStory, hopefulOffer, hopefulRoutes, legalActions, reckoning, stateContext, stateSignature, takeAction, type Settings, type StoryState } from "./state";

export interface Route {
  actions: string[];
  /** The ending the route reaches, or null if it stops short of one (a plan with such a route is refused). */
  ending: EndingKind | null;
  /** The number of chapters the reader reads. */
  chapters: number;
}

/** The most chapters of a plan whose routes allRoutes will list. */
export const LISTABLE_CHAPTERS = 4;

/** Every route a reader could take if every legal action were offered: the widest the choices can ever be. For short plans and tests; a longer plan has too many routes to list (exploreStates). */
export function allRoutes(plan: StoryPlan, settings: Settings): { routes: Route[]; deadEnds: string[]; reachable: Set<string>; briefs: Brief[] } {
  if (plan.acts.length > LISTABLE_CHAPTERS) throw new Error(`a plan of ${plan.acts.length} chapters has too many routes to list: use exploreStates`);
  const routes: Route[] = [];
  const deadEnds: string[] = [];
  const reachable = new Set<string>();
  const briefs: Brief[] = [];
  const walk = (state: StoryState, actions: string[]) => {
    briefs.push(briefFor(state));
    const legal = legalActions(state);
    if (state.ending || !legal.length) {
      routes.push({ actions, ending: state.ending, chapters: state.chapter });
      if (!state.ending) deadEnds.push(`route [${actions.join(", ")}] stops in chapter ${state.chapter} with no ending`);
      return;
    }
    if (legal.length < 2) deadEnds.push(`after chapter ${state.chapter} via [${actions.join(", ")}]: ${legal.length} legal action(s)`);
    else if (!acceptedOffer(state)) deadEnds.push(`after chapter ${state.chapter} via [${actions.join(", ")}]: no offer of the legal actions passes the offer checks`);
    for (const a of legal) {
      reachable.add(a.key);
      walk(takeAction(state, a.key), [...actions, a.key]);
    }
  };
  walk({ ...emptyStory(), plan, settings }, []);
  return { routes, deadEnds, reachable, briefs };
}

/** The most states exploreStates visits before it gives up on a plan. */
export const MAX_STATES = 50_000;
/** What exploreStates reports when a plan has more states than MAX_STATES. */
export const TOO_BRANCHED = "the plan branches too much to check";

/** What a walk of a plan's state graph found. */
export interface Exploration {
  /** The distinct states visited: chapter, clues found, flags set and costs paid, as stateSignature counts them. */
  states: number;
  /** States a reader could be stranded in, each with the first path found to it. */
  deadEnds: string[];
  /** The keys of the actions that are legal in some state. */
  reachable: Set<string>;
  /** The tones some route reaches. */
  tones: Set<EndingKind>;
  /** How many routes reach each tone, counted on the graph and not listed. */
  routesByTone: Record<EndingKind, number>;
  /** For each first action, how many routes starting with it reach a hopeful ending. */
  openings: Record<string, number>;
  /** A brief for the first state reached for each chapter and last action (and ending tone), so every brief the writer could be given has a representative. */
  briefs: Brief[];
  /** Endings reached at a chapter other than the last, with the first path found. */
  terminalWrongLength: string[];
}

const noRoutes = (): Record<EndingKind, number> => ({ hopeful: 0, bittersweet: 0, dark: 0 });

/**
 * Walks the plan's state graph, one visit per state, whatever the number of routes to it: reachability, dead ends, the
 * tones reached, route counts by tone and the hopeful routes per first action, with one brief per chapter and last action.
 * Gives up past MAX_STATES (or `maxStates`) with a single problem.
 */
export function exploreStates(plan: StoryPlan, settings: Settings, maxStates = MAX_STATES): Exploration {
  const seen = new Map<string, Record<EndingKind, number>>();
  const briefKeys = new Set<string>();
  const out: Exploration = { states: 0, deadEnds: [], reachable: new Set(), tones: new Set(), routesByTone: noRoutes(), openings: {}, briefs: [], terminalWrongLength: [] };
  const brief = (state: StoryState) => {
    const key = `${state.chapter}|${state.chosen.at(-1)?.action ?? ""}|${state.ending ?? ""}`;
    if (briefKeys.has(key)) return;
    briefKeys.add(key);
    out.briefs.push(briefFor(state));
  };
  let tooBig = false;
  const walk = (state: StoryState, actions: string[]): Record<EndingKind, number> => {
    const sig = stateSignature(state);
    const known = seen.get(sig);
    if (known) return known;
    if (seen.size >= maxStates) {
      if (!tooBig) out.deadEnds.push(TOO_BRANCHED);
      tooBig = true;
      return noRoutes();
    }
    const counts = noRoutes();
    seen.set(sig, counts);
    if (state.ending) {
      counts[state.ending] = 1;
      if (state.chapter !== plan.acts.length) out.terminalWrongLength.push(`route [${actions.join(", ")}] ends in chapter ${state.chapter}, not ${plan.acts.length}`);
      return counts;
    }
    const legal = legalActions(state);
    const where = `after chapter ${state.chapter} via [${actions.join(", ")}]`;
    if (!legal.length) out.deadEnds.push(`route [${actions.join(", ")}] stops in chapter ${state.chapter} with no ending`);
    else if (legal.length < 2) out.deadEnds.push(`${where}: ${legal.length} legal action(s)`);
    else if (!acceptedOffer(state)) out.deadEnds.push(`${where}: no offer of the legal actions passes the offer checks`);
    for (const a of legal) {
      out.reachable.add(a.key);
      const next = takeAction(state, a.key);
      brief(next);
      const below = walk(next, [...actions, a.key]);
      for (const kind of ENDING_KINDS) counts[kind] += below[kind];
      if (!actions.length) out.openings[a.key] = below.hopeful;
    }
    return counts;
  };
  const start: StoryState = { ...emptyStory(), plan, settings };
  brief(start);
  out.routesByTone = { ...walk(start, []) };
  out.states = seen.size;
  for (const kind of ENDING_KINDS) if (out.routesByTone[kind] > 0) out.tones.add(kind);
  return out;
}

/** The route that comes closest to the genre's best tone: the shades the tone rules still add on it, and the rules that add them. */
interface ClosestRoute {
  shades: number;
  actions: string[];
  held: ToneRules["darken"];
  end: StoryState;
}

/** Walks the state graph, one visit per state, for the route whose ending the tone rules darken least (null if none is found within `maxStates`). */
function closestRoute(plan: StoryPlan, settings: Settings, maxStates = MAX_STATES): ClosestRoute | null {
  const rules = genreOf(plan).toneRules;
  const length = plan.length ?? "short";
  const memo = new Map<string, ClosestRoute | null>();
  const walk = (state: StoryState): ClosestRoute | null => {
    const sig = stateSignature(state);
    if (memo.has(sig)) return memo.get(sig)!;
    if (memo.size >= maxStates) return null;
    memo.set(sig, null);
    let best: ClosestRoute | null = null;
    for (const a of legalActions(state)) {
      const next = takeAction(state, a.key);
      let found: ClosestRoute | null;
      if (next.ending) {
        const held = darkenedBy(rules, stateContext(next), length);
        found = { shades: held.reduce((n, d) => n + d.shades, 0), actions: [a.key], held, end: next };
      } else {
        const below = walk(next);
        found = below && { ...below, actions: [a.key, ...below.actions] };
      }
      if (found && (!best || found.shades < best.shades)) best = found;
    }
    memo.set(sig, best);
    return best;
  };
  return walk({ ...emptyStory(), plan, settings });
}

/**
 * Why the genre's best tone is out of reach, so that a planner can fix it: the route that comes closest, and what still
 * darkens its ending, in the pack's own reasons. A standing no action on that route sets does not hold (rules.ts), whatever
 * the book says of how people stand, and a planner that assumes it does plans no hopeful route at all.
 */
export function closestRouteProblems(plan: StoryPlan, settings: Settings): string[] {
  const { tones, darken } = genreOf(plan).toneRules;
  // Only for a genre whose tone rules read how people stand: its planner writes them as effects.standings, which nothing else in the plan shows reaching an ending.
  if (!darken.some((d) => readsOf(d.when).standings)) return [];
  const [best] = tones;
  const found = closestRoute(plan, settings);
  if (!found || found.shades <= (best.upTo ?? 0)) return [];
  const roles = Object.fromEntries(plan.cast.flatMap((c) => (c.role ? [[c.key, c.role]] : [])));
  let unset = false;
  const reasons = found.held.map((d) => {
    const why = d.why.replace(/\.$/, "");
    if (d.when.kind !== "not" || d.when.rule.kind !== "standing") return why;
    const latest = latestStanding(found.end.standings, roles, d.when.rule);
    unset ||= !latest;
    return `${why} (${latest ? `the latest word an action on that route sets is "${latest}"` : "no action on that route sets it"})`;
  });
  const hint = unset ? ". A standing that no action sets does not hold, whatever the book says: set it in the effects.standings of the actions on the routes that should reach it" : "";
  return [`the closest route to a ${best.key} ending (${found.actions.join(", ")}) still has ${found.shades} shade(s) of darkening, ${best.upTo ?? 0} allowed: ${reasons.join("; ")}${hint}`];
}

/** Every plan string a brief before the last chapter can carry, in one brief: so a callback to an earlier choice, or a clue recalled, is covered whichever state it comes from. */
function planStringsBrief(plan: StoryPlan): Brief {
  const last = lastChoice(plan);
  const early = plan.acts.slice(0, -1);
  return {
    chapter: { number: 1, of: 2 },
    setting: { place: "", time: "" },
    present: [],
    must: [
      ...early.flatMap((a) => [...a.beats, ...a.mustNot, ...(a.hook ? [a.hook] : [])]),
      ...(plan.parts?.flatMap((p) => [p.title, p.purpose]) ?? []),
      ...plan.actions.flatMap((a) => [a.label, ...(a.after === last ? [] : [a.outcome, a.place ?? "", a.effects.cost ?? ""])]),
      ...revealsOf(plan).map((r) => r.text),
    ],
    should: [],
    may: [],
    mustNot: [],
    hook: "",
    targetWords: 1,
  };
}

/**
 * What is wrong with how a plan's chapters are told on the routes a reader can take (C8): each route's brief, with the
 * sections its teller could tell, the documents and the meetings it needs on that route. A short plan's every route is
 * walked; a longer plan's every distinct state, the way exploreStates walks it. Nothing for a plan with no tellings.
 */
export function routeTellingProblems(plan: StoryPlan, settings: Settings): string[] {
  if (!plan.tellings?.length) return [];
  const problems = new Set<string>();
  const seen = new Set<string>();
  const exhaustive = plan.acts.length <= LISTABLE_CHAPTERS;
  const walk = (state: StoryState) => {
    const sig = stateSignature(state);
    if (!exhaustive && seen.has(sig)) return;
    seen.add(sig);
    const brief = briefFor(state);
    for (const p of routeSectionProblems(plan, brief, { found: state.reveals, taken: actionsTaken(state) })) problems.add(p);
    if (state.ending) return;
    for (const a of legalActions(state)) walk(takeAction(state, a.key));
  };
  walk({ ...emptyStory(), plan, settings });
  return [...problems].slice(0, 12);
}

/** The plan with its spine left off: the plan as far as it is planned, which the checks read as any plan (a walk meets no act that is not planned yet, as the story's own guard for one is the spine's). */
export const stripSpine = (plan: StoryPlan): StoryPlan => ({ ...plan, spine: undefined });

/**
 * Rule checks, then a walk of the state graph. Empty means the plan is fit to play. A plan with a spine, which is planned
 * act by act, is checked as far as it is planned (validateSpinePlan).
 */
export function validatePlan(plan: StoryPlan, settings: Settings): string[] {
  if (plan.spine) return validateSpinePlan(plan, settings);
  const problems = checkPlan(plan);
  const hero = settings.protagonist.name.trim().toLowerCase();
  if (plan.cast.some((c) => c.name.trim().toLowerCase() === hero)) problems.push("the protagonist is in the cast; the cast is everyone else");
  if (problems.length) return problems;
  const found = exploreStates(plan, settings);
  if (found.deadEnds.includes(TOO_BRANCHED)) return [TOO_BRANCHED];
  problems.push(...found.deadEnds);
  for (const a of plan.actions) if (!found.reachable.has(a.key)) problems.push(`action "${a.key}" can never be offered: its requirements are never met`);
  const leaks = copiedSecrets(plan, found.briefs.filter((b) => b.chapter.number < b.chapter.of));
  const shown = new Set(leaks.map((p) => p.slice(p.indexOf(": ") + 2)));
  // Short plans are replayed as they always were; the plan-wide string check is for longer plans, whose briefs carry many earlier choices.
  const inPlan = plan.acts.length <= 3 ? [] : copiedSecrets(plan, [planStringsBrief(plan)]).filter((p) => !shown.has(p.slice(p.indexOf(": ") + 2)));
  problems.push(...leaks, ...inPlan.map((p) => p.replace("the brief for chapter 1", "the plan's text for the chapters before the last")));
  // A brief that holds sections lands every one of them on something the brief has, within the genre's limits.
  const told = new Set(found.briefs.filter((b) => b.sections).flatMap((b) => briefSectionProblems(b, genreOf(plan)).map((p) => `the brief for chapter ${b.chapter.number}: ${p}`)));
  problems.push(...told, ...routeTellingProblems(plan, settings));
  // Every route is a whole story: all its chapters, and an ending.
  problems.push(...found.terminalWrongLength);
  for (const kind of ENDING_KINDS) if (!found.tones.has(kind)) problems.push(`no route reaches a ${kind} ending`);
  if (!found.tones.has(genreOf(plan).toneRules.tones[0].key as EndingKind)) problems.push(...closestRouteProblems(plan, settings));
  return problems;
}

/**
 * A plan rule for new plans and titles, not for replay: a story begun on a plan made before it still reads. Hope must
 * be there on enough routes (HOPEFUL_ROUTES, from HOPEFUL_OPENINGS different first choices), and at every chapter some
 * offer that checkOffer accepts must also leave it open on enough routes, since a reader sees offers, not every route.
 */
export function hopeProblems(plan: StoryPlan, settings: Settings): string[] {
  const { routesByTone, openings } = exploreStates(plan, settings);
  const hopeful = routesByTone.hopeful;
  const hope = genreOf(plan).hope;
  // No hopeful route at all is validatePlan's problem to report; a genre that asks no hope of its plans has none to check.
  if (!hopeful || !hope) return [];
  const problems: string[] = [];
  if (hopeful < hope.routes) problems.push(`only ${hopeful} route(s) reach a hopeful ending; at least ${hope.routes} must`);
  const starts = Object.keys(openings).filter((k) => openings[k] > 0);
  if (starts.length < hope.openings) problems.push(`every route to a hopeful ending starts with "${starts[0]}"; at least ${hope.openings} different choices after chapter 1 must keep one open`);
  const visited = new Set<string>();
  const walk = (state: StoryState, actions: string[]) => {
    const sig = stateSignature(state);
    if (state.ending || problems.length > 3 || visited.has(sig)) return;
    visited.add(sig);
    if (hopefulRoutes(state) > 0 && !hopefulOffer(state)) problems.push(`after chapter ${state.chapter} via [${actions.join(", ")}]: no offer the reader could be shown keeps hope open by enough routes`);
    for (const a of legalActions(state)) walk(takeAction(state, a.key), [...actions, a.key]);
  };
  walk({ ...emptyStory(), plan, settings }, []);
  return problems;
}

/** Random playthroughs a long plan's spine check makes (Randomtest's 10,000 is for a game; a book's states are few, so a few thousand reach every branch that is reachable at all). */
export const PLAYTHROUGHS = 2000;

/** Fewer expected hits than this in the runs of a playthroughs is a warning: the sample is not expected to show the branch once. */
export const RARE_HITS = 1;
/** Float slack at the threshold: a count within this of RARE_HITS is not below it, so a sum that is one in the exact arithmetic is not warned. */
const HITS_EPS = 1e-9;
const rare = (hits: number) => hits < RARE_HITS - HITS_EPS;

/**
 * An expected count for a warning or a report. A count below one is rounded down, never up, so it never reads as "1.00" (0.9996
 * is "0.99"); a positive count under a hundredth is "under 0.01" rather than "0.00".
 */
export const hitsText = (n: number): string => {
  if (n === 0) return "0";
  if (n < 0.01) return "under 0.01";
  if (rare(n)) return (Math.floor(n * 100 + HITS_EPS) / 100).toFixed(2);
  return n.toFixed(2);
};

/**
 * The chance a run reaches each tone, thread outcome and action, and stops with no legal action (Shares.stranded). Summed over
 * the runs instead, the same numbers are expected hits. A run takes each action at most once, since an action is offered after one
 * chapter and a run visits each chapter once, so an action's expected count is its probability, not a count that can exceed one.
 */
export interface Shares {
  tones: Record<EndingKind, number>;
  /** For each thread, the chance of each of its outcomes ("none" for a run no outcome's rule held in). */
  outcomes: Record<string, Record<string, number>>;
  /** For each action, the chance a run takes it (its expected count per run). */
  branches: Record<string, number>;
  stranded: number;
}

/** What a Monte Carlo of random playthroughs found: how often each branch, ending tone and thread outcome was reached. */
export interface Playthroughs {
  runs: number;
  seed: number;
  /** For each action, the runs that took it. */
  branches: Record<string, number>;
  /** The runs that reached each tone. */
  tones: Record<EndingKind, number>;
  /** For each thread, the runs that reached each of its outcomes ("none" for a run no outcome's rule held in). */
  outcomes: Record<string, Record<string, number>>;
  /** Runs that stopped in a state with no legal action. */
  stranded: number;
  /**
   * The exact shares of the same uniform choice, summed over the state graph rather than sampled, and their expected hits in `runs`
   * (which do not depend on the seed). Computed only when asked (`exact: true`), so a planning gate does not pay for it: null
   * otherwise, and null when the graph has more than `maxStates` states (`warnings` says so).
   */
  exact: { shares: Shares; hits: Shares } | null;
  /** Diagnostics for a caller to show, never a gate: each tone, outcome or action expected fewer than RARE_HITS times, and why `exact` is missing. Empty unless `exact` was asked for. spineProblems does not read them. */
  warnings: string[];
}

/** A small seeded generator, so a plan's playthroughs are the same on every run. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * `runs` seeded random playthroughs of a plan, each choosing uniformly among the legal actions at every chapter (the widest
 * choice a reader can have). A state's legal actions and endings ahead are fixed by its signature, so each signature is
 * expanded once and a run is only table lookups: thousands of runs of a novel take a fraction of a second.
 */
export function playthroughs(plan: StoryPlan, settings: Settings, { runs = PLAYTHROUGHS, seed = 1, maxStates = MAX_STATES, exact = false }: { runs?: number; seed?: number; maxStates?: number; exact?: boolean } = {}): Playthroughs {
  const found: Playthroughs = {
    runs,
    seed,
    branches: Object.fromEntries(plan.actions.map((a) => [a.key, 0])),
    tones: { hopeful: 0, bittersweet: 0, dark: 0 },
    outcomes: noOutcomes(plan),
    stranded: 0,
    exact: null,
    warnings: [],
  };
  const nodes = new Map<string, { legal: Action[]; to: StoryState[]; settled: (string | null)[][] }>();
  const random = seeded(seed);
  const start: StoryState = { ...emptyStory(), plan, settings };
  for (let run = 0; run < runs; run++) {
    let state = start;
    while (!state.ending) {
      const sig = stateSignature(state);
      let node = nodes.get(sig);
      if (!node) {
        const legal = legalActions(state);
        nodes.set(sig, (node = { legal, to: legal.map((a) => takeAction(state, a.key)), settled: [] }));
      }
      if (!node.legal.length) {
        found.stranded++;
        break;
      }
      const i = Math.floor(random() * node.legal.length);
      found.branches[node.legal[i].key]++;
      state = node.to[i];
      if (state.ending) {
        found.tones[state.ending]++;
        const end = (node.settled[i] ??= plan.threads.map((t) => reckoning(state).threads[t.key].outcome));
        plan.threads.forEach((t, n) => found.outcomes[t.key][end[n] ?? "none"]++);
      }
    }
  }
  if (exact) {
    const shares = exactShares(plan, settings, maxStates);
    found.exact = shares && { shares, hits: scaled(shares, runs) };
    found.warnings = rareWarnings(found, maxStates);
  }
  return found;
}

const noOutcomes = (plan: StoryPlan): Record<string, Record<string, number>> =>
  Object.fromEntries(plan.threads.map((t) => [t.key, Object.fromEntries([...t.outcomes.map((o) => o.key), "none"].map((k) => [k, 0]))]));

/** A state of the exact walk: its legal actions, and for each the next state's signature, or the ending it reaches with each thread's outcome. */
interface GraphNode {
  chapter: number;
  legal: Action[];
  next: (string | null)[];
  ends: ({ tone: EndingKind; outcomes: Record<string, string> } | null)[];
}

/**
 * The exact shares of playthroughs' uniform choice, from one walk of the state graph. This relies on the assumption playthroughs
 * already makes: a state's legal actions and next states are fixed by its signature, and an ending's thread outcomes by the state
 * the action leaves (stateSignature keeps only the tone of an ending, so each action's ending is read from its own state). Null
 * when the graph has more than maxStates states.
 */
function exactShares(plan: StoryPlan, settings: Settings, maxStates: number): Shares | null {
  const graph = new Map<string, GraphNode>();
  const expand = (state: StoryState, sig: string): boolean => {
    if (graph.size >= maxStates) return false;
    const legal = legalActions(state);
    const node: GraphNode = { chapter: state.chapter, legal, next: [], ends: [] };
    graph.set(sig, node);
    for (const a of legal) {
      const next = takeAction(state, a.key);
      if (next.ending) {
        const { threads } = reckoning(next);
        node.next.push(null);
        node.ends.push({ tone: next.ending, outcomes: Object.fromEntries(plan.threads.map((t) => [t.key, threads[t.key].outcome ?? "none"])) });
        continue;
      }
      const nextSig = stateSignature(next);
      if (!graph.has(nextSig) && !expand(next, nextSig)) return false;
      node.next.push(nextSig);
      node.ends.push(null);
    }
    return true;
  };
  const start: StoryState = { ...emptyStory(), plan, settings };
  const rootSig = stateSignature(start);
  if (!expand(start, rootSig)) return null;
  const byChapter = [...graph.entries()].sort(([, a], [, b]) => a.chapter - b.chapter);
  // From the last chapter back: the chance of each ending, outcome and stranding from each state. A child is always a chapter on, so it is done first.
  const from = new Map<string, Omit<Shares, "branches">>();
  for (const [sig, node] of [...byChapter].reverse()) {
    const v = { tones: noRoutes(), outcomes: noOutcomes(plan), stranded: node.legal.length ? 0 : 1 };
    const w = 1 / node.legal.length;
    node.legal.forEach((_, i) => {
      const end = node.ends[i];
      if (end) {
        v.tones[end.tone] += w;
        for (const t of plan.threads) v.outcomes[t.key][end.outcomes[t.key]] += w;
        return;
      }
      const below = from.get(node.next[i]!)!;
      for (const k of ENDING_KINDS) v.tones[k] += w * below.tones[k];
      for (const t of plan.threads) for (const o of Object.keys(below.outcomes[t.key])) v.outcomes[t.key][o] += w * below.outcomes[t.key][o];
      v.stranded += w * below.stranded;
    });
    from.set(sig, v);
  }
  // From the first chapter on: the chance a run is in each state, and so takes each of its legal actions.
  const reach = new Map([[rootSig, 1]]);
  const branches: Record<string, number> = Object.fromEntries(plan.actions.map((a) => [a.key, 0]));
  for (const [sig, node] of byChapter) {
    const p = reach.get(sig) ?? 0;
    node.legal.forEach((a, i) => {
      const w = p / node.legal.length;
      branches[a.key] += w;
      if (node.next[i]) reach.set(node.next[i]!, (reach.get(node.next[i]!) ?? 0) + w);
    });
  }
  return { ...from.get(rootSig)!, branches };
}

/** Shares for `runs` runs: each share times the runs, so the expected hits. */
const scaled = <T extends object>(shares: T, runs: number): T =>
  Object.fromEntries(Object.entries(shares).map(([k, v]) => [k, typeof v === "number" ? v * runs : scaled(v, runs)])) as T;

/** Warnings for each tone, outcome and action expected fewer than RARE_HITS times in the runs, or why there are none to check (exact shares unavailable). */
function rareWarnings(found: Playthroughs, maxStates: number): string[] {
  if (!found.exact) return [`warning: exact expected hits are unavailable: the plan's state graph has more than ${maxStates} states, so rare branches are not reported`];
  const { hits } = found.exact;
  const note = (subject: string, n: number) =>
    n === 0 ? `warning: ${subject} is never reached (0 expected hits in ${found.runs} runs)` : `warning: ${subject} has ${hitsText(n)} expected hits in ${found.runs} runs, below ${RARE_HITS}`;
  return [
    ...ENDING_KINDS.filter((k) => rare(hits.tones[k])).map((k) => note(`the ${k} ending`, hits.tones[k])),
    ...Object.entries(hits.outcomes).flatMap(([thread, outcomes]) =>
      Object.entries(outcomes)
        .filter(([k, n]) => k !== "none" && rare(n))
        .map(([k, n]) => note(`thread ${thread}, outcome "${k}"`, n)),
    ),
    ...Object.entries(hits.branches)
      .filter(([, n]) => rare(n))
      .map(([k, n]) => note(`action "${k}"`, n)),
  ];
}

/** Walks through one part of a long plan: the states its routes pass, and how many routes there are through it. */
export interface PartWalk {
  part: number;
  from: number;
  to: number;
  /** The distinct states a reader can be in when the part opens. */
  entering: number;
  /** The distinct states inside it. */
  states: number;
  /** Routes through the part, from each entering state to the state that opens the next part. */
  routes: number;
}

/**
 * Every route through each part of a long plan (E6): from each state a reader can open the part in, each state inside is
 * visited once, whatever the routes to it, and routes are counted on the graph. On the way, every choice has two legal
 * actions and an offer that passes, and the brief of each state and last choice is held to the plan's secrets and to the
 * sections its tellers can tell. The routes of the whole story are the parts' routes joined, so no part is left unwalked.
 */
export function walkParts(plan: StoryPlan, settings: Settings, opts: { through?: number; exits?: (Rule | null)[]; open?: boolean } = {}): { parts: PartWalk[]; problems: string[] } {
  const parts: PartWalk[] = [];
  const problems = new Set<string>();
  const offers = new Map<string, boolean>();
  let entering: StoryState[] = [{ ...emptyStory(), plan, settings }];
  for (const [index, part] of (plan.parts ?? []).entries()) {
    if (opts.through !== undefined && index > opts.through) break;
    const exit = opts.exits?.[index] ?? null;
    // The last act walked of a plan that is planned in part has no act after it yet: what its last chapter offers leads where nothing is planned, so the offer there is not judged.
    const frontier = Boolean(opts.open) && index === opts.through;
    const where = `part ${index + 1} (chapters ${part.from} to ${part.to})`;
    const routesFrom = new Map<string, number>();
    const exits = new Map<string, StoryState>();
    const briefed = new Set<string>();
    const walk = (state: StoryState, path: string[]): number => {
      if (state.ending || state.chapter > part.to) {
        if (!state.ending) exits.set(exit ? exactSignature(state) : stateSignature(state), state);
        return 1;
      }
      // An act with an exit condition tells states apart by all that a rule of the plan could read, as a rule of its own may read what the plan's do not.
      const sig = exit ? exactSignature(state) : stateSignature(state);
      const known = routesFrom.get(sig);
      if (known !== undefined) return known;
      routesFrom.set(sig, 0);
      const legal = legalActions(state);
      if (legal.length < 2) problems.add(`${where}, after chapter ${state.chapter} via [${path.join(", ")}]: ${legal.length} legal action(s)`);
      else if (!(frontier && state.chapter === part.to)) {
        if (!offers.has(sig)) offers.set(sig, acceptedOffer(state) !== null);
        if (!offers.get(sig)) problems.add(`${where}, after chapter ${state.chapter} via [${path.join(", ")}]: no offer of the legal actions passes the offer checks`);
      }
      let routes = 0;
      for (const a of legal) {
        const next = takeAction(state, a.key);
        const key = `${stateSignature(next)}|${a.key}`;
        if (!briefed.has(key)) {
          briefed.add(key);
          const brief = briefFor(next);
          if (!next.ending) for (const p of copiedSecrets(plan, [brief])) problems.add(`${where}: ${p}`);
          for (const p of routeSectionProblems(plan, brief, { found: next.reveals, taken: actionsTaken(next) })) problems.add(`${where}: ${p}`);
        }
        routes += walk(next, [...path, a.key]);
      }
      routesFrom.set(sig, routes);
      return routes;
    };
    const routes = entering.reduce((n, s) => n + walk(s, s.chosen.map((c) => c.action)), 0);
    parts.push({ part: index + 1, from: part.from, to: part.to, entering: entering.length, states: routesFrom.size, routes });
    if (exit) for (const s of exits.values()) if (!evaluate(exit, stateContext(s))) problems.add(`${where}: a route reaches the end of the act with its exit condition not holding, via [${s.chosen.map((c) => c.action).join(", ")}]`);
    entering = [...exits.values()];
  }
  return { parts, problems: [...problems].slice(0, 12) };
}

/**
 * Checks a long plan's spine as a book and not as a game (E6; for new plans, not for replay): every route through each part
 * (walkParts), and a Monte Carlo of random playthroughs in which every ending tone and every outcome of every thread must
 * be reached by some run: one that no run reaches is out of the reader's practical reach, however a rule could let it be met.
 */
export function spineProblems(plan: StoryPlan, settings: Settings, opts: { runs?: number; seed?: number } = {}): string[] {
  const problems = walkParts(plan, settings).problems;
  const found = playthroughs(plan, settings, opts);
  for (const kind of ENDING_KINDS) if (!found.tones[kind]) problems.push(`none of ${found.runs} random playthroughs reaches a ${kind} ending`);
  for (const t of plan.threads) {
    for (const o of t.outcomes) if (!found.outcomes[t.key][o.key]) problems.push(`none of ${found.runs} random playthroughs reaches the outcome "${o.key}" of thread "${t.key}"`);
  }
  return problems;
}

/** What tells states apart where a rule of a spine's act reads them: everything a story has found, set, paid and said. */
const exactSignature = (state: StoryState) =>
  `${stateSignature(state)}|${[...state.reveals].sort()}|${[...state.flags].sort()}|${state.chosen.length}|${JSON.stringify(state.standings.map((x) => `${x.from}>${x.toward}:${x.axis}=${x.word}`).slice(-12))}`;

/** The routes through the acts of a plan with a spine, as far as act `index` (from 0): dead ends, offers, spoilers, tellings and each act's exit condition. */
export const actWalkProblems = (plan: StoryPlan, settings: Settings, index: number): string[] =>
  walkParts(stripSpine(plan), settings, { through: index, exits: plan.spine?.acts.map((a) => a.exit), open: index < (plan.spine?.acts.length ?? 0) - 1 }).problems;

/**
 * What a plan checks for that an act not planned yet would answer, left out of checkPlan's problems for a plan planned in part: a clue
 * only a later act finds, the reckoning's choices, the choices after chapters not offered yet, and the rules that read what a later act sets.
 */
const DEFERRED = [/can never be found/, /^no action /, /^after chapter \d+ there must be a way not to/, /^a rule of the plan or its genre reads the flag/];

/** checkPlan for a plan planned as far as chapter `upTo` offers choices: the problems that a planned act owns, and the plan's own. */
export function partialPlanProblems(plan: StoryPlan, upTo: number): string[] {
  return checkPlan(plan).filter((p) => {
    if (DEFERRED.some((r) => r.test(p))) return false;
    const after = /^after chapter (\d+): /.exec(p);
    return !(after && Number(after[1]) > upTo);
  });
}

/**
 * A plan with a spine, as far as it is planned: how the spine divides the story and keeps its threads, the plan's own rules for the
 * acts planned, and a walk through each of them. Once every act is planned it is the whole plan, held to every rule of one.
 */
export function validateSpinePlan(plan: StoryPlan, settings: Settings): string[] {
  const spine = plan.spine!;
  const problems = spineActProblems(plan);
  const through = plannedThrough(spine);
  if (through < 0) problems.push("no act of the spine is planned in detail");
  if (problems.length) return problems;
  if (through === spine.acts.length - 1) return validatePlan(stripSpine(plan), settings);
  const bare = stripSpine(plan);
  const hero = settings.protagonist.name.trim().toLowerCase();
  if (plan.cast.some((c) => c.name.trim().toLowerCase() === hero)) problems.push("the protagonist is in the cast; the cast is everyone else");
  problems.push(...partialPlanProblems(bare, Math.min(spine.acts[through].to, plan.acts.length - 1)));
  if (!problems.length) problems.push(...actWalkProblems(plan, settings, through));
  return problems;
}

/**
 * Random playthroughs of a plan planned as far as an act, over what the acts to come can still bring (E5, E6): each run takes a legal choice at every chapter to where the
 * plan stops, and a run counts when, with what it found and what the acts to come can find (`later`: the reveals their choices are to find), the truth of every thread can still
 * be pieced together. When no run counts, the acts planned have left the rest of the spine too little to find.
 */
export function remainingProblems(plan: StoryPlan, settings: Settings, later: string[], { runs = 300, seed = 1 }: { runs?: number; seed?: number } = {}): string[] {
  const pack = genreOf(plan);
  const random = seeded(seed);
  const proof = new Map(plan.threads.map((t) => [t.key, new Set(t.reveals.filter((r) => isProof(pack, t, r)).map((r) => r.key))]));
  let counting = 0;
  for (let run = 0; run < runs && !counting; run++) {
    let state: StoryState = { ...emptyStory(), plan, settings };
    for (let legal = legalActions(state); !state.ending && legal.length; legal = legalActions(state)) state = takeAction(state, legal[Math.floor(random() * legal.length)].key);
    if (plan.threads.every((t) => [...proof.get(t.key)!].filter((k) => state.reveals.includes(k) || later.includes(k)).length >= t.proofNeeded)) counting++;
  }
  return counting ? [] : ["no route through the acts planned so far can still piece the truth together: the acts to come are left with too few of the clues that point at it"];
}

/** The Monte Carlo as the headless report prints it: for each tone and thread outcome, the share of runs that reach it, and the actions no run takes. */
export function describePlaythroughs(found: Playthroughs): string {
  const share = (n: number) => `${((100 * n) / found.runs).toFixed(1)}%`;
  const never = Object.entries(found.branches).filter(([, n]) => n === 0).map(([k]) => k);
  return [
    `${found.runs} random playthroughs (seed ${found.seed}), ${found.stranded} stranded`,
    `  tones: ${ENDING_KINDS.map((k) => `${k} ${share(found.tones[k])}`).join(", ")}`,
    ...Object.entries(found.outcomes).map(([thread, o]) => `  thread ${thread}: ${Object.entries(o).map(([k, n]) => `${k} ${share(n)}`).join(", ")}`),
    never.length ? `  no run takes: ${never.join(", ")}` : "  every action is taken by some run",
    ...(found.exact ? [`  expected hits (exact): ${ENDING_KINDS.map((k) => `${k} ${hitsText(found.exact!.hits.tones[k])}`).join(", ")}`] : []),
    ...found.warnings.map((w) => `  ${w}`),
  ].join("\n");
}

/** A printable summary of a plan's shape, for the headless-run report: chapters, parts, states visited, routes by tone, hope and where it starts, and dead ends. */
export function describePlan(plan: StoryPlan, settings: Settings): string {
  const found = exploreStates(plan, settings);
  const lines = [
    `${plan.title}: ${plan.acts.length} chapters${plan.length ? ` (${plan.length})` : ""}, ${plan.actions.length} actions, ${revealsOf(plan).length} ${plan.threads[0] ? (kindOf(genreOf(plan), plan.threads[0])?.terms.reveal ?? "reveal") : "reveal"}s`,
    ...(plan.parts ?? []).map((p, i) => `  part ${i + 1}, chapters ${p.from} to ${p.to}: ${p.title}`),
    `${found.states} states visited`,
    `routes by tone: ${ENDING_KINDS.map((k) => `${k} ${found.routesByTone[k]}`).join(", ")}`,
    `hopeful routes by first choice: ${Object.entries(found.openings).map(([k, n]) => `${k} ${n}`).join(", ")}`,
    found.deadEnds.length ? `dead ends:\n${found.deadEnds.map((d) => `  ${d}`).join("\n")}` : "no dead ends",
    ...(plan.acts.length > LISTABLE_CHAPTERS ? [describePlaythroughs(playthroughs(plan, settings, { exact: true }))] : []),
  ];
  return lines.join("\n");
}

/** The writer is sent each character's public sheet beside the brief, and the reader sees each action's label and the cover, so none may copy a fixed secret either. Plan time only. */
export function castSheetProblems(plan: StoryPlan): string[] {
  const sheets: Brief = {
    chapter: { number: 1, of: 3 },
    setting: { place: "", time: "" },
    present: [],
    must: [
      ...plan.cast.flatMap((c) => [c.part, c.sheet]),
      ...plan.actions.map((a) => a.label),
      ...[plan.title, plan.hook, plan.question, plan.stakes, plan.blurb, ...(plan.telling?.viewpoints.map((v) => v.about) ?? []), ...(plan.documents?.map((d) => d.title) ?? [])].flatMap((t) => (t ? [t] : [])),
    ],
    should: [],
    may: [],
    mustNot: [],
    hook: "",
    targetWords: 1,
  };
  return [...copiedSecrets(plan, [sheets]).map((p) => p.replace("the brief for chapter 1", "a cast sheet, an action's label or the cover")), ...publicTextProblems(plan, publicFields(plan))];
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

/** Every field of a plan a reader sees before the first page, besides the first sentence of chapter one: title, hook, question, stakes, blurb, how it is told, the cast as the back cover lists it, and the viewpoint's line. */
export const publicFields = (plan: StoryPlan): string[] =>
  [
    plan.title,
    plan.hook,
    plan.question,
    plan.stakes,
    plan.blurb,
    plan.telling ? tellingLine(plan.telling) : null,
    ...plan.cast.flatMap((c) => [c.name, c.part]),
    ...(plan.telling?.viewpoints.flatMap((v) => [v.name, v.about]) ?? []),
  ].flatMap((t) => (t ? [t] : []));

/**
 * What a reader must not be handed before the first page, for the public text of a title (its title, hook, question,
 * stakes, blurb, how it is told and the first sentence of chapter one): the fixed secrets, what every clue says and
 * means, the reveal, the endings, and what happens in chapters 2 and 3 (their beats, and what each choice leads to).
 * The same overlap rule as copiedSecrets: eight words in a row, or the whole source when it is shorter.
 */
export function publicTextProblems(plan: StoryPlan, texts: (string | null | undefined)[]): string[] {
  const sources = [
    ...plan.threads.flatMap((t) => [t.answer.text, ...t.answer.details.map((d) => d.text), ...t.outcomes.flatMap((o) => (o.line ? [o.line] : []))]),
    ...Object.values(plan.endings),
    ...revealsOf(plan).flatMap((r) => [r.text, r.meaning]),
    ...plan.acts.slice(1).flatMap((a) => a.beats),
    ...plan.actions.map((a) => a.outcome),
  ];
  const shingles = new Set(
    sources.flatMap((t) => {
      const w = words(t);
      const n = Math.min(SHINGLE, w.length);
      return w.length ? w.slice(0, w.length - n + 1).map((_, i) => w.slice(i, i + n).join(" ")) : [];
    }),
  );
  const sizes = [...new Set([...shingles].map((x) => x.split(" ").length))];
  const problems = new Set<string>();
  for (const text of texts) {
    const w = words(text ?? "");
    for (const n of sizes) {
      for (let i = 0; i + n <= w.length; i++) {
        const run = w.slice(i, i + n).join(" ");
        if (shingles.has(run)) problems.add(`the public text of the title repeats what the story keeps for later: "${run}"`);
      }
    }
  }
  return [...problems];
}

export function copiedSecrets(plan: StoryPlan, briefs: Brief[]): string[] {
  const secrets = hiddenTexts(plan);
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
