import type { Db } from "@/src/db";
import { quoteStart } from "@/src/builder/extract/check";
import { loadColumns } from "@/src/viewer/map";
import { appendInTransaction, loadOperations, type AppendResult, type NewOperation } from "./log";
import { attributeMentions, type MentionBlock, type MentionResult } from "./mentions";
import { replay, resolveEntity, resolveForFacts, stateHash, type WorldState } from "./reducer";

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

/** Finds division and paragraph IDs by address, for placing records in the book. */
export async function locator(trx: Db, worldId: string, firstPassages: string[], firstSeq: Map<string, number>) {
  const divisions = await trx
    .selectFrom("division")
    .innerJoin("world_source", "world_source.work_id", "division.work_id")
    .select(["division.id", "division.address"])
    .where("world_source.world_id", "=", worldId)
    .execute();
  const wanted = [...new Set(firstPassages)];
  const blocks = wanted.length
    ? await trx
        .selectFrom("block")
        .innerJoin("world_source", "world_source.work_id", "block.work_id")
        .select(["block.id", "block.address", "block.position", "block.text"])
        .where("world_source.world_id", "=", worldId)
        .where("block.address", "in", wanted)
        .execute()
    : [];
  const { columns, columnOf } = await loadColumns(trx, worldId);
  const columnIndex = new Map(columns.map((c, i) => [c.id, i]));
  const divisionId = new Map(divisions.map((d) => [d.address, d.id]));
  const block = new Map(blocks.map((b) => [b.address, b]));
  /**
   * Book order, stored so every reader agrees: the part's place across the world's books, the paragraph's, where the
   * quote starts in it, then the order the records were made in.
   */
  const orderKey = (id: string, at: string, passages: string[], quote: string): number[] => {
    const division = divisionId.get(at);
    const b = passages[0] ? block.get(passages[0]) : undefined;
    const start = b && quote ? quoteStart(quote, b.text) : -1;
    const MAX = Number.MAX_SAFE_INTEGER;
    return [division ? (columnIndex.get(columnOf.get(division) ?? "") ?? MAX) : MAX, b?.position ?? MAX, start < 0 ? MAX : start, firstSeq.get(id) ?? MAX];
  };
  return {
    division: (at: string) => divisionId.get(at),
    block: (passages: string[]) => (passages[0] && block.get(passages[0])?.id) ?? null,
    /** Ranks records 1, 2, 3… in book order. */
    rank: (records: { id: string; at: string; passages: string[]; quote: string }[]) => {
      const keyed = records.map((r) => ({ id: r.id, key: orderKey(r.id, r.at, r.passages, r.quote) }));
      keyed.sort((a, b) => a.key.reduce((d, x, i) => d || x - b.key[i], 0) || (a.id < b.id ? -1 : 1));
      return new Map(keyed.map((k, i) => [k.id, i + 1]));
    },
  };
}

const chunks = <T>(rows: T[], size = 500): T[][] => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));

const firstsOf = (records: { passages: string[] }[]) => records.flatMap((r) => r.passages.slice(0, 1));

/**
 * Rows for every record that names entities, with each entity resolved through merges. A record whose entity is gone or
 * retired, or whose two sides a merge made one, is left out until that changes.
 */
