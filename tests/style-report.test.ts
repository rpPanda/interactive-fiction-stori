import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "@/src/db";
import { NEUTRAL_KIT } from "@/src/looks/current";
import { type MilestoneKind, RETENTION_DAYS } from "@/src/story/reading-report";
import { type KitRef, type StyleRow, styleReport } from "@/src/story/style-report";
import { OPERATION_SCHEMA_VERSION } from "@/src/world/operations";
import { snapshotAt } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";

const run = promisify(execFile);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const FROM = new Date("2026-12-01T00:00:00Z");
const TO = new Date("2026-12-08T00:00:00Z");
/** Seven days after `TO`, so every start in the window is mature (M3's rule). */
const ASOF = new Date("2026-12-15T00:00:00Z");
const NOW = new Date("2026-12-16T12:00:00Z");
const A: KitRef = { id: "a", source: "house: Woodcut" };
const B: KitRef = { id: "b", source: "draft: Second look" };

interface EditionOptions {
  pin: number | null;
  kit: KitRef | null;
  world?: string;
  owned?: boolean;
  start?: Date;
  /** Hours after the start of the first choice; null for none. Two by default. */
  chooseAfterHours?: number | null;
  waitMs?: number | null;
  finished?: boolean;
}

/** One reader's edition: its started row, its first page, and its first choice unless `chooseAfterHours` is null. */
function edition(storyId: string, options: EditionOptions): StyleRow[] {
  const start = options.start ?? FROM;
  const base = { storyId, worldId: options.world ?? "W", owned: options.owned ?? true, pin: options.pin, kit: options.kit };
  const row = (kind: MilestoneKind, at: Date, chapter = 0, elapsedMs: number | null = null): StyleRow => ({ ...base, kind, chapter, at, elapsedMs });
  const chooseAfter = options.chooseAfterHours === undefined ? 2 : options.chooseAfterHours;
  return [
    row("started", start),
    row("page_seen", new Date(start.getTime() + HOUR), 1, options.waitMs === undefined ? 1000 : options.waitMs),
    ...(chooseAfter === null ? [] : [row("chosen", new Date(start.getTime() + chooseAfter * HOUR), 1)]),
    ...(options.finished ? [row("finished", new Date(start.getTime() + 3 * DAY))] : []),
  ];
}

/** `count` editions one hour apart in the window, the first `stopped` of them with no choice. */
function cohort(prefix: string, count: number, stopped: number, options: Pick<EditionOptions, "pin" | "kit">): StyleRow[] {
  return Array.from({ length: count }, (_, i) =>
    edition(`${prefix}${i}`, { ...options, start: new Date(FROM.getTime() + i * HOUR), chooseAfterHours: i < stopped ? null : 2 }),
  ).flat();
}

const report = (rows: StyleRow[]) => styleReport({ from: FROM, to: TO, asOf: ASOF, now: NOW, rows });

