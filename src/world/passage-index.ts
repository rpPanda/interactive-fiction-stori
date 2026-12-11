// Semantic search over the paragraphs of the works a world is built from (world_search's "passage" hits). A work's text is
// embedded only after its owner has opted it in (work_embedding_consent). Opting out deletes the work's vectors in the same
// transaction, and a search reads only vectors whose work is opted in and in the world. The caller applies the view's cutoff
// in the same query, before any similarity is ranked. Every embedding call is recorded under its own stage, with its cost.
//
// Ordering. A request is sent only inside a transaction that holds a shared lock on the work's consent row, and its vectors
// are stored inside that same transaction. A revocation takes the row's exclusive lock, so it waits for a request in flight,
// deletes the vectors that request stored, and commits after them. No request starts once a revocation has committed. The
// request cannot be recalled: a revocation waits for it; it does not cancel it.
//
// Money. Before each request its worst case is reserved, under the site-spend lock that every monthly admission takes (story
// and index alike), so each side counts the other's holds: the reservation commits before the lock is released, and before
// the request is sent. The reservation is released only after embedTexts has returned, which it does only once every
// attempt's usage row is written. If it throws, the usage row may be missing, so the reservation stays and keeps counting. A
// reservation has no foreign key to its book, so deleting the book does not release it. Spend is attributed to SPEND_SITE; a
// run refuses to start without it, and without STORY_MONTHLY_USD (the site's monthly cap, which must be enforceable).
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { withAdvisoryLock } from "@/src/db/lock";
import { EMBEDDING_MODEL } from "@/src/llm/providers";
import { INDEX_STAGE, limitFromEnv, reservedSpend, SITE_SPEND_LOCK, siteSpend } from "@/src/llm/spend";
import { cutToBytes, EMBED_LIMITS, EMBED_MAX_USD, embedTexts } from "@/src/story/memory/embed";

/** The most all index runs may spend together, across runs and works. A caller may lower it, never raise it. */
export const WORLD_INDEX_CAP_USD = 5;
export const SEARCH_STAGE = "world-search";
/** Passages one search keeps, and the least similarity one may have. Untuned: no measured retrieval quality yet. */
export const NEAREST = 8;
export const SIMILAR_MIN = 0.2;
/** The most one batch's request may take, retries included. Past it our side gives up; OpenAI may still have it and bill it. */
export const REQUEST_MS = 60_000;
const DIMENSIONS = 1536;
const INDEX_LOCK = "edition-of-one:world-index";

/** The last paragraph a view shows, by its place in the book, or null when the view is not cut. */
export type Cutoff = { work: number; position: number } | null;

/** The site this process spends for, read as recordCall reads it, so every row and reservation is attributed the same way. */
const siteOf = () => process.env.SPEND_SITE || null;

const vector = (v: number[]) => {
  if (v.length !== DIMENSIONS) throw new Error(`an embedding has ${v.length} dimensions, not ${DIMENSIONS}`);
  return `[${v.join(",")}]`;
};

export async function consentOf(db: Db, workId: string): Promise<boolean> {
  const row = await db.selectFrom("work_embedding_consent").select("revoked_at").where("work_id", "=", workId).executeTakeFirst();
  return !!row && row.revoked_at === null;
}

/** Allows or revokes a book. Revoking deletes its vectors in the same transaction, after any request in flight has stored its own. */
export async function setConsent(db: Db, workId: string, on: boolean, actor: string): Promise<void> {
  await db.transaction().execute(async (trx) => {
    if (on) {
      await trx
        .insertInto("work_embedding_consent")
        .values({ work_id: workId, granted_by: actor, revoked_by: null, revoked_at: null })
        .onConflict((oc) => oc.column("work_id").doUpdateSet({ granted_by: actor, granted_at: sql`now()`, revoked_by: null, revoked_at: null }))
        .execute();
      return;
    }
    await trx.updateTable("work_embedding_consent").set({ revoked_by: actor, revoked_at: sql`now()` }).where("work_id", "=", workId).where("revoked_at", "is", null).execute();
    await trx.deleteFrom("block_embedding").where("work_id", "=", workId).execute();
  });
}

/** Index reservations of this site not yet released. */
async function heldUsd(db: Db): Promise<number> {
  const row = await db
    .selectFrom("world_index_reservation")
    .select(sql<string>`coalesce(sum(usd), 0)`.as("usd"))
    .where("site", "=", siteOf())
    .executeTakeFirstOrThrow();
  return Number(row.usd);
}

