// Read-only queries for the world viewer. Server code only.
import { sql } from "kysely";
import { createDb, type Db } from "@/src/db";
import { editingEnabled } from "@/src/world/edits";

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

/**
 * With editing off, a world is visible only if every book it is built from is public domain: an uploaded manuscript, and
 * anything read from it, is the author's. A world with editing on, or with no books, is visible.
 */
const onlyPublicBooks = sql<boolean>`not exists (
  select 1 from world_source join work on work.id = world_source.work_id
  where world_source.world_id = world.id and work.rights_basis <> 'public_domain_us'
)`;

export async function worldVisible(db: Db, worldId: string, editing = editingEnabled()): Promise<boolean> {
  if (editing) return true;
  const row = await db.selectFrom("world").select("id").where("id", "=", worldId).where(onlyPublicBooks).executeTakeFirst();
  return Boolean(row);
}

/** Whose rows a list shows: everyone's (an admin, or the read-only list), or one user's. Chosen only by src/auth/access.ts. */
export type OwnerScope = "all" | { ownerId: string };

export async function listWorlds(db: Db, scope: OwnerScope) {
  const editing = editingEnabled();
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
    .$if(!editing, (q) => q.where(onlyPublicBooks))
    .$if(scope !== "all", (q) => q.where("world.owner_id", "=", (scope as { ownerId: string }).ownerId))
    .orderBy("world.created_at", "desc")
    .execute();
}

/** A world's row, or nothing if there is none or it is not visible (see worldVisible): every page that opens a world starts here. */
export async function getWorld(db: Db, worldId: string) {
  const world = await db.selectFrom("world").selectAll().where("id", "=", worldId).executeTakeFirst();
  return world && (await worldVisible(db, worldId)) ? world : undefined;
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

/** Names of a world's active entities of one kind, for choosing one by name. */
export async function listNames(db: Db, worldId: string, kind: string): Promise<string[]> {
  const rows = await db
    .selectFrom("entity")
    .select("name")
    .where("world_id", "=", worldId)
    .where("kind", "=", kind)
    .where("status", "=", "active")
    .orderBy("name")
    .execute();
  return [...new Set(rows.map((r) => r.name))];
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

/** The division and its work's metadata (rights, title) only: enough to authorize, before any text is read. */
export async function getDivisionHead(db: Db, workSlug: string, path: string) {
  return db
    .selectFrom("division")
    .innerJoin("work", "work.id", "division.work_id")
    .select(["division.id", "division.label", "division.title", "division.address", "division.position", "division.work_id", "work.title as work_title", "work.slug", "work.rights_basis"])
    .where("division.address", "=", `${workSlug}/${path}`)
    .executeTakeFirst();
}

/** The division's blocks and its neighbours' labels. Call only for a reader who may see the work. */
export async function getDivisionBody(db: Db, division: NonNullable<Awaited<ReturnType<typeof getDivisionHead>>>) {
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

export async function getDivision(db: Db, workSlug: string, path: string) {
  const division = await getDivisionHead(db, workSlug, path);
  return division ? getDivisionBody(db, division) : null;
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

export interface ProfileLine {
  text: string;
  passages: string[];
}

/** The world's profile, voice and devices as projected, with the text of every passage they cite. */
export async function getProfile(db: Db, worldId: string) {
  const row = await db.selectFrom("world_profile").selectAll().where("world_id", "=", worldId).executeTakeFirst();
  const profile = (row?.profile ?? {}) as unknown as Record<string, ProfileLine>;
  const voice = (row?.voice ?? {}) as unknown as Record<string, ProfileLine>;
  const devices = (row?.devices ?? {}) as unknown as Record<string, ProfileLine & { name: string }>;
  const addresses = [...new Set([...Object.values(profile), ...Object.values(voice), ...Object.values(devices)].flatMap((l) => l.passages))];
  const blocks = addresses.length
    ? await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute()
    : [];
  return { profile, voice, devices, texts: new Map(blocks.map((b) => [b.address!, b.text])) };
}

/** The world's rules and its own link types, with the text of every passage the rules cite. */
export async function getRules(db: Db, worldId: string) {
  const rules = await db.selectFrom("world_rule").select(["id", "text", "binding", "passages"]).where("world_id", "=", worldId).execute();
  const links = await db.selectFrom("world_link").selectAll().where("world_id", "=", worldId).orderBy("name").execute();
  const addresses = [...new Set(rules.flatMap((r) => r.passages))];
  const blocks = addresses.length ? await db.selectFrom("block").select(["address", "text"]).where("address", "in", addresses).execute() : [];
  // Hard rules first, then lore; each kind in a stable order.
  rules.sort((a, b) => a.binding.localeCompare(b.binding) || a.text.localeCompare(b.text));
  return { rules, links, texts: new Map(blocks.map((b) => [b.address!, b.text])) };
}

/** Paragraphs of the world's books containing all the words, in book order. */
export async function searchPassages(db: Db, worldId: string, words: string, limit = 8) {
  const terms = words.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!terms.length) return [];
  let query = db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .select(["block.address", "block.text"])
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph");
  for (const term of terms) query = query.where("block.text", "ilike", `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  return query.orderBy("world_source.in_world_order").orderBy("block.position").limit(limit).execute();
}

/** A world's instruction runs, newest first, each with its proposed changes. */
export async function listEditRuns(db: Db, worldId: string) {
  const runs = await db
    .selectFrom("builder_run")
    .select(["id", "params", "report", "created_at"])
    // A run with no report after five minutes lost its model call: the server stopped before it answered.
    .select(sql<boolean>`report is null and created_at < now() - interval '5 minutes'`.as("lost"))
    .where("world_id", "=", worldId)
    .where("stage", "=", "edit")
    .orderBy("created_at", "desc")
    .limit(30)
    .execute();
  const proposals = runs.length
    ? await db
        .selectFrom("proposal")
        .select(["id", "run_id", "unit", "payload", "status", "reason"])
        .where("run_id", "in", runs.map((r) => r.id))
        .execute()
    : [];
  const order = (unit: string) => Number(unit.split(":")[1] ?? 0);
  return runs.map((r) => ({
    ...r,
    proposals: proposals.filter((p) => p.run_id === r.id).sort((a, b) => order(a.unit) - order(b.unit)),
  }));
}

/** For each operation that came from an instruction, the instruction's words. */
export async function instructionsFor(db: Db, worldId: string): Promise<Map<number, string>> {
  const rows = await db
    .selectFrom("operation")
    .innerJoin("proposal", "proposal.id", "operation.proposal_id")
    .innerJoin("builder_run", "builder_run.id", "proposal.run_id")
    .select(["operation.seq", "builder_run.params"])
    .where("operation.world_id", "=", worldId)
    .where("builder_run.stage", "=", "edit")
    .execute();
  return new Map(rows.map((r) => [Number(r.seq), (r.params as { instruction: string }).instruction]));
}

/** The printed labels of the books' top-level parts, for naming them the way the book does. */
export async function topLabels(db: Db, worldId: string): Promise<string[]> {
  const rows = await db
    .selectFrom("division")
    .innerJoin("world_source", "world_source.work_id", "division.work_id")
    .select("division.label")
    .where("world_source.world_id", "=", worldId)
    .where("division.parent_id", "is", null)
    .orderBy("division.position")
    .execute();
  return rows.map((r) => r.label);
}
