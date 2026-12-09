// Headless runs: every route through a plan, with no prose (plan/story-creator.md, "Checking a plan without writing a word").
import type { Brief } from "./brief";
import { briefFor } from "./director";
import { checkPlan, ENDING_KINDS, HOPEFUL_OPENINGS, HOPEFUL_ROUTES, tellingLine, type EndingKind, type StoryPlan } from "./plan";
import { acceptedOffer, emptyStory, hopefulOffer, hopefulRoutes, legalActions, takeAction, type Settings, type StoryState } from "./state";

export interface Route {
  actions: string[];
  /** The ending the route reaches, or null if it stops short of one (a plan with such a route is refused). */
  ending: EndingKind | null;
  /** The number of chapters the reader reads. */
  chapters: number;
}

/** Every route a reader could take if every legal action were offered: the widest the choices can ever be. */
export function allRoutes(plan: StoryPlan, settings: Settings): { routes: Route[]; deadEnds: string[]; reachable: Set<string>; briefs: Brief[] } {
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

/** Rule checks, then headless runs. Empty means the plan is fit to play. */
export function validatePlan(plan: StoryPlan, settings: Settings): string[] {
  const problems = checkPlan(plan);
  const hero = settings.protagonist.name.trim().toLowerCase();
  if (plan.cast.some((c) => c.name.trim().toLowerCase() === hero)) problems.push("the protagonist is in the cast; the cast is everyone else");
  if (problems.length) return problems;
  const { routes, deadEnds, reachable, briefs } = allRoutes(plan, settings);
  problems.push(...deadEnds);
  for (const a of plan.actions) if (!reachable.has(a.key)) problems.push(`action "${a.key}" can never be offered: its requirements are never met`);
  problems.push(...copiedSecrets(plan, briefs.filter((b) => b.chapter.number < b.chapter.of)));
  // Every route is a whole story: all its chapters, and an ending.
  for (const r of routes) if (r.ending && r.chapters !== plan.acts.length) problems.push(`route [${r.actions.join(", ")}] ends in chapter ${r.chapters}, not ${plan.acts.length}`);
  const reached = new Set(routes.map((r) => r.ending));
  for (const kind of ENDING_KINDS) if (!reached.has(kind)) problems.push(`no route reaches a ${kind} ending`);
  return problems;
}

/**
 * A plan rule for new plans and titles, not for replay: a story begun on a plan made before it still reads. Hope must
 * be there on enough routes (HOPEFUL_ROUTES, from HOPEFUL_OPENINGS different first choices), and at every chapter some
 * offer that checkOffer accepts must also leave it open on enough routes, since a reader sees offers, not every route.
 */
export function hopeProblems(plan: StoryPlan, settings: Settings): string[] {
  const hopeful = allRoutes(plan, settings).routes.filter((r) => r.ending === "hopeful");
  // No hopeful route at all is validatePlan's problem to report.
  if (!hopeful.length) return [];
  const problems: string[] = [];
  if (hopeful.length < HOPEFUL_ROUTES) problems.push(`only ${hopeful.length} route(s) reach a hopeful ending; at least ${HOPEFUL_ROUTES} must`);
  const openings = new Set(hopeful.map((r) => r.actions[0]));
  if (openings.size < HOPEFUL_OPENINGS) problems.push(`every route to a hopeful ending starts with "${[...openings][0]}"; at least ${HOPEFUL_OPENINGS} different choices after chapter 1 must keep one open`);
  const walk = (state: StoryState, actions: string[]) => {
    if (state.ending || problems.length > 3) return;
    if (hopefulRoutes(state) > 0 && !hopefulOffer(state)) problems.push(`after chapter ${state.chapter} via [${actions.join(", ")}]: no offer the reader could be shown keeps hope open by enough routes`);
    for (const a of legalActions(state)) walk(takeAction(state, a.key), [...actions, a.key]);
  };
  walk({ ...emptyStory(), plan, settings }, []);
  return problems;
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
      ...[plan.title, plan.hook, plan.question, plan.stakes, plan.blurb, ...(plan.telling?.viewpoints.map((v) => v.about) ?? [])].flatMap((t) => (t ? [t] : [])),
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
    plan.secrets.truth,
    plan.secrets.motive,
    plan.secrets.means,
    plan.reveal,
    ...Object.values(plan.endings),
    ...plan.clues.flatMap((c) => [c.text, c.meaning]),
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
  const secrets = [plan.secrets.truth, plan.secrets.motive, plan.secrets.means, ...plan.clues.map((c) => c.meaning)];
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
