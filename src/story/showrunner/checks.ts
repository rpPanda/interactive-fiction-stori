// What code checks of a part the showrunner proposes, the same for proposePart (which returns the problems and writes
// nothing) and submit (which keeps the part only when there are none). The part alone is held to the part rules the
// non-agent planner is held to (partProblems); the plan as it stands with the part in it is held to the plan's rules, and
// each problem is given to the part that owns it (attributeProblems), so what only a later part could fix is not asked of
// this one; the part's routes are walked, from the start of the story to the end of the part, for dead ends, choices that can
// never be offered, spoilers in the briefs the writer will get, and the featured people the reader's choices invested in
// (determinant characters); the beats it names are held to their conditions (beats.ts). The last part has every other part
// planned already, so it is held to the whole plan's rules. The model's spoiler check, which reads paraphrase, runs once over
// the whole plan when the parts are joined, as it always has.
import { z } from "zod";
import { checkText } from "@/src/agents";
import type { Brief } from "../brief";
import { castProblems, type CastRules } from "../book";
import type { CastingMaterial } from "../casting";
import { briefFor } from "../director";
import { determinantProblems } from "../determinant";
import { castSheetProblems, copiedSecrets } from "../headless";
import { checkPlan, genreOf, isProof, type StoryPlan } from "../plan";
import { Opening } from "../plan-acts";
import { attributeProblems, lastAfter, type LongForm, type LongLength } from "../planner-long";
import { OFFER_MAX, emptyStory, legalActions, stateSignature, takeAction, type Settings, type StoryState } from "../state";
import { beatProblems, type BeatRef } from "./beats";
import { withWorldBeats, type WorldBeat } from "./situations";

/** The beats a part names, each on the choice of the part that plays it. */
export const BeatRefSchema = z.object({
  key: z.string().trim().min(1).max(60).describe("The key of one of the genre's beats, as the instructions list them"),
  action: z.string().trim().min(1).max(60).describe("The key of the choice of this part that plays it"),
});

/** What the showrunner hands in: the part as the planner writes it, and the beats it plays. */
export const answerOf = <O>(part: z.ZodType<O>) =>
  z.object({
    part,
    beats: z.array(BeatRefSchema).max(8).describe("The beats this part plays, each on one of its choices; an empty list when it plays none"),
  });
export interface ShowrunnerAnswer<O> {
  part: O;
  beats: BeatRef[];
  /** For an act planned at an act break: how each choice offered at the break opens it (act plans only). */
  openings?: Opening[];
}

/** What the showrunner hands in for an act planned at an act break: the part, the beats, and one opening for each choice offered at the break before it. */
export const actAnswerOf = <O>(part: z.ZodType<O>) =>
  answerOf(part).extend({ openings: z.array(Opening).max(OFFER_MAX).describe("One opening for each choice offered at the break before this act: what happens first in the act's first chapter if that choice was made, where it opens and who is on stage; each differs from the others") });

/** The most problems one check returns: enough to fix in one go, few enough to read. */
export const MAX_PROBLEMS = 12;
/** The most states a part's walk visits before it gives up on reading every route. */
const MAX_WALK_STATES = 20_000;
/** The most routes kept to ask the determinant check of. */
const MAX_ROUTES = 300;

/** Text in the part that reads as aimed at a model, by where it is, never what it says. The part's own notes are not kept, so are not read. */
export function textProblems(answer: { part: unknown; beats: unknown; openings?: unknown }): string[] {
  const found: string[] = [];
  const read = (value: unknown, path: string) => {
    if (found.length >= 3) return;
    if (typeof value === "string") {
      const flags = checkText(value);
      if (flags.length) found.push(`the text at ${path} reads as aimed at a model (${flags.join(", ")}); write story, never addressed to anyone but the reader`);
    } else if (Array.isArray(value)) value.forEach((v, i) => read(v, `${path}[${i + 1}]`));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) if (!(path === "part" && k === "reasoning")) read(v, `${path}.${k}`);
  };
  read(answer.part, "part");
  read(answer.beats, "beats");
  read(answer.openings, "openings");
  return found;
}

