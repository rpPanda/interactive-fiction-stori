import type { Db } from "@/src/db";
import { appendInTransaction, loadOperations, type AppendResult, type NewOperation } from "./log";
import { attributeMentions, type MentionBlock, type MentionResult } from "./mentions";
import { replay, resolveEntity, stateHash, type WorldState } from "./reducer";

/** Paragraphs of a world's works, each with the addresses of its division and the divisions above it. */
export async function loadMentionBlocks(db: Db, worldId: string): Promise<MentionBlock[]> {
  const divisions = await db
    .selectFrom("division")
    .innerJoin("world_source", "world_source.work_id", "division.work_id")
    .select(["division.id", "division.parent_id", "division.address"])
    .where("world_source.world_id", "=", worldId)
    .execute();
  const byId = new Map(divisions.map((d) => [d.id, d]));
  const chain = (id: string | null): string[] => {
    const out: string[] = [];
    for (let d = id ? byId.get(id) : undefined; d; d = d.parent_id ? byId.get(d.parent_id) : undefined) out.push(d.address);
    return out;
  };
  const blocks = await db
    .selectFrom("block")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .select(["block.id", "block.position", "block.text", "block.division_id", "world_source.in_world_order"])
    .where("world_source.world_id", "=", worldId)
    .where("block.kind", "=", "paragraph")
    .orderBy("world_source.in_world_order")
    .orderBy("block.position")
    .execute();
  return blocks.map((b, i) => ({ id: b.id, position: i, text: b.text, divisionAddresses: chain(b.division_id) }));
}

/** Where each active entity of a state is mentioned. Reads the corpus; writes nothing. */
export async function mentionsFor(db: Db, worldId: string, state: WorldState): Promise<MentionResult> {
  const active = Object.values(state.entities).filter((e) => e.status === "active");
  return attributeMentions(
    await loadMentionBlocks(db, worldId),
    active.map((e) => ({ id: e.id, names: [e.name, ...e.aliases], sourceDivisions: e.sourceDivisions })),
  );
}

/** Interaction rows for a state: parties resolved through merges, placed at their part and first passage. */
async function interactionProjection(trx: Db, worldId: string, state: WorldState) {
  const interactions = Object.entries(state.interactions);
  if (!interactions.length) return [];
  const divisions = await trx
    .selectFrom("division")
    .innerJoin("world_source", "world_source.work_id", "division.work_id")
    .select(["division.id", "division.address"])
    .where("world_source.world_id", "=", worldId)
    .execute();
  const divisionId = new Map(divisions.map((d) => [d.address, d.id]));
  const firsts = [...new Set(interactions.flatMap(([, i]) => i.passages.slice(0, 1)))];
  const blocks = firsts.length
    ? await trx
        .selectFrom("block")
        .innerJoin("world_source", "world_source.work_id", "block.work_id")
        .select(["block.id", "block.address"])
        .where("world_source.world_id", "=", worldId)
        .where("block.address", "in", firsts)
        .execute()
    : [];
  const blockId = new Map(blocks.map((b) => [b.address, b.id]));
  return interactions.flatMap(([id, i]) => {
    const from = resolveEntity(state, i.fromId);
    const toward = resolveEntity(state, i.towardId);
    const division = divisionId.get(i.at);
    if (!from || !toward || from === toward || !division) return [];
    return [
      {
        world_id: worldId,
        id,
        from_id: from,
        toward_id: toward,
        division_id: division,
        block_id: (i.passages[0] && blockId.get(i.passages[0])) ?? null,
        summary: i.summary,
        standings: JSON.stringify(i.standings),
        passages: i.passages,
        quote: i.quote,
        certainty: i.certainty,
      },
    ];
  });
}

/** Appends operations and rewrites the projections in one transaction, so no reader sees the log ahead of them. */
export async function appendAndProject(db: Db, worldId: string, ops: NewOperation[]): Promise<AppendResult & { hash: string }> {
  return db.transaction().execute(async (trx) => {
    const result = await appendInTransaction(trx, worldId, ops);
    return { ...result, hash: (await projectInTransaction(trx, worldId)).hash };
  });
}

/** Replays the log and rewrites the world's projections in one transaction. */
export async function writeProjections(db: Db, worldId: string): Promise<{ state: WorldState; hash: string }> {
  return db.transaction().execute((trx) => projectInTransaction(trx, worldId));
}

/** The same, inside a transaction the caller owns. */
export async function projectInTransaction(trx: Db, worldId: string): Promise<{ state: WorldState; hash: string }> {
  await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
  const state = replay(await loadOperations(trx, worldId));
  const hash = stateHash(state);
  const entities = Object.values(state.entities).sort((a, b) => (a.id < b.id ? -1 : 1));
  const active = entities.filter((e) => e.status === "active");
  const mentions = await mentionsFor(trx, worldId, state);

  await trx.deleteFrom("relationship_interaction").where("world_id", "=", worldId).execute();
  await trx.deleteFrom("entity_mention").where("world_id", "=", worldId).execute();
  await trx.deleteFrom("entity_alias").where("world_id", "=", worldId).execute();
  await trx.deleteFrom("entity").where("world_id", "=", worldId).execute();

  if (entities.length) {
    await trx
      .insertInto("entity")
      .values(
        entities.map((e) => {
          const m = mentions.byEntity.get(e.id);
          return {
            world_id: worldId,
            id: e.id,
            kind: e.kind,
            name: e.name,
            description: e.description,
            status: e.status,
            merged_into: e.mergedInto,
            first_block_id: m?.firstBlockId ?? null,
            mention_count: m?.count ?? 0,
          };
        }),
      )
      .execute();
  }
  const aliasRows = active.flatMap((e) =>
    e.aliases.map((alias) => ({
      world_id: worldId,
      entity_id: e.id,
      alias,
      ambiguous: mentions.ambiguousAliases.has(alias),
      mention_count: mentions.byEntity.get(e.id)?.byAlias.get(alias) ?? 0,
    })),
  );
  for (let i = 0; i < aliasRows.length; i += 500) {
    await trx.insertInto("entity_alias").values(aliasRows.slice(i, i + 500)).execute();
  }
  const mentionRows = active.flatMap((e) =>
    [...(mentions.byEntity.get(e.id)?.byBlock ?? [])].map(([blockId, count]) => ({
      world_id: worldId,
      entity_id: e.id,
      block_id: blockId,
      count,
    })),
  );
  for (let i = 0; i < mentionRows.length; i += 1000) {
    await trx.insertInto("entity_mention").values(mentionRows.slice(i, i + 1000)).execute();
  }
  const interactionRows = await interactionProjection(trx, worldId, state);
  for (let i = 0; i < interactionRows.length; i += 500) {
    await trx.insertInto("relationship_interaction").values(interactionRows.slice(i, i + 500)).execute();
  }
  const profile = { profile: JSON.stringify(state.profile), voice: JSON.stringify(state.voice), devices: JSON.stringify(state.devices) };
  await trx
    .insertInto("world_profile")
    .values({ world_id: worldId, ...profile })
    .onConflict((oc) => oc.column("world_id").doUpdateSet(profile))
    .execute();
  await trx
    .insertInto("projection_state")
    .values({ world_id: worldId, seq: state.seq, state_sha256: hash })
    .onConflict((oc) => oc.column("world_id").doUpdateSet({ seq: state.seq, state_sha256: hash, updated_at: new Date() }))
    .execute();
  return { state, hash };
}
