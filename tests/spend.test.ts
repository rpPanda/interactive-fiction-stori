import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "@/src/db";
import { readerMonthSpend, readerSiteSpend24h, reservedSpend, reserveSiteSpend, siteSpend, siteUserDailyUsd } from "@/src/llm/spend";
import { createTestDb } from "./test-db";

let db: Db;
let drop: () => Promise<void>;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
});
afterAll(async () => {
  await drop();
});
beforeEach(async () => {
  vi.stubEnv("SPEND_SITE", undefined);
  await db.deleteFrom("model_call").execute();
  await db.deleteFrom("spend_reservation").execute();
});
afterEach(() => vi.unstubAllEnvs());

interface Row {
  at: string | Date;
  usd: number | null;
  stage?: string;
  site?: string | null;
  owner?: string | null;
  reader?: string | null;
}

async function call({ at, usd, stage = "story-chapter", site = null, owner = null, reader = null }: Row) {
  await db
    .insertInto("model_call")
    .values({
      id: randomUUID(),
      stage,
      prompt_id: "p",
      prompt_version: 1,
      provider: "openai",
      model: "m",
      settings: "{}",
      request_sha256: "x",
      request: "{}",
      latency_ms: 1,
      attempt: 1,
      fallback_used: false,
      cost_usd: usd === null ? null : usd.toFixed(6),
      created_at: new Date(at),
      site,
      key_owner: owner,
      reader_id: reader,
    })
    .execute();
}

describe("the month", () => {
  const edge = async () => {
    await call({ at: "2026-11-30T23:59:59Z", usd: 1 });
    await call({ at: "2026-12-01T00:00:00Z", usd: 2 });
  };

  it("starts at midnight UTC on the 1st, for the site", async () => {
    await edge();
    expect(await siteSpend(db, "month", new Date("2026-12-15T10:00:00Z"))).toBe(2);
    expect(await siteSpend(db, "month", new Date("2026-11-30T12:00:00Z"))).toBe(1);
  });

  it("starts at midnight UTC on the 1st, for a reader's key", async () => {
    await call({ at: "2026-11-30T23:59:59Z", usd: 1, owner: "r1" });
    await call({ at: "2026-12-01T00:00:00Z", usd: 2, owner: "r1" });
    expect(await readerMonthSpend(db, "r1", new Date("2026-12-15T10:00:00Z"))).toBe(2);
    expect(await readerMonthSpend(db, "r1", new Date("2026-11-30T12:00:00Z"))).toBe(1);
  });

  it("counts every stage, and a story call with no cost as the most it could have cost, other stages as nothing", async () => {
    await call({ at: "2026-12-02T00:00:00Z", usd: 1, stage: "builder-read" });
    await call({ at: "2026-12-02T00:00:00Z", usd: null, stage: "story-chapter" });
    await call({ at: "2026-12-02T00:00:00Z", usd: null, stage: "builder-read" });
    expect(await siteSpend(db, "month", new Date("2026-12-15T00:00:00Z"))).toBeCloseTo(1.2, 6);
  });

  it("counts only this site's calls when SPEND_SITE is set, never copied local rows", async () => {
    const now = new Date("2026-12-15T00:00:00Z");
    await call({ at: "2026-12-02T00:00:00Z", usd: 1, site: "cloudflare" });
    await call({ at: "2026-12-02T00:00:00Z", usd: 10, site: null });
    await call({ at: "2026-12-02T00:00:00Z", usd: 100, site: "elsewhere" });
    expect(await siteSpend(db, "month", now)).toBe(111);
    vi.stubEnv("SPEND_SITE", "cloudflare");
    expect(await siteSpend(db, "month", now)).toBe(1);
  });

  it("leaves a reader's own key out of the site's spend, and counts it for the reader (a refused call counts nothing)", async () => {
    const now = new Date("2026-12-15T00:00:00Z");
    await call({ at: "2026-12-02T00:00:00Z", usd: 1 });
    await call({ at: "2026-12-02T00:00:00Z", usd: 4, owner: "r1" });
    await call({ at: "2026-12-03T00:00:00Z", usd: null, owner: "r1" });
    await call({ at: "2026-12-03T00:00:00Z", usd: 8, owner: "r2" });
    expect(await siteSpend(db, "month", now)).toBe(1);
    expect(await readerMonthSpend(db, "r1", now)).toBe(4);
  });
});

