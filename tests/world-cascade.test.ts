import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "kysely";
import type { Db } from "@/src/db";
import { createTestDb } from "./test-db";

describe("world deletion", () => {
  let db: Db;
  let drop: () => Promise<void>;

  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());

  it("cascades world data, retains model-call audit rows, and keeps operations append-only", async () => {
    const worldId = randomUUID();
    const runId = randomUUID();
    const callId = randomUUID();
    const operationId = randomUUID();

    await db.insertInto("world").values({ id: worldId, name: "Cascade test" }).execute();
    await db.insertInto("world_profile").values({ world_id: worldId, profile: {}, voice: {}, devices: {} }).execute();
    await db
      .insertInto("builder_run")
      .values({ id: runId, world_id: worldId, stage: "test", params: {} })
      .execute();
    await db
      .insertInto("model_call")
      .values({
        id: callId,
        run_id: runId,
        stage: "test",
        prompt_id: "test",
        prompt_version: 1,
        provider: "test",
        model: "test",
        settings: {},
        request_sha256: "test",
        request: {},
        latency_ms: 0,
        attempt: 1,
        fallback_used: false,
      })
      .execute();
    await db
      .insertInto("operation")
      .values({
        world_id: worldId,
        seq: 1,
        id: operationId,
        kind: "test",
        schema_version: 1,
        payload: {},
        layer: "curator",
        actor: "test",
      })
      .execute();

    await expect(db.deleteFrom("operation").where("id", "=", operationId).execute()).rejects.toThrow("append-only");
    await db.deleteFrom("world").where("id", "=", worldId).execute();

    expect(await db.selectFrom("world_profile").selectAll().where("world_id", "=", worldId).execute()).toHaveLength(0);
    expect(await db.selectFrom("operation").selectAll().where("world_id", "=", worldId).execute()).toHaveLength(0);
    expect(await db.selectFrom("builder_run").selectAll().where("id", "=", runId).execute()).toHaveLength(0);
    const calls = await db.selectFrom("model_call").select("run_id").where("id", "=", callId).execute();
    expect(calls).toEqual([{ run_id: null }]);
  });

  it("sets every foreign key to world to ON DELETE CASCADE", async () => {
    const { rows } = await sql<{ total: number; cascading: number }>`
      select count(*)::int as total,
        count(*) filter (where c.confdeltype = 'c')::int as cascading
      from pg_constraint c
      where c.contype = 'f' and c.confrelid = 'world'::regclass
    `.execute(db);

    expect(rows.length).toBe(1);
    expect(rows[0].total).toBeGreaterThan(0);
    expect(rows[0].cascading).toBe(rows[0].total);
  });
});
