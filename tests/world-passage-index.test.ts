import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { worldLens, worldSearch, type WorldView } from "@/src/agents/tools/world";
import type { Db } from "@/src/db";
import { setSourceIndexing } from "@/app/worlds/passage-index-actions";
import { consentOf, hasIndex, indexSpendUsd, indexWork, nearestPassages, releaseRequest, reserveRequest, setConsent, sourcesOf, WORLD_INDEX_CAP_USD } from "@/src/world/passage-index";
import { INDEX_UNKNOWN_CALL_USD, reservedSpend, reserveSiteSpend, siteSpend } from "@/src/llm/spend";
import { EMBED_MAX_USD } from "@/src/story/memory/embed";
import { createTestDb } from "./test-db";
import { buildWorld, BOOK, part } from "./world-fixture";
import { confirmFixtureBook } from "./rights-fixture";
import ledgerFixture from "./fixtures/ar-grounding-cases.json";
import { ingestBook } from "@/src/corpus/store";
import { applyEdits } from "@/src/world/edits";

// The embedding service is replaced by hand-set vectors: one dimension per concept, so a passage about the ledger is near a
// query about money. These tests prove the path (consent, cut, ordering, ceilings, monthly admission, reservations, failure
// stop, fallback, resume). They do NOT measure retrieval or ranking quality: no live eval runs here, and no quality claim rests
// on them.
const fake = vi.hoisted(() => {
  const CONCEPTS = [/ledger|owe|money|coin/i, /sea|sail|ship|gull|harbour/i, /door|house|hearth|cottage/i];
  const vectorOf = (text: string) => {
    const v = new Array<number>(1536).fill(0);
    CONCEPTS.forEach((re, i) => (v[i] = re.test(text) ? 1 : 0));
    v[CONCEPTS.length] = 0.1;
    const norm = Math.hypot(...v);
    return v.map((x) => x / norm);
  };
  return {
    vectorOf,
    calls: [] as string[],
    attempts: 0,
    tokens: 1000,
    fail: false,
    labelled: null as null | Map<string, number[]>,
    beforeEmbed: null as null | (() => void | Promise<void>),
    reader: null as null | Record<string, unknown>,
    db: null as null | Db,
  };
});

vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  embedMany: async ({ values }: { values: string[] }) => {
    fake.attempts++;
    await fake.beforeEmbed?.();
    if (fake.fail) throw new Error("the embedding service is down");
    fake.calls.push(...values);
    return { embeddings: values.map((text) => fake.labelled?.get(text) ?? fake.vectorOf(text)), usage: { tokens: fake.tokens } };
  },
}));
vi.mock("@/src/identity/reader", async (original) => ({ ...(await original<typeof import("@/src/identity/reader")>()), currentReader: async () => fake.reader }));
vi.mock("@/src/viewer/queries", async (original) => ({ ...(await original<typeof import("@/src/viewer/queries")>()), viewerDb: () => fake.db! }));
vi.mock("next/cache", async (original) => ({ ...(await original<typeof import("next/cache")>()), refresh: () => {} }));

// Shares no word with the book, so any passage found for it came from its meaning.
const QUERY = "money obligations";
const passageRefs = (r: unknown) => ((r as { items?: { kind: string; ref: string }[] }).items ?? []).filter((h) => h.kind === "passage").map((h) => h.ref);
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The environment a spawned tool gets: this machine's test database, and nothing that points the driver elsewhere. */
const cliEnv = (url: string, extra: Record<string, string | undefined> = {}): NodeJS.ProcessEnv => {
  const env: Record<string, string | undefined> = { ...process.env, DATABASE_URL: url };
  for (const name of ["CLOUD_DATABASE_URL", "PGHOST", "PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE"]) delete env[name];
  return { ...env, ...extra } as NodeJS.ProcessEnv;
};

async function ledgerRow(db: Db, usd: number | null, site: string | null = "site-a") {
  return db
    .insertInto("model_call")
    .values({ id: randomUUID(), stage: "world-index", prompt_id: "world.index", prompt_version: 1, provider: "openai", model: "text-embedding-3-small", settings: "{}", request_sha256: randomUUID(), request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: usd === null ? null : usd.toFixed(6), site })
    .returning("id")
    .executeTakeFirstOrThrow();
}

