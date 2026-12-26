import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { sql } from "kysely";
import path from "node:path";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { DEFAULT_DATABASE_URL } from "@/src/db";
import { eraseAccount, deleteTarget, mayPurgeMemoryArt } from "@/scripts/delete-account";
import { plateRecord, readPlate, writePlate } from "@/src/plates/files";
import * as plateFiles from "@/src/plates/files";
import { purgeQueuedMemoryArtFiles } from "@/src/art/memory-store";
import { startFromTitle } from "@/src/story/pool";
import { titlesInWorld } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { pinFor } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { shelvePlan } from "./shelf-fixture";
import { buildWorld } from "./world-fixture";

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let artDir: string;
const WEBP = Buffer.from("RIFF\x04\0\0\0WEBPVP8 ");

beforeAll(async () => {
  testDb = await createTestDb();
  artDir = await mkdtemp(path.join(tmpdir(), "account-memory-art-"));
  vi.stubEnv("PLATES_DIR", artDir);
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await rm(artDir, { recursive: true, force: true });
  await testDb?.drop();
});

const db = () => testDb.db;
const erasedMarker = (value: string | null) => value?.startsWith("erased-") === true;

async function expectNoTextReferences(value: string) {
  const columns = await sql<{ table_schema: string; table_name: string; column_name: string; data_type: string }>`
    select table_schema, table_name, column_name, data_type
    from information_schema.columns
    where table_schema = 'public'
      and data_type in ('text', 'character varying', 'character', 'json', 'jsonb')
  `.execute(db());
  for (const column of columns.rows) {
    const valueExpression = sql.id(column.table_schema, column.table_name, column.column_name);
    const textValue = column.data_type === "json" || column.data_type === "jsonb" ? sql`${valueExpression}::text` : valueExpression;
    const matches = await sql<{ count: string }>`
      select count(*)::text as count
      from ${sql.id(column.table_schema, column.table_name)}
      where position(${value} in ${textValue}) > 0
    `.execute(db());
    expect(Number(matches.rows[0].count), `${column.table_name}.${column.column_name}`).toBe(0);
  }
}

async function addUser(id: string, email: string, role = "reader") {
  await db().insertInto("auth_user").values({ id, email, name: "Test reader", role }).execute();
}

async function addWorld(id: string, name: string, ownerId: string | null = null, removedBy: string | null = null) {
  await db().insertInto("world").values({ id, name, owner_id: ownerId, removed_by: removedBy }).execute();
}

async function addWork(id: string, ownerId: string | null, rightsConfirmedBy: string | null = null) {
  await db()
    .insertInto("work")
    .values({
      id,
      slug: `work-${id}`,
      title: "Test work",
      file_sha256: `sha-${id}`,
      rights_basis: "uploader_confirmed",
      report: JSON.stringify({}),
      owner_id: ownerId,
      rights_confirmed_by: rightsConfirmedBy,
      rights_confirmed_at: rightsConfirmedBy ? new Date("2026-01-02T03:04:05.000Z") : null,
    })
    .execute();
}

