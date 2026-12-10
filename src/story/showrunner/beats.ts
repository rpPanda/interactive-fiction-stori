// Beats, the storylet library (plan/book-engine/e-director-and-longer-books.md, E3), as far as a showrunner needs it: a genre pack
// carries scene templates (pack.json beats), the showrunner's instructions list them, and a part that names the choice that
// plays one is held to it by code. The condition must hold on every route that reaches the choice (read from the state the
// choice is offered in), and the choice must carry what the beat's effects ask of it, so a beat shows in what the story
// records and not only in the words around it. The world's own native situations join the library with Engine I.
import type { Beat, GenrePack } from "@/src/packs/schema";
import { evaluate, type Rule } from "../rules";
import { stateContext, type StoryState } from "../state";
import type { Action, StoryPlan } from "../plan";
import { asData } from "../untrusted";

/** A beat a part plays, and the choice of the part that plays it. */
export interface BeatRef {
  key: string;
  action: string;
}

/** The words a genre calls what a choice finds ("clue", "moment"), for describing a beat's effects. */
export const revealWord = (pack: Pick<GenrePack, "threadKinds">) => pack.threadKinds[0]?.terms.reveal ?? "reveal";

/** A rule in plain words, for the instructions' list of beats. */
export function describeRule(rule: Rule, reveal = "reveal"): string {
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  switch (rule.kind) {
    case "all":
      return rule.rules.map((r) => describeRule(r, reveal)).join(" and ");
    case "any":
      return `(${rule.rules.map((r) => describeRule(r, reveal)).join(" or ")})`;
    case "not":
      return `it is not so that ${describeRule(rule.rule, reveal)}`;
    case "named":
      return `the protagonist has named ${{ answer: "the answer", other: "someone else", none: "no one" }[rule.as]}`;
    case "revealed":
      return rule.atLeast === "proof" ? `the protagonist has found enough ${reveal}s that point toward the truth to piece it together` : `the protagonist has found at least ${plural(rule.atLeast, reveal)}`;
    case "flag":
      return `the flag "${rule.key}" is set`;
    case "costs":
      return `at least ${plural(rule.atLeast, "cost")} have been paid`;
    case "standing":
      return `${rule.a} stands at "${rule.atLeast}" or higher toward ${rule.b} on ${rule.axis}`;
    case "outcome":
      return `the thread "${rule.thread}" has come out as "${rule.key}"`;
  }
}

/** What a beat's effects ask of the choice that plays it, in plain words. */
export function describeEffects(effects: Beat["effects"], reveal = "reveal"): string[] {
  return [
    ...(effects.flags.length ? [`sets the flag${effects.flags.length > 1 ? "s" : ""} ${effects.flags.map((f) => `"${f}"`).join(", ")}`] : []),
    ...(effects.cost ? ["costs something"] : []),
    ...(effects.reveal ? [`finds a ${reveal} that points ${effects.reveal === "proof" ? "toward" : "away from"} the truth`] : []),
    ...effects.standings.map((s) => `moves how ${s.from} stands toward ${s.toward} on ${s.axis} to "${s.word}"`),
  ];
}

/** The genre's beats as the instructions list them; empty text for a genre with none. */
export function beatsText(pack: Pick<GenrePack, "beats" | "threadKinds">): string {
  if (!pack.beats.length) return "";
  const reveal = revealWord(pack);
  return [
    "Beats this genre knows how to play. A beat is a scene template you may place on one choice of the part (list it in beats, with the key of the choice that plays it). Each has a condition, which must hold on every route that reaches that choice, and what the choice that plays it must carry. Use one where it fits the part; none is required.",
    ...pack.beats.map((b) => {
      const when = b.conditions ? describeRule(b.conditions, reveal) : "always available";
      const carries = describeEffects(b.effects, reveal);
      return `- ${b.key}: ${b.hint} Available when: ${when}. The choice ${carries.length ? carries.join("; ") : "carries nothing in particular"}.`;
    }),
  ].join("\n");
}

