// The presence map: which entity is named in which division of the book. Read-only, server code only.
import type { Db } from "@/src/db";
import type { SurveyReport } from "@/src/builder/survey/run";
import { normalizeForMatch } from "@/src/world/mentions";
import { worldVisible } from "./queries";

export const KINDS = [
  { kind: "character", label: "Cast" },
  { kind: "place", label: "Places" },
  { kind: "faction", label: "Factions" },
  { kind: "item", label: "Items" },
] as const;
export type Kind = (typeof KINDS)[number]["kind"];

export const isKind = (value: unknown): value is Kind => KINDS.some((k) => k.kind === value);

export const KIND_PLURAL: Record<string, string> = { character: "characters", place: "places", faction: "factions", item: "items" };

/** What the book calls its parts, from their printed labels: "chapter", or "part" when the labels say nothing. */
export function unitWord(labels: string[]): string {
  const word = /^(chapter|book|part|volume|letter|stave|section|episode)\b/i;
  const first = labels.map((l) => word.exec(l)?.[1]).find(Boolean);
  return first ? first.toLowerCase() : "part";
}

/**
 * A paragraph's place in words. Inside one part's list it is "Paragraph 8" or "Section 2, paragraph 3";
 * standing alone it also names the part: "Part 1, section 1, paragraph 1".
 */
export function passageLabel(address: string, unit: string, withinPart: boolean): string {
  const match = /\/([\d.]+)\/p(\d+)$/.exec(address);
  if (!match) return "Read in the book";
  const [top, ...sections] = match[1].split(".");
  const parts = withinPart ? [] : [`${unit.charAt(0).toUpperCase()}${unit.slice(1)} ${top}`];
  sections.forEach((s, i) => parts.push(`${parts.length || i ? "section" : "Section"} ${s}`));
  parts.push(`${parts.length ? "paragraph" : "Paragraph"} ${match[2]}`);
  return parts.join(", ");
}

/** Mention counts fall into four ink steps. */
export const INK_STEPS = [
  { step: 1, label: "1" },
  { step: 2, label: "2–4" },
  { step: 3, label: "5–14" },
  { step: 4, label: "15 or more" },
] as const;
export const inkStep = (count: number) => (count >= 15 ? 4 : count >= 5 ? 3 : count >= 2 ? 2 : count >= 1 ? 1 : 0);

export type Status = "shared" | "merge" | "kinds" | "silent";

export interface Column {
  id: string;
  index: number;
  label: string;
  title: string | null;
  workSlug: string;
  workTitle: string;
  address: string;
}

export interface MapRow {
  id: string;
  name: string;
  kind: string;
  description: string;
  mentions: number;
  cells: Map<string, number>;
  status: Status[];
}

interface DivisionRow {
  id: string;
  work_id: string;
  parent_id: string | null;
  level: number;
  position: number;
  label: string;
  title: string | null;
  address: string;
}

/** Columns per work: the finest division level that every paragraph sits in (stories, or chapters inside volumes). */
export async function loadColumns(db: Db, worldId: string) {
  const works = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["work.id", "work.slug", "work.title"])
    .where("world_source.world_id", "=", worldId)
    .orderBy("world_source.in_world_order")
    .execute();
  const divisions: DivisionRow[] = await db
    .selectFrom("division")
    .select(["id", "work_id", "parent_id", "level", "position", "label", "title", "address"])
    .where(
      "work_id",
      "in",
      works.map((w) => w.id),
    )
    .execute();
  const byId = new Map(divisions.map((d) => [d.id, d]));
  const usedDivisionIds = await db
    .selectFrom("block")
    .select("division_id")
    .distinct()
    .where(
      "work_id",
      "in",
      works.map((w) => w.id),
    )
    .where("kind", "=", "paragraph")
    .execute();
  const chainLevels = (id: string) => {
    const levels = new Map<number, string>();
    for (let d = byId.get(id); d; d = d.parent_id ? byId.get(d.parent_id) : undefined) levels.set(d.level, d.id);
    return levels;
  };

  const columns: Column[] = [];
  const columnOf = new Map<string, string>();
  for (const work of works) {
    const chains = usedDivisionIds
      .map((u) => u.division_id)
      .filter((id): id is string => !!id && byId.get(id)?.work_id === work.id)
      .map(chainLevels);
    const levels = [...new Set(chains.flatMap((c) => [...c.keys()]))].filter((l) => chains.every((c) => c.has(l)));
    const count = (l: number) => divisions.filter((d) => d.work_id === work.id && d.level === l).length;
    const level = levels.sort((a, b) => count(b) - count(a) || b - a)[0];
    if (level === undefined) continue;
    divisions
      .filter((d) => d.work_id === work.id && d.level === level)
      .sort((a, b) => a.position - b.position)
      .forEach((d, i) =>
        columns.push({
          id: d.id,
          index: i + 1,
          label: d.label,
          title: d.title,
          workSlug: work.slug,
          workTitle: work.title,
          address: d.address,
        }),
      );
    for (const d of divisions.filter((x) => x.work_id === work.id)) {
      const id = chainLevels(d.id).get(level);
      if (id) columnOf.set(d.id, id);
    }
  }
  return { works, columns, columnOf, divisions };
}

