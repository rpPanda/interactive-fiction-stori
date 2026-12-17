import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ROMANCE_SETTINGS, ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { MILESTONE_RETENTION_DAYS, parseReadingMilestone, pruneMilestones, type ReadingMilestoneInput } from "@/src/story/milestones";
import { loadStoryOperations, appendStoryOperations } from "@/src/story/store";
import { acceptedOffer, replayStory } from "@/src/story/state";
import { storyView } from "@/src/story/view";
import { createTestDb } from "./test-db";

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/src/auth/session", () => ({
  getSessionUser: async () => (session.userId ? { id: session.userId } : null),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => undefined,
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {},
  redirect: () => {},
}));

const OWNER_ID = "milestone-owner";
const OTHER_ID = "milestone-other";
const ANONYMOUS_ID = "anon_00000000000000000000000000000000";
const DAY_MS = 24 * 60 * 60 * 1000;
const savedDatabaseUrl = process.env.DATABASE_URL;

let testDb: Awaited<ReturnType<typeof createTestDb>>;
let recordOwnedReadingMilestone: typeof import("@/app/t/[slug]/read/record-milestone").recordOwnedReadingMilestone;
let POST: typeof import("@/app/api/reading-milestone/route").POST;

beforeAll(async () => {
  testDb = await createTestDb();
  process.env.DATABASE_URL = testDb.url;
  await testDb.db
    .insertInto("auth_user")
    .values([
      { id: OWNER_ID, email: "owner@example.test", name: "Owner" },
      { id: OTHER_ID, email: "other@example.test", name: "Other" },
    ])
    .execute();
  ({ recordOwnedReadingMilestone } = await import("@/app/t/[slug]/read/record-milestone"));
  ({ POST } = await import("@/app/api/reading-milestone/route"));
});

afterAll(async () => {
  if (savedDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = savedDatabaseUrl;
  const { viewerDb } = await import("@/src/viewer/queries");
  await viewerDb().destroy();
  await testDb.drop();
});

beforeEach(() => {
  session.userId = OWNER_ID;
});

const db = () => testDb.db;

async function liveStory(readerId = OWNER_ID) {
  const worldId = randomUUID();
  const storyId = randomUUID();
  await db().insertInto("world").values({ id: worldId, name: "Milestone test world" }).execute();
  await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: readerId }).execute();
  await appendStoryOperations(
    db(),
    storyId,
    [{ kind: "story.start", plan: ROMANCE_SHORT, settings: { ...ROMANCE_SETTINGS, length: "short" } }],
    "reader",
  );
  return storyId;
}

async function addPage(storyId: string, number: number, branch: string) {
  await db()
    .insertInto("story_chapter")
    .values({
      story_id: storyId,
      number,
      branch,
      brief: JSON.stringify({}),
      title: `Chapter ${number}`,
      paragraphs: JSON.stringify(["Readable prose."]),
      complete: false,
    })
    .execute();
}

async function acceptChoice(storyId: string) {
  const state = replayStory(await loadStoryOperations(db(), storyId));
  const offer = acceptedOffer(state);
  if (!offer || offer.length < 2) throw new Error("the fixture has no accepted choice offer");
  await appendStoryOperations(
    db(),
    storyId,
    [
      {
        kind: "choice.offer",
        after: state.chapter,
        choices: offer.map((action) => ({ action: action.key, label: action.key, told: action.key, title: "A title" })),
      },
    ],
    "reader",
  );
  const action = offer[0].key;
  await appendStoryOperations(db(), storyId, [{ kind: "choice.make", after: state.chapter, action }], "reader");
  return { action, unchosen: offer[1].key };
}

async function finishStory(storyId: string) {
  for (let chapter = 1; chapter < ROMANCE_SHORT.acts.length; chapter++) {
    const state = replayStory(await loadStoryOperations(db(), storyId));
    if (state.ending) return;
    await acceptChoice(storyId);
  }
  if (!replayStory(await loadStoryOperations(db(), storyId)).ending) throw new Error("the fixture did not reach an ending");
}

