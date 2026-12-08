// Read-only queries for the world viewer. Server code only.
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";

const globalForDb = globalThis as unknown as { viewerDb?: Db };
export const viewerDb = () => (globalForDb.viewerDb ??= createDb());

/** "work/3/p12" → the reader route for that paragraph, optionally marking one entity's names and linking back to its world. */
export function passageHref(address: string, from?: { worldId: string; entityId: string }): string {
  const match = /^([^/]+)\/([^/]+)\/(p\d+)$/.exec(address);
  if (!match) return "#";
  const query = from ? `?world=${from.worldId}&entity=${from.entityId}` : "";
  return `/works/${match[1]}/${match[2]}${query}#${match[3]}`;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function listWorlds(db: Db) {
  return db
    .selectFrom("world")
    .leftJoin("projection_state", "projection_state.world_id", "world.id")
    .select((eb) => [
      "world.id",
      "world.name",
      "world.created_at",
      "projection_state.seq",
      eb
        .selectFrom("entity")
        .select(eb.fn.countAll<number>().as("n"))
        .whereRef("entity.world_id", "=", "world.id")
        .where("entity.status", "=", "active")
        .as("entities"),
      eb
        .selectFrom("world_source")
        .innerJoin("work", "work.id", "world_source.work_id")
        .select(sql<string>`string_agg(work.title, ', ' order by world_source.in_world_order)`.as("t"))
        .whereRef("world_source.world_id", "=", "world.id")
        .as("works"),
    ])
    .where("world.archived_at", "is", null)
    .orderBy("world.created_at", "desc")
    .execute();
}

export async function getWorld(db: Db, worldId: string) {
  return db.selectFrom("world").selectAll().where("id", "=", worldId).executeTakeFirst();
}

export async function listEntities(db: Db, worldId: string) {
  return db
    .selectFrom("entity")
    .leftJoin("block", "block.id", "entity.first_block_id")
    .select([
      "entity.id",
      "entity.kind",
      "entity.name",
      "entity.description",
      "entity.mention_count",
      "block.address as first_address",
    ])
    .where("entity.world_id", "=", worldId)
    .where("entity.status", "=", "active")
    .orderBy("entity.mention_count", "desc")
    .orderBy("entity.name")
    .execute();
}

export async function getEntity(db: Db, worldId: string, entityId: string) {
  const entity = await db
    .selectFrom("entity")
    .selectAll()
    .where("world_id", "=", worldId)
    .where("id", "=", entityId)
    .executeTakeFirst();
  if (!entity) return null;
  const aliases = await db
    .selectFrom("entity_alias")
    .select(["alias", "ambiguous", "mention_count"])
    .where("world_id", "=", worldId)
    .where("entity_id", "=", entityId)
    .orderBy("mention_count", "desc")
    .orderBy("alias")
    .execute();
  const rows = await db
    .selectFrom("entity_mention")
    .innerJoin("block", "block.id", "entity_mention.block_id")
    .innerJoin("division", "division.id", "block.division_id")
    .leftJoin("division as parent", "parent.id", "division.parent_id")
    .select([
      "block.id",
      "block.address",
      "block.text",
      "block.position",
      "division.label as own_label",
      "parent.label as parent_label",
      "entity_mention.count",
    ])
    .where("entity_mention.world_id", "=", worldId)
    .where("entity_mention.entity_id", "=", entityId)
    .orderBy("block.position")
    .execute();
  // A section is shown with the division it sits in: "II. THE TITLE · III.", not a bare "III.".
  const passages = rows.map((r) => ({ ...r, label: r.parent_label ? `${r.parent_label} · ${r.own_label}` : r.own_label }));
  const byDivision = new Map<string, number>();
  for (const p of passages) byDivision.set(p.label, (byDivision.get(p.label) ?? 0) + p.count);
  const first = passages.find((p) => p.id === entity.first_block_id) ?? null;
  const more = passages
    .filter((p) => p.id !== entity.first_block_id)
    .sort((a, b) => b.count - a.count || a.position - b.position)
    .slice(0, 6)
    .sort((a, b) => a.position - b.position);
  const proposal = await db
    .selectFrom("operation")
    .leftJoin("proposal", "proposal.id", "operation.proposal_id")
    .select(["operation.seq", "operation.layer", "operation.actor", "proposal.unit", "proposal.payload"])
    .where("operation.world_id", "=", worldId)
    .where(sql<string>`operation.payload->>'entityId'`, "=", entityId)
    .where("operation.kind", "=", "entity.add")
    .executeTakeFirst();
  const merged = entity.merged_into
    ? await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).where("id", "=", entity.merged_into).executeTakeFirst()
    : null;
  return { entity, aliases, first, more, byDivision: [...byDivision], origin: proposal ?? null, merged };
}

