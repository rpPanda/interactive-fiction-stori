import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { ASK_ATTEMPTS, askedTitle, askForTitle, askRecoveryEligible, failRequest, runAskWork, waitingRequest } from "@/src/story/ask";
import { planStory } from "@/src/story/planner";
import { PROTAGONIST } from "@/src/story/pool";
import { recentPlans } from "@/src/story/recent";
import { loadStory } from "@/src/story/store";
import { eligibleTitles, findTitle, titlesInWorld, tonightsTitles, worldBySlug, worldPage, worldSlug } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";

// Nothing here may reach a model: planning, the writer and every small call are answered below.
const planner = vi.hoisted(() => ({ result: null as unknown, calls: 0, during: null as null | (() => Promise<void>) }));
vi.mock("@/src/story/planner", async (original) => ({
  ...(await original<typeof import("@/src/story/planner")>()),
  planStory: vi.fn(async () => {
    planner.calls++;
    await planner.during?.();
    return planner.result;
  }),
}));
// Mail is a stub: nothing here sends a message.
const mail = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("@/src/cloudflare/env", () => ({ cloudflareEnv: () => ({ EMAIL: { send: mail.send } }) }));
vi.mock("@/src/llm/call", () => ({ callStructured: vi.fn(async () => ({ ok: false, error: "stubbed", attemptIds: [] })) }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), namedChoice: () => ({}), roleChoice: () => ({}) }));
const writer = vi.hoisted(() => ({ chapters: 0, fail: false }));
vi.mock("@/src/story/telling/write", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/write")>()),
  writeChapter: vi.fn(async (db: Db, k: { storyId: string; number: number; branch: string }) => {
    writer.chapters++;
    if (writer.fail) {
      await db.updateTable("story_chapter").set({ error: "stubbed failure" }).where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch).execute();
      return;
    }
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(["The lamps went out on Brook Street at nine."]), complete: true }).where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch).execute();
  }),
}));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";
const ahead = () => {
  const plan = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  plan.title = "Asked For";
  plan.telling = { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" };
  return plan;
};

describe("asking for another title", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let workId: string;
  const world = async (name: string, ready = true) => {
    const id = randomUUID();
    await db.insertInto("world").values({ id, name }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    if (ready) {
      await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], actor);
      await setRating(db, id, "teens", actor);
      await markReady(db, id, actor);
    }
    return id;
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    ({ workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
    (globalThis as { storyDb?: Db }).storyDb = db;
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await drop();
  });
  const mailEnv = { MAIL_FROM: process.env.MAIL_FROM, BETTER_AUTH_URL: process.env.BETTER_AUTH_URL };
  beforeAll(() => {
    process.env.MAIL_FROM = "no-reply@ifstori.website";
    process.env.BETTER_AUTH_URL = "http://localhost:3000";
  });
  afterAll(() => {
    for (const [name, value] of Object.entries(mailEnv)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  beforeEach(() => {
    mail.send.mockReset().mockResolvedValue({ messageId: "stubbed" });
    planner.calls = 0;
    planner.during = null;
    writer.chapters = 0;
    writer.fail = false;
  });

  it("is one request per key, refused for a world that is not ready, and held to the hourly limit", async () => {
    const worldId = await world("Ask world");
    const key = randomUUID();
    expect(await askForTitle(db, worldId, key)).toEqual({ ok: true, fresh: true });
    expect(await askForTitle(db, worldId, key)).toEqual({ ok: true, fresh: false });
    expect(await askedTitle(db, key)).toMatchObject({ status: "planning" });
    expect(await askedTitle(db, randomUUID())).toBeNull();

    expect(await askForTitle(db, await world("Closed", false), randomUUID())).toEqual({ ok: false, reason: "not-ready" });
    const taken = Number((await db.selectFrom("story_plan_pool").select((eb) => eb.fn.countAll<string>().as("n")).where("taken_at", "is not", null).executeTakeFirstOrThrow()).n);
    expect(await askForTitle(db, worldId, randomUUID(), taken)).toEqual({ ok: false, reason: "busy" });
    // A request that is waiting is not a title: not on the shelf, not in tonight's three.
    expect(await titlesInWorld(db, worldId)).toEqual([]);
    expect(await tonightsTitles(db, new Date())).toEqual([]);
  });

  it("plans the request into a title that opens by its slug and stays off the shelf, with its first chapter written ahead", async () => {
    const { askForAnother, planAsked, begin } = await import("@/src/story/service");
    const worldId = await world("Planned world");
    const key = randomUUID();
    expect(await askForAnother(worldId, key)).toEqual({ ok: true, fresh: true });
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await planAsked(key);
    expect(planner.calls).toBe(1);
    expect(writer.chapters).toBe(1);

    const asked = await askedTitle(db, key);
    expect(asked).toMatchObject({ status: "ready", title: { title: "Asked For", tellingLine: "Through Agnes Pell’s eyes", firstSentence: "The lamps went out on Brook Street at nine." } });
    expect(JSON.stringify(asked)).not.toContain(PROTAGONIST);
    expect(await titlesInWorld(db, worldId)).toEqual([]);
    expect(await tonightsTitles(db, new Date())).toEqual([]);
    expect((await findTitle(db, asked!.title!.slug)).ok).toBe(true);

    // Planned once: asking again, or polling, plans nothing more.
    await planAsked(key);
    expect(planner.calls).toBe(1);

    // Whoever has the slug can open it, each into a story of their own with chapter one already there.
    const [a, b] = [await begin(asked!.title!.slug, {}, randomUUID()), await begin(asked!.title!.slug, {}, randomUUID())];
    if (!a.ok || !b.ok) throw new Error("begin failed");
    expect(a.storyId).not.toBe(b.storyId);
    expect(writer.chapters).toBe(1);
    expect((await loadStory(db, a.storyId)).offered[1].length).toBeGreaterThanOrEqual(2);
    const chapter = await db.selectFrom("story_chapter").select(["paragraphs", "complete"]).where("story_id", "=", a.storyId).where("number", "=", 1).executeTakeFirstOrThrow();
    expect(chapter).toMatchObject({ complete: true, paragraphs: ["The lamps went out on Brook Street at nine."] });
  });

  it("keeps the length asked on the request and gives it to the planner, reserving more for a longer plan", async () => {
    const { askForAnother, planAsked, planReserve } = await import("@/src/story/service");
    const worldId = await world("Long world");
    const key = randomUUID();
    await askForAnother(worldId, key, undefined, undefined, { length: "medium" });
    expect(await waitingRequest(db, key)).toMatchObject({ stage: "plan", length: "medium", canon: undefined });
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await planAsked(key);
    expect(vi.mocked(planStory).mock.calls.at(-1)?.[1]).toMatchObject({ length: "medium" });

    // A short ask records no length, and plans as before.
    const plain = randomUUID();
    await askForAnother(worldId, plain, undefined, undefined, { length: "short" as "medium" });
    expect(await waitingRequest(db, plain)).toMatchObject({ stage: "plan", length: undefined });
    expect(planReserve("short")).toBeLessThan(planReserve("medium"));
    expect(planReserve("medium")).toBeLessThan(planReserve("novel"));
  });

  it("says when a request could not be planned, and does not plan it again", async () => {
    const { askForAnother, planAsked } = await import("@/src/story/service");
    const worldId = await world("Failing world");
    const key = randomUUID();
    await askForAnother(worldId, key);
    planner.result = { ok: false, problems: ["no route reaches a dark ending"], callIds: [] };
    await planAsked(key);
    expect(await askedTitle(db, key)).toMatchObject({ status: "failed", why: "no route reaches a dark ending" });
    await planAsked(key);
    expect(planner.calls).toBe(1);
  });

  it("cuts a reason at 200 characters without splitting a character", async () => {
    const { askForAnother, planAsked } = await import("@/src/story/service");
    const worldId = await world("Long reason world");
    const key = randomUUID();
    await askForAnother(worldId, key);
    planner.result = { ok: false, problems: ["a".repeat(199) + "😀 and more"], callIds: [] };
    await planAsked(key);
    const asked = await askedTitle(db, key);
    expect([...(asked?.why ?? "")]).toHaveLength(200);
    expect(asked?.why?.isWellFormed()).toBe(true);
  });

  it("stays planning until its first chapter and offer are written, and fails if that writing fails", async () => {
    const { askForAnother, planAsked } = await import("@/src/story/service");
    const worldId = await world("Writing world");
    const key = randomUUID();
    await askForAnother(worldId, key);
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    writer.fail = true;
    await planAsked(key);
    expect(planner.calls).toBe(1);
    expect(await askedTitle(db, key)).toMatchObject({ status: "failed", why: "its first chapter failed to write" });
    expect((await askedTitle(db, key))?.title).toBeUndefined();

    // A planned request whose writing has not happened yet is still planning, and a later pass writes it.
    const slow = randomUUID();
    await askForAnother(worldId, slow);
    const row = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${slow}`).executeTakeFirstOrThrow();
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(ahead()) }).where("id", "=", row.id).execute();
    expect(await askedTitle(db, slow)).toEqual({ status: "planning", startedAt: expect.any(Date) });
    writer.fail = false;
    await planAsked(slow);
    expect(planner.calls).toBe(1);
    expect(await askedTitle(db, slow)).toMatchObject({ status: "ready" });
  });

  it("is refused for a world that is archived, and spends nothing on a request whose world was taken back", async () => {
    const { askForAnother, planAsked } = await import("@/src/story/service");
    const gone = await world("Archived world");
    await db.updateTable("world").set({ archived_at: new Date() }).where("id", "=", gone).execute();
    expect(await askForAnother(gone, randomUUID())).toEqual({ ok: false, reason: "not-ready" });

    const worldId = await world("Taken back");
    const key = randomUUID();
    await askForAnother(worldId, key);
    await db.updateTable("world").set({ archived_at: new Date() }).where("id", "=", worldId).execute();
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    await planAsked(key);
    expect(planner.calls).toBe(0);
    expect(await askedTitle(db, key)).toMatchObject({ status: "failed" });
  });

  it("spends nothing on the first chapter when the world is taken back after the plan was made", async () => {
    const { askForAnother, planAsked } = await import("@/src/story/service");
    const worldId = await world("Taken back mid-way");
    const key = randomUUID();
    await askForAnother(worldId, key);
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    planner.during = async () => void (await db.updateTable("world").set({ archived_at: new Date() }).where("id", "=", worldId).execute());
    await planAsked(key);
    expect(planner.calls).toBe(1);
    expect(writer.chapters).toBe(0);
    expect(await askedTitle(db, key)).toMatchObject({ status: "failed", why: "its world is not ready" });
  });

  it("refills a shelf through the budgeted path, planning past a failed title and stopping at the target", async () => {
    const { refillPool } = await import("@/src/story/service");
    const worldId = await world("Refill world");
    // A title whose first chapter failed does not count, so the shelf is still short.
    const other = ahead();
    other.cast = other.cast.map((c: { worldName: string | null; name: string }, i: number) => (c.worldName === null ? { ...c, name: `Mr. Other${"abcdefgh"[i]}` } : c));
    other.telling.viewpoints = [{ name: "Ada Quill", about: "A typist." }];
    other.signature = { crime: "fraud", hiding: "outdoors" };
    const failedId = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: failedId, world_id: worldId, plan: JSON.stringify(other) }).execute();
    const { writeAhead } = await import("@/src/story/service");
    writer.fail = true;
    await writeAhead(worldId);
    expect(writer.chapters).toBe(1);
    expect(await eligibleTitles(db, worldId)).toBe(0);

    writer.fail = false;
    planner.result = { ok: true, plan: ahead(), callIds: [] };
    // The shelf is kept in each genre a world offers (story-genre-shelf.test.ts); this is the mystery's.
    const mystery = [{ genre: "mystery", length: "short" as const }];
    await refillPool(worldId, 1, mystery);
    expect(planner.calls).toBe(1);
    expect(await eligibleTitles(db, worldId)).toBe(1);
    expect(await titlesInWorld(db, worldId)).toHaveLength(1);
    // The target is met: nothing more is planned.
    await refillPool(worldId, 1, mystery);
    expect(planner.calls).toBe(1);
  });

  it("does not let waiting or failed requests use up the window of recent plans", async () => {
    const worldId = await world("Recent world");
    await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ ...PLAN, title: "The one real plan" }), created_at: new Date("2026-01-01") }).execute();
    for (let i = 0; i < 15; i++) {
      await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ ask: i % 2 ? "planning" : "failed" }), taken_at: new Date(), begin_key: `ask/${randomUUID()}` }).execute();
    }
    expect((await recentPlans(db, worldId)).map((r) => r.title)).toEqual(["The one real plan"]);
  });

  const attemptsOf = async (key: string) => (await db.selectFrom("story_plan_pool").select("ask_attempts").where("begin_key", "=", `ask/${key}`).executeTakeFirstOrThrow()).ask_attempts;
  /** A ready world open to others: its rights are confirmed first, as the database requires. */
  const publicWorld = async (name: string) => {
    const confirmer = randomUUID();
    await db.insertInto("auth_user").values({ id: confirmer, name: "Confirmer", email: `${confirmer}@example.com`, email_verified: true }).execute();
    await db.updateTable("work").set({ rights_confirmed_by: confirmer, rights_confirmed_at: new Date() }).where("id", "=", workId).execute();
    const id = await world(name);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", id).execute();
    return id;
  };

  it("makes the first run whatever the budget says, so a spent budget fails it, and holds a retry while the budget is spent", async () => {
    const worldId = await publicWorld("Held world");
    const spent = async () => "the day's budget for new stories is spent";
    const clear = async () => null;
    // Stands in for planAsked's refusal (service.ts), which fails the request with this same reason.
    const refused = randomUUID();
    await askForTitle(db, worldId, refused);
    const refuse = vi.fn(async () => failRequest(db, (await waitingRequest(db, refused))!.id, ["the day's budget for new stories is spent"]));
    await runAskWork(db, refused, refuse, spent);
    expect(refuse).toHaveBeenCalledTimes(1);
    expect(await askedTitle(db, refused)).toMatchObject({ status: "failed", why: "the day's budget for new stories is spent" });

    // One run at a time: a run that starts while this one holds the claim does nothing.
    const retry = randomUUID();
    await askForTitle(db, worldId, retry);
    const inner = vi.fn(async () => {});
    await expect(runAskWork(db, retry, async () => runAskWork(db, retry, inner, clear), clear)).rejects.toThrow();
    expect(inner).not.toHaveBeenCalled();
    expect(await attemptsOf(retry)).toBe(1);

    // A retry under a spent budget is held: no run, no attempt, nothing failed.
    const again = vi.fn(async () => {});
    expect(await askRecoveryEligible(db, retry, spent)).toBe(false);
    await runAskWork(db, retry, again, spent);
    expect(again).not.toHaveBeenCalled();
    expect(await attemptsOf(retry)).toBe(1);
    expect(await askedTitle(db, retry)).toMatchObject({ status: "planning" });
  });

  it("queues a first run and a spent request whatever the budget says, and holds a retry while the budget is spent", async () => {
    const worldId = await publicWorld("Queued world");
    const spent = async () => "the day's budget for new stories is spent";
    const first = randomUUID();
    await askForTitle(db, worldId, first);
    expect(await askRecoveryEligible(db, first, spent)).toBe(true);

    const exhausted = randomUUID();
    await askForTitle(db, worldId, exhausted);
    await db.updateTable("story_plan_pool").set({ ask_attempts: ASK_ATTEMPTS }).where("begin_key", "=", `ask/${exhausted}`).execute();
    expect(await askRecoveryEligible(db, exhausted, spent)).toBe(true);

    const retry = randomUUID();
    await askForTitle(db, worldId, retry);
    await db.updateTable("story_plan_pool").set({ ask_attempts: 1 }).where("begin_key", "=", `ask/${retry}`).execute();
    expect(await askRecoveryEligible(db, retry, spent)).toBe(false);
  });

  it("counts planning and first-chapter runs alike, and fails a request for good once its attempts are spent", async () => {
    const worldId = await publicWorld("Spent world");
    const planning = randomUUID();
    const writing = randomUUID();
    await askForTitle(db, worldId, planning);
    await askForTitle(db, worldId, writing);
    // Planned, with its first chapter not yet written.
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(ahead()) }).where("begin_key", "=", `ask/${writing}`).execute();
    const clear = async () => null;
    // Each run leaves the request owed, as a failure that paid() swallows does.
    const unfinished = vi.fn(async () => {});
    for (const key of [planning, writing]) {
      await expect(runAskWork(db, key, unfinished, clear)).rejects.toThrow();
      await runAskWork(db, key, unfinished, clear);
      expect(await attemptsOf(key)).toBe(2);
      expect(await askRecoveryEligible(db, key, clear)).toBe(false);
    }
    expect(unfinished).toHaveBeenCalledTimes(4);
    await runAskWork(db, planning, unfinished, clear);
    expect(unfinished).toHaveBeenCalledTimes(4);
    expect(await askedTitle(db, planning)).toMatchObject({ status: "failed", why: "it could not be planned after 2 tries" });
    expect(await askedTitle(db, writing)).toMatchObject({ status: "failed", why: "its first chapter failed to write" });
  });

  it("names a world by its slug and describes it for its page without a secret", async () => {
    const worldId = await world("The Brook Street Books");
    expect(await worldSlug(db, worldId)).toBe("the-brook-street-books");
    expect(await worldBySlug(db, "the-brook-street-books")).toMatchObject({ id: worldId, name: "The Brook Street Books" });
    expect(await worldBySlug(db, "nowhere")).toBeNull();
    expect(await worldBySlug(db, "closed")).toBeNull();

    // Choosing the look has already made the world's projection rows; here they get content.
    const profile = JSON.stringify({ summary: { text: "Gaslit London, seen from a counting-house." }, setting: { text: "Brook Street." }, period: { text: "The 1880s." } });
    await db.insertInto("world_profile").values({ world_id: worldId, profile, voice: "{}", devices: "{}" }).onConflict((oc) => oc.column("world_id").doUpdateSet({ profile })).execute();
    const person = randomUUID();
    const place = randomUUID();
    await db.insertInto("entity").values([
      { id: person, world_id: worldId, kind: "character", name: "Mr. Dacre", description: "A proprietor.", status: "active", mention_count: 9 },
      { id: place, world_id: worldId, kind: "place", name: "Brook Street", description: "A street of lamps.", status: "active", mention_count: 5 },
    ]).execute();
    const sheets = JSON.stringify({ [person]: { summary: { text: "Mr. Dacre is the proprietor of a shipping office. He later turns out to have forged the ledger." }, secrets: { text: "He forged the ledger." } } });
    await db.insertInto("world_derived").values({ world_id: worldId, sheets, seats: "[]", tensions: "[]", dependencies: "[]", invariants: "[]", personas: "{}" }).onConflict((oc) => oc.column("world_id").doUpdateSet({ sheets })).execute();

    const page = await worldPage(db, worldId);
    expect(page).toMatchObject({ slug: "the-brook-street-books", name: "The Brook Street Books", rating: "teens", summary: "Gaslit London, seen from a counting-house.", setting: "Brook Street.", period: "The 1880s." });
    expect(page?.people).toEqual([{ name: "Mr. Dacre", line: "Mr. Dacre is the proprietor of a shipping office." }]);
    expect(page?.places).toEqual([{ name: "Brook Street", line: "A street of lamps." }]);
    expect(JSON.stringify(page)).not.toMatch(/forged/);
    expect(await worldPage(db, await world("Not ready", false))).toBeNull();
  });

  describe("the ready email", () => {
    let service: typeof import("@/src/story/service");
    let readyNotice: typeof import("@/src/story/ready-notice");
    beforeAll(async () => {
      service = await import("@/src/story/service");
      readyNotice = await import("@/src/story/ready-notice");
    });

    const reader = async (email: string, verified = true) => {
      const id = randomUUID();
      await db.insertInto("auth_user").values({ id, name: "Reader", email, email_verified: verified }).execute();
      return id;
    };
    const openWorld = async () => {
      const confirmer = await reader(`c-${randomUUID().slice(0, 8)}@example.com`);
      await db.updateTable("work").set({ rights_confirmed_by: confirmer, rights_confirmed_at: new Date() }).where("id", "=", workId).execute();
      const id = await world(`Notice world ${randomUUID().slice(0, 8)}`);
      await db.updateTable("world").set({ visibility: "public" }).where("id", "=", id).execute();
      return id;
    };
    /** A request made with the email ticked, not yet planned. */
    const asked = async () => {
      const email = `r-${randomUUID().slice(0, 8)}@example.com`;
      const readerId = await reader(email);
      const worldId = await openWorld();
      const key = randomUUID();
      const made = await askForTitle(db, worldId, key, Infinity, { readerId, keyOwner: null }, { readerId, isAdmin: false, linkKeys: [] }, {}, true);
      expect(made).toEqual({ ok: true, fresh: true });
      planner.result = { ok: true, plan: ahead(), callIds: [] };
      return { readerId, worldId, key, email };
    };
    const notice = async (key: string) => (await db.selectFrom("story_plan_pool").select("ready_notice").where("begin_key", "=", `ask/${key}`).executeTakeFirstOrThrow()).ready_notice;

    it("sends one neutral email once the request is ready, however often completion repeats", async () => {
      const { key, email } = await asked();
      expect(mail.send).not.toHaveBeenCalled();
      await Promise.all([service.planAsked(key), service.planAsked(key), service.planAsked(key)]);
      await service.planAsked(key);
      expect(mail.send).toHaveBeenCalledTimes(1);
      const sent = mail.send.mock.calls[0][0] as { to: string; text: string; subject: string };
      expect(sent.to).toBe(email);
      expect(new URL(sent.text.match(/https?:\/\/\S+/)![0]).search).toBe("?next=%2Fbooks");
      expect(`${sent.subject} ${sent.text}`).not.toMatch(/Asked For|Agnes|lamps|ask\//);
      expect(await notice(key)).toBe("sent");
    });

    it("claims the attempt before sending: two sends racing for one pending request send once, and a claimed attempt cannot be cancelled", async () => {
      const racing = await asked();
      await service.planAsked(racing.key);
      const pool = () => db.updateTable("story_plan_pool").where("begin_key", "=", `ask/${racing.key}`);
      await pool().set({ ready_notice: "pending" }).execute();
      mail.send.mockClear();
      await Promise.all([readyNotice.sendAskedReadyNotice(db, racing.key), readyNotice.sendAskedReadyNotice(db, racing.key)]);
      expect(mail.send).toHaveBeenCalledTimes(1);
      expect(await notice(racing.key)).toBe("sent");
      await pool().set({ ready_notice: "attempting" }).execute();
      expect(await readyNotice.cancelAskedReadyNotice(db, racing.key, racing.readerId)).toBe(false);
      expect(await notice(racing.key)).toBe("attempting");
    });

    it("is offered only to a verified address, and leaves no request behind when refused", async () => {
      const unverified = await reader(`u-${randomUUID().slice(0, 8)}@example.com`, false);
      const worldId = await openWorld();
      const key = randomUUID();
      expect(await askForTitle(db, worldId, key, Infinity, { readerId: unverified, keyOwner: null }, undefined, {}, true)).toEqual({ ok: false, reason: "verification-required" });
      expect(await askForTitle(db, worldId, key, Infinity, undefined, undefined, {}, true)).toEqual({ ok: false, reason: "verification-required" });
      expect(await askedTitle(db, key)).toBeNull();
      // Unticked, the same reader's request is plain: no consent is recorded and nothing is sent.
      expect(await askForTitle(db, worldId, key, Infinity, { readerId: unverified, keyOwner: null }, undefined, {}, false)).toEqual({ ok: true, fresh: true });
      planner.result = { ok: true, plan: ahead(), callIds: [] };
      await service.planAsked(key);
      expect(await notice(key)).toBe("none");
      expect(mail.send).not.toHaveBeenCalled();
    });

    it("sends nothing for a request cancelled while pending, and only its owner can cancel", async () => {
      const { readerId, key } = await asked();
      expect(await readyNotice.cancelAskedReadyNotice(db, key, randomUUID())).toBe(false);
      expect(await readyNotice.cancelAskedReadyNotice(db, key, readerId)).toBe(true);
      await service.planAsked(key);
      expect(await askedTitle(db, key)).toMatchObject({ status: "ready" });
      expect(mail.send).not.toHaveBeenCalled();
      // Once the attempt is claimed it can no longer be cancelled.
      const late = await asked();
      await service.planAsked(late.key);
      expect(await readyNotice.cancelAskedReadyNotice(db, late.key, late.readerId)).toBe(false);
    });

    it("rechecks at send time: a changed address, an unverified one, a deleted account and a world closed since the ask each stop it", async () => {
      const changed = await asked();
      await db.updateTable("auth_user").set({ email: `new-${randomUUID().slice(0, 8)}@example.com` }).where("id", "=", changed.readerId).execute();
      const unverified = await asked();
      await db.updateTable("auth_user").set({ email_verified: false }).where("id", "=", unverified.readerId).execute();
      const deleted = await asked();
      await db.deleteFrom("auth_user").where("id", "=", deleted.readerId).execute();
      const closed = await asked();
      await db.updateTable("world").set({ visibility: "private" }).where("id", "=", closed.worldId).execute();
      const all = [changed, unverified, deleted, closed];
      for (const r of all) await service.planAsked(r.key);
      expect(mail.send).not.toHaveBeenCalled();
      for (const r of all) expect(await notice(r.key)).toBe("cancelled");
    });

    it("does not fail the story when the provider fails, and never sends that request again", async () => {
      const { key } = await asked();
      mail.send.mockRejectedValue(new Error("provider detail"));
      await expect(service.planAsked(key)).resolves.not.toThrow();
      expect(await askedTitle(db, key)).toMatchObject({ status: "ready" });
      expect(await notice(key)).toBe("failed");
      mail.send.mockResolvedValue({ messageId: "later" });
      await service.planAsked(key);
      expect(mail.send).toHaveBeenCalledTimes(1);

      // A claim whose outcome is unknown (the process stopped mid-send) is left alone, not resent.
      const stuck = await asked();
      await db.updateTable("story_plan_pool").set({ ready_notice: "attempting" }).where("begin_key", "=", `ask/${stuck.key}`).execute();
      await service.planAsked(stuck.key);
      expect(mail.send).toHaveBeenCalledTimes(1);
      expect(await notice(stuck.key)).toBe("attempting");
    });

    it("waits while the request is not ready, then sends once it is", async () => {
      const { key } = await asked();
      await readyNotice.sendAskedReadyNotice(db, key);
      expect(mail.send).not.toHaveBeenCalled();
      expect(await notice(key)).toBe("pending");
      await service.planAsked(key);
      expect(mail.send).toHaveBeenCalledTimes(1);
    });

    it("sends a ready email left pending once, and never requeues one that was attempted or failed", async () => {
      const free = async () => null;
      const { key } = await asked();
      await service.planAsked(key);
      expect(await notice(key)).toBe("sent");
      mail.send.mockClear();
      const setNotice = (ready_notice: string) => db.updateTable("story_plan_pool").set({ ready_notice }).where("begin_key", "=", `ask/${key}`).execute();
      await setNotice("pending");
      expect(await askRecoveryEligible(db, key, free)).toBe(true);
      await runAskWork(db, key, service.planAsked, free);
      expect(mail.send).toHaveBeenCalledTimes(1);
      expect(await notice(key)).toBe("sent");
      for (const state of ["attempting", "failed"]) {
        await setNotice(state);
        expect(await askRecoveryEligible(db, key, free)).toBe(false);
        await runAskWork(db, key, service.planAsked, free);
      }
      expect(mail.send).toHaveBeenCalledTimes(1);
      expect(await notice(key)).toBe("failed");
    });
  });
});