async function finalChapter(storyId: string) {
  const state = replayStory(await loadStoryOperations(db(), storyId));
  const choice = state.chosen.find((item) => item.after === state.chapter - 1);
  if (!state.ending || !choice) throw new Error("the fixture has no final chosen branch");
  return { number: state.chapter, branch: choice.action };
}

describe("reading milestone input", () => {
  it.each([
    ["unknown kind", { storyId: randomUUID(), kind: "clicked", chapter: 1 }],
    ["wrong edition-wide chapter", { storyId: randomUUID(), kind: "started", chapter: 1 }],
    ["page without a positive chapter", { storyId: randomUUID(), kind: "page_seen", chapter: 0 }],
    ["timing on a choice", { storyId: randomUUID(), kind: "chosen", chapter: 1, elapsedMs: 5 }],
    ["answer on finish", { storyId: randomUUID(), kind: "finished", chapter: 0, answer: "yes" }],
    ["feedback without an answer", { storyId: randomUUID(), kind: "feedback", chapter: 0 }],
    ["negative duration", { storyId: randomUUID(), kind: "page_seen", chapter: 1, elapsedMs: -1 }],
    ["duration above the cap", { storyId: randomUUID(), kind: "page_seen", chapter: 1, elapsedMs: 600_001 }],
    ["fractional duration", { storyId: randomUUID(), kind: "page_seen", chapter: 1, elapsedMs: 1.5 }],
    ["arbitrary payload", { storyId: randomUUID(), kind: "started", chapter: 0, payload: { prose: "not stored" } }],
  ])("rejects %s", (_name, input) => {
    expect(parseReadingMilestone(input)).toBeNull();
  });

  it("accepts the maximum duration while leaving timing optional", () => {
    expect(parseReadingMilestone({ storyId: randomUUID(), kind: "page_seen", chapter: 1, elapsedMs: 600_000 })).not.toBeNull();
    expect(parseReadingMilestone({ storyId: randomUUID(), kind: "page_seen", chapter: 1 })).not.toBeNull();
  });

  it.each([
    ["an ending received by a poll but not seen", true, false, false],
    ["an end line without a received ending", false, true, false],
    ["an ending whose end line is visible", true, true, true],
  ])("records a finish only for %s", async (_description, endingReceived, endLineVisible, expected) => {
    const { shouldRecordFinished } = await import("@/app/t/[slug]/read/Reader");
    expect(shouldRecordFinished(endingReceived, endLineVisible)).toBe(expected);
  });
});