export async function getDivision(db: Db, workSlug: string, path: string) {
  const division = await db
    .selectFrom("division")
    .innerJoin("work", "work.id", "division.work_id")
    .select(["division.id", "division.label", "division.title", "division.address", "division.position", "division.work_id", "work.title as work_title", "work.slug"])
    .where("division.address", "=", `${workSlug}/${path}`)
    .executeTakeFirst();
  if (!division) return null;
  const blocks = await db
    .selectFrom("block")
    .innerJoin("division", "division.id", "block.division_id")
    .select(["block.id", "block.kind", "block.address", "block.text", "division.label as division_label", "division.id as division_id"])
    .where("block.work_id", "=", division.work_id)
    .where((eb) =>
      eb.or([
        eb("division.id", "=", division.id),
        eb("division.parent_id", "=", division.id),
      ]),
    )
    .where("block.kind", "in", ["paragraph", "heading", "caption"])
    .orderBy("block.position")
    .execute();
  const siblings = await db
    .selectFrom("division")
    .select(["address", "label", "position"])
    .where("work_id", "=", division.work_id)
    .where("level", "=", sql<number>`(select level from division where id = ${division.id})`)
    .orderBy("position")
    .execute();
  const index = siblings.findIndex((s) => s.address === division.address);
  return { division, blocks, previous: siblings[index - 1] ?? null, next: siblings[index + 1] ?? null };
}

export async function getReports(db: Db, worldId: string) {
  const runs = await db
    .selectFrom("builder_run")
    .select(["id", "stage", "params", "report", "created_at"])
    .where("world_id", "=", worldId)
    .orderBy("created_at", "desc")
    .execute();
  const works = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .select(["work.title", "work.slug", "work.source_url", "work.report"])
    .where("world_source.world_id", "=", worldId)
    .orderBy("world_source.in_world_order")
    .execute();
  const curatorEdits = await db
    .selectFrom("operation")
    .select(["seq", "kind", "actor", "payload"])
    .where("world_id", "=", worldId)
    .where("layer", "=", "curator")
    .orderBy("seq")
    .execute();
  const names = new Map(
    (await db.selectFrom("entity").select(["id", "name"]).where("world_id", "=", worldId).execute()).map((e) => [e.id, e.name]),
  );
  const describe = (p: Record<string, string>) => {
    const name = (id: string) => names.get(id) ?? id;
    if (p.kind === "entity.merge") return `merged ${name(p.fromId)} into ${name(p.intoId)}`;
    if (p.kind === "entity.rename") return `renamed to ${p.name}`;
    if (p.kind === "entity.alias.remove") return `removed alias "${p.alias}" from ${name(p.entityId)}`;
    if (p.kind === "entity.alias.add") return `added alias "${p.alias}" to ${name(p.entityId)}`;
    return p.kind;
  };
  return {
    runs,
    works,
    curatorEdits: curatorEdits.map((o) => `#${o.seq} ${describe(o.payload as Record<string, string>)} (${o.actor})`),
  };
}
