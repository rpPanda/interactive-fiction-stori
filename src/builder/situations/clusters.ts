// Where a book keeps returning to a scene, found by code from what the world records: events that share a place, or the same
// two people, in at least three parts of the book. The model is asked only whether one cluster is a scene that recurs and to
// write it; it never decides which events to look at.
import { resolveEntity, type WorldState } from "@/src/world/reducer";

/** Parts of the book a cluster must reach to count as recurring. */
export const RECURS_IN_PARTS = 3;
/** The most events of one cluster the model reads, spread across it. */
export const CLUSTER_EVENTS_MAX = 8;

export interface SceneEvent {
  id: string;
  at: string;
  summary: string;
  /** Active characters, as resolved now. */
  who: string[];
  passages: string[];
}

export interface SceneCluster {
  /** "place:<id>" or "pair:<id>|<id>". */
  key: string;
  placeId: string | null;
  /** The characters in at least two of the events and in two fifths of them, the most often first. */
  people: string[];
  events: SceneEvent[];
  /** How many parts of the book the whole cluster reaches, before the events were cut to what the model reads. */
  parts: number;
}

const spread = <T>(items: T[], n: number): T[] => (items.length <= n ? items : Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))]));

/**
 * The world's recurring-scene candidates, those reaching the most parts first. `order` is each part's place in the book; an
 * event placed in no known part is left out.
 */
export function sceneClusters(state: WorldState, order: Map<string, number>, max: number): SceneCluster[] {
  const events: (SceneEvent & { placeId: string | null })[] = Object.entries(state.events)
    .filter(([, e]) => order.has(e.at) && e.passages.length > 0)
    .map(([id, e]) => ({
      id,
      at: e.at,
      summary: e.summary,
      who: [...new Set(e.participants.flatMap((p) => resolveEntity(state, p) ?? []))].filter((p) => state.entities[p]?.kind === "character"),
      passages: e.passages,
      placeId: e.placeId ? resolveEntity(state, e.placeId) : null,
    }))
    .sort((a, b) => order.get(a.at)! - order.get(b.at)! || (a.id < b.id ? -1 : 1));
  const groups = new Map<string, SceneEvent[]>();
  const add = (key: string, e: SceneEvent) => groups.set(key, [...(groups.get(key) ?? []), e]);
  for (const e of events) if (e.placeId && state.entities[e.placeId]?.kind === "place") add(`place:${e.placeId}`, e);
  const reach = (list: SceneEvent[]) => new Set(list.map((e) => e.at)).size;
  const chosen: SceneCluster[] = [];
  const used = new Set<string>();
  const take = (key: string, list: SceneEvent[]) => {
    if (list.length < RECURS_IN_PARTS || reach(list) < RECURS_IN_PARTS) return;
    const counts = new Map<string, number>();
    for (const e of list) for (const p of e.who) counts.set(p, (counts.get(p) ?? 0) + 1);
    const people = [...counts].filter(([, n]) => n >= 2 && n * 5 >= list.length * 2).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5).map(([p]) => p);
    chosen.push({ key, placeId: key.startsWith("place:") ? key.slice(6) : null, people, events: spread(list, CLUSTER_EVENTS_MAX), parts: reach(list) });
    for (const e of list) used.add(e.id);
  };
  for (const [key, list] of [...groups].sort((a, b) => reach(b[1]) - reach(a[1]) || b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))) take(key, list);
  // Events with no place of their own are looked at by who is in them: the same two people, again and again.
  const pairs = new Map<string, SceneEvent[]>();
  for (const e of events) {
    if (used.has(e.id)) continue;
    const who = [...e.who].sort().slice(0, 4);
    for (let i = 0; i < who.length; i++) for (let j = i + 1; j < who.length; j++) pairs.set(`pair:${who[i]}|${who[j]}`, [...(pairs.get(`pair:${who[i]}|${who[j]}`) ?? []), e]);
  }
  for (const [key, list] of [...pairs].sort((a, b) => reach(b[1]) - reach(a[1]) || b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))) {
    const fresh = list.filter((e) => !used.has(e.id));
    take(key, fresh);
  }
  return chosen.sort((a, b) => b.parts - a.parts || b.events.length - a.events.length || (a.key < b.key ? -1 : 1)).slice(0, max);
}
