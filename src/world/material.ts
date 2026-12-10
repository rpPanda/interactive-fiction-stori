// What stories and agents read of the builder's reviewed material (Engine I): native situations, story seeds and the judged
// standings of major pairs. Only what the author approved is read; a proposal waits and a hidden one is kept out of sight.
import type { PairStanding, SeedSnapshot, SituationSnapshot } from "./operations";
import { resolveEntity, type WorldState } from "./reducer";

const byId = <T>([a]: [string, T], [b]: [string, T]) => (a < b ? -1 : 1);

/** The situations the author approved, with the people they name still active, in a steady order. */
export function approvedSituations(state: Pick<WorldState, "situations" | "entities">): [string, SituationSnapshot][] {
  return Object.entries(state.situations ?? {})
    .filter(([, s]) => s.status === "approved")
    .map(([id, s]): [string, SituationSnapshot] => [id, { ...s, present: s.present.flatMap((p) => resolveEntity(state, p) ?? []) }])
    .sort(byId);
}

/** The seeds the author approved whose people and records are all still in the world. */
export function approvedSeeds(state: Pick<WorldState, "seeds" | "entities" | "facts" | "events" | "knowledge" | "tensions">): [string, SeedSnapshot][] {
  const live = (ids: string[], records: Record<string, unknown>) => ids.every((x) => records[x]);
  return Object.entries(state.seeds ?? {})
    .filter(([, s]) => s.status === "approved" && s.entities.every((e) => resolveEntity(state, e)) && live(s.facts, state.facts) && live(s.events, state.events) && live(s.knowledge, state.knowledge) && live(s.tensions, state.tensions))
    .sort(byId);
}

/**
 * The approved judged standings, by the active characters they stand for now (so a merge since does not lose one): "from>toward"
 * of resolved ids. Where two standings come to one pair (a merge brought them together), the later one in the record is the one read.
 */
export function judgedStandings(state: Pick<WorldState, "standings" | "entities">): Map<string, PairStanding> {
  const out = new Map<string, PairStanding>();
  for (const standing of Object.values(state.standings ?? {})) {
    if (standing.status !== "approved") continue;
    const [from, toward] = [resolveEntity(state, standing.fromId), resolveEntity(state, standing.towardId)];
    if (from && toward && from !== toward) out.set(`${from}>${toward}`, standing);
  }
  return out;
}

/**
 * Whether an operation changes the builder's reviewed material (situations, seeds, standings), by itself, in a batch, or by
 * undoing one that did. Whoever may change it on the house's own worlds is the superadmin alone, as for a look.
 */
export function changesReviewedMaterial(body: { kind: string; changes?: { part: string }[]; bodies?: { kind: string }[] }): boolean {
  if (/^(situation|seed|standing)\./.test(body.kind)) return true;
  if (body.kind === "undo") return (body.changes ?? []).some((c) => c.part === "situation" || c.part === "seed" || c.part === "standing");
  if (body.kind === "batch") return (body.bodies ?? []).some(changesReviewedMaterial);
  return false;
}