async function recordProjection(trx: Db, worldId: string, state: WorldState, firstSeq: Map<string, number>) {
  const all = [...Object.values(state.interactions), ...Object.values(state.facts), ...Object.values(state.events), ...Object.values(state.knowledge)];
  const place = await locator(trx, worldId, firstsOf(all), firstSeq);
  const order = place.rank([
    ...Object.entries(state.interactions).map(([id, i]) => ({ id, ...i })),
    ...Object.entries(state.facts).map(([id, f]) => ({ id, ...f })),
    ...Object.entries(state.events).map(([id, e]) => ({ id, ...e })),
    ...Object.entries(state.knowledge).map(([id, k]) => ({ id, ...k })),
  ]);
  const r = (id: string | null) => (id ? resolveEntity(state, id) : null);

  const interactions = Object.entries(state.interactions).flatMap(([id, i]) => {
    const from = r(i.fromId);
    const toward = r(i.towardId);
    const division = place.division(i.at);
    if (!from || !toward || from === toward || !division) return [];
    return [{ world_id: worldId, id, from_id: from, toward_id: toward, division_id: division, block_id: place.block(i.passages), summary: i.summary, standings: JSON.stringify(i.standings), passages: i.passages, quote: i.quote, certainty: i.certainty, book_order: order.get(id)! }];
  });
  // Facts about a persona are facts about whoever wears it; moments, events and knowledge keep the persona.
  const rf = (id: string) => resolveForFacts(state, id);
  const facts = Object.entries(state.facts).flatMap(([id, f]) => {
    const subject = rf(f.subjectId);
    const object = rf(f.objectId);
    const says = f.says ? r(f.says) : null;
    const division = place.division(f.at);
    if (!subject || !object || subject === object || (f.says && !says) || !division) return [];
    return [
      {
        world_id: worldId,
        id,
        subject_id: subject,
        link: f.link,
        object_id: object,
        says_id: says,
        certainty: f.certainty,
        status: f.status,
        note: f.note,
        division_id: division,
        until_division_id: f.until ? (place.division(f.until) ?? null) : null,
        block_id: place.block(f.passages),
        passages: f.passages,
        quote: f.quote,
        book_order: order.get(id)!,
      },
    ];
  });
  const events = Object.entries(state.events).flatMap(([id, e]) => {
    const division = place.division(e.at);
    if (!division) return [];
    const participants = [...new Set(e.participants.map(r).filter((x): x is string => !!x))];
    return [
      {
        world_id: worldId,
        id,
        division_id: division,
        block_id: place.block(e.passages),
        summary: e.summary,
        participants,
        place_id: r(e.placeId),
        told: e.told,
        after_id: e.after,
        placed: e.placed ?? false,
        passages: e.passages,
        quote: e.quote,
        book_order: order.get(id)!,
      },
    ];
  });
  const knowledge = Object.entries(state.knowledge).flatMap(([id, k]) => {
    const who = r(k.whoId);
    const other = k.otherId ? r(k.otherId) : null;
    const division = place.division(k.at);
    if (!who || (k.otherId && !other) || who === other || !division) return [];
    return [
      { world_id: worldId, id, who_id: who, act: k.act, what: k.what, other_id: other, division_id: division, block_id: place.block(k.passages), passages: k.passages, quote: k.quote, certainty: k.certainty, book_order: order.get(id)! },
    ];
  });
  const rules = Object.entries(state.rules).map(([id, rule]) => ({ world_id: worldId, id, text: rule.text, binding: rule.binding, passages: rule.passages }));
  const links = Object.entries(state.links).map(([name, l]) => ({ world_id: worldId, name, label: l.label, from_kinds: [...l.from], to_kinds: [...l.to], holds: l.holds, both_ways: l.symmetric }));
  return { interactions, facts, events, knowledge, rules, links };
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
  const ops = await loadOperations(trx, worldId);
  const state = replay(ops);
  const hash = stateHash(state);
  // The first operation that made each record, for ordering records the book places at the same point.
  const firstSeq = new Map<string, number>();
  for (const op of ops) {
    const id = "interactionId" in op.body ? op.body.interactionId : "factId" in op.body ? op.body.factId : "eventId" in op.body ? op.body.eventId : "knowledgeId" in op.body ? op.body.knowledgeId : null;
    if (id && !firstSeq.has(id)) firstSeq.set(id, op.seq);
  }
  const entities = Object.values(state.entities).sort((a, b) => (a.id < b.id ? -1 : 1));
  const active = entities.filter((e) => e.status === "active");
  const mentions = await mentionsFor(trx, worldId, state);

  for (const table of ["relationship_interaction", "world_fact", "world_event", "world_knowledge", "world_rule", "world_link"] as const) {
    await trx.deleteFrom(table).where("world_id", "=", worldId).execute();
  }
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
  const records = await recordProjection(trx, worldId, state, firstSeq);
  for (const rows of chunks(records.interactions)) await trx.insertInto("relationship_interaction").values(rows).execute();
  for (const rows of chunks(records.facts)) await trx.insertInto("world_fact").values(rows).execute();
  for (const rows of chunks(records.events)) await trx.insertInto("world_event").values(rows).execute();
  for (const rows of chunks(records.knowledge)) await trx.insertInto("world_knowledge").values(rows).execute();
  for (const rows of chunks(records.rules)) await trx.insertInto("world_rule").values(rows).execute();
  for (const rows of chunks(records.links)) await trx.insertInto("world_link").values(rows).execute();
  const derived = {
    sheets: JSON.stringify(state.sheets),
    seats: JSON.stringify(state.seats),
    tensions: JSON.stringify(state.tensions),
    dependencies: JSON.stringify(state.dependencies),
    invariants: JSON.stringify(state.invariants),
    personas: JSON.stringify(state.personas),
    look: state.look.look ? JSON.stringify(state.look.look) : null,
  };
  await trx
    .insertInto("world_derived")
    .values({ world_id: worldId, ...derived })
    .onConflict((oc) => oc.column("world_id").doUpdateSet(derived))
    .execute();
  // Names are part of how the world is described, like its voice and devices, and are not derived records of its facts.
  const profile = { profile: JSON.stringify(state.profile), voice: JSON.stringify(state.voice), devices: JSON.stringify(state.devices), names: JSON.stringify(state.names ?? {}) };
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