describe("account deletion", () => {
  it("erases reader data, anonymises retained evidence, and keeps model-call costs", async () => {
    const targetId = `target-${randomUUID()}`;
    const targetEmail = `target-${randomUUID()}@example.test`;
    const otherId = `other-${randomUUID()}`;
    const otherEmail = `other-${randomUUID()}@example.test`;
    const worldId = randomUUID();
    const targetStoryId = randomUUID();
    const retainedStoryId = randomUUID();
    const readerWorldId = randomUUID();
    const childReaderWorldId = randomUUID();
    const workId = randomUUID();
    const childWorldId = randomUUID();
    const buildJobId = randomUUID();
    const reportId = randomUUID();
    const actionId = randomUUID();
    const modelCallId = randomUUID();
    const storyModelCallId = randomUUID();
    const runId = randomUUID();
    const usedInviteId = randomUUID();
    const pendingInviteId = randomUUID();
    const createdInviteId = randomUUID();
    const createdPendingInviteId = randomUUID();
    const poolId = randomUUID();
    const publicPoolId = randomUUID();
    const retainedPoolId = randomUUID();
    const memoryArt = ["ready", "held", "failed"].map((state) => ({
      state,
      pieceKey: randomUUID(),
      requestKey: `${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`,
    }));

    await addUser(targetId, targetEmail);
    await addUser(otherId, otherEmail);
    await addWorld(worldId, "A retained world", otherId, targetId);
    await addWorld(childWorldId, "A second reader world", otherId);
    await addWork(workId, otherId, targetId);
    await db().insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 0, in_world_order: 0 }).execute();
    const generationBeforeErase = await db()
      .selectFrom("world")
      .select("guest_edition_generation")
      .where("id", "=", worldId)
      .executeTakeFirstOrThrow();

    await db().insertInto("auth_session").values({
      id: `session-${randomUUID()}`,
      user_id: targetId,
      token: `token-${randomUUID()}`,
      expires_at: new Date("2027-01-01T00:00:00.000Z"),
    }).execute();
    await db().insertInto("auth_account").values({
      id: `account-${randomUUID()}`,
      user_id: targetId,
      account_id: "credential",
      provider_id: "credential",
    }).execute();
    await db().insertInto("auth_verification").values([
      { id: `verification-${randomUUID()}`, identifier: targetEmail, value: "verification-value", expires_at: new Date("2027-01-01T00:00:00.000Z") },
      { id: `verification-${randomUUID()}`, identifier: `reset-password:${targetEmail}`, value: "reset-value", expires_at: new Date("2027-01-01T00:00:00.000Z") },
      { id: `verification-${randomUUID()}`, identifier: `ifstori-email-verification:${targetId}`, value: "email-verification-value", expires_at: new Date("2027-01-01T00:00:00.000Z") },
    ]).execute();
    await db().insertInto("auth_rate_limit").values({
      id: randomUUID(),
      key: `ifstori:email-verification:${targetId}`,
      count: 2,
      last_request: 1,
    }).execute();
    await db().insertInto("reader_key").values({
      reader_id: targetId,
      provider: "openai",
      key_ciphertext: Buffer.from("ciphertext"),
      key_iv: Buffer.alloc(12),
      key_kid: "key-id",
      key_hint: "sk-…1234",
      preset: "best",
      models: JSON.stringify({ strong: "model" }),
      cap_usd: null,
    }).execute();
    await db().insertInto("reader_store").values({
      user_id: targetId,
      key: "eoo:current",
      value: "private library value",
      read_at: null,
    }).execute();

    await db().insertInto("reader_world").values({
      id: readerWorldId,
      reader_id: targetId,
      world_id: worldId,
      base_seq: 0,
      parent_id: null,
    }).execute();
    await db().insertInto("reader_world").values({
      id: childReaderWorldId,
      reader_id: targetId,
      world_id: childWorldId,
      base_seq: 0,
      parent_id: readerWorldId,
    }).execute();
    await db().insertInto("story").values([
      { id: targetStoryId, world_id: worldId, reader_id: targetId, key_owner: targetId, reader_world_id: readerWorldId, read_world_id: readerWorldId, published_at: new Date("2026-12-01T00:00:00.000Z") },
      { id: retainedStoryId, world_id: worldId, reader_id: otherId, key_owner: targetId, removed_by: targetId },
    ]).execute();
    await db().insertInto("story_memory_art").values(
      memoryArt.map((art, index) => ({
        request_key: art.requestKey,
        story_id: targetStoryId,
        chapter: index + 1,
        state: art.state,
        style_id: "plate-landscape",
        style_version: 1,
        rating: "teens",
        piece_key: art.pieceKey,
        claim_token: null,
      })),
    ).execute();
    await Promise.all(
      memoryArt.map((art) =>
        writePlate(worldId, art.pieceKey, WEBP, "teens", artDir, "plate-landscape@1", "memory", { alt: `Chapter art ${art.state}` }),
      ),
    );
    await db().insertInto("story_operation").values({
      story_id: targetStoryId,
      seq: 1,
      id: randomUUID(),
      kind: "story.start",
      schema_version: 1,
      payload: JSON.stringify({}),
      actor: "reader",
    }).execute();
    await db().insertInto("work_embedding_consent").values({
      work_id: workId,
      granted_by: targetId,
      revoked_by: targetId,
      revoked_at: new Date("2026-12-01T00:00:00.000Z"),
    }).execute();
    await db().insertInto("reader_world_operation").values({
      reader_world_id: readerWorldId,
      seq: 1,
      kind: "entity.add",
      payload: JSON.stringify({}),
      actor: "chronicler",
      story_id: targetStoryId,
      chapter: 1,
    }).execute();
    await db().insertInto("reading_milestone").values({
      story_id: targetStoryId,
      kind: "started",
      chapter: 0,
      elapsed_ms: null,
      answer: null,
    }).execute();

    await db().insertInto("builder_run").values({
      id: runId,
      world_id: worldId,
      stage: "test",
      params: JSON.stringify({}),
    }).execute();
    await db().insertInto("build_job").values({
      id: buildJobId,
      work_id: workId,
      status: "done",
      rights_answer: "public_domain_us",
      key_owner: targetId,
      reader_id: targetId,
    }).execute();
    await db().insertInto("model_call").values({
      id: modelCallId,
      run_id: runId,
      stage: "test",
      unit: `story/${targetStoryId}/plan`,
      prompt_id: "test.prompt",
      prompt_version: 1,
      provider: "stub",
      model: "stub-model",
      settings: JSON.stringify({}),
      request_sha256: "request-hash",
      request: JSON.stringify({ prompt: "private request" }),
      raw_output: "private output",
      parsed: JSON.stringify({ text: "private parsed" }),
      cost_usd: "0.123456",
      latency_ms: 1,
      attempt: 0,
      fallback_used: false,
      key_owner: targetId,
      reader_id: targetId,
    }).execute();
    await db().insertInto("model_call").values({
      id: storyModelCallId,
      stage: "test",
      unit: `chronicle/${targetStoryId}/1`,
      prompt_id: "test.story.prompt",
      prompt_version: 1,
      provider: "stub",
      model: "stub-model",
      settings: JSON.stringify({}),
      request_sha256: "story-request-hash",
      request: JSON.stringify({ prompt: "private story request" }),
      raw_output: "private story output",
      parsed: JSON.stringify({ text: "private story parsed" }),
      cost_usd: "0.456789",
      latency_ms: 1,
      attempt: 0,
      fallback_used: false,
    }).execute();
    await db().insertInto("spend_reservation").values({
      id: randomUUID(),
      usd: "0.100000",
      reader_id: targetId,
      expires_at: new Date("2027-01-01T00:00:00.000Z"),
    }).execute();

    await db().insertInto("story_plan_pool").values([
      {
        id: poolId,
        world_id: worldId,
        plan: JSON.stringify({ title: "Private plan" }),
        reader_id: targetId,
        key_owner: targetId,
        ready_notice: "pending",
        ready_notice_email: targetEmail,
      },
      {
        id: publicPoolId,
        world_id: worldId,
        plan: JSON.stringify({ title: "Other plan" }),
        ready_notice: "pending",
        ready_notice_email: targetEmail,
      },
      {
        id: retainedPoolId,
        world_id: worldId,
        plan: JSON.stringify({ title: "Retained ledger plan" }),
        reader_id: otherId,
        key_owner: targetId,
      },
    ]).execute();
    await db().insertInto("author_invite").values([
      {
        id: usedInviteId,
        email: targetEmail,
        token_hash: `used-${randomUUID()}`,
        created_by: otherId,
        expires_at: new Date("2027-01-01T00:00:00.000Z"),
        used_at: new Date("2026-12-01T00:00:00.000Z"),
        used_by: targetId,
      },
      {
        id: pendingInviteId,
        email: targetEmail,
        token_hash: `pending-${randomUUID()}`,
        created_by: otherId,
        expires_at: new Date("2027-01-01T00:00:00.000Z"),
      },
      {
        id: createdInviteId,
        email: otherEmail,
        token_hash: `created-used-${randomUUID()}`,
        created_by: targetId,
        expires_at: new Date("2027-01-01T00:00:00.000Z"),
        used_at: new Date("2026-12-01T00:00:00.000Z"),
        used_by: otherId,
      },
      {
        id: createdPendingInviteId,
        email: otherEmail,
        token_hash: `created-pending-${randomUUID()}`,
        created_by: targetId,
        expires_at: new Date("2027-01-01T00:00:00.000Z"),
      },
    ]).execute();
    await db().insertInto("report").values({
      id: reportId,
      reason: "other",
      note: "This note names the reader.",
      reporter_id: targetId,
      resolved_by: targetId,
      resolved_at: new Date("2026-12-01T00:00:00.000Z"),
      resolution: "dismissed",
      story_id: targetStoryId,
    }).execute();
    await db().insertInto("moderation_action").values({
      id: actionId,
      action: "dismiss",
      scope: "report",
      actor_id: targetId,
      report_id: reportId,
      story_id: targetStoryId,
    }).execute();

    const erased = await eraseAccount(db(), targetEmail.toUpperCase(), { purgeMemoryArt: true });
    expect(erased).toMatchObject({
      status: "deleted",
      guestEditionWorlds: 1,
      publishedEditions: 1,
      memoryArtCleanupQueued: 0,
      memoryArtCleanupFailures: 0,
    });
    expect(await eraseAccount(db(), targetEmail)).toMatchObject({ status: "missing" });
    expect(erased.tableCounts).toMatchObject({
      auth_user: 1,
      auth_session: 1,
      auth_account: 1,
      auth_verification: 3,
      auth_rate_limit: 1,
      story: 2,
      reader_world: 2,
      story_operation: 1,
      reader_world_operation: 1,
      reading_milestone: 1,
      story_plan_pool: 3,
      work_embedding_consent: 1,
    });

    expect(await db().selectFrom("auth_user").select("id").where("id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("auth_session").select("id").where("user_id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("auth_account").select("id").where("user_id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("auth_verification").select("id").where("identifier", "ilike", `%${targetEmail}%`).execute()).toHaveLength(0);
    expect(await db().selectFrom("reader_key").select("reader_id").where("reader_id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("reader_store").select("user_id").where("user_id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("reader_world").select("id").where("reader_id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("reader_world").select("id").where("id", "in", [readerWorldId, childReaderWorldId]).execute()).toHaveLength(0);
    expect(await db().selectFrom("reader_world_operation").select("reader_world_id").where("reader_world_id", "=", readerWorldId).execute()).toHaveLength(0);
    expect(await db().selectFrom("story_operation").select("story_id").where("story_id", "=", targetStoryId).execute()).toHaveLength(0);
    expect(await db().selectFrom("story").select("id").where("id", "=", targetStoryId).execute()).toHaveLength(0);
    for (const art of memoryArt) {
      expect(await readPlate(worldId, art.pieceKey, artDir, "plate-landscape@1", "memory")).toBeNull();
      expect(await plateRecord(worldId, art.pieceKey, artDir, "plate-landscape@1", "memory")).toBeNull();
    }
    const cleanupRows = await sql<{ count: string }>`select count(*)::text as count from story_memory_art_cleanup where world_id = ${worldId}::uuid`.execute(db());
    expect(Number(cleanupRows.rows[0].count)).toBe(0);
    expect(await db().selectFrom("reading_milestone").select("story_id").where("story_id", "=", targetStoryId).execute()).toHaveLength(0);
    expect(await db().selectFrom("spend_reservation").select("id").where("reader_id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("story_plan_pool").select("id").where("id", "=", poolId).execute()).toHaveLength(0);
    const buildJob = await db().selectFrom("build_job").select(["key_owner", "reader_id"]).where("id", "=", buildJobId).executeTakeFirstOrThrow();
    expect(erasedMarker(buildJob.key_owner)).toBe(true);
    expect(buildJob.key_owner).toBe(buildJob.reader_id);
    const pendingInvite = await db().selectFrom("author_invite").select(["email", "revoked_at", "created_by"]).where("id", "=", pendingInviteId).executeTakeFirstOrThrow();
    expect(erasedMarker(pendingInvite.email)).toBe(true);
    expect(pendingInvite.revoked_at).toBeInstanceOf(Date);
    expect(pendingInvite.created_by).toBe(otherId);

    const call = await db().selectFrom("model_call").selectAll().where("id", "=", modelCallId).executeTakeFirstOrThrow();
    expect(call).toMatchObject({ request: {}, raw_output: null, parsed: null, unit: null, run_id: null, cost_usd: "0.123456" });
    expect(call.key_owner).toBe(call.reader_id);
    expect(erasedMarker(call.key_owner)).toBe(true);
    const storyCall = await db().selectFrom("model_call").selectAll().where("id", "=", storyModelCallId).executeTakeFirstOrThrow();
    expect(storyCall).toMatchObject({ request: {}, raw_output: null, parsed: null, unit: null, run_id: null, cost_usd: "0.456789" });

    const keptStory = await db().selectFrom("story").select(["key_owner", "removed_by"]).where("id", "=", retainedStoryId).executeTakeFirstOrThrow();
    expect(erasedMarker(keptStory.key_owner)).toBe(true);
    expect(erasedMarker(keptStory.removed_by)).toBe(true);
    const notice = await db().selectFrom("story_plan_pool").select(["ready_notice", "ready_notice_email"]).where("id", "=", publicPoolId).executeTakeFirstOrThrow();
    expect(notice).toEqual({ ready_notice: "cancelled", ready_notice_email: null });
    const retainedPool = await db().selectFrom("story_plan_pool").select(["key_owner", "reader_id"]).where("id", "=", retainedPoolId).executeTakeFirstOrThrow();
    expect(erasedMarker(retainedPool.key_owner)).toBe(true);
    expect(retainedPool.reader_id).toBe(otherId);
    const invite = await db().selectFrom("author_invite").select(["email", "used_by"]).where("id", "=", usedInviteId).executeTakeFirstOrThrow();
    expect(erasedMarker(invite.email)).toBe(true);
    expect(erasedMarker(invite.used_by)).toBe(true);
    const createdInvite = await db().selectFrom("author_invite").select(["created_by", "used_by"]).where("id", "=", createdInviteId).executeTakeFirstOrThrow();
    expect(erasedMarker(createdInvite.created_by)).toBe(true);
    expect(createdInvite.used_by).toBe(otherId);
    const createdPendingInvite = await db().selectFrom("author_invite").select(["created_by", "revoked_at"]).where("id", "=", createdPendingInviteId).executeTakeFirstOrThrow();
    expect(erasedMarker(createdPendingInvite.created_by)).toBe(true);
    expect(createdPendingInvite.revoked_at).toBeInstanceOf(Date);

    const report = await db().selectFrom("report").selectAll().where("id", "=", reportId).executeTakeFirstOrThrow();
    expect(report.story_id).toBeNull();
    expect(report.world_id).toBe(worldId);
    expect(report.note).toBeNull();
    expect(erasedMarker(report.reporter_id)).toBe(true);
    expect(erasedMarker(report.resolved_by)).toBe(true);
    const action = await db().selectFrom("moderation_action").selectAll().where("id", "=", actionId).executeTakeFirstOrThrow();
    expect(action.story_id).toBeNull();
    expect(erasedMarker(action.actor_id)).toBe(true);

    const work = await db().selectFrom("work").select(["rights_confirmed_by", "rights_confirmed_at"]).where("id", "=", workId).executeTakeFirstOrThrow();
    expect(erasedMarker(work.rights_confirmed_by)).toBe(true);
    expect(work.rights_confirmed_at).toEqual(new Date("2026-01-02T03:04:05.000Z"));
    const consent = await db().selectFrom("work_embedding_consent").select(["granted_by", "revoked_by"]).where("work_id", "=", workId).executeTakeFirstOrThrow();
    expect(erasedMarker(consent.granted_by)).toBe(true);
    expect(erasedMarker(consent.revoked_by)).toBe(true);
    const generation = await db().selectFrom("world").select(["removed_by", "guest_edition_generation"]).where("id", "=", worldId).executeTakeFirstOrThrow();
    expect(erasedMarker(generation.removed_by)).toBe(true);
    expect(Number(generation.guest_edition_generation)).toBe(Number(generationBeforeErase.guest_edition_generation) + 1);
    const triggers = await sql<{ tgname: string; tgenabled: string }>`
      select t.tgname, t.tgenabled
      from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
      where (c.relname = 'story_operation' and t.tgname = 'story_operation_append_only')
         or (c.relname = 'reader_world_operation' and t.tgname = 'reader_world_operation_append_only')
         or (c.relname = 'work' and t.tgname = 'work_guest_edition_generation_on_rights_change')
      order by t.tgname
    `.execute(db());
    expect(triggers.rows).toEqual([
      { tgname: "reader_world_operation_append_only", tgenabled: "O" },
      { tgname: "story_operation_append_only", tgenabled: "O" },
      { tgname: "work_guest_edition_generation_on_rights_change", tgenabled: "O" },
    ]);
    await expectNoTextReferences(targetId);
  });

  it("refuses superadmin deletion without changing its sign-in rows", async () => {
    const id = `superadmin-${randomUUID()}`;
    const email = `superadmin-${randomUUID()}@example.test`;
    await addUser(id, email, "superadmin");
    await db().insertInto("auth_session").values({
      id: `session-${randomUUID()}`,
      user_id: id,
      token: `token-${randomUUID()}`,
      expires_at: new Date("2027-01-01T00:00:00.000Z"),
    }).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "superadmin" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("auth_session").select("id").where("user_id", "=", id).execute()).toHaveLength(1);
  });

  it("stops before mutation when the account owns authored work or a world", async () => {
    const id = `author-${randomUUID()}`;
    const email = `author-${randomUUID()}@example.test`;
    const workId = randomUUID();
    const worldId = randomUUID();
    await addUser(id, email);
    await db().insertInto("auth_session").values({
      id: `session-${randomUUID()}`,
      user_id: id,
      token: `token-${randomUUID()}`,
      expires_at: new Date("2027-01-01T00:00:00.000Z"),
    }).execute();
    await addWork(workId, id);
    await addWorld(worldId, "Owned world", id);

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "authored-content" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("auth_session").select("id").where("user_id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("work").select("id").where("id", "=", workId).execute()).toHaveLength(1);
    expect(await db().selectFrom("world").select("id").where("id", "=", worldId).execute()).toHaveLength(1);
  });

  it("stops before mutation when the account has an author story request", async () => {
    const id = `story-author-${randomUUID()}`;
    const email = `story-author-${randomUUID()}@example.test`;
    const worldId = randomUUID();
    const authorStoryId = randomUUID();
    await addUser(id, email);
    await addWorld(worldId, "Another author's world");
    await db().insertInto("author_story").values({
      id: authorStoryId,
      world_id: worldId,
      author_id: id,
      request_key: randomUUID(),
      premise: "A private premise",
      genre: "fantasy",
      world_seq: 0,
    }).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "authored-content" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("author_story").select("id").where("id", "=", authorStoryId).execute()).toHaveLength(1);
  });

  it("stops before deleting a reader world referenced by another reader's story", async () => {
    const id = `reader-${randomUUID()}`;
    const email = `reader-${randomUUID()}@example.test`;
    const otherId = `other-reader-${randomUUID()}`;
    const worldId = randomUUID();
    const readerWorldId = randomUUID();
    const storyId = randomUUID();
    await addUser(id, email);
    await addUser(otherId, `other-${randomUUID()}@example.test`);
    await addWorld(worldId, "Shared reader world");
    await db().insertInto("reader_world").values({
      id: readerWorldId,
      reader_id: id,
      world_id: worldId,
      base_seq: 0,
      parent_id: null,
    }).execute();
    await db().insertInto("story").values({
      id: storyId,
      world_id: worldId,
      reader_id: otherId,
      read_world_id: readerWorldId,
    }).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "shared-reader-data" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("story").select("id").where("id", "=", storyId).execute()).toHaveLength(1);
    expect(await db().selectFrom("reader_world").select("id").where("id", "=", readerWorldId).execute()).toHaveLength(1);
  });

  it("erases a reader who began a published title and keeps the title and another reader's copy", async () => {
    const targetId = `reader-${randomUUID()}`;
    const targetEmail = `reader-${randomUUID()}@example.test`;
    const otherId = `other-reader-${randomUUID()}`;
    const titleWorld = await buildWorld(db());
    await addUser(targetId, targetEmail);
    await addUser(otherId, `other-${randomUUID()}@example.test`);

    const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
    expect((await applyEdits(db(), titleWorld.worldId, [{ kind: "look.set", look, source: "published" }], titleWorld.actor)).rejected).toEqual([]);
    await markReady(db(), titleWorld.worldId, titleWorld.actor);
    await db().updateTable("world").set({ visibility: "public" }).where("id", "=", titleWorld.worldId).execute();

    const titleId = await shelvePlan(db(), titleWorld.worldId, PLAN);
    await db().updateTable("story_plan_pool").set({ world_seq: await pinFor(db(), titleWorld.worldId) }).where("id", "=", titleId).execute();
    expect(await titlesInWorld(db(), titleWorld.worldId)).toEqual(expect.arrayContaining([expect.objectContaining({ planId: titleId })]));

    const targetStart = await startFromTitle(db(), titleId, { tone: "tense" }, randomUUID(), Infinity, { readerId: targetId, keyOwner: null });
    const otherStart = await startFromTitle(db(), titleId, { tone: "tense" }, randomUUID(), Infinity, { readerId: otherId, keyOwner: null });
    expect(targetStart).toMatchObject({ fresh: true });
    expect(otherStart).toMatchObject({ fresh: true });
    if (!("storyId" in targetStart) || !("storyId" in otherStart)) throw new Error("The published title did not start.");

    const targetCopy = await db().selectFrom("story_plan_pool").select(["id", "reader_id", "plan"]).where("story_id", "=", targetStart.storyId).executeTakeFirstOrThrow();
    const otherCopy = await db().selectFrom("story_plan_pool").select(["id", "reader_id", "plan"]).where("story_id", "=", otherStart.storyId).executeTakeFirstOrThrow();
    expect(targetCopy).toMatchObject({ reader_id: null, plan: { copyOf: titleId } });
    expect(otherCopy).toMatchObject({ reader_id: null, plan: { copyOf: titleId } });

    const dryRun = await eraseAccount(db(), targetEmail, { dryRun: true });
    expect(dryRun).toMatchObject({ status: "deleted", tableCounts: { story: 1, reader_world: 1, story_plan_pool: 1 } });
    expect(await db().selectFrom("story").select("id").where("id", "=", targetStart.storyId).execute()).toHaveLength(1);
    expect(await db().selectFrom("story_plan_pool").select("id").where("id", "=", targetCopy.id).execute()).toHaveLength(1);

    expect(await eraseAccount(db(), targetEmail)).toMatchObject({ status: "deleted" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("story").select("id").where("reader_id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("story").select("id").where("id", "=", targetStart.storyId).execute()).toHaveLength(0);
    expect(await db().selectFrom("reader_world").select("id").where("reader_id", "=", targetId).execute()).toHaveLength(0);
    expect(await db().selectFrom("story_plan_pool").select("id").where("id", "=", targetCopy.id).execute()).toHaveLength(0);
    expect(await db().selectFrom("story_operation").select("story_id").where("story_id", "=", targetStart.storyId).execute()).toHaveLength(0);
    expect(await db().selectFrom("story_chapter").select("story_id").where("story_id", "=", targetStart.storyId).execute()).toHaveLength(0);
    expect(await db().selectFrom("reader_world_operation").select("story_id").where("story_id", "=", targetStart.storyId).execute()).toHaveLength(0);
    expect(await db().selectFrom("reading_milestone").select("story_id").where("story_id", "=", targetStart.storyId).execute()).toHaveLength(0);

    expect(await db().selectFrom("world").select("id").where("id", "=", titleWorld.worldId).execute()).toHaveLength(1);
    expect(await db().selectFrom("story_plan_pool").select("id").where("id", "=", titleId).execute()).toHaveLength(1);
    expect(await db().selectFrom("story").select("id").where("id", "=", otherStart.storyId).execute()).toHaveLength(1);
    expect(await db().selectFrom("story_plan_pool").select("id").where("id", "=", otherCopy.id).execute()).toHaveLength(1);
  });

  it("stops before deleting a story referenced by another reader's operation", async () => {
    const id = `reader-${randomUUID()}`;
    const email = `reader-${randomUUID()}@example.test`;
    const otherId = `other-reader-${randomUUID()}`;
    const worldId = randomUUID();
    const ownWorldId = randomUUID();
    const otherWorldId = randomUUID();
    const storyId = randomUUID();
    await addUser(id, email);
    await addUser(otherId, `other-${randomUUID()}@example.test`);
    await addWorld(worldId, "Shared operation world");
    await db().insertInto("reader_world").values([
      { id: ownWorldId, reader_id: id, world_id: worldId, base_seq: 0, parent_id: null },
      { id: otherWorldId, reader_id: otherId, world_id: worldId, base_seq: 0, parent_id: null },
    ]).execute();
    await db().insertInto("story").values({
      id: storyId,
      world_id: worldId,
      reader_id: id,
      reader_world_id: ownWorldId,
    }).execute();
    await db().insertInto("reader_world_operation").values({
      reader_world_id: otherWorldId,
      seq: 1,
      kind: "entity.add",
      payload: JSON.stringify({}),
      actor: "chronicler",
      story_id: storyId,
      chapter: 1,
    }).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "shared-reader-data" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("story").select("id").where("id", "=", storyId).execute()).toHaveLength(1);
    expect(await db().selectFrom("reader_world_operation").select("story_id").where("reader_world_id", "=", otherWorldId).execute()).toHaveLength(1);
  });

  it("stops before deleting a reader plan pool referenced by another author's story", async () => {
    const id = `reader-${randomUUID()}`;
    const email = `reader-${randomUUID()}@example.test`;
    const otherId = `other-author-${randomUUID()}`;
    const worldId = randomUUID();
    const poolId = randomUUID();
    await addUser(id, email);
    await addUser(otherId, `other-${randomUUID()}@example.test`);
    await addWorld(worldId, "Shared author pool world");
    await db().insertInto("story_plan_pool").values({
      id: poolId,
      world_id: worldId,
      plan: JSON.stringify({ title: "Reader plan" }),
      reader_id: id,
    }).execute();
    await db().insertInto("author_story").values({
      id: randomUUID(),
      world_id: worldId,
      author_id: otherId,
      request_key: randomUUID(),
      premise: "Another author's published plan",
      genre: "fantasy",
      state: "ready",
      world_seq: 0,
      published_at: new Date("2026-12-01T00:00:00.000Z"),
      pool_id: poolId,
    }).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "shared-reader-data" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("story_plan_pool").select("id").where("id", "=", poolId).execute()).toHaveLength(1);
  });

  it("refuses a foreign pool row that points to a reader story but is not its copy marker", async () => {
    const id = `reader-${randomUUID()}`;
    const email = `reader-${randomUUID()}@example.test`;
    const otherId = `other-reader-${randomUUID()}`;
    const worldId = randomUUID();
    const storyId = randomUUID();
    const poolId = randomUUID();
    await addUser(id, email);
    await addUser(otherId, `other-${randomUUID()}@example.test`);
    await addWorld(worldId, "Shared pool world");
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: id }).execute();
    await db().insertInto("story_plan_pool").values({
      id: poolId,
      world_id: worldId,
      plan: JSON.stringify({ title: "Not a copy marker" }),
      taken_at: new Date(),
      begin_key: randomUUID(),
      story_id: storyId,
      reader_id: otherId,
    }).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "shared-reader-data" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("story").select("id").where("id", "=", storyId).execute()).toHaveLength(1);
    expect(await db().selectFrom("story_plan_pool").select("id").where("id", "=", poolId).execute()).toHaveLength(1);
  });

  it("refuses to cascade another author's story record through a reader copy marker", async () => {
    const id = `reader-${randomUUID()}`;
    const email = `reader-${randomUUID()}@example.test`;
    const otherId = `other-author-${randomUUID()}`;
    const worldId = randomUUID();
    const storyId = randomUUID();
    const poolId = randomUUID();
    const authorStoryId = randomUUID();
    await addUser(id, email);
    await addUser(otherId, `other-${randomUUID()}@example.test`);
    await addWorld(worldId, "Shared copy-marker world");
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: id }).execute();
    await db().insertInto("story_plan_pool").values({
      id: poolId,
      world_id: worldId,
      plan: JSON.stringify({ copyOf: randomUUID() }),
      taken_at: new Date(),
      begin_key: randomUUID(),
      story_id: storyId,
    }).execute();
    await db().insertInto("author_story").values({
      id: authorStoryId,
      world_id: worldId,
      author_id: otherId,
      request_key: randomUUID(),
      premise: "Another author's published plan",
      genre: "fantasy",
      state: "ready",
      world_seq: 0,
      published_at: new Date("2026-12-01T00:00:00.000Z"),
      pool_id: poolId,
    }).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "shared-reader-data" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("author_story").select("id").where("id", "=", authorStoryId).execute()).toHaveLength(1);
    expect(await db().selectFrom("story_plan_pool").select("id").where("id", "=", poolId).execute()).toHaveLength(1);
  });

  it("stops before deleting a reader world used as another reader's parent", async () => {
    const id = `reader-${randomUUID()}`;
    const email = `reader-${randomUUID()}@example.test`;
    const otherId = `other-reader-${randomUUID()}`;
    const worldId = randomUUID();
    const parentId = randomUUID();
    const childId = randomUUID();
    await addUser(id, email);
    await addUser(otherId, `other-${randomUUID()}@example.test`);
    await addWorld(worldId, "Shared parent world");
    await db().insertInto("reader_world").values([
      { id: parentId, reader_id: id, world_id: worldId, base_seq: 0, parent_id: null },
      { id: childId, reader_id: otherId, world_id: worldId, base_seq: 0, parent_id: parentId },
    ]).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "shared-reader-data" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("reader_world").select("id").where("id", "=", parentId).execute()).toHaveLength(1);
    expect(await db().selectFrom("reader_world").select("parent_id").where("id", "=", childId).executeTakeFirstOrThrow()).toMatchObject({ parent_id: parentId });
  });

  it("refuses an account with queued or running builds without changing its rows", async () => {
    const id = `reader-${randomUUID()}`;
    const email = `reader-${randomUUID()}@example.test`;
    const workId = randomUUID();
    await addUser(id, email);
    await addWork(workId, null);
    await db().insertInto("build_job").values([
      { id: randomUUID(), work_id: workId, status: "queued", rights_answer: "public_domain_us", key_owner: id },
      { id: randomUUID(), work_id: workId, status: "running", rights_answer: "public_domain_us", reader_id: id },
    ]).execute();

    expect(await eraseAccount(db(), email)).toMatchObject({ status: "active-build" });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
  });

  it("dry-runs the deletion transaction, reports per-table counts, and rolls everything back", async () => {
    const id = `dry-run-${randomUUID()}`;
    const email = `dry-run-${randomUUID()}@example.test`;
    const worldId = randomUUID();
    const storyId = randomUUID();
    const pieceKey = randomUUID();
    await addUser(id, email);
    await addWorld(worldId, "Dry run world");
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: id }).execute();
    await db().insertInto("story_memory_art").values({
      request_key: `${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`,
      story_id: storyId,
      chapter: 1,
      state: "held",
      style_id: "plate-landscape",
      style_version: 1,
      rating: "teens",
      piece_key: pieceKey,
      claim_token: null,
    }).execute();
    await writePlate(worldId, pieceKey, WEBP, "teens", artDir, "plate-landscape@1", "memory", { alt: "Dry run picture" });
    await db().insertInto("auth_session").values({
      id: `session-${randomUUID()}`,
      user_id: id,
      token: `token-${randomUUID()}`,
      expires_at: new Date("2027-01-01T00:00:00.000Z"),
    }).execute();
    await db().insertInto("model_call").values({
      id: randomUUID(),
      stage: "dry-run",
      prompt_id: "dry.run",
      prompt_version: 1,
      provider: "stub",
      model: "stub",
      settings: JSON.stringify({}),
      request_sha256: "dry-run-hash",
      request: JSON.stringify({ prompt: "private" }),
      raw_output: "private",
      parsed: JSON.stringify({ private: true }),
      cost_usd: "0.012345",
      latency_ms: 1,
      attempt: 1,
      fallback_used: false,
      reader_id: id,
    }).execute();

    const report = await eraseAccount(db(), email, { dryRun: true });
    expect(report).toMatchObject({
      status: "deleted",
      tableCounts: { auth_user: 1, auth_session: 1, model_call: 1 },
      guestEditionWorlds: 0,
      publishedEditions: 0,
    });
    expect(await db().selectFrom("auth_user").select("id").where("id", "=", id).execute()).toHaveLength(1);
    expect(await db().selectFrom("story").select("id").where("id", "=", storyId).execute()).toHaveLength(1);
    expect(await readPlate(worldId, pieceKey, artDir, "plate-landscape@1", "memory")).toEqual(WEBP);
    expect(await plateRecord(worldId, pieceKey, artDir, "plate-landscape@1", "memory")).toMatchObject({ alt: "Dry run picture" });
    const cleanupRows = await sql<{ count: string }>`select count(*)::text as count from story_memory_art_cleanup where world_id = ${worldId}::uuid`.execute(db());
    expect(Number(cleanupRows.rows[0].count)).toBe(0);
    const call = await db().selectFrom("model_call").select(["request", "raw_output", "parsed", "reader_id"]).where("reader_id", "=", id).executeTakeFirstOrThrow();
    expect(call).toMatchObject({ request: { prompt: "private" }, raw_output: "private", parsed: { private: true }, reader_id: id });
  });

  it("reports a failed file deletion and leaves its key queued for retry", async () => {
    const id = `cleanup-${randomUUID()}`;
    const email = `cleanup-${randomUUID()}@example.test`;
    const worldId = randomUUID();
    const storyId = randomUUID();
    const pieceKey = randomUUID();
    await addUser(id, email);
    await addWorld(worldId, "Cleanup world");
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: id }).execute();
    await db().insertInto("story_memory_art").values({
      request_key: `${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`,
      story_id: storyId,
      chapter: 1,
      state: "failed",
      style_id: "plate-landscape",
      style_version: 1,
      rating: "teens",
      piece_key: pieceKey,
      claim_token: null,
    }).execute();
    await writePlate(worldId, pieceKey, WEBP, "teens", artDir, "plate-landscape@1", "memory", { alt: "A cleanup picture." });

    const remove = vi.spyOn(plateFiles, "removePlate").mockRejectedValueOnce(new Error("storage unavailable"));
    expect(await eraseAccount(db(), email, { purgeMemoryArt: true })).toMatchObject({
      status: "deleted",
      memoryArtCleanupQueued: 1,
      memoryArtCleanupFailures: 1,
    });
    const queued = await sql<{ count: string }>`select count(*)::text as count from story_memory_art_cleanup where world_id = ${worldId}::uuid`.execute(db());
    expect(Number(queued.rows[0].count)).toBe(1);

    remove.mockRestore();
    expect(await purgeQueuedMemoryArtFiles(db(), artDir)).toEqual({ removed: 1, failed: 0 });
    expect(await readPlate(worldId, pieceKey, artDir, "plate-landscape@1", "memory")).toBeNull();
    expect(await plateRecord(worldId, pieceKey, artDir, "plate-landscape@1", "memory")).toBeNull();
  });

  it("keeps account-erasure pictures queued when remote storage purging is disabled", async () => {
    const id = `remote-cleanup-${randomUUID()}`;
    const email = `remote-cleanup-${randomUUID()}@example.test`;
    const worldId = randomUUID();
    const storyId = randomUUID();
    const pieceKey = randomUUID();
    await addUser(id, email);
    await addWorld(worldId, "Remote cleanup world");
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: id }).execute();
    await db().insertInto("story_memory_art").values({
      request_key: `${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`,
      story_id: storyId,
      chapter: 1,
      state: "held",
      style_id: "plate-landscape",
      style_version: 1,
      rating: "teens",
      piece_key: pieceKey,
      claim_token: null,
    }).execute();
    await writePlate(worldId, pieceKey, WEBP, "teens", artDir, "plate-landscape@1", "memory", { alt: "A remotely stored picture." });

    const remove = vi.spyOn(plateFiles, "removePlate");
    expect(await eraseAccount(db(), email, { purgeMemoryArt: false })).toMatchObject({
      status: "deleted",
      memoryArtCleanupQueued: 1,
    });
    const cleanupRows = await sql<{ count: string }>`
      select count(*)::text as count
      from story_memory_art_cleanup
      where world_id = ${worldId}::uuid and piece_key = ${pieceKey}::uuid
    `.execute(db());
    expect(Number(cleanupRows.rows[0].count)).toBe(1);
    expect(remove).not.toHaveBeenCalled();
    expect(await readPlate(worldId, pieceKey, artDir, "plate-landscape@1", "memory")).toEqual(WEBP);
    expect(await plateRecord(worldId, pieceKey, artDir, "plate-landscape@1", "memory")).toMatchObject({ alt: "A remotely stored picture." });

    remove.mockRestore();
    expect(await purgeQueuedMemoryArtFiles(db(), artDir)).toEqual({ removed: 1, failed: 0 });
  });

  it("drains every private memory-art key in a local account-erasure batch", async () => {
    const id = `large-cleanup-${randomUUID()}`;
    const email = `large-cleanup-${randomUUID()}@example.test`;
    const worldId = randomUUID();
    const storyId = randomUUID();
    await addUser(id, email);
    await addWorld(worldId, "Large cleanup world");
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: id }).execute();
    await db()
      .insertInto("story_memory_art")
      .values(
        Array.from({ length: 105 }, (_, index) => ({
          request_key: randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", ""),
          story_id: storyId,
          chapter: index + 1,
          state: "held" as const,
          style_id: "plate-landscape",
          style_version: 1,
          rating: "teens",
          piece_key: randomUUID(),
          claim_token: null,
        })),
      )
      .execute();

    const remove = vi.spyOn(plateFiles, "removePlate").mockResolvedValue();
    expect(await eraseAccount(db(), email, { purgeMemoryArt: true })).toMatchObject({
      status: "deleted",
      memoryArtCleanupQueued: 0,
      memoryArtCleanupFailures: 0,
    });
    expect(remove).toHaveBeenCalledTimes(105);
    remove.mockRestore();
  });
});

