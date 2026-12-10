// The builder's proposed material as the Material page lists it (Engine I): native situations, story seeds and the judged
// standings of major pairs, each with its status, the names it is about and the book's words it cites. Server code only.
import type { Db } from "@/src/db";
import { currentState } from "@/src/world/edits";
import { MATERIAL_STATUS, type MaterialStatus, type PairStanding, type SeedSnapshot, type SituationSnapshot } from "@/src/world/operations";
import { resolveEntity } from "@/src/world/reducer";

const rank = (s: { status: MaterialStatus }) => MATERIAL_STATUS.indexOf(s.status);

/**
 * The three kinds with their status. `review` says the caller may see what is not approved (mayReviewMaterial decides, and has
 * no default here so no caller can forget to ask): without it a proposed or hidden record is cut before anything about it, its
 * passages and the names it is about included, is read.
 */
export async function getReviewed(db: Db, worldId: string, review: boolean) {
  const state = await currentState(db, worldId);
  const visible = <T extends { status: MaterialStatus }>(records: Record<string, T> | undefined) => Object.entries(records ?? {}).filter(([, r]) => review || r.status === "approved");
  const situations = visible(state.situations).sort(([ia, a], [ib, b]) => rank(a) - rank(b) || a.name.localeCompare(b.name) || (ia < ib ? -1 : 1));
  const seeds = visible(state.seeds).sort(([ia, a], [ib, b]) => rank(a) - rank(b) || a.premise.localeCompare(b.premise) || (ia < ib ? -1 : 1));
  const standings = visible(state.standings).sort(([ia, a], [ib, b]) => rank(a) - rank(b) || (ia < ib ? -1 : 1));
  const addresses = [...new Set([...situations, ...seeds].flatMap(([, r]) => r.passages))];
  const parts = [...new Set(standings.flatMap(([, s]) => s.moments.flatMap((m) => (state.interactions[m] ? [state.interactions[m].at] : []))))];
  const [blocks, divisions] = await Promise.all([
    addresses.length ? db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute() : [],
    parts.length ? db.selectFrom("division").select(["address", "label"]).where("address", "in", parts).execute() : [],
  ]);
  return {
    situations: situations as [string, SituationSnapshot][],
    seeds: seeds as [string, SeedSnapshot][],
    standings: standings as [string, PairStanding][],
    texts: new Map(blocks.map((b) => [b.address!, b.text])),
    labels: new Map(divisions.map((d) => [d.address, d.label])),
    name: (id: string) => state.entities[resolveEntity(state, id) ?? id]?.name ?? "someone",
    moment: (id: string) => state.interactions[id] ?? null,
    /** Whether a record a seed rests on is still in the world. */
    holds: (seed: SeedSnapshot) => seed.facts.every((x) => state.facts[x]) && seed.events.every((x) => state.events[x]) && seed.knowledge.every((x) => state.knowledge[x]) && seed.tensions.every((x) => state.tensions[x]),
  };
}
