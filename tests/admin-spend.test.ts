// The superadmin's model spend (app/admin/spend, src/admin/spend.ts): each period is whole UTC days or months, and its calls are
// summed the way the monthly cap sums them, split by day, utility, model, reader and payer.
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { monthlyCap, parsePayer, parsePeriod, type Payer, type Period, type ReaderSpend, spendReport, topReaders } from "@/src/admin/spend";
import type { Db } from "@/src/db";
import { createTestDb } from "./test-db";

const NOW = new Date("2026-12-18T10:00:00Z");

let db: Db;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  await db
    .insertInto("auth_user")
    .values([
      { id: "ann", name: "Ann Lee", email: "ann@example.com" },
      { id: "bob", name: "Bob Hale", email: "bob@example.com" },
    ])
    .execute();
});
afterAll(async () => {
  await drop();
});
beforeEach(async () => {
  vi.stubEnv("SPEND_SITE", undefined);
  vi.stubEnv("STORY_MONTHLY_USD", undefined);
  await db.deleteFrom("model_call").execute();
  await db.deleteFrom("spend_reservation").execute();
});
afterEach(() => vi.unstubAllEnvs());

interface Call {
  at: string;
  usd: number | null;
  stage?: string;
  provider?: string;
  model?: string;
  input?: number;
  cached?: number;
  output?: number;
  error?: string;
  owner?: string;
  reader?: string;
  site?: string;
}

async function call(c: Call) {
  await db
    .insertInto("model_call")
    .values({
      id: randomUUID(),
      stage: c.stage ?? "story-chapter",
      prompt_id: "p",
      prompt_version: 1,
      provider: c.provider ?? "anthropic",
      model: c.model ?? "claude-haiku-5-5",
      settings: "{}",
      request_sha256: "x",
      request: "{}",
      latency_ms: 1,
      attempt: 1,
      fallback_used: false,
      cost_usd: c.usd === null ? null : c.usd.toFixed(6),
      error: c.error ?? null,
      created_at: new Date(c.at),
      input_tokens: c.input ?? null,
      cached_input_tokens: c.cached ?? null,
      output_tokens: c.output ?? null,
      key_owner: c.owner ?? null,
      reader_id: c.reader ?? null,
      site: c.site ?? null,
    })
    .execute();
}

const report = (period: Period, payer: Payer = "all") => spendReport(db, period, payer, NOW);

describe("the periods", () => {
  it("are whole UTC days and months, and their end is not included", async () => {
    await call({ at: "2026-11-30T23:59:59.999Z", usd: 1 });
    await call({ at: "2026-12-01T00:00:00Z", usd: 2 });
    await call({ at: "2026-12-11T23:59:59.999Z", usd: 4 });
    await call({ at: "2026-12-12T00:00:00Z", usd: 8 });
    await call({ at: "2026-12-17T23:59:59.999Z", usd: 16 });
    await call({ at: "2026-12-18T00:00:00Z", usd: 32 });
    await call({ at: "2026-12-18T23:59:59.999Z", usd: 64 });
    await call({ at: "2026-12-19T00:00:00Z", usd: 128 });

    expect((await report("today")).totals.usd).toBe(32 + 64);
    expect((await report("week")).totals.usd).toBe(8 + 16 + 32 + 64);
    expect((await report("month")).totals.usd).toBe(2 + 4 + 8 + 16 + 32 + 64 + 128);
    expect((await report("last-month")).totals.usd).toBe(1);
  });

  it("reads only the periods and payers it knows, and falls back to this month and everyone", () => {
    expect(parsePeriod("last-month")).toBe("last-month");
    expect(parsePeriod("year")).toBe("month");
    expect(parsePeriod(["today"])).toBe("month");
    expect(parsePayer("own")).toBe("own");
    expect(parsePayer("site OR 1=1")).toBe("all");
  });
});

describe("the breakdowns", () => {
  it("sum the calls by day, utility, model, reader and payer, and count the calls by key", async () => {
    await call({ at: "2026-12-17T09:00:00Z", usd: 0.5, stage: "story-chapter", input: 1000, cached: 400, output: 200, reader: "ann" });
    await call({ at: "2026-12-17T10:00:00Z", usd: 1.5, stage: "story-plan", model: "claude-sonnet-5-5", input: 2000, output: 100, owner: "ann", reader: "ann" });
    await call({ at: "2026-12-18T08:00:00Z", usd: 0.25, stage: "plate", provider: "openai", model: "gpt-image-2.5-flare" });
    await call({ at: "2026-12-18T09:00:00Z", usd: 0.25, input: 1000, output: 100, reader: "bob" });

    const month = await report("month");
    expect(month.totals).toMatchObject({ usd: 2.5, calls: 4, failed: 0, unpriced: 0 });
    expect(month.days).toEqual([
      { day: "2026-12-17", calls: 2, usd: 2 },
      { day: "2026-12-18", calls: 2, usd: 0.5 },
    ]);
    expect(month.utilities.map((u) => [u.stage, u.calls, u.usd])).toEqual([
      ["story-plan", 1, 1.5],
      ["story-chapter", 2, 0.75],
      ["plate", 1, 0.25],
    ]);
    expect(month.models.map((m) => [m.model, m.calls, m.inputTokens, m.cachedTokens, m.outputTokens, m.usd])).toEqual([
      ["claude-sonnet-5-5", 1, 2000, 0, 100, 1.5],
      ["claude-haiku-5-5", 2, 2000, 400, 300, 0.75],
      ["gpt-image-2.5-flare", 1, 0, 0, 0, 0.25],
    ]);
    expect(month.readers.shown[0]).toMatchObject({ label: "Ann Lee", email: "ann@example.com", calls: 2, usd: 2 });
    expect(month.readers.shown.map((r) => r.label).sort()).toEqual(["Ann Lee", "Bob Hale", "No reader (builds, system)"]);
    expect(month.payers).toEqual([
      { payer: "site", calls: 3, usd: 1 },
      { payer: "own", calls: 1, usd: 1.5 },
    ]);
    expect((await report("month", "own")).totals).toMatchObject({ usd: 1.5, calls: 1 });
  });

  it("counts failed calls, and calls with no price as unpriced, and averages only the calls that worked", async () => {
    await call({ at: "2026-12-18T01:00:00Z", usd: 1 });
    await call({ at: "2026-12-18T02:00:00Z", usd: 3 });
    await call({ at: "2026-12-18T03:00:00Z", usd: 0.5, error: "provider timeout" });
    await call({ at: "2026-12-18T04:00:00Z", usd: null });

    const { totals } = await report("today");
    expect(totals).toMatchObject({ usd: 4.5, calls: 4, failed: 1, unpriced: 1 });
    expect(totals.averageUsd).toBeCloseTo(4 / 3);
  });
});

