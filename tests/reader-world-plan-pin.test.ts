// A title planned from a reader's world is planned against one pin of it (the layer and how many of its operations it held), which the
// story begun from the plan reads as well, however the reader's world is updated or started fresh in between; and a story begun while
// the reader's world is being replaced attaches to the world that replaced it, never to the one that was ended under it.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { askForTitle, waitingRequest } from "@/src/story/ask";
import { castWithAgent } from "@/src/story/casting-agent";
import { planRequest } from "@/src/story/ask";
import { planStory } from "@/src/story/planner";
import { PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { createStory } from "@/src/story/store";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { appendReaderOperations, currentReaderWorld, endOfBook, ensureReaderWorld, readerOpsNow, rebaseReaderWorld, startFresh, type NewReaderOperation } from "@/src/world/reader-world";
import { shelvePlan, writeTemplate } from "./shelf-fixture";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

const late = vi.hoisted(() => ({ during: null as null | (() => Promise<void>), plan: null as unknown, readerWorldOps: [] as (number | null | undefined)[] }));
// The fixed-facts check reads a model; tests never reach one.
vi.mock("@/src/story/checks/invariants", async (original) => ({
  ...(await original<typeof import("@/src/story/checks/invariants")>()),
  checkFixedFacts: vi.fn(async () => ({ problems: [], callIds: [], checked: [] })),
}));
vi.mock("@/src/story/planner", async (original) => ({ ...(await original<typeof import("@/src/story/planner")>()), planStory: vi.fn(async () => ({ ok: true, plan: late.plan, callIds: [] })) }));
vi.mock("@/src/story/casting-agent", async (original) => ({
  ...(await original<typeof import("@/src/story/casting-agent")>()),
  // While the casting agent works, another story of the reader's adds to their world.
  castWithAgent: vi.fn(async (input: { readerWorldOps?: number | null }) => {
    late.readerWorldOps.push(input.readerWorldOps);
    await late.during?.();
    return { chosen: null, outcome: "capped", steps: 1, costUsd: 0, callIds: [] };
  }),
}));

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
let n = 0;
/** A plan unlike the ones before it (its kind of wrong, its invented people), so none is refused as a repeat. */
const unlike = (title: string) => {
  const crimes = ["fraud", "forgery", "arson-or-damage", "poisoning", "smuggling"] as const;
  const i = n++;
  return {
    ...placeholdered,
    title,
    signature: { crime: crimes[i % crimes.length], hiding: (["outdoors", "on-a-person", "in-plain-sight", "another-building", "passed-to-someone"] as const)[i % 5] },
    cast: placeholdered.cast.map((c, k) => (k >= 2 ? { ...c, name: `Mr. Pembridge${"x".repeat(i)}${k}` } : c)),
    telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" },
  };
};

describe("a story and the world it is planned in", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  let end: string;
  let earlier: string;
  let counter = 0;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, w.worldId, bodies, w.actor)).rejected).toEqual([]);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, w.worldId, w.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();
    end = (await endOfBook(db, w.worldId))!;
    earlier = await createStory(db, w.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "reader");
  });
  afterAll(async () => drop());

  const reader = () => `anon_${String(++counter).padStart(2, "0").repeat(16)}`;
  const event = (summary: string): NewReaderOperation => ({ body: { kind: "event.add", eventId: randomUUID(), at: end, summary, participants: [w.id.agnes, w.id.harrow], placeId: null, told: "now", after: null, placed: false, passages: [], quote: "" }, actor: "chronicler", storyId: earlier, chapter: 1 });
  const story = (id: string) => db.selectFrom("story").select(["reader_world_id", "read_world_id", "read_world_ops"]).where("id", "=", id).executeTakeFirstOrThrow();
  const begin = async (planId: string, readerId: string) => {
    const began = await startFromTitle(db, planId, { tone: "tense" }, randomUUID(), Infinity, { readerId, keyOwner: null });
    if (!("storyId" in began)) throw new Error(`begin failed: ${JSON.stringify(began)}`);
    return began.storyId;
  };
  /** A reader's ask planned to a title, as an ask is: the plan row with its pin kept. */
  async function planned(readerId: string, opts: { showrunner?: boolean } = {}) {
    const key = randomUUID();
    expect(await askForTitle(db, w.worldId, key, Infinity, { readerId, keyOwner: null })).toMatchObject({ ok: true });
    const waiting = (await waitingRequest(db, key))!;
    late.plan = unlike(`Planned ${n}`);
    const done = await planRequest(db, waiting.id, waiting.worldId, undefined, opts.showrunner ? "medium" : undefined, { cast: waiting.cast, seat: waiting.seat, readerWorldId: waiting.readerWorldId, ...(opts.showrunner ? { showrunner: true } : {}) }, {});
    expect(done).toBe(waiting.id);
    await writeTemplate(db, waiting.id);
    return waiting.id;
  }

  it("is read by every part of its planning at one pin, and by the story begun from it at that pin, though the reader has started fresh since", async () => {
    const readerId = reader();
    const l1 = (await ensureReaderWorld(db, readerId, w.worldId)).id;
    expect((await appendReaderOperations(db, l1, [event("An earlier turn"), event("Another earlier turn")])).rejected).toEqual([]);
    late.readerWorldOps = [];
    vi.mocked(planStory).mockClear();
    // Another story of theirs adds to their world while the casting agent works.
    late.during = async () => void (await appendReaderOperations(db, l1, [event("A turn made while the plan was being made")]));
    const planId = await planned(readerId, { showrunner: true });
    late.during = null;
    expect(await readerOpsNow(db, l1)).toBe(3);

    // The casting agent and the showrunner read the world as it stood when planning began; so is it kept with the plan.
    expect(late.readerWorldOps).toEqual([2]);
    expect(vi.mocked(castWithAgent)).toHaveBeenCalled();
    expect(vi.mocked(planStory).mock.calls.at(-1)![3]).toMatchObject({ showrunner: { readerWorldId: l1, readerWorldOps: 2 } });
    expect(await db.selectFrom("story_plan_pool").select(["reader_world_id", "plan_world_id", "plan_world_ops"]).where("id", "=", planId).executeTakeFirstOrThrow()).toEqual({ reader_world_id: l1, plan_world_id: l1, plan_world_ops: 2 });

    // The reader starts fresh, then begins the title: it reads the world it was planned from, as it stood, and writes to the fresh one.
    const fresh = await startFresh(db, readerId, w.worldId);
    expect(await story(await begin(planId, readerId))).toEqual({ reader_world_id: fresh.id, read_world_id: l1, read_world_ops: 2 });
  });

  it("is read from nothing by a story begun from a plan that was made from the book alone, which still writes to the reader's world", async () => {
    const readerId = reader();
    const l1 = (await ensureReaderWorld(db, readerId, w.worldId)).id;
    await appendReaderOperations(db, l1, [event("A turn the plan will not read")]);
    // The author changes the world, so the reader's world (on the earlier edition) is not one the plan may read.
    await applyEdits(db, w.worldId, [{ kind: "world.profile.set", field: "summary", text: `A harbour town, rebuilt ${randomUUID().slice(0, 4)}.`, passages: [] }], w.actor);
    const planId = await planned(readerId);
    expect(await db.selectFrom("story_plan_pool").select(["reader_world_id", "plan_world_id", "plan_world_ops"]).where("id", "=", planId).executeTakeFirstOrThrow()).toEqual({ reader_world_id: l1, plan_world_id: null, plan_world_ops: null });
    expect(await story(await begin(planId, readerId))).toEqual({ reader_world_id: l1, read_world_id: null, read_world_ops: null });
  });

  describe("a begin while the reader's world is being replaced", () => {
    const blocked = async () => Number((await sql<{ n: string }>`select count(*)::text as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`.execute(db)).rows[0].n);
    const until = async (count: number) => {
      for (let i = 0; i < 100; i++) {
        if ((await blocked()) >= count) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`fewer than ${count} sessions are waiting on a lock`);
    };

    /**
     * Runs `replace` (which ends the reader's world) and a begin together, the replacement held up by a row lock the test holds on one of
     * the reader's stories, so it has ended the world and is not yet done when the begin starts. Returns the story the begin made and the
     * world that replaced the old.
     */
    async function interleaved(replace: (readerId: string) => Promise<unknown>, afterTheirWorld: () => Promise<unknown> = async () => {}) {
      const readerId = reader();
      const l1 = (await ensureReaderWorld(db, readerId, w.worldId)).id;
      await afterTheirWorld();
      const held = await createStory(db, w.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "reader");
      await db.updateTable("story").set({ reader_world_id: l1, read_world_id: l1, read_world_ops: 0, reader_id: readerId }).where("id", "=", held).execute();
      const title = await shelvePlan(db, w.worldId, unlike(`Shelved ${n}`));
      let release!: () => void;
      let ready!: () => void;
      const hold = new Promise<void>((resolve) => (release = resolve));
      const holding = new Promise<void>((resolve) => (ready = resolve));
      const blocker = db.transaction().execute(async (trx) => {
        await trx.selectFrom("story").select("id").where("id", "=", held).forUpdate().execute();
        ready();
        await hold;
      });
      await holding;
      try {
        const replacing = replace(readerId);
        await until(1);
        const beginning = begin(title, readerId);
        // A begin that does not wait for the replacement would be done by now.
        await until(2);
        release();
        await blocker;
        await replacing;
        return { storyId: await beginning, readerId, held, old: l1 };
      } finally {
        release();
      }
    }

    it("attaches to the world an update to a new edition made, with the stories it moved", async () => {
      const edited = () => applyEdits(db, w.worldId, [{ kind: "world.profile.set", field: "summary", text: `A harbour town, as of ${randomUUID().slice(0, 6)}.`, passages: [] }], w.actor);
      // The author publishes another edition after the reader's world was begun, so there is one to update to.
      const { storyId, readerId, held, old } = await interleaved(async (id) => rebaseReaderWorld(db, (await currentReaderWorld(db, id, w.worldId))!.id), edited);
      const now = (await currentReaderWorld(db, readerId, w.worldId))!;
      expect(now.id).not.toBe(old);
      expect((await story(storyId)).reader_world_id).toBe(now.id);
      expect((await story(held)).reader_world_id).toBe(now.id);
    });

    it("attaches to the world that starting fresh began, with the stories it moved", async () => {
      const { storyId, readerId, held, old } = await interleaved((id) => startFresh(db, id, w.worldId));
      const now = (await currentReaderWorld(db, readerId, w.worldId))!;
      expect(now.id).not.toBe(old);
      expect((await story(storyId)).reader_world_id).toBe(now.id);
      expect((await story(held)).reader_world_id).toBe(now.id);
    });
  });
});