describe("the day", () => {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000);

  it("is the last 24 hours of story stages on the site's keys, a call with no cost at the most it could cost", async () => {
    await call({ at: hoursAgo(1), usd: 1 });
    await call({ at: hoursAgo(2), usd: null });
    await call({ at: hoursAgo(25), usd: 50 });
    await call({ at: hoursAgo(1), usd: 70, stage: "builder-read" });
    await call({ at: hoursAgo(1), usd: 90, owner: "r1" });
    // Whatever site made it: the daily window has never looked at it.
    await call({ at: hoursAgo(1), usd: 3, site: "elsewhere" });
    vi.stubEnv("SPEND_SITE", "cloudflare");
    expect(await siteSpend(db, "day")).toBeCloseTo(4.2, 6);
  });

  it("counts the grader and the reviewer, which are story work too", async () => {
    await call({ at: hoursAgo(1), usd: 1, stage: "story-grade" });
    await call({ at: hoursAgo(1), usd: 2, stage: "story-review" });
    await call({ at: hoursAgo(1), usd: null, stage: "story-review" });
    expect(await siteSpend(db, "day")).toBeCloseTo(3.2, 6);
  });

  it("counts the story's agents, whose steps replace story calls", async () => {
    await call({ at: hoursAgo(1), usd: 0.5, stage: "agent-showrunner" });
    await call({ at: hoursAgo(1), usd: 0.25, stage: "agent-research" });
    expect(await siteSpend(db, "day")).toBeCloseTo(0.75, 6);
  });

  it("counts site-paid kit drafts, but leaves the author's site-key share unchanged", async () => {
    await call({ at: hoursAgo(1), usd: 0.2, stage: "look.draft", reader: "r1" });
    await call({ at: hoursAgo(1), usd: 0.8, stage: "look.draft", owner: "r1", reader: "r1" });
    expect(await siteSpend(db, "day")).toBe(0.2);
    expect(await readerSiteSpend24h(db, "r1")).toBe(0);
  });
});

