import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROMANCE_SETTINGS, ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { readingReport, RETENTION_DAYS, reportWindow, type MilestoneKind, type MilestoneRow, type ReadingReport } from "@/src/story/reading-report";
import { appendStoryOperations } from "@/src/story/store";
import { pruneTarget } from "@/scripts/prune-milestones";
import { createTestDb } from "./test-db";

const run = promisify(execFile);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const FROM = new Date("2026-12-01T00:00:00Z");
const TO = new Date("2026-12-17T00:00:00Z");
const NOW = new Date("2026-12-16T12:00:00Z");
/** Fifteen days before `TO`: the card's starts, old enough for every window to have closed. */
const D0 = new Date("2026-12-02T00:00:00Z");

const at = (base: Date, hours: number) => new Date(base.getTime() + hours * HOUR);
const row = (storyId: string, readerId: string | null, kind: MilestoneKind, when: Date, chapter = 0, extra: Partial<MilestoneRow> = {}): MilestoneRow => ({
  storyId,
  readerId,
  kind,
  chapter,
  at: when,
  elapsedMs: null,
  answer: null,
  ...extra,
});

/** Every story is short (four chapters) unless `lengths` says otherwise. */
function report(milestones: MilestoneRow[], options: { lengths?: Record<string, number>; asOf?: Date; now?: Date } = {}): ReadingReport {
  const chapters = new Map(milestones.map((m): [string, number] => [m.storyId, 4]));
  for (const [storyId, count] of Object.entries(options.lengths ?? {})) chapters.set(storyId, count);
  return readingReport({ from: FROM, to: TO, asOf: options.asOf ?? TO, now: options.now ?? NOW, milestones, chapters });
}

/** The card's fixture. A finishes on day 2 and begins a new edition on day 8; B finishes on day 3 and rereads the same edition; C never finishes; D finishes on day 9; E began yesterday. */
const CARD: MilestoneRow[] = [
  row("a1", "A", "started", D0),
  row("a1", "A", "finished", at(D0, 48)),
  row("a2", "A", "started", at(D0, 192)),
  row("b1", "B", "started", D0),
  row("b1", "B", "finished", at(D0, 72)),
  row("c1", "C", "started", D0),
  row("d1", "D", "started", D0),
  row("d1", "D", "finished", at(D0, 216)),
  row("e1", "E", "started", at(TO, -24)),
];

