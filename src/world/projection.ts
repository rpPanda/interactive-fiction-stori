import type { Db } from "@/src/db";
import { loadOperations } from "./log";
import { attributeMentions, type MentionBlock } from "./mentions";
import { replay, stateHash, type WorldState } from "./reducer";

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

/** Replays the log and rewrites the world's projections in one transaction. */
export async function writeProjections(db: Db, worldId: string): Promise<{ state: WorldState; hash: string }> {
  return db.transaction().execute(async (trx) => {
    await trx.selectFrom("world").select("id").where("id", "=", worldId).forUpdate().executeTakeFirstOrThrow();
    const state = replay(await loadOperations(trx, worldId));
    const hash = stateHash(state);
    const entities = Object.values(state.entities).sort((a, b) => (a.id < b.id ? -1 : 1));
    const active = entities.filter((e) => e.status === "active");
    const mentions = attributeMentions(
      await loadMentionBlocks(trx, worldId),
      active.map((e) => ({ id: e.id, names: [e.name, ...e.aliases], sourceDivisions: e.sourceDivisions })),
    );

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
    await trx
      .insertInto("projection_state")
      .values({ world_id: worldId, seq: state.seq, state_sha256: hash })
      .onConflict((oc) => oc.column("world_id").doUpdateSet({ seq: state.seq, state_sha256: hash, updated_at: new Date() }))
      .execute();
    return { state, hash };
  });
}