describe("the page comparison", () => {
  it("flags a later kit whose stop rate is at least twice the earlier one's, with 20 mature starts on each side", () => {
    const flagged = report([...cohort("a", 20, 4, { pin: 1, kit: A }), ...cohort("b", 20, 8, { pin: 2, kit: B })]);
    expect(flagged.worlds[0].comparisons).toMatchObject([{ verdict: "flag", earlier: { mature: 20, stopped: 4 }, later: { mature: 20, stopped: 8 } }]);
    expect(flagged.flagged).toBe(1);
  });

  it("does not flag a later kit just under twice", () => {
    const under = report([...cohort("a", 20, 4, { pin: 1, kit: A }), ...cohort("b", 20, 7, { pin: 2, kit: B })]);
    expect(under.worlds[0].comparisons[0].verdict).toBe("no flag");
    expect(under.flagged).toBe(0);
  });

  it("compares nothing below 20 mature starts on either side", () => {
    const small = report([...cohort("a", 19, 2, { pin: 1, kit: A }), ...cohort("b", 19, 8, { pin: 2, kit: B })]);
    const oneShort = report([...cohort("c", 20, 4, { pin: 1, kit: A }), ...cohort("d", 19, 8, { pin: 2, kit: B })]);
    expect(small.worlds[0].comparisons[0].verdict).toBe("too few starts to compare");
    expect(oneShort.worlds[0].comparisons[0].verdict).toBe("too few starts to compare");
    expect(small.flagged).toBe(0);
  });

  it("gives a world with one kit no comparison", () => {
    const single = report(cohort("a", 20, 4, { pin: 1, kit: A }));
    expect(single.worlds).toMatchObject([{ kits: [{ kit: A, starts: 20, mature: 20, stopped: 4 }], comparisons: [] }]);
  });

  it("reports a window with no starts as nothing observed", () => {
    expect(report([])).toMatchObject({ starts: 0, pinned: 0, worlds: [], flagged: 0, history: { coverageStart: null, complete: true } });
  });

  it("counts a start as stopped only once it is a week old, and a first choice only within a week of starting", () => {
    const young = styleReport({
      from: FROM,
      to: ASOF,
      asOf: ASOF,
      now: NOW,
      rows: edition("y", { pin: 1, kit: A, start: new Date(ASOF.getTime() - 3 * DAY), chooseAfterHours: null }),
    });
    expect(young.worlds[0].kits[0]).toMatchObject({ starts: 1, mature: 0, stopped: 0 });
    const late = report(edition("l", { pin: 1, kit: A, chooseAfterHours: 8 * 24 }));
    expect(late.worlds[0].kits[0]).toMatchObject({ mature: 1, chose: 0, stopped: 1 });
  });

  it("leaves out an edition with no pin, which reads the live kit, and one with no reader, and says how many", () => {
    const left = report([...edition("u", { pin: null, kit: null }), ...edition("n", { pin: 1, kit: A, owned: false })]);
    expect(left).toMatchObject({ starts: 1, pinned: 0, unpinned: 1, unowned: 1, worlds: [] });
  });

  it("orders a world's kits by their pin, so the page the log held before its first kit comes first", () => {
    const ordered = report([...cohort("b", 20, 3, { pin: 1, kit: A }), ...cohort("n", 20, 2, { pin: 0, kit: null })]);
    expect(ordered.worlds[0].kits.map((kit) => kit.kit)).toEqual([null, A]);
    expect(ordered.worlds[0].comparisons[0].verdict).toBe("no flag");
  });

  it("flags a stop after a kit with no stops as the rule reads (twice nothing), and never flags a later kit with no stops", () => {
    const fromNothing = report([...cohort("a", 20, 0, { pin: 1, kit: A }), ...cohort("b", 20, 1, { pin: 2, kit: B })]);
    expect(fromNothing.worlds[0].comparisons[0].verdict).toBe("flag");
    const quiet = report([...cohort("c", 20, 0, { pin: 1, kit: A }), ...cohort("d", 20, 0, { pin: 2, kit: B })]);
    expect(quiet.worlds[0].comparisons[0].verdict).toBe("no flag");
  });

  it("counts a start on from and not one on to", () => {
    expect(report([...edition("x", { pin: 1, kit: A, start: FROM }), ...edition("y", { pin: 1, kit: A, start: TO })])).toMatchObject({ starts: 1 });
  });

  it("does not call a window complete when it starts before the retention cutoff", () => {
    const old = styleReport({ from: FROM, to: TO, asOf: ASOF, now: new Date(FROM.getTime() + (RETENTION_DAYS + 10) * DAY), rows: [] });
    expect(old.history.complete).toBe(false);
    expect(report([]).history.complete).toBe(true);
  });
});

// The same rules through the database: each kit is a real kit.set in the world's log, read back by a replay to the edition's pin.
const TODAY = new Date(new Date().toISOString().slice(0, 10));
const DB_ASOF = TODAY;
const DB_TO = new Date(DB_ASOF.getTime() - 7 * DAY);
const DB_FROM = new Date(DB_TO.getTime() - 14 * DAY);
const day = (date: Date) => date.toISOString().slice(0, 10);
const KIT_A = { kit: NEUTRAL_KIT, source: "house: Woodcut" };
const KIT_B = { kit: { ...NEUTRAL_KIT, name: "Second look" }, source: "draft: Second look" };
const WORLDS = [
  { name: "Flagged world", kits: [KIT_A, KIT_B], cohorts: [{ pin: 1, count: 20, stopped: 4 }, { pin: 2, count: 20, stopped: 8 }] },
  { name: "Small world", kits: [KIT_A, KIT_B], cohorts: [{ pin: 1, count: 19, stopped: 2 }, { pin: 2, count: 19, stopped: 8 }] },
  { name: "One kit world", kits: [KIT_A], cohorts: [{ pin: 1, count: 12, stopped: 3 }] },
  { name: "Before any kit", kits: [], cohorts: [{ pin: 0, count: 3, stopped: 1 }] },
];