describe("the reader cohort report", () => {
  it("reconciles the card's fixture: 2 of 4 finished, 1 of 2 returned, 1 of 4 north star, 1 pending starter", () => {
    expect(report(CARD)).toMatchObject({
      starters: 5,
      pendingStarters: 1,
      finished: { n: 2, of: 4 },
      returned: { n: 1, of: 2 },
      northStar: { n: 1, of: 4, pending: 1 },
    });
  });

  it("includes a start at from and not one at to, and a first-book ending at exactly 168 hours", () => {
    const edges = report([
      row("x1", "X", "started", FROM),
      row("y1", "Y", "started", TO),
      row("p1", "P", "started", D0),
      row("p1", "P", "finished", at(D0, 168)),
      row("q1", "Q", "started", D0),
      row("q1", "Q", "finished", new Date(D0.getTime() + 168 * HOUR + 60_000)),
    ]);
    expect(edges).toMatchObject({ starters: 3, excluded: { startedAfter: 1 }, finished: { n: 1, of: 3 } });
  });

  it("counts a return at exactly 168 hours after the ending, and not one at the ending itself", () => {
    const ending = at(D0, 24);
    const returns = report([
      row("r1", "R", "started", D0),
      row("r1", "R", "finished", ending),
      row("r2", "R", "started", ending),
      row("s1", "S", "started", D0),
      row("s1", "S", "finished", ending),
      row("s2", "S", "started", at(ending, 168)),
    ]);
    expect(returns).toMatchObject({ returned: { n: 1, of: 2 }, northStar: { n: 1, of: 2 } });
  });

  it("counts a return into a story of any length, and one after to, as long as it is before as-of", () => {
    const start = at(TO, -24);
    const ending = at(TO, 6);
    const later = report([row("v1", "V", "started", start), row("v1", "V", "finished", ending), row("v2", "V", "started", at(ending, 72))], {
      lengths: { v2: 9 },
      asOf: new Date("2026-12-30T00:00:00Z"),
    });
    expect(later).toMatchObject({ starters: 1, finished: { n: 1, of: 1 }, returned: { n: 1, of: 1 }, northStar: { n: 1, of: 1, pending: 0 } });
  });

  it("keeps a later short start out of the cohort when the reader's first observed start was medium", () => {
    const mixed = report(
      [row("m1", "M", "started", at(D0, 24)), row("s1", "M", "started", at(D0, 72)), row("m2", "N", "started", at(FROM, -72)), row("s2", "N", "started", at(D0, 24))],
      { lengths: { m1: 9, m2: 9 } },
    );
    expect(mixed).toMatchObject({ starters: 0, excluded: { startedBefore: 1, notShort: 1 } });
  });

  it("counts a repeated observation once", () => {
    expect(report([...CARD, ...CARD.map((m) => ({ ...m, at: at(m.at, 5) }))])).toEqual(report(CARD));
  });

  it("ignores observations after as-of, including a start and an ending", () => {
    expect(report([...CARD, row("c1", "C", "finished", at(TO, 1)), row("f1", "F", "started", at(TO, 1))])).toEqual(report(CARD));
  });

  it("does not count a return that started after as-of", () => {
    const late = CARD.map((m) => (m.storyId === "a2" ? { ...m, at: at(TO, 1) } : m));
    expect(report(late)).toMatchObject({ returned: { n: 0, of: 2 }, northStar: { n: 0, of: 4 } });
  });

  it("counts milestones with no start as orphans and those with no owner as unowned", () => {
    expect(report([...CARD, row("z1", "Z", "page_seen", D0, 1, { elapsedMs: 5000 }), row("u1", null, "started", D0)])).toMatchObject({
      starters: 5,
      excluded: { unowned: 1, orphans: 1 },
    });
  });

  it("reads each story at its pinned length: three chapters is a legacy short, nine a medium", () => {
    const pinned = report([row("l1", "L", "started", D0), row("m1", "M", "started", D0)], { lengths: { l1: 3, m1: 9 } });
    expect(pinned).toMatchObject({ starters: 1, excluded: { notShort: 1 } });
  });

  it("reports an empty database as nothing observed", () => {
    expect(report([])).toMatchObject({
      starters: 0,
      history: { coverageStart: null, complete: true },
      finished: { n: 0, of: 0 },
      northStar: { n: 0, of: 0, pending: 0 },
      wait: { opening: { n: 0, median: null, p95: null } },
    });
  });

  it("does not call a window complete when it starts before the retention cutoff", () => {
    expect(report(CARD, { now: new Date(FROM.getTime() + (RETENTION_DAYS + 10) * DAY) }).history.complete).toBe(false);
    expect(report(CARD).history.complete).toBe(true);
  });

  it("counts stages, waits by nearest rank with the missing ones apart, and feedback from finishers", () => {
    const readers = report([
      row("p1", "P1", "started", D0),
      row("p1", "P1", "page_seen", at(D0, 1), 1, { elapsedMs: 1000 }),
      row("p1", "P1", "chosen", at(D0, 2), 1),
      row("p1", "P1", "page_seen", at(D0, 3), 2, { elapsedMs: 5000 }),
      row("p1", "P1", "finished", at(D0, 5)),
      row("p1", "P1", "feedback", at(D0, 6), 0, { answer: "yes" }),
      row("p2", "P2", "started", D0),
      row("p2", "P2", "page_seen", at(D0, 1), 1, { elapsedMs: 2000 }),
      row("p2", "P2", "page_seen", at(D0, 3), 2),
      row("p3", "P3", "started", D0),
      row("p3", "P3", "page_seen", at(D0, 1), 1, { elapsedMs: 3000 }),
      row("p3", "P3", "page_seen", at(D0, 4), 2, { elapsedMs: 9000 }),
      row("p3", "P3", "finished", at(D0, 3)),
      row("p3", "P3", "feedback", at(D0, 4), 0, { answer: "no" }),
      row("p4", "P4", "started", D0),
      row("p4", "P4", "page_seen", at(D0, 1), 1, { elapsedMs: 4000 }),
    ]);
    expect(readers).toMatchObject({
      firstPage: { n: 4, of: 4 },
      firstChoice: { n: 1, of: 4 },
      finished: { n: 2, of: 4 },
      feedback: { yes: 1, maybe: 0, no: 1, answered: { n: 2, of: 2 } },
      wait: {
        opening: { n: 4, missing: 0, median: 2000, p95: 4000 },
        later: { n: 2, missing: 1, median: 5000, p95: 9000 },
      },
    });
  });

  it.each<[string, MilestoneRow[], Partial<ReadingReport>]>([
    [
      "stages written before the started row, each at its own time, still count",
      [row("w1", "W", "page_seen", at(D0, 1), 1), row("w1", "W", "chosen", at(D0, 2), 1), row("w1", "W", "finished", at(D0, 3)), row("w1", "W", "started", D0)],
      { firstPage: { n: 1, of: 1 }, firstChoice: { n: 1, of: 1 }, finished: { n: 1, of: 1 } },
    ],
    [
      "a page before its started row is not this book's, and a later choice still counts",
      [row("g1", "G", "page_seen", at(D0, -1), 1), row("g1", "G", "started", D0), row("g1", "G", "chosen", at(D0, 2), 1)],
      { firstPage: { n: 0, of: 1 }, firstChoice: { n: 1, of: 1 } },
    ],
    ["a page at the started instant counts", [row("s1", "S", "started", D0), row("s1", "S", "page_seen", D0, 1)], { firstPage: { n: 1, of: 1 } }],
    ["a page at the end of the first week counts", [row("e1", "E", "started", D0), row("e1", "E", "page_seen", at(D0, 168), 1)], { firstPage: { n: 1, of: 1 } }],
    [
      "a page a minute after the first week does not",
      [row("l1", "L", "started", D0), row("l1", "L", "page_seen", new Date(D0.getTime() + 168 * HOUR + 60_000), 1)],
      { firstPage: { n: 0, of: 1 } },
    ],
  ])("first-week stages: %s", (_name, rows, expected) => {
    expect(report(rows)).toMatchObject(expected);
  });

  it("reports chapter reach over the first week at each pinned length, leaving pending starters and orphaned pages out", () => {
    const reach = report(
      [
        row("p1", "P", "started", D0),
        row("p1", "P", "page_seen", at(D0, 1), 1),
        row("p1", "P", "chosen", at(D0, 2), 1),
        row("p1", "P", "page_seen", at(D0, 3), 2),
        row("p1", "P", "chosen", at(D0, 4), 2),
        row("p1", "P", "page_seen", at(D0, 5), 3),
        row("p1", "P", "chosen", at(D0, 6), 3),
        row("p1", "P", "page_seen", at(D0, 7), 4),
        row("p1", "P", "finished", at(D0, 8)),
        row("q1", "Q", "started", D0),
        row("q1", "Q", "page_seen", at(D0, 1), 1),
        row("q1", "Q", "chosen", at(D0, 2), 1),
        row("q1", "Q", "page_seen", at(D0, 3), 2),
        row("r1", "R", "started", D0),
        row("r1", "R", "page_seen", at(D0, 1), 1),
        row("s1", "S", "started", D0),
        row("s1", "S", "page_seen", at(D0, 1), 1),
        row("s1", "S", "chosen", at(D0, 2), 1),
        row("s1", "S", "page_seen", at(D0, 100), 2),
        row("t1", "T", "started", D0),
        row("t1", "T", "page_seen", at(D0, 1), 1),
        row("t1", "T", "chosen", at(D0, 2), 1),
        row("t1", "T", "page_seen", at(D0, 169), 2),
        row("l1", "L", "started", D0),
        row("l1", "L", "page_seen", at(D0, 1), 1),
        row("l1", "L", "chosen", at(D0, 2), 1),
        row("l1", "L", "page_seen", at(D0, 3), 2),
        row("l1", "L", "chosen", at(D0, 4), 2),
        row("l1", "L", "page_seen", at(D0, 5), 3),
        row("w1", "W", "started", at(TO, -72)),
        row("w1", "W", "page_seen", at(TO, -71), 1),
        // A start pruned by retention leaves its later pages orphaned: they belong to no starter.
        row("o1", "O", "page_seen", at(D0, 1), 1),
        row("o1", "O", "chosen", at(D0, 2), 1),
      ],
      { lengths: { l1: 3 } },
    );
    expect(reach).toMatchObject({ starters: 7, pendingStarters: 1, excluded: { orphans: 2 } });
    expect(reach.chapters).toEqual([
      { chapter: 1, seen: { n: 6, of: 6 }, chose: { n: 5, of: 6 }, nextSeen: { n: 4, of: 5 } },
      { chapter: 2, seen: { n: 4, of: 6 }, chose: { n: 2, of: 4 }, nextSeen: { n: 2, of: 2 } },
      { chapter: 3, seen: { n: 2, of: 6 }, chose: { n: 1, of: 1 }, nextSeen: { n: 1, of: 1 } },
      { chapter: 4, seen: { n: 1, of: 5 }, chose: { n: 0, of: 0 }, nextSeen: { n: 0, of: 0 } },
    ]);
    expect(reach.chapters[0].seen).toEqual(reach.firstPage);
  });
});