describe("the site's keys", () => {
  it("are this site's calls only when SPEND_SITE is set, as the cap counts them; a reader's own key counts all of theirs", async () => {
    vi.stubEnv("SPEND_SITE", "alpha");
    await call({ at: "2026-12-18T01:00:00Z", usd: 1, site: "alpha" });
    await call({ at: "2026-12-18T02:00:00Z", usd: 10, site: "beta" });
    await call({ at: "2026-12-18T03:00:00Z", usd: 100, site: undefined });
    await call({ at: "2026-12-18T04:00:00Z", usd: 4, owner: "ann", reader: "ann", site: "beta" });

    const month = await report("month");
    expect(month.totals.usd).toBe(5);
    expect(month.payers).toEqual([
      { payer: "site", calls: 1, usd: 1 },
      { payer: "own", calls: 1, usd: 4 },
    ]);
    expect((await monthlyCap(db, NOW)).spentUsd).toBe(1);
  });

  it("show the payers the filter chooses, and their rows add up to the page total for each filter", async () => {
    vi.stubEnv("SPEND_SITE", "alpha");
    await call({ at: "2026-12-18T01:00:00Z", usd: 1, site: "alpha" });
    await call({ at: "2026-12-18T02:00:00Z", usd: 10, site: "beta" });
    await call({ at: "2026-12-18T03:00:00Z", usd: 100 });
    await call({ at: "2026-12-18T04:00:00Z", usd: 4, owner: "ann", reader: "ann", site: "beta" });
    await call({ at: "2026-12-18T05:00:00Z", usd: 2, owner: "bob", reader: "bob", site: "alpha" });

    expect((await report("month", "all")).payers).toEqual([
      { payer: "site", calls: 1, usd: 1 },
      { payer: "own", calls: 2, usd: 6 },
    ]);
    expect((await report("month", "site")).payers).toEqual([{ payer: "site", calls: 1, usd: 1 }]);
    expect((await report("month", "own")).payers).toEqual([{ payer: "own", calls: 2, usd: 6 }]);
    for (const payer of ["all", "site", "own"] as const) {
      const { totals, payers } = await report("month", payer);
      expect(payers.reduce((sum, p) => sum + p.usd, 0)).toBeCloseTo(totals.usd);
      expect(payers.reduce((sum, p) => sum + p.calls, 0)).toBe(totals.calls);
    }
  });

  it("show the monthly cap as admission reads it: spent this month, held by work running, and the room left", async () => {
    vi.stubEnv("STORY_MONTHLY_USD", "10");
    await call({ at: "2026-12-18T01:00:00Z", usd: 2 });
    await call({ at: "2026-11-30T23:00:00Z", usd: 50 });
    await db
      .insertInto("spend_reservation")
      .values({ id: randomUUID(), site: null, usd: "3.000000", expires_at: new Date(Date.now() + 60_000) })
      .execute();

    const cap = { capUsd: 10, spentUsd: 2, heldUsd: 3, roomUsd: 5 };
    expect(await monthlyCap(db, NOW)).toEqual(cap);
    expect((await report("month")).cap).toEqual(cap);
    expect((await report("today")).cap).toBeNull();
    vi.stubEnv("STORY_MONTHLY_USD", undefined);
    expect((await monthlyCap(db, NOW)).roomUsd).toBeNull();
  });
});

describe("the readers", () => {
  it("are the top 20 by spend, and the rest summed into one row", () => {
    const rows: ReaderSpend[] = Array.from({ length: 22 }, (_, i) => ({ label: `r${i}`, email: null, calls: 1, usd: i + 1 }));
    const { shown, others } = topReaders(rows);
    expect(shown).toHaveLength(20);
    expect(shown[0].usd).toBe(22);
    expect(others).toEqual({ readers: 2, calls: 2, usd: 1 + 2 });
  });

  it("merge the signed-out readers, and the calls with no reader, into one row each", async () => {
    await call({ at: "2026-12-18T01:00:00Z", usd: 1, reader: "anon_1b2c3d4e5f60718293a4b5c6d7e8f901" });
    await call({ at: "2026-12-18T02:00:00Z", usd: 2, reader: "anon_0f1e2d3c4b5a69788796a5b4c3d2e1f0" });
    await call({ at: "2026-12-18T03:00:00Z", usd: 4 });
    expect((await report("today")).readers.shown).toEqual([
      { label: "No reader (builds, system)", email: null, calls: 1, usd: 4 },
      { label: "Signed-out readers", email: null, calls: 2, usd: 3 },
    ]);
  });
});