const fold = (name: string) => normalizeForMatch(name).toLowerCase().replace(/^(the|a|an) /, "");

async function loadStatuses(db: Db, worldId: string) {
  const report = (
    await db
      .selectFrom("builder_run")
      .select("report")
      .where("world_id", "=", worldId)
      .where("stage", "=", "survey")
      .where("report", "is not", null)
      .orderBy("created_at", "desc")
      .executeTakeFirst()
  )?.report as unknown as SurveyReport | undefined;
  const merge = new Set((report?.possibleMerges ?? []).flatMap((m) => m.entities.map(fold)));
  const kinds = new Set((report?.kindConflicts ?? []).filter((k) => k.chosen === null).map((k) => fold(k.name)));
  const shared = new Set(
    (
      await db
        .selectFrom("entity_alias")
        .select("entity_id")
        .distinct()
        .where("world_id", "=", worldId)
        .where("ambiguous", "=", true)
        .execute()
    ).map((r) => r.entity_id),
  );
  return { merge, kinds, shared };
}

export async function getWorldMap(db: Db, worldId: string, kind: Kind) {
  // A world that is not visible (a manuscript's, with editing off) has no map.
  if (!(await worldVisible(db, worldId))) return null;
  const world = await db.selectFrom("world").select(["id", "name"]).where("id", "=", worldId).executeTakeFirst();
  if (!world) return null;
  const { works, columns, columnOf } = await loadColumns(db, worldId);
  const kindCounts = await db
    .selectFrom("entity")
    .select(["kind", (eb) => eb.fn.countAll<number>().as("n")])
    .where("world_id", "=", worldId)
    .where("status", "=", "active")
    .groupBy("kind")
    .execute();
  const entities = await db
    .selectFrom("entity")
    .leftJoin("block", "block.id", "entity.first_block_id")
    .leftJoin("world_source", (j) => j.onRef("world_source.work_id", "=", "block.work_id").on("world_source.world_id", "=", worldId))
    .select([
      "entity.id",
      "entity.name",
      "entity.kind",
      "entity.description",
      "entity.mention_count",
      "block.position as first_position",
      "world_source.in_world_order as first_work",
    ])
    .where("entity.world_id", "=", worldId)
    .where("entity.status", "=", "active")
    .where("entity.kind", "=", kind)
    .execute();
  const mentions = await db
    .selectFrom("entity_mention")
    .innerJoin("entity", (j) => j.onRef("entity.id", "=", "entity_mention.entity_id").onRef("entity.world_id", "=", "entity_mention.world_id"))
    .innerJoin("block", "block.id", "entity_mention.block_id")
    .select(["entity_mention.entity_id", "block.division_id", "entity_mention.count"])
    .where("entity_mention.world_id", "=", worldId)
    .where("entity.kind", "=", kind)
    .where("entity.status", "=", "active")
    .execute();
  const { merge, kinds, shared } = await loadStatuses(db, worldId);

  const rows = new Map<string, MapRow>(
    entities.map((e) => {
      const status: Status[] = [];
      if (shared.has(e.id)) status.push("shared");
      if (merge.has(fold(e.name))) status.push("merge");
      if (kinds.has(fold(e.name))) status.push("kinds");
      if (e.mention_count === 0) status.push("silent");
      return [e.id, { id: e.id, name: e.name, kind: e.kind, description: e.description, mentions: e.mention_count, cells: new Map(), status }];
    }),
  );
  for (const m of mentions) {
    const column = m.division_id ? columnOf.get(m.division_id) : undefined;
    const row = rows.get(m.entity_id);
    if (!column || !row) continue;
    row.cells.set(column, (row.cells.get(column) ?? 0) + m.count);
  }
  const order = new Map(entities.map((e) => [e.id, [e.first_work ?? Infinity, e.first_position ?? Infinity] as const]));
  const sorted = [...rows.values()].sort((a, b) => {
    const [wa, pa] = order.get(a.id)!;
    const [wb, pb] = order.get(b.id)!;
    return wa - wb || pa - pb || a.name.localeCompare(b.name);
  });
  return {
    world,
    works,
    columns,
    kindCounts: new Map(kindCounts.map((k) => [k.kind, Number(k.n)])),
    rows: sorted.filter((r) => r.mentions !== 1),
    namedOnce: sorted.filter((r) => r.mentions === 1),
  };
}