describe("private reading milestones", () => {
  it("records an owner-authorized start within retention idempotently at the story's creation time", async () => {
    const storyId = await liveStory();
    expect(await recordOwnedReadingMilestone({ storyId, kind: "started", chapter: 0 })).toBe(true);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "started", chapter: 0 })).toBe(true);
    const row = await db().selectFrom("reading_milestone").select(["kind", "chapter", "created_at"]).where("story_id", "=", storyId).executeTakeFirstOrThrow();
    const story = await db().selectFrom("story").select("created_at").where("id", "=", storyId).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ kind: "started", chapter: 0 });
    expect(row.created_at).toEqual(story.created_at);
    expect(await db().selectFrom("reading_milestone").where("story_id", "=", storyId).execute()).toHaveLength(1);
  });

  it("does not recreate a start pruned after the retention window", async () => {
    const storyId = await liveStory();
    const createdAt = new Date(Date.now() - (MILESTONE_RETENTION_DAYS * DAY_MS + 1));
    await db().updateTable("story").set({ created_at: createdAt }).where("id", "=", storyId).execute();

    await db()
      .insertInto("reading_milestone")
      .values({ story_id: storyId, kind: "started", chapter: 0, created_at: createdAt })
      .execute();
    await db().deleteFrom("reading_milestone").where("story_id", "=", storyId).execute();

    expect(await recordOwnedReadingMilestone({ storyId, kind: "started", chapter: 0 })).toBe(false);
    const rows = await db()
      .selectFrom("reading_milestone")
      .where("story_id", "=", storyId)
      .execute();
    expect(rows).toHaveLength(0);
  });

  it.each([
    ["another user's", OTHER_ID],
    ["an anonymous reader's", ANONYMOUS_ID],
  ])("refuses %s story for a signed-in reader, even if the request forges an owner field", async (_description, storyOwnerId) => {
    const storyId = await liveStory(storyOwnerId);
    const forged = { storyId, kind: "started", chapter: 0, readerId: storyOwnerId } as unknown as ReadingMilestoneInput;
    expect(await recordOwnedReadingMilestone(forged)).toBe(false);
    const refused = await recordOwnedReadingMilestone({ storyId, kind: "started", chapter: 0 });
    const missing = await recordOwnedReadingMilestone({ storyId: randomUUID(), kind: "started", chapter: 0 });
    expect(refused).toBe(false);
    expect(refused).toBe(missing);
    expect(await db().selectFrom("reading_milestone").where("story_id", "=", storyId).execute()).toHaveLength(0);
  });

  it("keeps the first concurrent page observation and ignores later duplicates", async () => {
    const storyId = await liveStory();
    await addPage(storyId, 1, "");
    const results = await Promise.all([
      recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: 1, elapsedMs: 500 }),
      recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: 1, elapsedMs: 700 }),
    ]);
    expect(results).toEqual([true, true]);

    const before = await db().selectFrom("reading_milestone").selectAll().where("story_id", "=", storyId).executeTakeFirstOrThrow();
    expect(before.elapsed_ms).toBeOneOf([500, 700]);
    await recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: 1, elapsedMs: 900 });
    const after = await db().selectFrom("reading_milestone").selectAll().where("story_id", "=", storyId).executeTakeFirstOrThrow();
    expect(after.elapsed_ms).toBe(before.elapsed_ms);
    expect(after.created_at).toEqual(before.created_at);
  });

  it("accepts only reached choices and pages on the chosen path", async () => {
    const storyId = await liveStory();
    await addPage(storyId, 1, "");
    expect(await recordOwnedReadingMilestone({ storyId, kind: "chosen", chapter: 1 })).toBe(false);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: 3 })).toBe(false);

    const { action, unchosen } = await acceptChoice(storyId);
    await addPage(storyId, 2, unchosen);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: 2 })).toBe(false);
    await addPage(storyId, 2, action);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: 2 })).toBe(true);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "chosen", chapter: 1 })).toBe(true);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "chosen", chapter: 1 })).toBe(true);
    expect(
      await db()
        .selectFrom("reading_milestone")
        .where("story_id", "=", storyId)
        .where("kind", "=", "chosen")
        .execute(),
    ).toHaveLength(1);
  });

  it("keeps one anonymized live-reading sequence from start through the ending", async () => {
    const storyId = await liveStory();
    const expected: Array<[string, number]> = [];
    await addPage(storyId, 1, "");
    expect(await recordOwnedReadingMilestone({ storyId, kind: "started", chapter: 0 })).toBe(true);
    expected.push(["started", 0]);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: 1, elapsedMs: 800 })).toBe(true);
    expected.push(["page_seen", 1]);

    let state = replayStory(await loadStoryOperations(db(), storyId));
    let final: { number: number; branch: string } | null = null;
    while (!state.ending) {
      const source = state.chapter;
      const { action } = await acceptChoice(storyId);
      expect(await recordOwnedReadingMilestone({ storyId, kind: "chosen", chapter: source })).toBe(true);
      expected.push(["chosen", source]);
      state = replayStory(await loadStoryOperations(db(), storyId));
      if (state.ending) {
        final = { number: state.chapter, branch: action };
        break;
      }

      await addPage(storyId, state.chapter, action);
      expect(await recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: state.chapter })).toBe(true);
      expected.push(["page_seen", state.chapter]);
    }

    if (!final) throw new Error("the fixture did not reach a final chapter");
    expect(await recordOwnedReadingMilestone({ storyId, kind: "finished", chapter: 0 })).toBe(false);
    await addPage(storyId, final.number, final.branch);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "finished", chapter: 0 })).toBe(false);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "page_seen", chapter: final.number })).toBe(true);
    expected.push(["page_seen", final.number]);
    await db()
      .updateTable("story_chapter")
      .set({ complete: true, error: null })
      .where("story_id", "=", storyId)
      .where("number", "=", final.number)
      .where("branch", "=", final.branch)
      .execute();
    expect(await recordOwnedReadingMilestone({ storyId, kind: "finished", chapter: 0 })).toBe(true);
    expected.push(["finished", 0]);

    const rows = await db()
      .selectFrom("reading_milestone")
      .select(["kind", "chapter"])
      .where("story_id", "=", storyId)
      .orderBy("created_at")
      .execute();
    const sequence: Array<[string, number]> = rows.map(({ kind, chapter }) => [kind, chapter]);
    expect(sequence).toEqual(expected);
    expect(sequence.some(([kind, chapter]) => kind === "page_seen" && chapter > 1)).toBe(true);
  });

  it("records an ending and corrects feedback without adding a second row", async () => {
    const storyId = await liveStory();
    await finishStory(storyId);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "finished", chapter: 0 })).toBe(false);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "feedback", chapter: 0, answer: "maybe" })).toBe(false);

    const final = await finalChapter(storyId);
    const wrongBranch = `${final.branch}-unchosen`;
    await addPage(storyId, final.number, wrongBranch);
    await db()
      .updateTable("story_chapter")
      .set({ complete: true, error: null })
      .where("story_id", "=", storyId)
      .where("number", "=", final.number)
      .where("branch", "=", wrongBranch)
      .execute();
    expect(await recordOwnedReadingMilestone({ storyId, kind: "finished", chapter: 0 })).toBe(false);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "feedback", chapter: 0, answer: "maybe" })).toBe(false);

    await addPage(storyId, final.number, final.branch);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "finished", chapter: 0 })).toBe(false);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "feedback", chapter: 0, answer: "maybe" })).toBe(false);
    await db()
      .updateTable("story_chapter")
      .set({ complete: true, error: "writer failed" })
      .where("story_id", "=", storyId)
      .where("number", "=", final.number)
      .where("branch", "=", final.branch)
      .execute();
    expect(await recordOwnedReadingMilestone({ storyId, kind: "finished", chapter: 0 })).toBe(false);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "feedback", chapter: 0, answer: "maybe" })).toBe(false);
    await db()
      .updateTable("story_chapter")
      .set({ error: null })
      .where("story_id", "=", storyId)
      .where("number", "=", final.number)
      .where("branch", "=", final.branch)
      .execute();
    expect(await recordOwnedReadingMilestone({ storyId, kind: "finished", chapter: 0 })).toBe(true);
    expect(await recordOwnedReadingMilestone({ storyId, kind: "feedback", chapter: 0, answer: "maybe" })).toBe(true);
    const first = await db()
      .selectFrom("reading_milestone")
      .select(["answer", "created_at"])
      .where("story_id", "=", storyId)
      .where("kind", "=", "feedback")
      .executeTakeFirstOrThrow();

    expect(await recordOwnedReadingMilestone({ storyId, kind: "feedback", chapter: 0, answer: "no" })).toBe(true);
    const rows = await db()
      .selectFrom("reading_milestone")
      .select(["answer", "created_at"])
      .where("story_id", "=", storyId)
      .where("kind", "=", "feedback")
      .execute();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({ answer: "no", created_at: first.created_at });
  });

  it("cascades on story deletion and still loads an older story with no observations", async () => {
    const worldId = randomUUID();
    const storyId = randomUUID();
    await db().insertInto("world").values({ id: worldId, name: "Old story world" }).execute();
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: OWNER_ID }).execute();
    await db().insertInto("reading_milestone").values({ story_id: storyId, kind: "started", chapter: 0 }).execute();
    await db().deleteFrom("story").where("id", "=", storyId).execute();
    expect(await db().selectFrom("reading_milestone").where("story_id", "=", storyId).execute()).toHaveLength(0);

    const oldStoryId = randomUUID();
    await db().insertInto("story").values({ id: oldStoryId, world_id: worldId, reader_id: OWNER_ID }).execute();
    await db()
      .insertInto("story_operation")
      .values({
        story_id: oldStoryId,
        seq: 1,
        id: randomUUID(),
        kind: "story.start",
        schema_version: 1,
        payload: JSON.stringify({ kind: "story.start", plan: ROMANCE_SHORT, settings: ROMANCE_SETTINGS }),
        actor: "reader",
      })
      .execute();
    expect(await storyView(db(), oldStoryId)).not.toBeNull();
    expect(await db().selectFrom("reading_milestone").where("story_id", "=", oldStoryId).execute()).toHaveLength(0);
  });

  it("prunes only observations strictly older than the retention cutoff", async () => {
    const worldId = randomUUID();
    const storyId = randomUUID();
    const now = new Date("2026-12-16T12:00:00.000Z");
    const cutoff = new Date(now.getTime() - MILESTONE_RETENTION_DAYS * DAY_MS);
    await db().insertInto("world").values({ id: worldId, name: "Retention test world" }).execute();
    await db().insertInto("story").values({ id: storyId, world_id: worldId, reader_id: OWNER_ID }).execute();
    await db()
      .insertInto("reading_milestone")
      .values([
        { story_id: storyId, kind: "started", chapter: 0, created_at: new Date(cutoff.getTime() - 1) },
        { story_id: storyId, kind: "page_seen", chapter: 1, created_at: cutoff },
        { story_id: storyId, kind: "page_seen", chapter: 2, created_at: now },
      ])
      .execute();

    expect(await pruneMilestones(db(), { now })).toBe(1);
    const rows = await db().selectFrom("reading_milestone").select(["kind", "chapter"]).where("story_id", "=", storyId).execute();
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.chapter).sort()).toEqual([1, 2]);
  });
});