describe("semantic passage path (deterministic stand-in vectors, no quality claim)", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  let workId: string;
  let full: WorldView;
  let early: WorldView;
  let asHarrow: WorldView;
  let ledgerRefs: Set<string>;

  beforeAll(async () => {
    process.env.OPENAI_API_KEY = "test-key";
    process.env.WORLD_EDITING = "on";
    process.env.STORY_MONTHLY_USD = "100";
    process.env.SPEND_SITE = "site-a";
    ({ db, drop } = await createTestDb());
    fake.db = db;
    const w = await buildWorld(db);
    worldId = w.worldId;
    workId = (await db.selectFrom("world_source").select("work_id").where("world_id", "=", worldId).executeTakeFirstOrThrow()).work_id;
    await db
      .insertInto("auth_user")
      .values([
        { id: "author-a", name: "Author A", email: "a@example.test", role: "author" },
        { id: "author-b", name: "Author B", email: "b@example.test", role: "author" },
      ])
      .execute();
    await db.updateTable("work").set({ owner_id: "author-a" }).where("id", "=", workId).execute();
    // `semantic` is what an author-side run sets; the reader and knower views below must not send even with it.
    full = { worldId, seq: w.seq, semantic: true };
    early = { ...full, asOf: part(1) };
    asHarrow = { ...full, knower: w.id.harrow };
    const paragraphs = await db.selectFrom("block").select(["address", "text"]).where("work_id", "=", workId).where("kind", "=", "paragraph").execute();
    ledgerRefs = new Set(paragraphs.filter((p) => /ledger|owe|money|coin/i.test(p.text)).map((p) => p.address!));
    expect(ledgerRefs.size).toBeGreaterThan(1);
  });
  afterAll(async () => drop());

  it("sends nothing and finds words only while the book is not allowed", async () => {
    fake.calls.length = 0;
    expect(passageRefs(await worldSearch(db, full, QUERY))).toEqual([]);
    expect(fake.calls).toEqual([]);
    await setConsent(db, workId, true, "author-a");
    expect(await hasIndex(db, worldId, null)).toBe(false);
    expect(passageRefs(await worldSearch(db, full, QUERY))).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it("indexes an allowed book under its own stage, then finds its passages by meaning", async () => {
    const run = await indexWork(db, workId);
    expect(run).toMatchObject({ status: "done", remaining: 0 });
    expect(run.indexed).toBeGreaterThan(0);
    const rows = await db.selectFrom("model_call").select(["stage", "prompt_id"]).where("stage", "=", "world-index").execute();
    expect(rows.every((r) => r.prompt_id === "world.index")).toBe(true);

    fake.calls.length = 0;
    const refs = passageRefs(await worldSearch(db, full, QUERY));
    expect(refs.length).toBeGreaterThan(0);
    expect(refs.every((r) => ledgerRefs.has(r))).toBe(true);
    expect(fake.calls).toEqual([QUERY]);
    expect((await db.selectFrom("model_call").select("stage").where("stage", "=", "world-search").execute()).length).toBe(1);
  });

  it("sends a query only from an author-side view that sets semantic", async () => {
    fake.calls.length = 0;
    expect(passageRefs(await worldSearch(db, { worldId, seq: full.seq }, QUERY))).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it("applies the view's cut before ranking: a passage after asOf is not returned", async () => {
    const refs = passageRefs(await worldSearch(db, early, QUERY));
    expect(refs.every((r) => r.startsWith(`${BOOK}/1/`))).toBe(true);
    const all = passageRefs(await worldSearch(db, full, QUERY, 20));
    expect(all.some((r) => !r.startsWith(`${BOOK}/1/`))).toBe(true);
  });

  it("sends no query and reads no passage for a knower who may not read the book", async () => {
    fake.calls.length = 0;
    expect(passageRefs(await worldSearch(db, asHarrow, QUERY))).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it("keeps a world's index to its own works: another world sees none of it", async () => {
    const other = randomUUID();
    await db.insertInto("world").values({ id: other, name: "Elsewhere" }).execute();
    expect(await hasIndex(db, other, null)).toBe(false);
    expect(await nearestPassages(db, other, fake.vectorOf(QUERY), null)).toEqual([]);
    expect(await nearestPassages(db, worldId, fake.vectorOf(QUERY), null)).not.toEqual([]);
  });

  it("falls back to words when the embedding service fails, without an error", async () => {
    fake.fail = true;
    try {
      expect(passageRefs(await worldSearch(db, full, "ledger")).length).toBeGreaterThan(0);
      expect(passageRefs(await worldSearch(db, full, QUERY))).toEqual([]);
    } finally {
      fake.fail = false;
    }
  });

  it("falls back to words when the index table is missing, instead of failing the search", async () => {
    await sql`alter table block_embedding rename to block_embedding_off`.execute(db);
    try {
      expect(passageRefs(await worldSearch(db, full, "ledger")).length).toBeGreaterThan(0);
      expect(passageRefs(await worldSearch(db, full, QUERY))).toEqual([]);
    } finally {
      await sql`alter table block_embedding_off rename to block_embedding`.execute(db);
    }
  });

  it("allows only the book's owner, and revokes for the owner or the superadmin", async () => {
    await setConsent(db, workId, false, "author-a");
    fake.reader = { id: "author-b", kind: "user", isAuthor: true, isSuperadmin: false, canBuildOnSiteKeys: false };
    await setSourceIndexing(workId, true);
    expect(await consentOf(db, workId)).toBe(false);
    fake.reader = { id: "reader-c", kind: "user", isAuthor: false, isSuperadmin: false, canBuildOnSiteKeys: false };
    await setSourceIndexing(workId, true);
    expect(await consentOf(db, workId)).toBe(false);
    fake.reader = null;
    await setSourceIndexing(workId, true);
    expect(await consentOf(db, workId)).toBe(false);
    // The superadmin may not allow a book that is not theirs.
    fake.reader = { id: "owner", kind: "user", isAuthor: true, isSuperadmin: true, canBuildOnSiteKeys: true };
    await setSourceIndexing(workId, true);
    expect(await consentOf(db, workId)).toBe(false);

    fake.reader = { id: "author-a", kind: "user", isAuthor: true, isSuperadmin: false, canBuildOnSiteKeys: false };
    await setSourceIndexing(workId, true);
    const row = await db.selectFrom("work_embedding_consent").select(["granted_by", "revoked_at"]).where("work_id", "=", workId).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ granted_by: "author-a", revoked_at: null });
    fake.reader = { id: "owner", kind: "user", isAuthor: true, isSuperadmin: true, canBuildOnSiteKeys: true };
    await setSourceIndexing(workId, false);
    expect(await consentOf(db, workId)).toBe(false);
    fake.reader = null;
  });

  it("revoking deletes the book's vectors and stops every read of them", async () => {
    await setConsent(db, workId, true, "author-a");
    expect(await indexWork(db, workId)).toMatchObject({ status: "done" });
    expect(passageRefs(await worldSearch(db, full, QUERY)).length).toBeGreaterThan(0);

    await setConsent(db, workId, false, "owner");
    expect(await db.selectFrom("block_embedding").select("block_id").where("work_id", "=", workId).execute()).toEqual([]);
    fake.calls.length = 0;
    expect(passageRefs(await worldSearch(db, full, QUERY))).toEqual([]);
    expect(fake.calls).toEqual([]);
    expect(await indexWork(db, workId)).toMatchObject({ status: "no_consent", indexed: 0 });
    expect(fake.calls).toEqual([]);
  });

  it("shows each world's books with their allowed state and indexed count", async () => {
    await setConsent(db, workId, true, "author-a");
    const [source] = await sourcesOf(db, worldId);
    expect(source).toMatchObject({ id: workId, ownerId: "author-a", allowed: true, indexed: 0 });
    expect(source.paragraphs).toBeGreaterThan(0);
    await setConsent(db, workId, false, "author-a");
    expect(await sourcesOf(db, worldId)).toMatchObject([{ allowed: false, indexed: 0 }]);
  });
});

describe("index backfill: ceilings, monthly admission, reservations, failure stop, ordering, restart, CLI", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let url: string;
  let workId: string;
  let pendingTotal: number;

  /** Starts from a book with nothing stored, its consent on, and no failure mark. */
  async function fresh() {
    await setConsent(db, workId, false, "owner");
    await setConsent(db, workId, true, "author-a");
    await db.deleteFrom("world_index_failure").where("work_id", "=", workId).execute();
    fake.calls.length = 0;
    fake.attempts = 0;
  }

  beforeAll(async () => {
    process.env.OPENAI_API_KEY = "test-key";
    process.env.STORY_MONTHLY_USD = "100";
    process.env.SPEND_SITE = "site-a";
    ({ db, drop, url } = await createTestDb());
    fake.db = db;
    const w = await buildWorld(db);
    workId = (await db.selectFrom("world_source").select("work_id").where("world_id", "=", w.worldId).executeTakeFirstOrThrow()).work_id;
    const counted = await db.selectFrom("block").select((eb) => eb.fn.countAll<string>().as("n")).where("work_id", "=", workId).where("kind", "=", "paragraph").where("address", "is not", null).executeTakeFirstOrThrow();
    pendingTotal = Number(counted.n);
    await setConsent(db, workId, true, "author-a");
  });
  afterAll(async () => drop());

  it("the unrecorded-cost worst case is the figure embed.ts reserves for one request", () => {
    expect(INDEX_UNKNOWN_CALL_USD).toBeCloseTo(EMBED_MAX_USD, 12);
  });

  it("never starts a request the ceiling cannot cover, whatever cap is asked for", async () => {
    fake.calls.length = 0;
    expect(await indexWork(db, workId, { capUsd: 0.005 })).toMatchObject({ status: "capped", indexed: 0 });
    expect(fake.calls).toEqual([]);

    const row = await ledgerRow(db, 4.995);
    expect(await indexWork(db, workId, { capUsd: 1000 })).toMatchObject({ status: "capped", indexed: 0 });
    expect(fake.calls).toEqual([]);
    await db.deleteFrom("model_call").where("id", "=", row.id).execute();
  });

  it("counts a request in flight, or left by a crashed run, against the ceiling before it is sent", async () => {
    const reservation = randomUUID();
    await db.insertInto("world_index_reservation").values({ id: reservation, work_id: workId, usd: "4.995000", site: "site-a" }).execute();
    fake.calls.length = 0;
    expect(await indexWork(db, workId)).toMatchObject({ status: "capped" });
    expect(fake.calls).toEqual([]);
    await db.deleteFrom("world_index_reservation").where("id", "=", reservation).execute();
  });

  it("refuses to run without SPEND_SITE, so no spend goes unattributed", async () => {
    await fresh();
    delete process.env.SPEND_SITE;
    try {
      expect(await indexWork(db, workId)).toMatchObject({ status: "refused", error: expect.stringContaining("SPEND_SITE") });
    } finally {
      process.env.SPEND_SITE = "site-a";
    }
    expect(fake.calls).toEqual([]);
    expect(await db.selectFrom("world_index_reservation").select("id").execute()).toEqual([]);
  });

  it("refuses to run when the site's monthly cap is not set, and sends nothing", async () => {
    await fresh();
    delete process.env.STORY_MONTHLY_USD;
    try {
      expect(await indexWork(db, workId)).toMatchObject({ status: "refused", indexed: 0, error: expect.stringContaining("STORY_MONTHLY_USD") });
    } finally {
      process.env.STORY_MONTHLY_USD = "100";
    }
    expect(fake.calls).toEqual([]);
  });

  it("stops before the site's monthly cap would be passed", async () => {
    await fresh();
    process.env.STORY_MONTHLY_USD = "0.001";
    try {
      expect(await indexWork(db, workId)).toMatchObject({ status: "capped", indexed: 0 });
    } finally {
      process.env.STORY_MONTHLY_USD = "100";
    }
    expect(fake.calls).toEqual([]);
  });

  it("counts a request whose cost was not recorded at its worst case in the monthly cap", async () => {
    await fresh();
    const base = (await siteSpend(db, "month")) + (await reservedSpend(db));
    process.env.STORY_MONTHLY_USD = String(base + 0.01);
    try {
      const unknown = await ledgerRow(db, null);
      expect(await indexWork(db, workId, { maxRequests: 1 })).toMatchObject({ status: "capped", indexed: 0 });
      await db.deleteFrom("model_call").where("id", "=", unknown.id).execute();
      expect(await indexWork(db, workId, { maxRequests: 1 })).toMatchObject({ status: "paused" });
    } finally {
      process.env.STORY_MONTHLY_USD = "100";
    }
  });

  it("counts only this site's ledger rows against its ceiling", async () => {
    await fresh();
    const other = await ledgerRow(db, 4.995, "site-b");
    try {
      expect(await indexWork(db, workId, { maxRequests: 1 })).toMatchObject({ status: "paused" });
    } finally {
      await db.deleteFrom("model_call").where("id", "=", other.id).execute();
    }
  });

  it("story and index admissions, in either order and concurrently, cannot both fit under the monthly cap", async () => {
    await fresh();
    const base = (await siteSpend(db, "month")) + (await reservedSpend(db));
    // Fits one of a 0.006 story hold or a 0.008 index hold, never both.
    const limit = base + 0.01;
    const story = () => reserveSiteSpend(db, 0.006, { dailyUsd: null, monthlyUsd: limit });
    const index = () => reserveRequest(db, workId, WORLD_INDEX_CAP_USD, limit);

    const storyFirst = await story();
    expect(storyFirst).not.toBeNull();
    expect(await index()).toBeNull();
    await storyFirst!();

    const indexFirst = await index();
    expect(indexFirst).not.toBeNull();
    expect(await story()).toBeNull();
    await releaseRequest(db, indexFirst!);

    for (let round = 0; round < 3; round++) {
      const [s, i] = await Promise.all([story(), index()]);
      expect([s, i].filter((x) => x !== null)).toHaveLength(1);
      if (s) await s();
      if (i) await releaseRequest(db, i);
      const [i2, s2] = await Promise.all([index(), story()]);
      expect([i2, s2].filter((x) => x !== null)).toHaveLength(1);
      if (i2) await releaseRequest(db, i2);
      if (s2) await s2();
    }
    expect(await db.selectFrom("world_index_reservation").select("id").execute()).toEqual([]);
  });

  it("releases a failed request's reservation once its usage rows are written, and still counts their cost", async () => {
    await fresh();
    fake.fail = true;
    try {
      expect(await indexWork(db, workId)).toMatchObject({ status: "failed", indexed: 0 });
    } finally {
      fake.fail = false;
    }
    expect(await db.selectFrom("world_index_reservation").select("id").execute()).toEqual([]);
    expect(await indexSpendUsd(db)).toBeGreaterThanOrEqual(0.008);
  });

  it("stops at the first failed batch: no request is sent until a retry, which sends exactly one", async () => {
    await fresh();
    fake.fail = true;
    try {
      const failed = await indexWork(db, workId);
      expect(failed).toMatchObject({ status: "failed", error: expect.stringContaining("down") });
      expect(failed.error).toContain("--retry-failed");
    } finally {
      fake.fail = false;
    }
    const attemptsAfterFailure = fake.attempts;
    expect(await indexWork(db, workId)).toMatchObject({ status: "failed" });
    expect(fake.attempts).toBe(attemptsAfterFailure);

    fake.fail = true;
    try {
      expect(await indexWork(db, workId, { retryFailed: true })).toMatchObject({ status: "failed" });
    } finally {
      fake.fail = false;
    }
    // One request is two attempts (embedTexts retries once); a retry is one request, never a loop.
    expect(fake.attempts - attemptsAfterFailure).toBe(2);
    expect(await indexWork(db, workId)).toMatchObject({ status: "failed" });
    expect(fake.attempts - attemptsAfterFailure).toBe(2);
  });

  it("keeps a reservation when its usage row cannot be written, and reports it for the operator", async () => {
    await fresh();
    await sql`create or replace function fail_index_ledger() returns trigger language plpgsql as $$ begin raise exception 'ledger unavailable'; end $$`.execute(db);
    await sql`create trigger fail_index_ledger before insert on model_call for each row when (new.stage = 'world-index') execute function fail_index_ledger()`.execute(db);
    try {
      const run = await indexWork(db, workId);
      expect(run).toMatchObject({ status: "unrecorded", error: expect.stringContaining("ledger unavailable") });
      const held = await db.selectFrom("world_index_reservation").select(["work_id", "usd"]).where("work_id", "=", workId).execute();
      expect(held).toHaveLength(1);
      expect(await indexSpendUsd(db)).toBeGreaterThanOrEqual(0.008);
    } finally {
      await sql`drop trigger fail_index_ledger on model_call`.execute(db);
      await sql`drop function fail_index_ledger()`.execute(db);
    }
    // The operator checks the ledger, clears the reservation it can account for, and retries.
    await db.deleteFrom("world_index_reservation").where("work_id", "=", workId).execute();
    expect(await indexWork(db, workId, { retryFailed: true })).toMatchObject({ status: "done" });
  });

  it("keeps a reservation when its book is deleted, so the deletion cannot release spend", async () => {
    const throwaway = randomUUID();
    await sql`insert into work (id, slug, title, file_sha256, rights_basis, report) values (${throwaway}, ${`throwaway-${throwaway}`}, 'x', ${throwaway}, 'public_domain_us', '{}'::jsonb)`.execute(db);
    const reservation = randomUUID();
    await db.insertInto("world_index_reservation").values({ id: reservation, work_id: throwaway, usd: "4.995000", site: "site-a" }).execute();
    await sql`delete from work where id = ${throwaway}`.execute(db);
    expect(await db.selectFrom("world_index_reservation").select("id").where("id", "=", reservation).execute()).toHaveLength(1);
    expect(await indexSpendUsd(db)).toBeGreaterThanOrEqual(4.995);
    await db.deleteFrom("world_index_reservation").where("id", "=", reservation).execute();
  });

  it("pauses at its request bound, then resumes where it stopped", async () => {
    await fresh();
    expect(await indexWork(db, workId, { maxRequests: 0 })).toMatchObject({ status: "paused", indexed: 0, remaining: pendingTotal });
    expect(fake.calls).toEqual([]);
    expect(await indexWork(db, workId)).toMatchObject({ status: "done", indexed: pendingTotal, remaining: 0 });
    const sent = fake.calls.length;
    expect(sent).toBeGreaterThan(0);
    expect(await indexWork(db, workId)).toMatchObject({ status: "done", indexed: 0 });
    expect(fake.calls.length).toBe(sent);
  });

  it("sends nothing once a revocation has committed", async () => {
    await setConsent(db, workId, false, "owner");
    fake.calls.length = 0;
    expect(await indexWork(db, workId)).toMatchObject({ status: "no_consent", indexed: 0 });
    expect(fake.calls).toEqual([]);
  });

  it("holds a revocation back while a send is in flight, then deletes what the send stored", async () => {
    await fresh();
    const inSend = deferred();
    const release = deferred();
    fake.beforeEmbed = async () => {
      inSend.resolve();
      await release.promise;
    };
    try {
      const indexing = indexWork(db, workId);
      await inSend.promise;
      let committed = false;
      const revoking = setConsent(db, workId, false, "owner").then(() => {
        committed = true;
      });
      await pause(300);
      expect(committed).toBe(false);
      expect(await consentOf(db, workId)).toBe(true);
      release.resolve();
      expect((await indexing).indexed).toBeGreaterThan(0);
      await revoking;
    } finally {
      fake.beforeEmbed = null;
    }
    expect(await db.selectFrom("block_embedding").select("block_id").where("work_id", "=", workId).execute()).toEqual([]);
    expect(await consentOf(db, workId)).toBe(false);
  });

  it("refuses a second run while one holds the index, so two runs never send at once", async () => {
    await fresh();
    const inSend = deferred();
    const release = deferred();
    fake.beforeEmbed = async () => {
      inSend.resolve();
      await release.promise;
    };
    try {
      const first = indexWork(db, workId);
      await inSend.promise;
      expect(await indexWork(db, workId)).toMatchObject({ status: "busy", indexed: 0 });
      release.resolve();
      expect(await first).toMatchObject({ status: "done" });
    } finally {
      fake.beforeEmbed = null;
    }
  });

  it("the ledger alone blocks a run once it holds the ceiling, across a restart", async () => {
    await fresh();
    fake.tokens = 250_000_000;
    try {
      const row = await ledgerRow(db, WORLD_INDEX_CAP_USD);
      expect(await indexWork(db, workId)).toMatchObject({ status: "capped" });
      expect(fake.calls.length).toBe(0);
      await db.deleteFrom("model_call").where("id", "=", row.id).execute();
    } finally {
      fake.tokens = 1000;
    }
  });

  it("the command refuses an unknown flag, a missing book id, and prints help", () => {
    const unknown = spawnSync("npx", ["tsx", "scripts/world-index.ts", "--bogus", randomUUID()], { encoding: "utf8", env: cliEnv(url) });
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain("Unknown option");
    const missing = spawnSync("npx", ["tsx", "scripts/world-index.ts", "--max-requests", "5"], { encoding: "utf8", env: cliEnv(url) });
    expect(missing.status).toBe(2);
    expect(missing.stderr).toContain("Usage");
    const help = spawnSync("npx", ["tsx", "scripts/world-index.ts", "--help"], { encoding: "utf8", env: cliEnv(url) });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("--retry-failed");
  });

  it("the command refuses to run without SPEND_SITE, before it connects", () => {
    const run = spawnSync("npx", ["tsx", "scripts/world-index.ts", randomUUID()], { encoding: "utf8", env: cliEnv(url, { SPEND_SITE: "" }) });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("SPEND_SITE");
  });

  it("the command locks to the local database before anything else, so a malformed call never reaches a remote one", () => {
    const remote = "postgres://owner:secret@db.example.com:5432/eoo";
    const run = spawnSync("npx", ["tsx", "scripts/world-index.ts", "--bogus"], { encoding: "utf8", env: cliEnv(remote) });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("refusing to use");
    expect(run.stderr).not.toContain("Unknown option");
    expect(run.stderr).not.toContain("secret");
    expect(run.stdout).toBe("");
  });

  it("the command refuses the cloud's own URL, even on this machine, before it reads an argument", () => {
    const run = spawnSync("npx", ["tsx", "scripts/world-index.ts", "--bogus"], { encoding: "utf8", env: cliEnv(url, { CLOUD_DATABASE_URL: url }) });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("CLOUD_DATABASE_URL");
  });

  it("the command parses flags before the book id and runs the refusal path without sending", () => {
    const run = spawnSync("npx", ["tsx", "scripts/world-index.ts", "--max-requests", "5", randomUUID()], {
      encoding: "utf8",
      env: cliEnv(url, { STORY_MONTHLY_USD: "" }),
    });
    expect(run.status).toBe(1);
    expect(JSON.parse(run.stdout.trim())).toMatchObject({ status: "refused", indexed: 0 });
  });
});

type Ledger = {
  book: { title: string; chapters: { heading: string; paragraphs: { text: string }[] }[] };
  records: Record<"facts" | "events" | "knowledge", Record<string, { passages: string[] }>>;
  cases: { caseId: string; allowedPassages?: string[] }[];
};
const ledger = ledgerFixture as unknown as Ledger;

// Each topic is one dimension of a hand-set test vector, so a passage and a query on the same topic are near. This checks the
// comparison's plumbing and bookkeeping only; it says nothing about how an embedding model would rank this book.
describe("retrieval comparison on the labelled Ledger House: lexical, vector and combined at one top-k", () => {
  const SLUG = "the-ledger-house";
  const TOPICS = ["house", "ownership", "telling", "witness", "flood"];
  const TOPIC_OF: Record<string, string> = {
    [`${SLUG}/1/p1`]: "house",
    [`${SLUG}/1/p2`]: "ownership",
    [`${SLUG}/2/p1`]: "telling",
    [`${SLUG}/2/p2`]: "witness",
    [`${SLUG}/3/p1`]: "flood",
    [`${SLUG}/3/p2`]: "ownership",
  };
  const QUERIES = [
    { text: "who kept the books at the Ledger House", topic: "house", relevant: ledger.records.facts.lives.passages },
    { text: "someone else was the rightful owner", topic: "ownership", relevant: [...ledger.records.facts.claim.passages, ...ledger.records.knowledge.correction.passages] },
    { text: "the flood that lost the ledger in the cellar", topic: "flood", relevant: ledger.records.events.flood.passages },
    { text: "Ben saw Agnes take the book to the cellar", topic: "witness", relevant: ledger.records.knowledge.witness.passages },
  ];
  const PINS = [1, 2, 3];
  const CASE_OF_PIN: Record<number, string> = { 1: "C2-ADDR-BEFORE", 2: "C2-ADDR-AFTER", 3: "C2-ADDR-FINAL" };
  const MODES = ["lexical", "vector", "combined"] as const;
  type Mode = (typeof MODES)[number];
  const K = 2;

  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  let workId: string;
  let seq: number;
  let agnes: string;
  let labels: Map<string, number[]>;

  const topicVector = (topics: string[]) => {
    const v = new Array<number>(1536).fill(0);
    for (const t of topics) v[TOPICS.indexOf(t)] = 1;
    v[TOPICS.length] = 0.1;
    const norm = Math.hypot(...v);
    return v.map((x) => x / norm);
  };
  const pinOf = (pin: number) => `${SLUG}/${pin}`;
  const allowedAt = (pin: number) => new Set(ledger.cases.find((c) => c.caseId === CASE_OF_PIN[pin])!.allowedPassages);
  const searchRows = async () =>
    Number((await db.selectFrom("model_call").select((eb) => eb.fn.countAll<string>().as("n")).where("stage", "=", "world-search").executeTakeFirstOrThrow()).n);

  /** One search at a pin, timed. Vector reads the index with the query's vector directly, as a search does for its meaning. */
  async function retrieve(mode: Mode, query: string, pin: number, knower?: string) {
    const view: WorldView = { worldId, seq, asOf: pinOf(pin), knower, semantic: mode === "combined" };
    const rowsBefore = await searchRows();
    const callsBefore = fake.attempts;
    const started = performance.now();
    const passages =
      mode === "vector"
        ? (await nearestPassages(db, worldId, labels.get(query)!, (await worldLens(db, view)).limit, K)).map((h) => h.address)
        : passageRefs(await worldSearch(db, view, query, K));
    const ms = performance.now() - started;
    return { passages, ms, rows: (await searchRows()) - rowsBefore, calls: fake.attempts - callsBefore };
  }

  beforeAll(async () => {
    process.env.OPENAI_API_KEY = "test-key";
    process.env.WORLD_EDITING = "on";
    process.env.STORY_MONTHLY_USD = "100";
    process.env.SPEND_SITE = "site-a";
    ({ db, drop } = await createTestDb());
    const raw = [`# ${ledger.book.title}`, ...ledger.book.chapters.flatMap((c) => [`## ${c.heading}`, ...c.paragraphs.map((p) => p.text)])].join("\n\n");
    ({ workId } = await ingestBook(db, { raw, format: "markdown", rightsBasis: "public_domain_us", title: ledger.book.title }));
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: ledger.book.title }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await confirmFixtureBook(db, workId);
    // A knower must be an active entity. Only Agnes: Corbin's name holds short words ("in", "to") that match query words.
    agnes = randomUUID();
    const made = await applyEdits(
      db,
      worldId,
      [{ kind: "entity.add", entityId: agnes, entityKind: "character", name: "Agnes Pell", description: "A character of the book.", aliases: ["Mrs. Pell", "Nell"], sourceDivisions: [`${SLUG}/1`] }],
      "author:test",
    );
    seq = made.applied[made.applied.length - 1].seq;
    const stored = await db.selectFrom("block").select(["address", "text"]).where("work_id", "=", workId).where("kind", "=", "paragraph").where("address", "is not", null).execute();
    expect(stored.map((p) => p.address!).sort()).toEqual(Object.keys(TOPIC_OF).sort());
    labels = new Map<string, number[]>([
      ...stored.map((p) => [p.text, topicVector([TOPIC_OF[p.address!]])] as [string, number[]]),
      ...QUERIES.map((q) => [q.text, topicVector([q.topic])] as [string, number[]]),
    ]);
    fake.labelled = labels;
    await setConsent(db, workId, true, "author-a");
    expect(await indexWork(db, workId)).toMatchObject({ status: "done", indexed: stored.length, remaining: 0 });
  });
  afterAll(async () => {
    fake.labelled = null;
    await drop();
  });

  it("keeps each mode to its pin and to the book's words, with one ledger row per semantic query and no knower passage", async () => {
    type Cell = Awaited<ReturnType<typeof retrieve>> & { mode: Mode; q: number; pin: number };
    await retrieve("lexical", QUERIES[0].text, 3);
    const grid: Cell[] = [];
    for (const mode of MODES) for (const [q, query] of QUERIES.entries()) for (const pin of PINS) grid.push({ mode, q, pin, ...(await retrieve(mode, query.text, pin)) });
    const knowers: Cell[] = [];
    for (const [q, query] of QUERIES.entries()) for (const pin of PINS) knowers.push({ mode: "combined", q, pin, ...(await retrieve("combined", query.text, pin, agnes)) });

    for (const c of grid) expect(c.passages.filter((p) => !allowedAt(c.pin).has(p))).toEqual([]);
    expect(knowers.flatMap((c) => c.passages)).toEqual([]);
    expect(knowers.every((c) => c.calls === 0)).toBe(true);
    expect(grid.filter((c) => c.mode === "lexical").every((c) => c.rows === 0 && c.calls === 0)).toBe(true);
    expect(grid.filter((c) => c.mode === "combined").every((c) => c.rows === 1 && c.calls === 1)).toBe(true);

    const due = (c: Cell) => QUERIES[c.q].relevant.filter((p) => allowedAt(c.pin).has(p));
    const recall = (mode: Mode) => {
      const cells = grid.filter((c) => c.mode === mode && due(c).length > 0);
      return cells.reduce((n, c) => n + c.passages.filter((p) => due(c).includes(p)).length, 0) / cells.reduce((n, c) => n + due(c).length, 0);
    };
    expect(recall("vector")).toBe(1);
    expect(recall("combined")).toBe(1);
    expect(recall("lexical")).toBeLessThan(1);

    const at = (mode: Mode, q: number, pin: number) => grid.find((c) => c.mode === mode && c.q === q && c.pin === pin)!.passages;
    // The flood and the witness account are the nearest topic to their queries, yet not yet in the book at pin 1.
    expect(at("vector", 2, 1)).toEqual([]);
    expect(at("vector", 3, 1)).toEqual([]);
    // A paraphrase sharing no word with the book: words find nothing, the topic finds both ownership passages.
    expect(at("lexical", 1, 3)).toEqual([]);
    expect(new Set(at("vector", 1, 3))).toEqual(new Set(QUERIES[1].relevant));
    expect(new Set(at("combined", 1, 3))).toEqual(new Set(QUERIES[1].relevant));
  });

  it("a revoked book adds nothing to vector or combined retrieval and sends nothing, so combined reads as lexical", async () => {
    await setConsent(db, workId, false, "owner");
    expect(await db.selectFrom("block_embedding").select("block_id").where("work_id", "=", workId).execute()).toEqual([]);
    for (const query of QUERIES) {
      for (const pin of PINS) {
        const lexical = await retrieve("lexical", query.text, pin);
        expect(await retrieve("combined", query.text, pin)).toMatchObject({ passages: lexical.passages, rows: 0, calls: 0 });
        expect((await retrieve("vector", query.text, pin)).passages).toEqual([]);
      }
    }
    expect(await indexWork(db, workId)).toMatchObject({ status: "no_consent", indexed: 0 });
  });
});