export type WorldMap = NonNullable<Awaited<ReturnType<typeof getWorldMap>>>;

/** The forms an entity is known by: its name first, then its aliases. */
export async function entityForms(db: Db, worldId: string, entityId: string) {
  const entity = await db
    .selectFrom("entity")
    .select(["id", "name", "kind", "status", "description", "mention_count"])
    .where("world_id", "=", worldId)
    .where("id", "=", entityId)
    .executeTakeFirst();
  if (!entity) return null;
  const aliases = await db.selectFrom("entity_alias").select("alias").where("world_id", "=", worldId).where("entity_id", "=", entityId).execute();
  return { entity, forms: [entity.name, ...aliases.map((a) => a.alias)] };
}

/** The passages naming one entity inside one column's division, in book order. */
export async function getCellPassages(db: Db, worldId: string, entityId: string, columnId: string) {
  const known = await entityForms(db, worldId, entityId);
  const { columns, columnOf } = await loadColumns(db, worldId);
  const column = columns.find((c) => c.id === columnId);
  if (!known || !column) return null;
  const inColumn = [...columnOf].filter(([, c]) => c === columnId).map(([d]) => d);
  const passages = await db
    .selectFrom("entity_mention")
    .innerJoin("block", "block.id", "entity_mention.block_id")
    .select(["block.id", "block.address", "block.text", "entity_mention.count"])
    .where("entity_mention.world_id", "=", worldId)
    .where("entity_mention.entity_id", "=", entityId)
    .where("block.division_id", "in", inColumn)
    .orderBy("block.position")
    .execute();
  return { ...known, column, passages };
}

/** One entity's row of the map, and its passages grouped by column. */
export async function getEntityPresence(db: Db, worldId: string, entityId: string) {
  const { columns, columnOf } = await loadColumns(db, worldId);
  const passages = await db
    .selectFrom("entity_mention")
    .innerJoin("block", "block.id", "entity_mention.block_id")
    .select(["block.id", "block.address", "block.text", "block.division_id", "entity_mention.count"])
    .where("entity_mention.world_id", "=", worldId)
    .where("entity_mention.entity_id", "=", entityId)
    .orderBy("block.work_id")
    .orderBy("block.position")
    .execute();
  const cells = new Map<string, number>();
  const byColumn = new Map<string, typeof passages>();
  for (const p of passages) {
    const column = p.division_id ? columnOf.get(p.division_id) : undefined;
    if (!column) continue;
    cells.set(column, (cells.get(column) ?? 0) + p.count);
    byColumn.set(column, [...(byColumn.get(column) ?? []), p]);
  }
  return { columns, cells, byColumn };
}

/** A miniature of a world's map: its most-named cast across its columns. */
export async function getWorldThumbnail(db: Db, worldId: string, size = 8) {
  const map = await getWorldMap(db, worldId, "character");
  if (!map) return null;
  const top = new Set([...map.rows].sort((a, b) => b.mentions - a.mentions).slice(0, size).map((r) => r.id));
  return { columns: map.columns, rows: map.rows.filter((r) => top.has(r.id)), kindCounts: map.kindCounts };
}