describe("a reader's share of the site's keys", () => {
  const now = new Date("2026-12-15T12:00:00Z");

  it("is their site-paid spend in the 24 hours before now: older calls roll out, other readers and their own key do not count", async () => {
    await call({ at: "2026-12-15T11:00:00Z", usd: 0.2, owner: null });
    await call({ at: "2026-12-15T11:00:00Z", usd: null });
    await call({ at: "2026-12-14T12:00:01Z", usd: 0.1 });
    await call({ at: "2026-12-14T12:00:00Z", usd: 50 });
    await call({ at: "2026-12-15T11:00:00Z", usd: 70, owner: "r1" });
    await db.updateTable("model_call").set({ reader_id: "r1" }).execute();
    await call({ at: "2026-12-15T11:00:00Z", usd: 90 });
    expect(await readerSiteSpend24h(db, "r1", now)).toBeCloseTo(0.5, 6);
    expect(await readerSiteSpend24h(db, "r1", new Date("2026-12-15T12:00:01Z"))).toBeCloseTo(0.4, 6);
    expect(await readerSiteSpend24h(db, "r1", new Date("2026-12-16T10:30:00Z"))).toBeCloseTo(0.4, 6);
    expect(await readerSiteSpend24h(db, "r1", new Date("2026-12-16T11:30:00Z"))).toBe(0);
    expect(await readerSiteSpend24h(db, "r1", new Date("2026-12-17T00:00:00Z"))).toBe(0);
    expect(await readerSiteSpend24h(db, "nobody", now)).toBe(0);
  });

  it("counts story work and covers only, not builds or key tests", async () => {
    const now = new Date("2026-12-15T12:00:00Z");
    for (const stage of ["story-plan", "story-chapter", "story-choices", "story-memory", "plate", "survey", "facts", "key-test"]) await call({ at: "2026-12-15T11:00:00Z", usd: 0.1, stage });
    await db.updateTable("model_call").set({ reader_id: "r1" }).execute();
    expect(await readerSiteSpend24h(db, "r1", now)).toBeCloseTo(0.5, 6);
  });

  it("with no time given, reads the database's clock, so a call it recorded just now counts when the app's clock is behind", async () => {
    await db
      .insertInto("model_call")
      .values({ id: randomUUID(), stage: "story-chapter", prompt_id: "p", prompt_version: 1, provider: "openai", model: "m", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: "0.300000", created_at: sql<Date>`now()`, reader_id: "r1" })
      .execute();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(Date.now() - 60 * 60 * 1000));
      expect(await readerSiteSpend24h(db, "r1")).toBeCloseTo(0.3, 6);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is off unless SITE_USER_DAILY_USD is set, read at each call", () => {
    vi.stubEnv("SITE_USER_DAILY_USD", undefined);
    expect(siteUserDailyUsd()).toBeNull();
    vi.stubEnv("SITE_USER_DAILY_USD", "2");
    expect(siteUserDailyUsd()).toBe(2);
  });
});

describe("the limits", () => {
  async function limits(env: Record<string, string | undefined>) {
    vi.resetModules();
    for (const name of ["STORY_DAILY_USD", "STORY_MONTHLY_USD"]) vi.stubEnv(name, env[name]);
    return (await import("@/src/story/service")).LIMITS;
  }

  it("is a daily $5 and no monthly limit when nothing is set", async () => {
    expect(await limits({})).toMatchObject({ dailyUsd: 5, monthlyUsd: null });
  });

  it("has no daily limit when only the monthly one is set", async () => {
    expect(await limits({ STORY_MONTHLY_USD: "10" })).toMatchObject({ dailyUsd: null, monthlyUsd: 10 });
  });

  it("has both when both are set, and the daily one alone as before", async () => {
    expect(await limits({ STORY_MONTHLY_USD: "10", STORY_DAILY_USD: "2" })).toMatchObject({ dailyUsd: 2, monthlyUsd: 10 });
    expect(await limits({ STORY_DAILY_USD: "7" })).toMatchObject({ dailyUsd: 7, monthlyUsd: null });
  });

  it("treats a limit that is not a number as nothing to spend", async () => {
    expect(await limits({ STORY_MONTHLY_USD: "ten" })).toMatchObject({ monthlyUsd: 0 });
  });
});

