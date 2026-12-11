// The golden test (plan/book-engine/b-story-core-and-packs.md, B6): for every route through every plan we have, the
// engine in src/story must give byte-identical briefs, offer-check results and endings to the frozen engine in
// tests/golden/old (the engine as it was before the genre-neutral port), reading the same stored version-2 plan.
// Short plans are walked on every route. A longer plan has too many routes to list, so its state graph is explored once
// (exploreStates: the same states, counts and one brief per chapter and last action), and a seeded sample of whole
// routes is walked, the offer checks memoised by state signature.
import { describe, expect, it } from "vitest";
import type { Brief } from "@/src/story/brief";
import { StoryPlan } from "@/src/story/plan";
import { StoryPlanV2, toV2 } from "@/src/story/plan-v2";
import type { Settings } from "@/src/story/state";
import type { Engine } from "./engine";
import { newEngine } from "./newEngine";
import { oldEngine } from "./oldEngine";
import { GOLDEN_PLANS } from "./plans";

/** The most routes walked in full for one plan; a plan with more is sampled. */
const WHOLE_ROUTES = 25_000;
const SAMPLED_ROUTES = 400;

/** A small seeded generator, so a sample is the same on every run. */
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const json = (v: unknown) => JSON.stringify(v);
const subsets = (items: string[], size: number): string[][] => (size === 0 ? [[]] : items.flatMap((x, i) => subsets(items.slice(i + 1), size - 1).map((rest) => [x, ...rest])));

export interface Tally {
  states: number;
  routes: number;
  briefs: number;
  offers: number;
  endings: Record<string, number>;
  /** Whether every route was walked, or a sample of them (with the number the plan has). */
  walked: string;
}

/** Walks a plan with both engines in step, asserting that they agree at every state, and says how much it covered. */
export function compare<A, B>(a: Engine<A>, b: Engine<B>, stored: unknown, settings: Settings, label: string): Tally {
  const start: [A, B] = [a.start(stored, settings), b.start(stored, settings)];
  const tally: Tally = { states: 0, routes: 0, briefs: 0, offers: 0, endings: {}, walked: "" };

  const same = <T>(what: string, path: string[], x: T, y: T) => {
    if (json(x) !== json(y)) throw new Error(`${label}: ${what} differ after [${path.join(", ")}]\n${a.name}: ${json(x)}\n${b.name}: ${json(y)}`);
  };

  expect(json(b.problems(start[1])), `${label}: plan checks`).toBe(json(a.problems(start[0])));
  expect(json(b.explore(start[1])), `${label}: exploreStates`).toBe(json(a.explore(start[0])));
  expect(json(b.routes(start[1])), `${label}: allRoutes`).toBe(json(a.routes(start[0])));

  const checked = new Set<string>();
  /** At one state: everything the engines can be asked of it. */
  const visit = (sa: A, sb: B, path: string[], deep: boolean) => {
    tally.states++;
    same("chapter and ending", path, a.walked(sa), b.walked(sb));
    const briefA: Brief = a.brief(sa);
    same("briefs", path, briefA, b.brief(sb));
    tally.briefs++;
    const legal = a.legal(sa);
    same("legal actions", path, legal, b.legal(sb));
    same("signatures", path, a.signature(sa), b.signature(sb));
    const ended = a.walked(sa).ending;
    if (ended) {
      same("reckonings", path, a.reckoning(sa), b.reckoning(sb));
      tally.endings[ended] = (tally.endings[ended] ?? 0) + 1;
      return legal;
    }
    // Offers, endings ahead and hope depend only on what the signature keeps, so a long plan checks each signature once.
    const key = `${a.signature(sa)}|${path.length}`;
    if (deep && checked.has(key)) return legal;
    checked.add(key);
    same("endings reachable", path, a.endingsReachable(sa), b.endingsReachable(sb));
    same("hopeful routes", path, a.hopefulRoutes(sa), b.hopefulRoutes(sb));
    same("max choices", path, a.maxChoices(sa), b.maxChoices(sb));
    for (let n = 2; n <= Math.min(a.maxChoices(sa), legal.length); n++) {
      for (const offered of subsets(legal, n)) {
        same(`offer verdict on [${offered.join(", ")}]`, path, a.offer(sa, offered), b.offer(sb, offered));
        same(`hope verdict on [${offered.join(", ")}]`, path, a.hope(sa, offered), b.hope(sb, offered));
        tally.offers++;
      }
    }
    same("accepted offers", path, a.accepted(sa), b.accepted(sb));
    same("the hopeful offer", path, a.hopeful(sa), b.hopeful(sb));
    return legal;
  };

  const routesOf = a.explore(start[0]) as { routesByTone: Record<string, number> };
  const routeCount = Object.values(routesOf.routesByTone).reduce((n, x) => n + x, 0);
  if (routeCount <= WHOLE_ROUTES) {
    tally.walked = "every route";
    const walk = (sa: A, sb: B, path: string[]) => {
      const legal = visit(sa, sb, path, false);
      if (!legal.length) tally.routes++;
      for (const key of legal) walk(a.take(sa, key), b.take(sb, key), [...path, key]);
    };
    walk(start[0], start[1], []);
  } else {
    tally.walked = `${SAMPLED_ROUTES} sampled routes of ${routeCount}`;
    const random = seeded(label.length * 7919 + routeCount);
    for (let i = 0; i < SAMPLED_ROUTES; i++) {
      let [sa, sb] = start;
      const path: string[] = [];
      for (;;) {
        const legal = visit(sa, sb, path, i > 0);
        if (!legal.length) break;
        // The first routes lean to one end of the choices (always the first, always the last); the rest are random.
        const key = i === 0 ? legal[0] : i === 1 ? legal.at(-1)! : legal[Math.floor(random() * legal.length)];
        sa = a.take(sa, key);
        sb = b.take(sb, key);
        path.push(key);
      }
      tally.routes++;
    }
  }
  return tally;
}