describe("the report's dates", () => {
  const LATER = new Date("2026-12-18T00:00:00Z");
  it("reads three UTC days, and refuses a malformed, reversed, empty or unclosed window", () => {
    expect(reportWindow({ from: "2026-12-01", to: "2026-12-17", asOf: "2026-12-17" }, LATER)).toEqual({ from: FROM, to: TO, asOf: TO });
    const refused = [
      {},
      { from: "2026-12-01", to: "2026-12-17" },
      { from: "2026-12-1", to: "2026-12-17", asOf: "2026-12-17" },
      { from: "2026/12/01", to: "2026-12-17", asOf: "2026-12-17" },
      { from: "2026-02-30", to: "2026-12-17", asOf: "2026-12-17" },
      { from: "2026-12-01T00:00:00Z", to: "2026-12-17", asOf: "2026-12-17" },
      { from: "2026-12-17", to: "2026-12-01", asOf: "2026-12-17" },
      { from: "2026-12-01", to: "2026-12-01", asOf: "2026-12-17" },
      { from: "2026-12-01", to: "2026-12-17", asOf: "2026-12-16" },
    ];
    for (const args of refused) expect(() => reportWindow(args, LATER), JSON.stringify(args)).toThrow();
  });

  it("refuses an as-of later than the clock, and reads one on the clock's own day", () => {
    expect(() => reportWindow({ from: "2026-12-01", to: "2026-12-16", asOf: "2026-12-17" }, NOW)).toThrow(/--as-of must not be later than now/);
    expect(reportWindow({ from: "2026-12-01", to: "2026-12-16", asOf: "2026-12-16" }, NOW)).toEqual({
      from: FROM,
      to: new Date("2026-12-16T00:00:00Z"),
      asOf: new Date("2026-12-16T00:00:00Z"),
    });
  });
});