/**
 * What the index has spent or may still spend against its own ceiling: every index call in model_call for this site (a call
 * whose cost was not recorded counts at its worst case), plus the reservations not yet released.
 */
export async function indexSpendUsd(db: Db): Promise<number> {
  const s = siteOf();
  let ledger = db.selectFrom("model_call").select(sql<string>`coalesce(sum(coalesce(cost_usd, ${EMBED_MAX_USD}::numeric)), 0)`.as("usd")).where("stage", "=", INDEX_STAGE);
  if (s) ledger = ledger.where("site", "=", s);
  return Number((await ledger.executeTakeFirstOrThrow()).usd) + (await heldUsd(db));
}

/** Paragraphs of a work with no vector for this model, or a stale one. */
function pendingIn(db: Db, workId: string) {
  return db
    .selectFrom("block")
    .leftJoin("block_embedding", (j) => j.onRef("block_embedding.block_id", "=", "block.id").on("block_embedding.model", "=", EMBEDDING_MODEL))
    .where("block.work_id", "=", workId)
    .where("block.kind", "=", "paragraph")
    .where("block.address", "is not", null)
    .where((eb) => eb.or([eb("block_embedding.block_id", "is", null), eb("block_embedding.sha256", "<>", eb.ref("block.sha256"))]));
}

interface Pending {
  id: string;
  text: string;
  sha256: string;
}

/** The next paragraphs to embed, whose texts fit one request. */
async function nextBatch(db: Db, workId: string): Promise<Pending[]> {
  const rows = await pendingIn(db, workId).select(["block.id", "block.text", "block.sha256"]).orderBy("block.position").limit(EMBED_LIMITS.texts).execute();
  const batch: Pending[] = [];
  let bytes = 0;
  for (const r of rows) {
    const text = cutToBytes(r.text, EMBED_LIMITS.textBytes);
    bytes += Buffer.byteLength(text, "utf8");
    if (bytes > EMBED_LIMITS.requestBytes) break;
    batch.push({ id: r.id, text, sha256: r.sha256 });
  }
  return batch;
}

async function pendingCount(db: Db, workId: string): Promise<number> {
  const row = await pendingIn(db, workId).select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow();
  return Number(row.n);
}

async function store(db: Db, workId: string, batch: Pending[], vectors: number[][]) {
  await db
    .insertInto("block_embedding")
    .values(batch.map((b, i) => ({ block_id: b.id, work_id: workId, model: EMBEDDING_MODEL, sha256: b.sha256, embedding: vector(vectors[i]) })))
    .onConflict((oc) => oc.columns(["block_id", "model"]).doUpdateSet({ sha256: sql`excluded.sha256`, embedding: sql`excluded.embedding`, created_at: sql`now()` }))
    .execute();
}

/**
 * Reserves one request's worst case, if the index ceiling and the site's monthly cap both still hold it, under the lock every
 * monthly admission takes. The monthly figure is the site's spend this month (a call with no recorded cost counts at its worst
 * case), plus every reservation, story and index alike. The reservation commits before the lock is released. Null when a limit
 * would be passed, and nothing is reserved.
 */
export async function reserveRequest(db: Db, workId: string, cap: number, monthly: number): Promise<string | null> {
  return withAdvisoryLock(db, SITE_SPEND_LOCK, { wait: true }, async (trx) => {
    if ((await indexSpendUsd(trx)) + EMBED_MAX_USD > cap) return null;
    if ((await siteSpend(trx, "month")) + (await reservedSpend(trx)) + EMBED_MAX_USD > monthly) return null;
    const id = randomUUID();
    await trx.insertInto("world_index_reservation").values({ id, work_id: workId, usd: EMBED_MAX_USD.toFixed(6), site: siteOf() }).execute();
    return id;
  });
}

type Step =
  | { status: "stored"; count: number }
  | { status: "done" | "no_consent" | "capped" }
  | { status: "failed"; error: string }
  | { status: "unrecorded"; error: string };

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * One request, in a transaction holding a shared lock on the work's consent: the consent is read, the request reserved under
 * both ceilings and committed before it is sent, and the vectors stored before the lock is released.
 */