describe("reservations against the site's month, shared across processes", () => {
  const monthly = { dailyUsd: null, monthlyUsd: 10 };
  const held = () => db.selectFrom("spend_reservation").select(["site", "usd"]).orderBy("created_at").execute();

  it("admits only one of two concurrent reservations when the month has room for one", async () => {
    await call({ at: new Date(), usd: 7 });
    const [a, b] = await Promise.all([reserveSiteSpend(db, 2, monthly, "r1"), reserveSiteSpend(db, 2, monthly, "r2")]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    expect(await held()).toHaveLength(1);
    await (a ?? b)!();
    expect(await held()).toEqual([]);
    expect(await reserveSiteSpend(db, 2, monthly)).not.toBeNull();
  });

  it("holds a burst of concurrent estimates to the month: the ones that fit are admitted and the rest refused", async () => {
    await call({ at: new Date(), usd: 4 });
    const results = await Promise.all(["r1", "r2", "r3", "r4", "r5"].map((reader) => reserveSiteSpend(db, 3, monthly, reader)));
    expect(results.filter(Boolean)).toHaveLength(2);
    expect(await held()).toHaveLength(2);
  });

  it("holds the day window to the same reservations, and reserves nothing when no limit is set", async () => {
    expect(await reserveSiteSpend(db, 3, { dailyUsd: 4, monthlyUsd: null })).not.toBeNull();
    expect(await reserveSiteSpend(db, 2, { dailyUsd: 4, monthlyUsd: null })).toBeNull();
    await db.deleteFrom("spend_reservation").execute();
    await (await reserveSiteSpend(db, 50, { dailyUsd: null, monthlyUsd: null }))!();
    expect(await held()).toEqual([]);
  });

  it("ignores another site's reservations and expired ones", async () => {
    vi.stubEnv("SPEND_SITE", "cloudflare");
    const row = (site: string | null, expires: string) => db.insertInto("spend_reservation").values({ id: randomUUID(), site, usd: "9.000000", expires_at: new Date(expires) }).execute();
    await row("elsewhere", "2999-01-01T00:00:00Z");
    await row(null, "2999-01-01T00:00:00Z");
    await row("cloudflare", "2000-01-01T00:00:00Z");
    expect(await reservedSpend(db)).toBe(0);
    expect(await reserveSiteSpend(db, 9, monthly)).not.toBeNull();
    expect(await reservedSpend(db)).toBe(9);
    expect(await reserveSiteSpend(db, 2, monthly)).toBeNull();
    expect((await held()).filter((r) => r.site === "cloudflare")).toHaveLength(1);
  });
});

describe("the backfill in migration 0044", () => {
  it("records $0 for a failed call with no token counts and no output text, and changes no other row, whatever is run twice", async () => {
    const row = async (fields: { error: string | null; cost_usd?: string; input_tokens?: number; output_tokens?: number; raw_output?: string }) => {
      const id = randomUUID();
      await db
        .insertInto("model_call")
        .values({ id, stage: "story-chapter", prompt_id: "p", prompt_version: 1, provider: "openai", model: "gpt-6-luna", settings: "{}", request_sha256: "x", request: "{}", latency_ms: 1, attempt: 1, fallback_used: false, cost_usd: null, input_tokens: null, output_tokens: null, ...fields })
        .execute();
      return id;
    };
    const refused = await row({ error: "HTTP 400: Unsupported parameter: 'max_tokens'" });
    const unconnected = await row({ error: "Cannot connect to API: Connect Timeout Error" });
    const overloaded = await row({ error: "HTTP 503: The server is overloaded or not ready yet." });
    const serverFailed = await row({ error: "The server had an error processing your request." });
    const withoutError = await row({ error: null });
    const withInputTokens = await row({ error: "no valid object", input_tokens: 120 });
    const withOutputTokens = await row({ error: "truncated: finish reason length", output_tokens: 80 });
    const priced = await row({ error: null, cost_usd: "0.500000" });
    const withOutputText = await row({ error: "Cannot connect to API: Connect Timeout Error", raw_output: "Once upon" });
    const withEmptyOutput = await row({ error: "HTTP 400: Unsupported parameter: 'max_tokens'", raw_output: "" });
    const costs = async () => Object.fromEntries((await db.selectFrom("model_call").select(["id", "cost_usd"]).execute()).map((r) => [r.id, r.cost_usd === null ? null : Number(r.cost_usd)]));

    const migration = readFileSync("db/migrations/0044_price_failed_calls.sql", "utf8");
    await sql.raw(migration).execute(db);
    expect(await costs()).toEqual({
      [refused]: 0,
      [unconnected]: 0,
      [overloaded]: 0,
      [serverFailed]: 0,
      [withoutError]: null,
      [withInputTokens]: null,
      [withOutputTokens]: null,
      [withOutputText]: null,
      [withEmptyOutput]: 0,
      [priced]: 0.5,
    });

    const once = await costs();
    await sql.raw(migration).execute(db);
    expect(await costs()).toEqual(once);
  });
});