const LOCAL = "postgres://eoo:eoo@localhost:54391/eoo";
const CLOUD_HOST = "ep-cool-darkness-123456.eu-central-1.aws.neon.tech";
const CLOUD = `postgres://owner:secret@${CLOUD_HOST}/neondb`;
const TUNNEL = "postgres://owner:secret@localhost:5433/neondb";
const PRUNE_USAGE = "prune:milestones takes only --confirm-host <host>";

describe("the prune guard", () => {
  // No DATABASE_URL and no cloud database in the environment: the URL and the arguments decide.
  const alone = {};

  it("runs on the default database with no flag while DATABASE_URL is unset, and names it by host, port and database only", () => {
    expect(pruneTarget(DEFAULT_DATABASE_URL, [], alone)).toEqual({ ok: true, target: "localhost:54391/eoo" });
  });

  it("refuses a set DATABASE_URL with no flag, even a loopback one: a tunnel to the cloud, with CLOUD_DATABASE_URL unset or another direct URL", () => {
    expect(pruneTarget(TUNNEL, [], { DATABASE_URL: TUNNEL })).toMatchObject({ ok: false, target: "localhost:5433/neondb", message: expect.stringContaining("--confirm-host localhost") });
    expect(pruneTarget(TUNNEL, [], { DATABASE_URL: TUNNEL, CLOUD_DATABASE_URL: CLOUD })).toMatchObject({ ok: false, message: expect.stringContaining("--confirm-host localhost") });
    expect(pruneTarget(LOCAL, [], { DATABASE_URL: LOCAL })).toMatchObject({ ok: false, message: expect.stringContaining("--confirm-host localhost") });
  });

  it("refuses any other target without the flag, even with DATABASE_URL absent from the environment: the rule follows the target, not the variable", () => {
    expect(pruneTarget(TUNNEL, [], alone)).toMatchObject({ ok: false, message: expect.stringContaining("--confirm-host localhost") });
    expect(pruneTarget("postgres://other:pw@localhost:54391/eoo", [], alone)).toMatchObject({ ok: false, message: expect.stringContaining("--confirm-host localhost") });
  });

  it("passes a set loopback DATABASE_URL only when --confirm-host names its host exactly", () => {
    const env = { DATABASE_URL: TUNNEL, CLOUD_DATABASE_URL: CLOUD };
    expect(pruneTarget(TUNNEL, ["--confirm-host", "localhost"], env)).toEqual({ ok: true, target: "localhost:5433/neondb" });
    for (const wrong of ["127.0.0.1", "localhost.", CLOUD_HOST]) {
      expect(pruneTarget(TUNNEL, ["--confirm-host", wrong], env), wrong).toMatchObject({ ok: false, message: "--confirm-host does not match the target host" });
    }
  });

  it("refuses a cloud database without the flag, names the host the flag must repeat, and prints no credentials", () => {
    const decision = pruneTarget(CLOUD, [], alone);
    expect(decision).toMatchObject({ ok: false, target: `${CLOUD_HOST}:5432/neondb`, message: expect.stringContaining(`--confirm-host ${CLOUD_HOST}`) });
    expect(JSON.stringify(decision)).not.toMatch(/secret|owner:/);
  });

  it("passes a cloud database only when --confirm-host names its host exactly", () => {
    expect(pruneTarget(CLOUD, ["--confirm-host", CLOUD_HOST], alone)).toEqual({ ok: true, target: `${CLOUD_HOST}:5432/neondb` });
    for (const wrong of [`${CLOUD_HOST}.`, "localhost", ""]) expect(pruneTarget(CLOUD, ["--confirm-host", wrong], alone)).toMatchObject({ ok: false });
  });

  it("refuses a local database that is also CLOUD_DATABASE_URL unless the flag names its host", () => {
    const tunnel = { CLOUD_DATABASE_URL: LOCAL };
    expect(pruneTarget(LOCAL, [], tunnel)).toMatchObject({ ok: false, message: expect.stringContaining("--confirm-host localhost") });
    expect(pruneTarget(LOCAL, ["--confirm-host", "localhost"], tunnel)).toEqual({ ok: true, target: "localhost:54391/eoo" });
  });

  it("refuses a flag that names another host, even on a local database", () => {
    expect(pruneTarget(LOCAL, ["--confirm-host", CLOUD_HOST], alone)).toMatchObject({ ok: false, message: "--confirm-host does not match the target host" });
  });

  it.each([
    ["an extra argument", ["--dry-run"]],
    ["a literal --", ["--"]],
    ["the flag without its host", ["--confirm-host"]],
    ["the flag and host joined", ["--confirm-host=localhost"]],
    ["the flag twice", ["--confirm-host", "localhost", "--confirm-host", "localhost"]],
  ])("rejects %s with the usage line, and does not echo it", (_name, args) => {
    expect(pruneTarget(LOCAL, args, alone)).toEqual({ ok: false, target: "localhost:54391/eoo", message: PRUNE_USAGE });
  });

  it("refuses a DATABASE_URL that is not a postgres URL, including an empty one, and echoes none of it", () => {
    expect(pruneTarget("not a url", [], alone)).toEqual({ ok: false, target: null, message: "DATABASE_URL is not a postgres:// URL" });
    expect(pruneTarget("", [], alone)).toMatchObject({ ok: false, target: null });
  });
});