async function step(db: Db, workId: string, cap: number, monthly: number): Promise<Step> {
  return db.transaction().execute(async (trx): Promise<Step> => {
    const consent = await trx.selectFrom("work_embedding_consent").select("revoked_at").where("work_id", "=", workId).forShare().executeTakeFirst();
    if (!consent || consent.revoked_at !== null) return { status: "no_consent" };
    const batch = await nextBatch(trx, workId);
    if (!batch.length) return { status: "done" };
    const reservation = await reserveRequest(db, workId, cap, monthly);
    if (reservation === null) return { status: "capped" };
    let vectors: number[][] | null;
    try {
      vectors = await embedTexts(db, batch.map((b) => b.text), `world-index/${workId}`, AbortSignal.timeout(REQUEST_MS), { stage: INDEX_STAGE, promptId: "world.index" });
    } catch (e) {
      // Thrown after a send, or before one, with no usage row to show which: the reservation stays and counts.
      return { status: "unrecorded", error: messageOf(e) };
    }
    // embedTexts returned, so every attempt's usage row is written, and the ledger now holds this request's cost.
    await db.deleteFrom("world_index_reservation").where("id", "=", reservation).execute();
    if (!vectors) return { status: "failed", error: (await lastErrorOf(db, workId)) ?? "the embedding service did not answer" };
    await store(trx, workId, batch, vectors);
    await trx.deleteFrom("world_index_failure").where("work_id", "=", workId).execute();
    return { status: "stored", count: batch.length };
  });
}

async function lastErrorOf(db: Db, workId: string): Promise<string | null> {
  const row = await db
    .selectFrom("model_call")
    .select("error")
    .where("unit", "=", `world-index/${workId}`)
    .where("error", "is not", null)
    .orderBy("created_at", "desc")
    .limit(1)
    .executeTakeFirst();
  return row?.error ?? null;
}

/** The stop a failed request leaves: no further request is sent until an operator clears it with retryFailed. */
async function recordFailure(db: Db, workId: string, lastError: string): Promise<string> {
  await db
    .insertInto("world_index_failure")
    .values({ work_id: workId, failures: 1, last_error: lastError })
    .onConflict((oc) => oc.column("work_id").doUpdateSet({ failures: sql`world_index_failure.failures + 1`, last_error: lastError, updated_at: sql`now()` }))
    .execute();
  return lastError;
}

export type IndexStatus = "done" | "paused" | "capped" | "failed" | "unrecorded" | "refused" | "no_consent" | "busy";
export interface IndexRun {
  status: IndexStatus;
  /** Paragraphs embedded by this run. */
  indexed: number;
  /** What the index has spent or reserved, against its ceiling, for this site. */
  spentUsd: number;
  /** Paragraphs of the work still to embed. */
  remaining: number;
  /** Why a run did not finish, for a person to act on. */
  error?: string;
}

const STOPPED =
  "Indexing of this book is stopped. An operator fixes the cause and runs again with --retry-failed, which sends one request; a further failure stops it again.";

/**
 * Embeds the paragraphs of one work that have no current vector, a request at a time: at most `maxRequests` of them, never one
 * the ceilings cannot cover, and never another after a request has failed, until an operator runs again with retryFailed (which
 * sends one request). Refuses to run at all when SPEND_SITE is not set (spend must be attributable) or STORY_MONTHLY_USD is not
 * set (the site's monthly cap must be enforceable). Resumable: the ledger, the reservations and the failure mark live in the
 * database. One run at a time, across processes.
 */
export async function indexWork(
  db: Db,
  workId: string,
  { capUsd = WORLD_INDEX_CAP_USD, maxRequests = Infinity, retryFailed = false }: { capUsd?: number; maxRequests?: number; retryFailed?: boolean } = {},
): Promise<IndexRun> {
  const cap = Math.min(capUsd, WORLD_INDEX_CAP_USD);
  const monthly = limitFromEnv("STORY_MONTHLY_USD");
  const remaining = await pendingCount(db, workId);
  if (!process.env.SPEND_SITE) {
    return { status: "refused", indexed: 0, spentUsd: await indexSpendUsd(db), remaining, error: "SPEND_SITE is not set, so the spend cannot be attributed to a site. No request was sent." };
  }
  if (monthly === null) {
    return { status: "refused", indexed: 0, spentUsd: await indexSpendUsd(db), remaining, error: "STORY_MONTHLY_USD is not set, so the site's monthly cap cannot be enforced. No request was sent." };
  }
  if (retryFailed) await db.deleteFrom("world_index_failure").where("work_id", "=", workId).execute();
  const outcome = await withAdvisoryLock(db, INDEX_LOCK, { wait: false }, async (): Promise<Omit<IndexRun, "spentUsd" | "remaining">> => {
    let indexed = 0;
    for (let requests = 0; ; requests++) {
      if (requests >= maxRequests) return { status: "paused", indexed };
      const stuck = await db.selectFrom("world_index_failure").select("work_id").where("work_id", "=", workId).executeTakeFirst();
      if (stuck) return { status: "failed", indexed, error: STOPPED };
      const next = await step(db, workId, cap, monthly);
      if (next.status === "failed" || next.status === "unrecorded") {
        const message = next.status === "unrecorded" ? `The cost of a request could not be recorded (${next.error}); its worst case stays reserved. Check the ledger first.` : next.error;
        await recordFailure(db, workId, message);
        return { status: next.status, indexed, error: `${message} ${STOPPED}` };
      }
      if (next.status === "capped") return { status: "capped", indexed, error: "The next request would pass the index ceiling or the site's monthly cap." };
      if (next.status !== "stored") return { status: next.status, indexed };
      indexed += next.count;
    }
  });
  const spentUsd = await indexSpendUsd(db);
  const left = await pendingCount(db, workId);
  return outcome ? { ...outcome, spentUsd, remaining: left } : { status: "busy", indexed: 0, spentUsd, remaining: left };
}