describe("the reading milestone route, on a database", () => {
  const post = (body: unknown) =>
    POST(
      new Request("https://reader.example/api/reading-milestone", {
        method: "POST",
        headers: { origin: "https://reader.example", "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );

  async function endedStory(readerId = OWNER_ID) {
    const storyId = await liveStory(readerId);
    await finishStory(storyId);
    const final = await finalChapter(storyId);
    await addPage(storyId, final.number, final.branch);
    await db()
      .updateTable("story_chapter")
      .set({ complete: true, error: null })
      .where("story_id", "=", storyId)
      .where("number", "=", final.number)
      .where("branch", "=", final.branch)
      .execute();
    return storyId;
  }

  it("answers 204 once a reader's answer is stored, and stores it", async () => {
    const storyId = await endedStory();
    const response = await post({ storyId, kind: "feedback", chapter: 0, answer: "yes" });

    expect(response.status).toBe(204);
    expect(await db().selectFrom("reading_milestone").select("answer").where("story_id", "=", storyId).where("kind", "=", "feedback").execute()).toEqual([
      { answer: "yes" },
    ]);
  });

  it("answers the same empty 404 for a missing story, another reader's, and one not yet finished, and stores nothing", async () => {
    const elsewhere = await endedStory(OTHER_ID);
    const unfinished = await liveStory();
    const ids = [randomUUID(), elsewhere, unfinished];
    for (const storyId of ids) {
      const response = await post({ storyId, kind: "feedback", chapter: 0, answer: "no" });
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("");
    }
    expect(await db().selectFrom("reading_milestone").select("story_id").where("story_id", "in", ids).execute()).toEqual([]);
  });

  it("keeps a finish best-effort: 204, and nothing stored, for a story not yet finished", async () => {
    const unfinished = await liveStory();
    const response = await post({ storyId: unfinished, kind: "finished", chapter: 0 });

    expect(response.status).toBe(204);
    expect(await db().selectFrom("reading_milestone").select("story_id").where("story_id", "=", unfinished).execute()).toEqual([]);
  });
});