// The report refuses an as-of after the clock, so the card's dates move to close today (UTC): its figures do not depend on them.
const SHIFT = new Date(new Date().toISOString().slice(0, 10)).getTime() - TO.getTime();
const day = (time: number) => new Date(time).toISOString().slice(0, 10);
const WINDOW = ["--from", day(FROM.getTime() + SHIFT), "--to", day(TO.getTime() + SHIFT), "--as-of", day(TO.getTime() + SHIFT)];

/** The card's fixture as the app stores it: each story begun with the short plan, then its observations. */
async function seedCard(db: Db): Promise<void> {
  const world = randomUUID();
  await db.insertInto("world").values({ id: world, name: "Reading report fixture" }).execute();
  const storyIds = new Map<string, string>();
  for (const observation of CARD) {
    if (storyIds.has(observation.storyId)) continue;
    const id = randomUUID();
    storyIds.set(observation.storyId, id);
    await db.insertInto("story").values({ id, world_id: world, reader_id: observation.readerId }).execute();
    await appendStoryOperations(db, id, [{ kind: "story.start", plan: ROMANCE_SHORT, settings: { ...ROMANCE_SETTINGS, length: "short" } }], "reader");
  }
  await db
    .insertInto("reading_milestone")
    .values(CARD.map((o) => ({ story_id: storyIds.get(o.storyId)!, kind: o.kind, chapter: o.chapter, created_at: new Date(o.at.getTime() + SHIFT), elapsed_ms: o.elapsedMs, answer: o.answer })))
    .execute();
}

