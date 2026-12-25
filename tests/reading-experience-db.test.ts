import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { sql } from "kysely";
import type { ReadingExperienceV1 } from "@/lib/reading-experience";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { createDb, DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { assertLocalDatabase } from "@/src/db/local-only";
import {
  freezeTitleExperience,
  pinEditionExperience,
  readCandidateExperience,
  readEditionExperience,
  readTitleExperience,
  saveCandidateExperience,
} from "@/src/story/experience";
import { eraseAccount } from "@/scripts/delete-account";
import { createTestDb } from "./test-db";

let testDb: Awaited<ReturnType<typeof createTestDb>>;

const worldExperience = (): ReadingExperienceV1 => ({
  version: 1,
  source: "world",
  recipe: null,
  kit: structuredClone(PUBLISHED_KITS.holmes),
  interlude: "memory",
  effect: "still",
  interior: "existing",
  chapters: [],
  allowPronouns: false,
});

const customExperience = (): ReadingExperienceV1 => ({
  ...worldExperience(),
  source: "custom",
  recipe: "gaslight",
  interlude: "casebook",
  effect: "lantern",
});

async function addWorld(db: Db, name: string) {
  const id = randomUUID();
  await db.insertInto("world").values({ id, name }).execute();
  return id;
}

async function addStory(db: Db, worldId: string, readerId: string | null = null) {
  const id = randomUUID();
  await db.insertInto("story").values({ id, world_id: worldId, reader_id: readerId }).execute();
  return id;
}

async function addPool(db: Db, worldId: string, storyId: string | null = null, readerId: string | null = null) {
  const id = randomUUID();
  await db.insertInto("story_plan_pool").values({ id, world_id: worldId, plan: JSON.stringify({}), story_id: storyId, reader_id: readerId }).execute();
  return id;
}

async function addCandidate(db: Db, worldId: string, storyId: string | null = null, poolId: string | null = null) {
  const id = randomUUID();
  await db
    .insertInto("author_story")
    .values({
      id,
      world_id: worldId,
      request_key: randomUUID(),
      premise: "A test premise",
      genre: "mystery",
      world_seq: 0,
      story_id: storyId,
      ...(poolId ? { pool_id: poolId, published_at: new Date(), state: "ready" } : {}),
    })
    .execute();
  return id;
}

beforeAll(async () => {
  testDb = await createTestDb();
});

afterAll(async () => {
  await testDb?.drop();
});

describe("reading experience persistence", () => {
  it("starts fresh candidates absent at revision zero and rejects stale, invalid, published, and missing saves", async () => {
    const db = testDb.db;
    const worldId = await addWorld(db, "Candidate experience world");
    const candidateId = await addCandidate(db, worldId);

    expect(await db.transaction().execute((trx) => readCandidateExperience(trx, candidateId))).toEqual({ experience: null, revision: 0 });
    expect(await db.transaction().execute((trx) => readCandidateExperience(trx, randomUUID()))).toBeNull();

    const saves = await Promise.all([
      db.transaction().execute((trx) => saveCandidateExperience(trx, candidateId, 0, worldExperience(), 4)),
      db.transaction().execute((trx) => saveCandidateExperience(trx, candidateId, 0, customExperience(), 4)),
    ]);
    expect(saves.filter((result) => result.ok)).toHaveLength(1);
    expect(saves.filter((result) => !result.ok && result.reason === "stale")).toHaveLength(1);
    const saved = await db.transaction().execute((trx) => readCandidateExperience(trx, candidateId));
    expect(saved).toMatchObject({ revision: 1 });
    expect(saved?.experience).toMatchObject({ version: 1 });

    const invalid = { ...worldExperience(), interlude: "quiet", effect: "fog" };
    expect(await db.transaction().execute((trx) => saveCandidateExperience(trx, candidateId, 1, invalid, 4))).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(await db.transaction().execute((trx) => readCandidateExperience(trx, candidateId))).toEqual(saved);

    const poolId = await addPool(db, worldId);
    await db
      .updateTable("author_story")
      .set({ pool_id: poolId, published_at: new Date(), state: "ready" })
      .where("id", "=", candidateId)
      .execute();
    expect(await db.transaction().execute((trx) => saveCandidateExperience(trx, candidateId, 1, worldExperience(), 4))).toEqual({
      ok: false,
      reason: "published",
    });
    expect(await db.transaction().execute((trx) => saveCandidateExperience(trx, randomUUID(), 0, worldExperience(), 4))).toEqual({
      ok: false,
      reason: "missing",
    });
  });

  it("freezes title and edition snapshots once and rolls all helper writes back with the caller", async () => {
    const db = testDb.db;
    const worldId = await addWorld(db, "Snapshot world");
    const poolId = await addPool(db, worldId);
    const storyId = await addStory(db, worldId);
    const candidateId = await addCandidate(db, worldId);

    await expect(
      db.transaction().execute(async (trx) => {
        expect(await saveCandidateExperience(trx, candidateId, 0, worldExperience(), 4)).toMatchObject({ ok: true });
        expect(await freezeTitleExperience(trx, poolId, worldExperience(), 4)).toEqual({ ok: true, inserted: true });
        expect(await pinEditionExperience(trx, storyId, customExperience(), 4)).toEqual({ ok: true, inserted: true });
        throw new Error("abort caller transaction");
      }),
    ).rejects.toThrow("abort caller transaction");

    expect(await db.transaction().execute((trx) => readCandidateExperience(trx, candidateId))).toEqual({ experience: null, revision: 0 });
    expect(await db.transaction().execute((trx) => readTitleExperience(trx, poolId))).toBeNull();
    expect(await db.transaction().execute((trx) => readEditionExperience(trx, storyId))).toBeNull();
  });

  it("does not overwrite snapshots and keeps historical rows after candidate deletion until their owner is deleted", async () => {
    const db = testDb.db;
    const worldId = await addWorld(db, "Immutable snapshots world");
    const storyId = await addStory(db, worldId);
    const poolId = await addPool(db, worldId, storyId);
    const candidateId = await addCandidate(db, worldId, storyId, poolId);

    expect(await db.transaction().execute((trx) => freezeTitleExperience(trx, poolId, worldExperience(), 4))).toEqual({ ok: true, inserted: true });
    const invalid = { ...worldExperience(), interlude: "quiet", effect: "fog" };
    expect(await db.transaction().execute((trx) => freezeTitleExperience(trx, randomUUID(), invalid, 4))).toMatchObject({ ok: false, reason: "invalid" });
    expect(await db.transaction().execute((trx) => freezeTitleExperience(trx, poolId, customExperience(), 4))).toEqual({ ok: true, inserted: false });
    expect(await db.transaction().execute((trx) => pinEditionExperience(trx, storyId, customExperience(), 4))).toEqual({ ok: true, inserted: true });
    expect(await db.transaction().execute((trx) => pinEditionExperience(trx, storyId, worldExperience(), 4))).toEqual({ ok: true, inserted: false });
    await expect(
      db
        .updateTable("story_plan_pool_experience")
        .set({ experience: JSON.stringify(customExperience()) })
        .where("pool_id", "=", poolId)
        .execute(),
    ).rejects.toThrow("reading experience is immutable");
    expect(await db.transaction().execute((trx) => readTitleExperience(trx, poolId))).toMatchObject({ source: "world" });
    expect(await db.transaction().execute((trx) => readEditionExperience(trx, storyId))).toMatchObject({ source: "custom" });

    await db.deleteFrom("author_story").where("id", "=", candidateId).execute();
    expect(await db.transaction().execute((trx) => readTitleExperience(trx, poolId))).toMatchObject({ source: "world" });
    expect(await db.transaction().execute((trx) => readEditionExperience(trx, storyId))).toMatchObject({ source: "custom" });

    await db.deleteFrom("story_plan_pool").where("id", "=", poolId).execute();
    expect(await db.transaction().execute((trx) => readTitleExperience(trx, poolId))).toBeNull();
    expect(await db.transaction().execute((trx) => readEditionExperience(trx, storyId))).toMatchObject({ source: "custom" });

    await db.deleteFrom("story").where("id", "=", storyId).execute();
    expect(await db.transaction().execute((trx) => readEditionExperience(trx, storyId))).toBeNull();
  });

  it("erases title and edition snapshots with the reader's deleted story and pool", async () => {
    const db = testDb.db;
    const readerId = randomUUID();
    const email = `${readerId}@example.test`;
    await db.insertInto("auth_user").values({ id: readerId, email, name: "Test reader" }).execute();
    const worldId = await addWorld(db, "Erasure world");
    const storyId = await addStory(db, worldId, readerId);
    const poolId = await addPool(db, worldId, storyId, readerId);
    expect(await db.transaction().execute((trx) => freezeTitleExperience(trx, poolId, worldExperience(), 4))).toMatchObject({ ok: true });
    expect(await db.transaction().execute((trx) => pinEditionExperience(trx, storyId, worldExperience(), 4))).toMatchObject({ ok: true });

    expect(await eraseAccount(db, email)).toMatchObject({ status: "deleted" });
    expect(await db.transaction().execute((trx) => readTitleExperience(trx, poolId))).toBeNull();
    expect(await db.transaction().execute((trx) => readEditionExperience(trx, storyId))).toBeNull();
  });

  it("upgrades populated 0048 rows as legacy-absent without changing their existing records", async () => {
    const baseUrl = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL;
    assertLocalDatabase(baseUrl, process.env.CLOUD_DATABASE_URL);
    const name = `rx_upgrade_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const admin = new pg.Client({ connectionString: baseUrl });
    await admin.connect();
    let legacyDb: Db | undefined;

    try {
      await admin.query(`create database ${name}`);
      const legacyUrl = new URL(baseUrl);
      legacyUrl.pathname = `/${name}`;
      legacyDb = createDb(legacyUrl.toString());

      const migrationsDir = path.resolve(process.cwd(), "db/migrations");
      const migrations = (await readdir(migrationsDir)).filter((file) => /^\d{4}_.+\.sql$/.test(file) && Number(file.slice(0, 4)) < 49).sort();
      for (const file of migrations) {
        await sql.raw(await readFile(path.join(migrationsDir, file), "utf8")).execute(legacyDb);
      }

      const worldId = await addWorld(legacyDb, "Populated 0048 world");
      const storyId = await addStory(legacyDb, worldId);
      const poolId = await addPool(legacyDb, worldId, storyId);
      const candidateId = await addCandidate(legacyDb, worldId, storyId, poolId);
      const beforePool = await legacyDb.selectFrom("story_plan_pool").selectAll().where("id", "=", poolId).executeTakeFirstOrThrow();

      await sql.raw(await readFile(path.join(migrationsDir, "0049_reading_experience.sql"), "utf8")).execute(legacyDb);

      expect(
        await legacyDb
          .selectFrom("author_story")
          .select(["experience", "experience_revision"])
          .where("id", "=", candidateId)
          .executeTakeFirstOrThrow(),
      ).toEqual({ experience: null, experience_revision: 0 });
      expect(await legacyDb.selectFrom("story_plan_pool").selectAll().where("id", "=", poolId).executeTakeFirstOrThrow()).toEqual(beforePool);
      expect(await legacyDb.selectFrom("story").select("id").where("id", "=", storyId).execute()).toHaveLength(1);
      expect(await legacyDb.selectFrom("story_plan_pool_experience").selectAll().execute()).toHaveLength(0);
      expect(await legacyDb.selectFrom("story_reading_experience").selectAll().execute()).toHaveLength(0);
    } finally {
      await legacyDb?.destroy();
      await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    }
  });
});