/** The role the plan gave a cast key, for matching a beat's standings (written by role) to an action's (by cast key). */
const standsFor = (plan: Pick<StoryPlan, "cast">, castKey: string, wanted: string) => castKey === wanted || plan.cast.find((c) => c.key === castKey)?.role === wanted;

/** What a choice lacks for it to play a beat: each thing the beat's effects ask of it that it does not carry. `proofOf` says whether a reveal points toward the truth, which the plan's genre decides. */
function lacks(beat: Beat, action: Action, plan: Pick<StoryPlan, "cast">, proofOf: (reveal: string) => boolean, reveal: string): string[] {
  const missing: string[] = [];
  for (const f of beat.effects.flags) if (!action.effects.flags.includes(f)) missing.push(`set the flag "${f}"`);
  if (beat.effects.cost && !action.effects.cost) missing.push("cost something");
  if (beat.effects.reveal) {
    const toward = beat.effects.reveal === "proof";
    if (!action.effects.reveals.some((k) => proofOf(k) === toward)) missing.push(`find a ${reveal} that points ${toward ? "toward" : "away from"} the truth`);
  }
  for (const s of beat.effects.standings) {
    const has = (action.effects.standings ?? []).some((x) => x.axis === s.axis && x.word === s.word && standsFor(plan, x.from, s.from) && standsFor(plan, x.toward, s.toward));
    if (!has) missing.push(`move how ${s.from} stands toward ${s.toward} on ${s.axis} to "${s.word}"`);
  }
  return missing;
}

/**
 * Problems with the beats a part names: each is the genre's, placed once, on a choice the part has, which carries the beat's
 * effects and whose condition holds in every state the choice is offered in (`offered`, from the walk of the part's routes;
 * `complete` says the walk read every state).
 */
export function beatProblems(
  refs: BeatRef[],
  { pack, plan, partActions, offered, complete, proofOf }: { pack: Pick<GenrePack, "beats" | "threadKinds">; plan: Pick<StoryPlan, "cast">; partActions: Action[]; offered: Map<string, StoryState[]>; complete: boolean; proofOf: (reveal: string) => boolean },
): string[] {
  const problems: string[] = [];
  const reveal = revealWord(pack);
  const seen = new Set<string>();
  for (const ref of refs) {
    const beat = pack.beats.find((b) => b.key === ref.key);
    if (!beat) {
      problems.push(`"${asData(ref.key)}" is not one of this genre's beats; the beats are ${pack.beats.map((b) => b.key).join(", ") || "none"}`);
      continue;
    }
    if (seen.has(ref.key)) problems.push(`the beat "${ref.key}" is placed twice; place each beat once in a part`);
    seen.add(ref.key);
    const action = partActions.find((a) => a.key === ref.action);
    if (!action) {
      problems.push(`the beat "${ref.key}" is placed on "${asData(ref.action)}", which is not a choice of this part`);
      continue;
    }
    const missing = lacks(beat, action, plan, proofOf, reveal);
    if (missing.length) problems.push(`the beat "${ref.key}" is placed on "${ref.action}", but that choice does not ${missing.join(" or ")}: a choice that plays it must carry what it asks (${describeEffects(beat.effects, reveal).join("; ")})`);
    if (!beat.conditions) continue;
    if (!complete) {
      problems.push(`the beat "${ref.key}" cannot be checked: the part has too many routes to read its condition on every one; leave it out`);
      continue;
    }
    const failing = (offered.get(ref.action) ?? []).find((s) => !evaluate(beat.conditions!, stateContext(s)));
    if (failing) {
      problems.push(`the beat "${ref.key}" is not available on every route that reaches "${ref.action}": its condition (${describeRule(beat.conditions, reveal)}) does not hold after ${failing.chosen.map((c) => c.action).join(", ") || "no choice"}; place it on a choice that is only offered once it holds, or on another choice`);
    }
  }
  return problems;
}
