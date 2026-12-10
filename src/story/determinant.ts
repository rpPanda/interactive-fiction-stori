// Determinant characters (INA, Telltale; plan/book-engine/d-cast-and-canon.md, D6): someone the reader asked to have
// featured and then invested in, by what their choices did for them, is not killed, sidelined or written out later
// without the plan's say. Code reads the plan and the route; continuity (Engine E) asks it at each act.
import { briefNaming, keptOut, namesOf } from "./book";
import { castPolicyOf, type CastSettings } from "./cast-policy";
import { deadOf, leadsOf, presenceOf, type CastingMaterial } from "./casting";
import { allRoutes, LISTABLE_CHAPTERS } from "./headless";
import type { StoryPlan } from "./plan";
import type { Settings } from "./state";

/** The standing words that say someone is on the protagonist's side: trusted, liked or respected. */
const WARM = new Set(["trusts", "confides", "fond", "loves", "respects", "admires"]);

export type Investment = { key: string; name: string; /** The choice it was made at: the action offered after this chapter. */ after: number; how: "named" | "sided with" };

/** How the reader's choices along a route invested in the cast: someone they named, or someone whose standing their choice made warmer. */
export function investmentsOf(plan: Pick<StoryPlan, "cast" | "actions">, route: string[]): Investment[] {
  const taken = route.flatMap((key) => plan.actions.filter((a) => a.key === key));
  return taken.flatMap((a) => {
    const named = a.effects.names?.target;
    const sided = (a.effects.standings ?? []).filter((s) => WARM.has(s.word)).map((s) => s.toward);
    return [...new Set([...(named ? [named] : []), ...sided])].flatMap((key) => {
      const member = plan.cast.find((c) => c.key === key);
      return member ? [{ key, name: member.name, after: a.after, how: named === key ? ("named" as const) : ("sided with" as const) }] : [];
    });
  });
}

/**
 * Problems along a route with the featured characters the reader invested in. After the choice that invested in them, such a
 * person must still be on stage in a later chapter (on its cast list, or brought on by the choices made) and must not be told
 * dead; `sanctioned` holds the cast keys whose exit the plan itself decides (a culprit led away at the end, a death the plan
 * foretold). Only people the reader featured count: nobody else is owed a place.
 */
export function determinantProblems(
  plan: Pick<StoryPlan, "cast" | "actions" | "acts">,
  route: string[],
  { material, settings, sanctioned = new Set() }: { material: CastingMaterial; settings: { cast?: CastSettings }; sanctioned?: Set<string> },
): string[] {
  const policy = castPolicyOf(settings);
  const leads = leadsOf(material);
  const chosen = new Set(route);
  const last = plan.acts.length;
  const problems: string[] = [];
  for (const { key, name, after, how } of investmentsOf(plan, route)) {
    const member = plan.cast.find((c) => c.key === key)!;
    const person = member.worldName ? material.candidates.find((c) => c.name === member.worldName) : undefined;
    if (!person || presenceOf(person, policy, leads) !== "featured" || sanctioned.has(key)) continue;
    const later = plan.acts.filter((a) => a.number > after);
    // A choice offered after chapter N leads to chapter N + 1: the chapters it shapes are those that follow it.
    const brought = (act: number) => plan.actions.some((a) => chosen.has(a.key) && a.after === act - 1 && a.present.includes(key));
    if (later.length > 1 && !later.some((a) => a.present.includes(key) || brought(a.number))) {
      problems.push(`"${name}", featured at the reader's wish and ${how} by their choice after chapter ${after}, is on stage in none of chapters ${after + 1} to ${last}: the plan sidelines them without saying why`);
    }
    const form = namesOf({ name }, material);
    const told = later.find((a) => a.beats.some((beat) => beat.split(/(?<=[.!?])\s+/).some((sentence) => form.test(sentence) && deadOf(sentence))));
    if (told) problems.push(`"${name}", featured at the reader's wish and ${how} by their choice after chapter ${after}, is killed in chapter ${told.number} without the plan's say`);
  }
  return problems;
}

/**
 * determinantProblems over every route of a plan, for the featured people the reader asked for: what a planner is held to
 * before a plan is kept. A plan of more chapters than allRoutes can list has too many routes to walk here; for it the
 * continuity check (Engine E) asks determinantProblems of the route actually read, at each act.
 */
export function determinantRouteProblems(plan: StoryPlan, settings: Settings, material: CastingMaterial): string[] {
  const policy = castPolicyOf(settings);
  const leads = leadsOf(material);
  if (plan.acts.length > LISTABLE_CHAPTERS || !material.candidates.some((c) => presenceOf(c, policy, leads) === "featured")) return [];
  const { routes } = allRoutes(plan, settings);
  return [...new Set(routes.flatMap((r) => determinantProblems(plan, r.actions, { material, settings })))];
}

/**
 * The briefs of every route of a short plan, read for the people the reader kept out and those the book has not yet met at the
 * seat: what is named in a brief reaches the writer, whichever field of the plan it came from. A longer plan has too many routes
 * to list, so for it the plan's own text is read field by field (book.ts) and its briefs when they are made.
 */
export function routeBriefProblems(plan: StoryPlan, settings: Settings, material: CastingMaterial): string[] {
  if (plan.acts.length > LISTABLE_CHAPTERS) return [];
  const policy = castPolicyOf(settings);
  if (!keptOut(material, policy).length) return [];
  return briefNaming(allRoutes(plan, settings).briefs, material, policy);
}