/** What a walk of a part's routes found. */
export interface PartWalk {
  /** Choices that cannot be made after a chapter of the part, with the first route found to them. */
  deadEnds: string[];
  /** Every action of the plan that is legal in some state the walk reached. */
  reached: Set<string>;
  /** One brief for each chapter of the part and the last choice that led to it. */
  briefs: Brief[];
  /** For each action, the states it is legal in (the walk is by signature, so one for each distinct state). */
  offered: Map<string, StoryState[]>;
  /** One route from the story's start to the end of the part, for each distinct state there. */
  routes: string[][];
  /** Whether the walk read every state. */
  complete: boolean;
}

/** What tells states apart for a beat's condition: what any rule of a beat can read, which the plan's own signature leaves out when no rule of the plan reads it. */
const fine = (state: StoryState) =>
  `${stateSignature(state)}|${[...state.reveals].sort()}|${[...state.flags].sort()}|${state.chosen.length}|${JSON.stringify(state.standings.map((s) => `${s.from}>${s.toward}:${s.axis}=${s.word}`).slice(-12))}`;

/**
 * Walks the plan's state graph from the story's start to the end of the part (the chapter after its last choice is the next
 * part's first, and a leaf), one visit for every distinct state. Only the part's own chapters are read for what is wrong;
 * the states before it are walked to reach it. `span.to` is the last chapter a choice is offered after in the part.
 */
export function walkPart(plan: StoryPlan, settings: Settings, span: { from: number; to: number }, { exact = false }: { exact?: boolean } = {}): PartWalk {
  const out: PartWalk = { deadEnds: [], reached: new Set(), briefs: [], offered: new Map(), routes: [], complete: true };
  const seen = new Set<string>();
  const briefKeys = new Set<string>();
  const walk = (state: StoryState, route: string[]) => {
    const sig = exact ? fine(state) : stateSignature(state);
    if (seen.has(sig)) return;
    if (seen.size >= MAX_WALK_STATES) {
      out.complete = false;
      return;
    }
    seen.add(sig);
    if (state.ending || state.chapter > span.to) {
      if (out.routes.length < MAX_ROUTES) out.routes.push(route);
      return;
    }
    const legal = legalActions(state);
    if (state.chapter >= span.from) {
      const key = `${state.chapter}|${state.chosen.at(-1)?.action ?? ""}`;
      if (!briefKeys.has(key)) {
        briefKeys.add(key);
        out.briefs.push(briefFor(state));
      }
      if (legal.length < 2) out.deadEnds.push(`after chapter ${state.chapter} via [${route.join(", ")}]: ${legal.length} legal action(s); at least two must be open`);
      for (const a of legal) out.offered.set(a.key, [...(out.offered.get(a.key) ?? []), state]);
    }
    for (const a of legal) {
      out.reached.add(a.key);
      walk(takeAction(state, a.key), [...route, a.key]);
    }
  };
  walk({ ...emptyStory(), plan, settings }, []);
  return out;
}

export interface PartCheckInput<S extends { parts: { from: number; to: number }[] }, O extends { chapters: unknown[]; actions: unknown[] }> {
  form: LongForm<S, O>;
  spine: S;
  index: number;
  /** The parts planned before this one, null where one has no plan. */
  prior: (O | null)[];
  casting: CastingMaterial;
  settings: Settings;
  length: LongLength;
  rules: CastRules;
  /** The plan's checks that walk its routes, for the last part, which completes the plan. */
  routeProblems: (plan: StoryPlan, settings: Settings) => string[];
  /**
   * For an act planned at an act break: the plan as the story has it with this answer in it (null: as it has it), which the parts
   * before are already in, so `prior` is not read. Its openings are set on the choices at the break before the act.
   */
  planOf?: (answer: { part: O; openings?: Opening[] } | null) => StoryPlan;
  /** More problems of the answer, for the plan it makes: the checks only an act at a break has (the ledger's, the openings'). */
  more?: (answer: ShowrunnerAnswer<O>, plan: StoryPlan) => string[];
  /** The world's own recurring scenes the author approved, which a part may place as it places the genre's beats (Engine I2). */
  worldBeats?: WorldBeat[];
}