describe("scripts/report-reading.ts and scripts/prune-milestones.ts", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  beforeAll(async () => {
    testDb = await createTestDb();
    await seedCard(testDb.db);
  });
  afterAll(() => testDb.drop());

  const cli = (file: string, args: string[], url: string) =>
    run("npx", ["tsx", `scripts/${file}.ts`, ...args], { env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", DATABASE_URL: url, NODE_ENV: "test" } });
  const script = (args: string[], url: string) => cli("report-reading", args, url);
  const pruneScript = (args: string[], url: string) => cli("prune-milestones", args, url);
  /** The error of a run that must fail; fails the test when the run succeeds. */
  const refusal = async (pending: Promise<unknown>) => {
    try {
      await pending;
    } catch (error) {
      return error as { code: number; stderr: string };
    }
    throw new Error("the script ran, and was expected to refuse");
  };

  it("prints the card's fixture reconciled, and no identifiers", async () => {
    const { stdout } = await script(WINDOW, testDb.url);
    expect(stdout).toMatch(/first-book ending\s+2\/4 \(50%\)/);
    expect(stdout).toMatch(/a different story started\s+1\/2 \(50%\)/);
    expect(stdout).toMatch(/North star \(4 starters 14 days old, 1 pending\): 1\/4 \(25%\)/);
    expect(stdout).toMatch(/chapter 4\n\s+page seen\s+0\/4 \(0%\) of starters with it/);
    expect(stdout).toMatch(/not observed to reach the next chapter/);
    expect(stdout).toMatch(/Reader wait to visible prose, opening page: n=0, missing 0, median —, p95 —/);
    expect(stdout).toMatch(/Reader wait, later pages: n=0, missing 0, median —, p95 —/);
    expect(stdout).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  }, 60_000);

  it("counts a corrected feedback answer once, at its latest answer, and the fixture still reconciles", async () => {
    const corrected = await createTestDb();
    try {
      await seedCard(corrected.db);
      // The answer is stamped a day after the ending, so it falls inside the window and before as-of: the fixture's own clock, which
      // SHIFT moved to close today, and not the wall clock at run time (a row stamped now() lands after as-of on any day of the run).
      const ending = await corrected.db
        .selectFrom("reading_milestone")
        .innerJoin("story", "story.id", "reading_milestone.story_id")
        .select(["reading_milestone.story_id", "reading_milestone.created_at"])
        .where("reading_milestone.kind", "=", "finished")
        .where("story.reader_id", "=", "A")
        .executeTakeFirstOrThrow();
      const answeredAt = new Date(ending.created_at.getTime() + DAY);
      const answer = (value: "yes" | "maybe" | "no") =>
        corrected.db
          .insertInto("reading_milestone")
          .values({ story_id: ending.story_id, kind: "feedback", chapter: 0, answer: value, created_at: answeredAt })
          .onConflict((conflict) => conflict.columns(["story_id", "kind", "chapter"]).doUpdateSet({ answer: value }))
          .execute();
      await answer("yes");
      await answer("no");
      expect(await corrected.db.selectFrom("reading_milestone").select("answer").where("kind", "=", "feedback").execute()).toEqual([{ answer: "no" }]);

      const { stdout } = await script(WINDOW, corrected.url);
      expect(stdout).toMatch(/Feedback from finishers: yes 0, maybe 0, no 1; answered 1\//);
      expect(stdout).toMatch(/first-book ending\s+2\/4 \(50%\)/);
    } finally {
      await corrected.drop();
    }
  }, 60_000);

  it("refuses a malformed date, and any deletion, with a non-zero exit: the report is read-only", async () => {
    await expect(script(["--from", "2026-02-30", "--to", "2026-12-17", "--as-of", "2026-12-17"], testDb.url)).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("--from"),
    });
    await expect(script(["--prune"], testDb.url)).rejects.toMatchObject({ code: 1, stderr: expect.stringContaining("--prune") });
  }, 60_000);

  it("reports an empty database as nothing observed", async () => {
    const empty = await createTestDb();
    try {
      const { stdout } = await script(WINDOW, empty.url);
      expect(stdout).toMatch(/Coverage none;/);
      expect(stdout).toMatch(/short starters 0;/);
    } finally {
      await empty.drop();
    }
  }, 60_000);

  it("prunes only observations older than the retention, prints only how many it removed, and refuses an extra argument without echoing it", async () => {
    const pruned = await createTestDb();
    try {
      const world = randomUUID();
      const story = randomUUID();
      await pruned.db.insertInto("world").values({ id: world, name: "Prune test world" }).execute();
      await pruned.db.insertInto("story").values({ id: story, world_id: world, reader_id: "P" }).execute();
      await pruned.db
        .insertInto("reading_milestone")
        .values([
          { story_id: story, kind: "started", chapter: 0, created_at: new Date(Date.now() - (RETENTION_DAYS + 10) * DAY) },
          { story_id: story, kind: "page_seen", chapter: 1, created_at: new Date() },
        ])
        .execute();
      const refused = await refusal(pruneScript(["--dry-run"], pruned.url));
      expect(refused).toMatchObject({ code: 1, stderr: expect.stringContaining(PRUNE_USAGE) });
      expect(refused.stderr).not.toContain("--dry-run");
      const { stdout } = await pruneScript(["--confirm-host", new URL(pruned.url).hostname], pruned.url);
      expect(stdout).toBe("1\n");
      expect(await pruned.db.selectFrom("reading_milestone").select("kind").execute()).toEqual([{ kind: "page_seen" }]);
    } finally {
      await pruned.drop();
    }
  }, 60_000);

  it("refuses a cloud target before it opens a pool, and names the host the flag must repeat", async () => {
    const error = await refusal(pruneScript([], CLOUD));
    expect(error).toMatchObject({ code: 1, stderr: expect.stringContaining(`--confirm-host ${CLOUD_HOST}`) });
    expect(error.stderr).not.toMatch(/ENOTFOUND|ECONNREFUSED|getaddrinfo|secret/);
  }, 60_000);
});
