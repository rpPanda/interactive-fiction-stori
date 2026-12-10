// What a chapter's brief calls back, as the director of version 2 chooses it (plan/book-engine/e-director-and-longer-books.md, E1).
// Each earlier choice is scored by how specific it is to the chapter (who is on stage, the place, the open thread) and sorted
// into a tier: essential plot, a specific reaction, or general colour. The top few are taken, a callback is never used twice,
// and a kind of beat rests for a few chapters after it comes up, so the same grudge does not return every chapter. Book bonds
// are chosen the same way. Pure code: the same route gives the same callbacks.
import { namedBy, type Action, type Bond, type StoryPlan } from "./plan";

/** The most earlier choices one brief calls back, and how many of them may be general colour. */
export const CALLBACKS_PER_CHAPTER = 3;
export const COLOUR_PER_CHAPTER = 1;
/** Chapters a choice waits, with nothing in the chapter that it bears on, before it comes back as general colour. */
export const COLOUR_AFTER = 3;
export const BONDS_PER_CHAPTER = 2;
/** Chapters a kind of beat rests after it comes up: a callback that carries a cost (unless it is essential), and a pair's bond. */
export const COOLDOWNS = { cost: 1, bond: 2 } as const;

export type Tier = "essential" | "reaction" | "colour";
const TIER_BASE: Record<Tier, number> = { essential: 300, reaction: 200, colour: 100 };

/** The chapter a brief is for, as the callbacks see it: its place and the cast keys on stage, and the choice that led to it. */
export interface Scene {
  number: number;
  place: string;
  stage: ReadonlySet<string>;
  action: Action | undefined;
}

export interface Callback {
  action: Action;
  tier: Tier;
  score: number;
}

/** What earlier chapters of the route already called back. */
export interface Used {
  callbacks: Set<string>;
  /** The chapter a callback that carries a cost last came up in. */
  cost: number | null;
  /** For each pair (from>toward), the chapter its bond last came up in. */
  bonds: Map<string, number>;
}

export const noneUsed = (): Used => ({ callbacks: new Set(), cost: null, bonds: new Map() });

const bondKey = (b: Bond) => `${b.from}>${b.toward}`;

/** Chapters between the chapter a choice led to and this one. */
const age = (scene: Scene, a: Action) => scene.number - a.after - 1;

/** How one earlier choice bears on a chapter: its tier and score. */
function salience(plan: StoryPlan, a: Action, scene: Scene, later: Action[]): Callback {
  const named = namedBy(a);
  const open = plan.threads.some((t) => t.opensIn <= scene.number && scene.number < t.resolvesIn && t.reveals.some((r) => a.effects.reveals.includes(r.key)));
  const namedOpen = named !== null && plan.threads.some((t) => t.key === a.effects.names?.thread && scene.number < t.resolvesIn);
  const who = a.present.filter((k) => scene.stage.has(k)).length;
  const namedHere = named !== null && scene.stage.has(named);
  const here = a.place !== null && a.place === scene.place;
  // Essential: something still to come stands on it, or it named someone for a question still open.
  const stood = later.some((x) => x.requires.flags.some((f) => a.effects.flags.includes(f)) || x.requires.reveals.some((r) => a.effects.reveals.includes(r)));
  const tier: Tier = stood || namedOpen ? "essential" : who || namedHere || here || a.effects.cost ? "reaction" : "colour";
  const recency = Math.max(0, 6 - age(scene, a));
  return { action: a, tier, score: TIER_BASE[tier] + 12 * who + (namedHere ? 15 : 0) + (here ? 15 : 0) + (open ? 8 : 0) + (a.effects.cost ? 6 : 0) + recency };
}

/**
 * The earlier choices a chapter calls back, best first: scored, never one already used, the cost cooldown kept, and the top
 * few. A choice that bears on nothing in the chapter waits (it may bear on a later one) until it is old enough to come
 * back as general colour.
 */
export function chooseCallbacks(plan: StoryPlan, earlier: Action[], scene: Scene, used: Used): Callback[] {
  const later = plan.actions.filter((x) => x.after >= scene.number);
  const resting = used.cost !== null && scene.number - used.cost <= COOLDOWNS.cost;
  const ranked = earlier
    .filter((a) => !used.callbacks.has(a.key))
    .map((a) => salience(plan, a, scene, later))
    .filter((c) => !(resting && c.action.effects.cost && c.tier !== "essential"))
    .filter((c) => c.tier !== "colour" || age(scene, c.action) >= COLOUR_AFTER)
    .sort((x, y) => y.score - x.score || y.action.after - x.action.after);
  const picked: Callback[] = [];
  let colour = 0;
  for (const c of ranked) {
    if (picked.length === CALLBACKS_PER_CHAPTER) break;
    if (c.tier === "colour" && colour++ >= COLOUR_PER_CHAPTER) continue;
    picked.push(c);
  }
  return picked;
}

/** The book's bonds between people on stage, best first: a moment to show, a choice that brought one of them in, a pair not yet shown; a pair that came up lately rests. */
function chooseBonds(plan: StoryPlan, scene: Scene, used: Used): Bond[] {
  const arrived = new Set(scene.action?.present ?? []);
  return (plan.book?.bonds ?? [])
    .filter((b) => scene.stage.has(b.from) && scene.stage.has(b.toward))
    .filter((b) => {
      const last = used.bonds.get(bondKey(b));
      return last === undefined || scene.number - last > COOLDOWNS.bond;
    })
    .map((b, i) => ({ b, i, score: (b.moment ? 6 : 0) + Math.min(3, b.standings.length) + (arrived.has(b.from) || arrived.has(b.toward) ? 4 : 0) + (used.bonds.has(bondKey(b)) ? 0 : 5) }))
    .sort((x, y) => y.score - x.score || x.i - y.i)
    .slice(0, BONDS_PER_CHAPTER)
    .map((x) => x.b);
}

/**
 * What chapter `number`'s brief calls back and shows of the book's bonds. The route's earlier chapters are chosen again
 * in order, so what they used (a callback once, a cost for a chapter, a pair for two) is not used here; `sceneAt` says where
 * and with whom each chapter is, and `taken` is the choices made so far (the last one led to this chapter).
 */
export function directed(plan: StoryPlan, taken: Action[], number: number, sceneAt: (chapter: number, action: Action | undefined) => Scene): { callbacks: Callback[]; bonds: Bond[] } {
  const used = noneUsed();
  let chosen: { callbacks: Callback[]; bonds: Bond[] } = { callbacks: [], bonds: [] };
  for (let chapter = 1; chapter <= number; chapter++) {
    const scene = sceneAt(chapter, taken[chapter - 2]);
    chosen = { callbacks: chooseCallbacks(plan, taken.slice(0, Math.max(0, chapter - 2)), scene, used), bonds: chooseBonds(plan, scene, used) };
    for (const c of chosen.callbacks) {
      used.callbacks.add(c.action.key);
      if (c.action.effects.cost) used.cost = chapter;
    }
    for (const b of chosen.bonds) used.bonds.set(bondKey(b), chapter);
  }
  return chosen;
}
