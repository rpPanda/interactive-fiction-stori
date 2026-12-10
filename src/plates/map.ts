// The map picture's data (plan/book-engine/g-art-and-vibe.md, G4): the places and how the world's facts relate them, and where
// each is placed. The picture is drawn with no lettering at all; the page typesets each label at the position given here, so
// the layout is code's, never the model's, and the same facts always give the same map. Pure.
import type { WorldState } from "@/src/world/reducer";

/** The most places one map shows. */
export const MAP_PLACES_MAX = 12;

export interface MapEdge {
  from: string;
  to: string;
  link: "part_of" | "connected_to";
}

export interface MapLabel {
  id: string;
  name: string;
  /** Where the label stands, as a fraction of the picture's width and height from its top left. */
  x: number;
  y: number;
}

/** The narrated place relations that still hold between these places: what the book says, not what a character claims or disputes. */
export function placeRelations(state: Pick<WorldState, "facts">, placeIds: ReadonlySet<string>): MapEdge[] {
  const edges = Object.values(state.facts).flatMap((f): MapEdge[] => {
    if ((f.link !== "part_of" && f.link !== "connected_to") || f.says || f.status !== "accepted" || f.until !== null) return [];
    if (!placeIds.has(f.subjectId) || !placeIds.has(f.objectId) || f.subjectId === f.objectId) return [];
    // A connection goes both ways, so it is kept once, from the lower id, however the book says it.
    const flip = f.link === "connected_to" && f.subjectId > f.objectId;
    return [{ from: flip ? f.objectId : f.subjectId, to: flip ? f.subjectId : f.objectId, link: f.link }];
  });
  return [...new Map(edges.map((e) => [`${e.link}|${e.from}|${e.to}`, e])).entries()].sort(([x], [y]) => x.localeCompare(y)).map(([, e]) => e);
}

/** Up to MAP_PLACES_MAX places: those that have a relation first, the more mentioned first, then the rest; in a stable order. */
export function mapPlaces<T extends { id: string; mentions: number }>(places: T[], edges: MapEdge[]): T[] {
  const related = new Set(edges.flatMap((e) => [e.from, e.to]));
  return [...places]
    .sort((a, b) => Number(related.has(b.id)) - Number(related.has(a.id)) || b.mentions - a.mentions || a.id.localeCompare(b.id))
    .slice(0, MAP_PLACES_MAX);
}

/**
 * Places on a page: a small spring layout from a fixed start (by id), so it is deterministic. Related places draw together,
 * a place within another very close to it, and every pair is pushed apart. Positions are kept inside the middle of the page.
 */
export function mapLayout(places: { id: string; name: string }[], edges: MapEdge[]): MapLabel[] {
  const nodes = [...places].sort((a, b) => a.id.localeCompare(b.id));
  const n = nodes.length;
  const pos = nodes.map((_, i) => ({ x: 0.5 + 0.3 * Math.cos((2 * Math.PI * i) / Math.max(n, 1)), y: 0.5 + 0.3 * Math.sin((2 * Math.PI * i) / Math.max(n, 1)) }));
  const at = new Map(nodes.map((p, i) => [p.id, i]));
  const links = edges.flatMap((e) => (at.has(e.from) && at.has(e.to) ? [{ a: at.get(e.from)!, b: at.get(e.to)!, rest: e.link === "part_of" ? 0.16 : 0.3 }] : []));
  for (let step = 0; step < 60; step++) {
    const move = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const [dx, dy] = [pos[i].x - pos[j].x, pos[i].y - pos[j].y];
        const d = Math.max(Math.hypot(dx, dy), 0.02);
        const push = 0.004 / (d * d);
        move[i].x += (dx / d) * push;
        move[i].y += (dy / d) * push;
        move[j].x -= (dx / d) * push;
        move[j].y -= (dy / d) * push;
      }
    }
    for (const { a, b, rest } of links) {
      const [dx, dy] = [pos[b].x - pos[a].x, pos[b].y - pos[a].y];
      const d = Math.max(Math.hypot(dx, dy), 0.02);
      const pull = (d - rest) * 0.12;
      move[a].x += (dx / d) * pull;
      move[a].y += (dy / d) * pull;
      move[b].x -= (dx / d) * pull;
      move[b].y -= (dy / d) * pull;
    }
    pos.forEach((p, i) => {
      p.x += Math.max(-0.05, Math.min(0.05, move[i].x));
      p.y += Math.max(-0.05, Math.min(0.05, move[i].y));
    });
  }
  const clamp = (v: number) => Math.round(Math.max(0.12, Math.min(0.88, v)) * 100) / 100;
  return nodes.map((p, i) => ({ id: p.id, name: p.name, x: clamp(pos[i].x), y: clamp(pos[i].y) }));
}

const COLUMNS = ["left", "centre", "right"];
const ROWS = ["upper", "middle", "lower"];

/** A position as words for the prompt: "upper left", "centre", "lower right". */
export function positionWords({ x, y }: Pick<MapLabel, "x" | "y">): string {
  const col = COLUMNS[Math.min(2, Math.floor(x * 3))];
  const row = ROWS[Math.min(2, Math.floor(y * 3))];
  return row === "middle" ? (col === "centre" ? "centre" : col) : col === "centre" ? `${row} centre` : `${row} ${col}`;
}

/** The map's subject as lines for the prompt: each place with where it lies, then how they relate. */
export function mapDetails(labels: MapLabel[], edges: MapEdge[]): string[] {
  const name = new Map(labels.map((l) => [l.id, l.name]));
  return [
    ...labels.map((l) => `${l.name} (${positionWords(l)}).`),
    ...edges.map((e) => (e.link === "part_of" ? `${name.get(e.from)} is part of ${name.get(e.to)}.` : `${name.get(e.from)} connects to ${name.get(e.to)}.`)),
  ];
}