async function seedWorlds(db: Db): Promise<void> {
  let serial = 0;
  for (const spec of WORLDS) {
    const world = randomUUID();
    await db.insertInto("world").values({ id: world, name: spec.name }).execute();
    if (spec.kits.length > 0) {
      const operations = spec.kits.map((kit, i) => ({
        world_id: world,
        seq: i + 1,
        id: randomUUID(),
        kind: "kit.set",
        schema_version: OPERATION_SCHEMA_VERSION,
        payload: JSON.stringify({ kind: "kit.set", ...kit }),
        layer: "curator",
        actor: "test",
        proposal_id: null,
      }));
      await db.insertInto("operation").values(operations).execute();
    }
    const stories = [];
    const milestones = [];
    for (const cohort of spec.cohorts) {
      for (let i = 0; i < cohort.count; i++) {
        const n = serial++;
        const id = randomUUID();
        const start = new Date(DB_FROM.getTime() + n * HOUR);
        const at = (hours: number) => new Date(start.getTime() + hours * HOUR);
        stories.push({ id, world_id: world, reader_id: `reader-${n}`, world_seq: cohort.pin });
        milestones.push(
          { story_id: id, kind: "started", chapter: 0, created_at: start, elapsed_ms: null, answer: null },
          { story_id: id, kind: "page_seen", chapter: 1, created_at: at(1), elapsed_ms: 1000 * (1 + (n % 5)), answer: null },
          ...(i < cohort.stopped ? [] : [{ story_id: id, kind: "chosen", chapter: 1, created_at: at(2), elapsed_ms: null, answer: null }]),
          ...(n % 3 === 0 ? [{ story_id: id, kind: "finished", chapter: 0, created_at: at(72), elapsed_ms: null, answer: null }] : []),
        );
      }
    }
    await db.insertInto("story").values(stories).execute();
    await db.insertInto("reading_milestone").values(milestones).execute();
  }
}

describe("scripts/report-style.ts", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    testDb = await createTestDb();
    await seedWorlds(testDb.db);
  });
  afterAll(() => testDb.drop());

  const cli = (args: string[]) =>
    run("npx", ["tsx", "scripts/report-style.ts", ...args], { env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", DATABASE_URL: testDb.url, NODE_ENV: "test" } });
  const WINDOW = ["--from", day(DB_FROM), "--to", day(DB_TO), "--as-of", day(DB_ASOF)];

  it("compares the seeded worlds: one flag at a doubled stop rate, counts only below 20, no comparison for one kit", async () => {
    const { stdout } = await cli(WINDOW);
    expect(stdout.match(/FLAG/g)).toHaveLength(1);
    expect(stdout).toContain("FLAG stopped before first choice 20% (4 of 20) then 40% (8 of 20)");
    expect(stdout).toMatch(/Flags, stopped before first choice: 1 of 2 comparisons/);
    expect(stdout).toContain("kit 1 (house: Woodcut): starts 20, mature 20; first choice 16 of 20; stopped before first choice 4 of 20");
    expect(stdout).toContain("too few starts to compare (needs 20 mature starts on each side)");
    expect(stdout.match(/one kit version in this window: no comparison/g)).toHaveLength(2);
    expect(stdout).toContain("kit 1 (no kit in the world's log at the pin)");
  }, 60_000);

  it("prints no identifier, reader or world name", async () => {
    const { stdout } = await cli(WINDOW);
    expect(stdout).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(stdout).not.toMatch(/reader-|Flagged world|Small world|One kit world|Before any kit/);
  }, 60_000);

  it("names at each pin the kit the reading page's own snapshot of the log holds", async () => {
    const world = await testDb.db.selectFrom("world").select("id").where("name", "=", "Flagged world").executeTakeFirstOrThrow();
    const sources = await Promise.all([0, 1, 2].map(async (pin) => (await snapshotAt(testDb.db, world.id, pin)).state.look.look?.source ?? null));
    expect(sources).toEqual([null, "house: Woodcut", "draft: Second look"]);
  });

  it("says there is no data in a window with no starts, and exits cleanly", async () => {
    const { stdout } = await cli(["--from", day(new Date(DB_FROM.getTime() - 60 * DAY)), "--to", day(new Date(DB_FROM.getTime() - 46 * DAY)), "--as-of", day(DB_ASOF)]);
    expect(stdout).toMatch(/no data in this window/);
  }, 60_000);

  it("refuses a malformed date with a non-zero exit", async () => {
    await expect(cli(["--from", "2026-02-30", "--to", "2026-12-17", "--as-of", "2026-12-17"])).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("--from") });
  }, 60_000);
});