/** The plan as the part leaves it: the parts before it as planned, this one as proposed, none after it. */
export function planWith<S extends { parts: { from: number; to: number }[] }, O extends { chapters: unknown[]; actions: unknown[] }>(
  input: Pick<PartCheckInput<S, O>, "form" | "spine" | "index" | "prior" | "casting" | "settings" | "length" | "planOf">,
  part: O | null,
  openings?: Opening[],
): StoryPlan {
  const { form, spine, index, prior, casting, settings, length } = input;
  if (input.planOf) return input.planOf(part ? { part, openings } : null);
  return form.assemble(
    spine,
    form.spans(spine).map((_, i) => (i < index ? (prior[i] ?? null) : i === index ? part : null)),
    casting,
    settings,
    length,
  );
}

/** Every problem code finds with the part as proposed, for the showrunner to fix; none means it is fit to hand in. */
export function checkPart<S extends { parts: { from: number; to: number }[] }, O extends { chapters: unknown[]; actions: unknown[] }>(input: PartCheckInput<S, O>, answer: ShowrunnerAnswer<O>): string[] {
  const { form, spine, index, prior, casting, settings, rules } = input;
  // Text aimed at a model is not read further, and not echoed.
  const texts = textProblems(answer);
  if (texts.length) return texts;
  const spans = form.spans(spine);
  const last = index === spans.length - 1;
  const earlier = Boolean(input.planOf) || (prior.slice(0, index).every(Boolean) && prior.length >= index);
  const plan = planWith(input, answer.part, answer.openings);
  const problems: string[] = [...form.partProblems(spine, index, answer.part)];

  // The plan's rules. The last part completes the plan, so all of them apply to it; any other is held to the rules that
  // belong to it, and what a part not yet planned would have to fix is not asked of it.
  const whole = last && earlier ? [...input.routeProblems(plan, settings), ...castSheetProblems(plan)] : [...checkPlan(plan), ...castSheetProblems(plan)];
  whole.push(...castProblems(plan, casting, rules), ...form.castProblems(plan, casting));
  const owned = attributeProblems(whole, plan, spans, form.terms).byPart;
  const mine = owned.get(index) ?? [];
  problems.push(...(last && earlier ? mine : mine.filter((p) => !spans.every((_, i) => owned.get(i)?.includes(p)))));

  const span = { from: spans[index].from, to: lastAfter(spine, index) };
  if (!earlier) {
    problems.push(...(answer.beats.length ? ["the beats cannot be checked while a part before this one has no plan"] : []));
  } else {
    const walk = walkPart(plan, settings, span, { exact: answer.beats.length > 0 });
    if (!last) {
      problems.push(...walk.deadEnds);
      for (const a of plan.actions) if (a.after >= span.from && a.after <= span.to && !walk.reached.has(a.key)) problems.push(`action "${a.key}" can never be offered: its requirements are never met`);
      problems.push(...copiedSecrets(plan, walk.briefs.filter((b) => b.chapter.number < b.chapter.of)));
    }
    if (!walk.complete && !last) problems.push("the part's routes are too many to read every one: offer fewer choices that require something from earlier ones");
    for (const route of walk.routes) problems.push(...determinantProblems(plan, route, { material: casting, settings }));
    if (answer.beats.length) {
      const pack = withWorldBeats(genreOf(plan), input.worldBeats);
      const proofOf = (reveal: string) => plan.threads.some((t) => t.reveals.some((r) => r.key === reveal && isProof(pack, t, r)));
      problems.push(...beatProblems(answer.beats, { pack, plan, partActions: plan.actions.filter((a) => a.after >= span.from && a.after <= span.to), offered: walk.offered, complete: walk.complete, proofOf }));
    }
  }
  problems.push(...(input.more?.(answer, plan) ?? []));
  const unique = [...new Set(problems)];
  return unique.length > MAX_PROBLEMS ? [...unique.slice(0, MAX_PROBLEMS), `…and ${unique.length - MAX_PROBLEMS} more: fix these first`] : unique;
}