/** The paragraphs a search may read in one world: of works allowed, with a current vector for this model, before the cutoff. */
function indexedIn(db: Db, worldId: string, cutoff: Cutoff) {
  let q = db
    .selectFrom("block_embedding")
    .innerJoin("block", "block.id", "block_embedding.block_id")
    .innerJoin("world_source", "world_source.work_id", "block.work_id")
    .innerJoin("work_embedding_consent", "work_embedding_consent.work_id", "block.work_id")
    .where("world_source.world_id", "=", worldId)
    .where("work_embedding_consent.revoked_at", "is", null)
    .where("block_embedding.model", "=", EMBEDDING_MODEL)
    .where(sql<boolean>`block_embedding.sha256 = block.sha256`)
    .where("block.kind", "=", "paragraph")
    .where("block.address", "is not", null);
  if (cutoff) q = q.where(sql<boolean>`(world_source.in_world_order, block.position) <= (${cutoff.work}, ${cutoff.position})`);
  return q;
}

/** Whether a search has anything to rank: checked before the query is sent to the embedding service. */
export async function hasIndex(db: Db, worldId: string, cutoff: Cutoff): Promise<boolean> {
  return !!(await indexedIn(db, worldId, cutoff).select("block_embedding.block_id").limit(1).executeTakeFirst());
}

export interface Nearest {
  address: string;
  text: string;
  similarity: number;
}

/** The paragraphs of a world nearest a query's vector, most similar first, with at least SIMILAR_MIN similarity. */
export async function nearestPassages(db: Db, worldId: string, query: number[], cutoff: Cutoff, limit = NEAREST): Promise<Nearest[]> {
  const v = vector(query);
  const rows = await indexedIn(db, worldId, cutoff)
    .select(["block.address", "block.text", sql<number>`1 - (block_embedding.embedding <=> ${v}::vector)`.as("similarity")])
    .orderBy(sql`block_embedding.embedding <=> ${v}::vector`)
    .limit(limit)
    .execute();
  return rows.flatMap((r) => (r.address && Number(r.similarity) >= SIMILAR_MIN ? [{ address: r.address, text: r.text, similarity: Number(r.similarity) }] : []));
}

export interface Source {
  id: string;
  title: string;
  ownerId: string | null;
  allowed: boolean;
  indexed: number;
  paragraphs: number;
}

/** The books of a world, in order, with whether each is allowed and how much of it is indexed. */
export async function sourcesOf(db: Db, worldId: string): Promise<Source[]> {
  const rows = await db
    .selectFrom("world_source")
    .innerJoin("work", "work.id", "world_source.work_id")
    .leftJoin("work_embedding_consent", "work_embedding_consent.work_id", "work.id")
    .select([
      "work.id",
      "work.title",
      "work.owner_id",
      "work_embedding_consent.work_id as consent",
      "work_embedding_consent.revoked_at",
      sql<string>`(select count(*) from block_embedding e where e.work_id = work.id and e.model = ${EMBEDDING_MODEL})`.as("indexed"),
      sql<string>`(select count(*) from block b where b.work_id = work.id and b.kind = 'paragraph' and b.address is not null)`.as("paragraphs"),
    ])
    .where("world_source.world_id", "=", worldId)
    .orderBy("world_source.in_world_order")
    .execute();
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    ownerId: r.owner_id,
    allowed: r.consent !== null && r.revoked_at === null,
    indexed: Number(r.indexed),
    paragraphs: Number(r.paragraphs),
  }));
}

/** Releases a reservation that is no longer needed: a request whose usage row is written, or an operator's clearing after a checked ledger. */
export async function releaseRequest(db: Db, reservation: string) {
  await db.deleteFrom("world_index_reservation").where("id", "=", reservation).execute();
}
