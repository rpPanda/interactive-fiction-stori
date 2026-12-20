import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { NOBODY } from "@/src/keys/run";
import { askedTitle, askForTitle, planRequest, waitingRequest } from "@/src/story/ask";
import type { CastSettings } from "@/src/story/cast-policy";
import { planAsked, PROTAGONIST } from "@/src/story/pool";
import { planStory } from "@/src/story/planner";
import { StoryPlan } from "@/src/story/plan";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { ensureReaderWorld } from "@/src/world/reader-world";
import { pinFor } from "@/src/world/snapshot";
import { startPlan } from "./story-acts-fixture";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

// How an ask reaches the showrunner: the planner and the casting agent are answered below, so nothing reaches a model.
const planner = vi.hoisted(() => ({ result: null as unknown }));
// The fixed-facts check reads a model; tests never reach one.
vi.mock("@/src/story/checks/invariants", async (original) => ({
  ...(await original<typeof import("@/src/story/checks/invariants")>()),
  checkFixedFacts: vi.fn(async () => ({ problems: [], callIds: [], checked: [] })),
}));
vi.mock("@/src/story/planner", async (original) => ({ ...(await original<typeof import("@/src/story/planner")>()), planStory: vi.fn(async () => planner.result) }));
vi.mock("@/src/story/casting-agent", async (original) => ({ ...(await original<typeof import("@/src/story/casting-agent")>()), castWithAgent: vi.fn(async () => ({ chosen: null, outcome: "capped", steps: 1, costUsd: 0, callIds: [] })) }));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const ahead = () => {
  const plan = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  plan.telling = { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl." }], person: "third" };
  return StoryPlan.parse(plan);
};

describe("an ask planned by the showrunner", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  const cast: CastSettings = { default: "leads-central", presence: { [randomUUID()]: "featured" } };
  /** The deps the planner was last given for a long plan. */
  const deps = () => vi.mocked(planStory).mock.calls.at(-1)![3];

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    (globalThis as { storyDb?: Db }).storyDb = db;
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await drop();
  });
  beforeEach(async () => {
    w = await buildWorld(db);
    await applyEdits(db, w.worldId, [{ kind: "look.set", look, source: "published" }], "author:test");
    await markReady(db, w.worldId, "author:test");
    vi.mocked(planStory).mockClear();
    planner.result = { ok: true, plan: ahead(), callIds: ["p1"] };
  });

  const waiting = async () => {
    const key = randomUUID();
    expect(await askForTitle(db, w.worldId, key, Infinity, NOBODY, undefined, { cast })).toMatchObject({ ok: true });
    return (await waitingRequest(db, key))!;
  };

  it("gives the planner the run's world version and the reader's own world, which the agents' every read then takes, and no reader world that is not theirs to read", async () => {
    const reader = `anon_${"e".repeat(32)}`;
    const rw = await ensureReaderWorld(db, reader, w.worldId);
    const row = await waiting();
    expect(await planAsked(db, row.id, w.worldId, undefined, "medium", { cast, showrunner: true, readerWorldId: rw.id })).toEqual({ ok: true });
    // The reader's world is read as it stood when planning began (it holds no operation yet).
    expect(deps()).toEqual({ acts: true, showrunner: { seq: await pinFor(db, w.worldId), reuse: true, readerWorldId: rw.id, readerWorldOps: 0 } });

    // A reader's world of another world is not read, and the showrunner then reads the world as the shelf has it.
    const other = await buildWorld(db);
    const strange = await ensureReaderWorld(db, reader, other.worldId);
    const again = await waiting();
    // (The plan is the same as the first, so it is refused as too like it; what the planner was given is what is asked here.)
    await planAsked(db, again.id, w.worldId, undefined, "medium", { cast, showrunner: true, readerWorldId: strange.id });
    expect(deps()).toEqual({ acts: true, showrunner: { seq: await pinFor(db, w.worldId), reuse: true } });
  });

  it("is asked for only by an ask that wants it, and only for a longer story", async () => {
    const row = await waiting();
    await planAsked(db, row.id, w.worldId, undefined, "medium", { cast });
    expect(deps()).toBeUndefined();
    const short = await waiting();
    await planAsked(db, short.id, w.worldId, undefined, undefined, { cast, showrunner: true });
    expect(deps()).toBeUndefined();
  });

  it("keeps a plan planned as far as its first act, which may hold fewer than six choices, and leaves it waiting for its first chapter", async () => {
    const first = startPlan();
    planner.result = { ok: true, plan: { ...first, actions: first.actions.slice(0, 5) }, callIds: ["p1"] };
    const key = randomUUID();
    await askForTitle(db, w.worldId, key, Infinity, NOBODY, undefined, { cast });
    const row = (await waitingRequest(db, key))!;
    expect(await planAsked(db, row.id, w.worldId, undefined, "medium", { cast })).toEqual({ ok: true });
    expect(await waitingRequest(db, key)).toMatchObject({ stage: "write" });
  });

  it("refuses a plan the engine could not list, and records why on the request", async () => {
    const plan = ahead();
    planner.result = { ok: true, plan: { ...plan, actions: plan.actions.slice(0, 5) }, callIds: [] };
    const key = randomUUID();
    await askForTitle(db, w.worldId, key, Infinity, NOBODY, undefined, { cast });
    const row = (await waitingRequest(db, key))!;
    expect(await planRequest(db, row.id, w.worldId, undefined, "medium", { cast })).toBeNull();
    expect(await askedTitle(db, key)).toMatchObject({ status: "failed" });
    const stored = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", row.id).executeTakeFirstOrThrow();
    expect(stored.plan).toEqual({ ask: "failed", problems: ["actions: a plan that is not planned act by act needs at least six actions"] });
  });
});
