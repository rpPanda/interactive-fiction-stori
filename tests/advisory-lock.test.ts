import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { withAdvisoryLock } from "@/src/db/lock";
import { createTestDb } from "./test-db";

describe("withAdvisoryLock", () => {
  let db: Db;
  let drop: () => Promise<void>;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
  });
  afterAll(async () => drop());

  it("refuses a second try-lock on the same key while the work runs, and frees the key afterwards", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let started!: () => void;
    const running = new Promise<void>((resolve) => (started = resolve));
    const first = withAdvisoryLock(db, "test:key", { wait: false }, async () => {
      started();
      await held;
      return "first";
    });
    await running;
    expect(await withAdvisoryLock(db, "test:key", { wait: false }, async () => "second")).toBeNull();
    expect(await withAdvisoryLock(db, "test:other", { wait: false }, async () => "other")).toBe("other");
    release();
    expect(await first).toBe("first");
    expect(await withAdvisoryLock(db, "test:key", { wait: false }, async () => "third")).toBe("third");
  });

  it("keeps what the work wrote when it throws, releases the lock, and rethrows", async () => {
    await db.schema.createTable("lock_probe").addColumn("note", "text").execute();
    await expect(
      withAdvisoryLock(db, "test:throws", { wait: true }, async () => {
        await db.insertInto("lock_probe" as never).values({ note: "kept" } as never).execute();
        throw new Error("work failed");
      }),
    ).rejects.toThrow("work failed");
    const rows = await db.selectFrom("lock_probe" as never).select("note" as never).execute();
    expect(rows).toEqual([{ note: "kept" }]);
    expect(await withAdvisoryLock(db, "test:throws", { wait: false }, async () => "free")).toBe("free");
  });
});