describe("account deletion target guard", () => {
  it("requires an exact host whenever the cloud endpoint is not configured", () => {
    expect(deleteTarget(DEFAULT_DATABASE_URL, [], {})).toMatchObject({ ok: false, message: expect.stringContaining("--confirm-host") });
    expect(deleteTarget(DEFAULT_DATABASE_URL, ["--confirm-host", "localhost"], {})).toMatchObject({ ok: true });

    const remote = "postgres://user:password@db.example.test:5432/eoo";
    expect(deleteTarget(remote, [], {}).ok).toBe(false);
    expect(deleteTarget(remote, ["--confirm-host", "wrong.example.test"], {}).ok).toBe(false);
    expect(deleteTarget(remote, ["--confirm-host", "db.example.test"], {}).ok).toBe(true);
    expect(deleteTarget(remote, ["--confirm-host", "db.example.test"], { PGHOST: "other.example.test" }).ok).toBe(false);
    expect(deleteTarget(`${remote}?host=other.example.test`, ["--confirm-host", "other.example.test"], {}).ok).toBe(false);
    expect(deleteTarget(DEFAULT_DATABASE_URL, [], { CLOUD_DATABASE_URL: "postgres://cloud:secret@db.example.test:5432/eoo" }).ok).toBe(true);
  });

  it("purges files immediately only for the unconfirmed built-in local database, never a loopback cloud tunnel", () => {
    const cloudHost = "ep-cool-darkness-123456.eu-central-1.aws.neon.tech";
    const cloud = `postgres://owner:secret@${cloudHost}/neondb`;
    const tunnel = "postgres://owner:secret@localhost:5433/neondb";

    expect(mayPurgeMemoryArt(DEFAULT_DATABASE_URL, [], {})).toBe(true);
    expect(mayPurgeMemoryArt(DEFAULT_DATABASE_URL, [], { DATABASE_URL: DEFAULT_DATABASE_URL })).toBe(true);
    expect(mayPurgeMemoryArt(DEFAULT_DATABASE_URL, ["--confirm-host", "localhost"], {})).toBe(false);
    expect(mayPurgeMemoryArt(tunnel, [], { DATABASE_URL: tunnel, CLOUD_DATABASE_URL: cloud })).toBe(false);
    expect(mayPurgeMemoryArt(tunnel, ["--confirm-host", "localhost"], { DATABASE_URL: tunnel, CLOUD_DATABASE_URL: cloud })).toBe(false);
  });
});