describe("the golden test: the engine in src/story against the frozen engine", () => {
  const totals: Tally = { states: 0, routes: 0, briefs: 0, offers: 0, endings: {}, walked: "" };
  const per: string[] = [];

  for (const { name, plan, settings } of GOLDEN_PLANS) {
    it(`reads ${name} as the old engine did`, () => {
      const tally = compare(oldEngine, newEngine, plan, settings, name);
      expect(tally.routes).toBeGreaterThan(0);
      expect(tally.briefs).toBeGreaterThan(0);
      per.push(`${name}: ${tally.walked}, ${tally.states} states`);
      totals.states += tally.states;
      totals.routes += tally.routes;
      totals.briefs += tally.briefs;
      totals.offers += tally.offers;
      for (const [k, n] of Object.entries(tally.endings)) totals.endings[k] = (totals.endings[k] ?? 0) + n;
    });
  }

  it("converts every plan to version 3 and back without losing a word of it", () => {
    for (const { name, plan } of GOLDEN_PLANS) {
      const v3 = StoryPlan.parse(plan);
      expect(v3.genre, name).toEqual({ id: "mystery", version: 1 });
      expect(v3.threads, name).toHaveLength(1);
      expect(toV2(v3), name).toEqual(StoryPlanV2.parse(plan));
      // A version-3 plan reads as itself.
      expect(StoryPlan.parse(JSON.parse(JSON.stringify(v3))), name).toEqual(v3);
    }
  });

  it("shows a planner only a plan its whodunit form can hold exactly, and refuses one with more rules or effects than that", () => {
    const plan = StoryPlan.parse(GOLDEN_PLANS[0].plan);
    expect(() => toV2(plan)).not.toThrow();
    expect(() => toV2({ ...plan, genre: { id: "mystery", version: 2 } })).not.toThrow();
    const standing = { from: "holmes", toward: "watson", axis: "trust", word: "trusts" } as const;
    const richer = (change: Partial<typeof plan>) => ({ ...plan, ...change });
    expect(() => toV2(richer({ actions: plan.actions.map((a, i) => (i === 0 ? { ...a, effects: { ...a.effects, standings: [standing] } } : a)) }))).toThrow(/cannot hold/);
    expect(() => toV2(richer({ cast: plan.cast.map((c, i) => (i === 0 ? { ...c, role: "ally" } : c)) }))).toThrow(/cannot hold/);
    expect(() => toV2(richer({ threads: [{ ...plan.threads[0], outcomes: [...plan.threads[0].outcomes, { key: "third", when: { kind: "flag", key: "x" }, line: "" }] }] }))).toThrow(/cannot hold/);
    expect(() => toV2(richer({ threads: [plan.threads[0], { ...plan.threads[0], key: "other" }] }))).toThrow();
  });

  it("covered every tone of ending, and a good many routes", () => {
    console.log(per.join("\n"));
    console.log(`golden: ${GOLDEN_PLANS.length} plans, ${totals.routes} routes, ${totals.states} states, ${totals.briefs} briefs, ${totals.offers} offer verdicts; endings ${JSON.stringify(totals.endings)}`);
    expect(Object.keys(totals.endings).sort()).toEqual(["bittersweet", "dark", "hopeful"]);
    expect(GOLDEN_PLANS.length).toBeGreaterThanOrEqual(30);
    expect(totals.routes).toBeGreaterThan(1_000);
  });
});
