import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { NOBODY } from "@/src/keys/run";
import { askForTitle, waitingRequest } from "@/src/story/ask";
import { DEFAULT_CAST, type CastSettings } from "@/src/story/cast-policy";
import { castPickerOf } from "@/src/story/casting";
import { castWithAgent } from "@/src/story/casting-agent";
import { personalise, planAhead, planAsked, PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { planStory } from "@/src/story/planner";
import { StoryPlan } from "@/src/story/plan";
import { toV2 } from "@/src/story/plan-v2";
import { loadStory } from "@/src/story/store";
import { loadWorldMaterial } from "@/src/story/world";
import { pinFor } from "@/src/world/snapshot";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { createTestDb } from "./test-db";
import { buildWorld, part } from "./world-fixture";
import { startCastOf } from "@/app/w/[world]/rules";
import { askHref, castLine, castNote } from "@/app/t/[slug]/edition/terms";

// Nothing here reaches a model: the planner and the casting agent are answered below.
const planner = vi.hoisted(() => ({ result: null as unknown }));
// The fixed-facts check reads a model; tests never reach one.
vi.mock("@/src/story/checks/invariants", async (original) => ({
  ...(await original<typeof import("@/src/story/checks/invariants")>()),
  checkFixedFacts: vi.fn(async () => ({ problems: [], callIds: [], checked: [] })),
}));
vi.mock("@/src/story/planner", async (original) => ({ ...(await original<typeof import("@/src/story/planner")>()), planStory: vi.fn(async () => planner.result) }));
const agent = vi.hoisted(() => ({ chosen: null as null | { picks: { role: string | null; name: string | null; reason: string }[] } }));
vi.mock("@/src/story/casting-agent", () => ({ castWithAgent: vi.fn(async () => ({ chosen: agent.chosen, outcome: agent.chosen ? "submitted" : "capped", steps: 3, costUsd: 0, callIds: ["c1"] })) }));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";
const ahead = () => {
  const plan = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
  plan.telling = { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl." }], person: "third" };
  return StoryPlan.parse(plan);
};

describe("a custom cast or seat is planned on demand", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  /** A world of its own for each test, so the plans of one are not the recent plans of the next. */
  const ready = async () => {
    w = await buildWorld(db);
    await applyEdits(db, w.worldId, [{ kind: "look.set", look, source: "published" }], actor);
    await markReady(db, w.worldId, actor);
  };
  const cast: CastSettings = { default: "leads-central", presence: { [randomUUID()]: "featured" } };

  const request = async (askKey: string, terms: Parameters<typeof askForTitle>[6]) => {
    expect(await askForTitle(db, w.worldId, askKey, Infinity, NOBODY, undefined, terms)).toMatchObject({ ok: true });
    return (await waitingRequest(db, askKey))!;
  };
  const input = () => vi.mocked(planStory).mock.calls.at(-1)![1];

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    (globalThis as { storyDb?: Db }).storyDb = db;
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await drop();
  });
  beforeEach(async () => {
    await ready();
    vi.mocked(planStory).mockClear();
    vi.mocked(castWithAgent).mockClear();
    planner.result = { ok: true, plan: ahead(), callIds: ["p1"] };
    agent.chosen = { picks: [{ role: "ally", name: "Captain Harrow", reason: "He reads the ledger." }] };
  });

  it("keeps a request's cast and seat, and stores nothing for the default cast and the story's own opening", async () => {
    const picker = await castPickerOf(db, w.worldId);
    const [seat] = picker.seats;
    expect(seat).toMatchObject({ role: "lodger" });
    // The edition page offers the world's characters with their ids (never the dead, never a secret), best known first.
    expect(picker.people.map((p) => p.name)).toEqual(expect.arrayContaining(["Captain Harrow", "Agnes Pell"]));
    expect(picker.people.every((p) => p.id && p.line.length <= 140)).toBe(true);
    const custom = await request(randomUUID(), { cast, seat: seat.id });
    expect(custom).toMatchObject({ stage: "plan", cast, seat: seat.id });
    const plain = await request(randomUUID(), { cast: DEFAULT_CAST, seat: null });
    expect(plain).toMatchObject({ stage: "plan" });
    expect(plain.cast).toBeUndefined();
    expect(plain.seat).toBeUndefined();
    // A damaged request plans as the plain one.
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify({ ask: "planning", cast: { default: "everyone" }, seat: 7 }) }).where("id", "=", plain.id).execute();
    const damaged = await waitingRequest(db, (await db.selectFrom("story_plan_pool").select("begin_key").where("id", "=", plain.id).executeTakeFirstOrThrow()).begin_key!.replace("ask/", ""));
    expect(damaged).toMatchObject({ stage: "plan" });
    expect(damaged?.cast).toBeUndefined();
    expect(damaged?.seat).toBeUndefined();
  });

  it("casts the story with the agent, reads the world at the seat, and records what was asked on the plan and the story", async () => {
    const [seat] = (await castPickerOf(db, w.worldId)).seats;
    const waiting = await request(randomUUID(), { cast, seat: seat.id });
    expect(await planAsked(db, waiting.id, w.worldId, undefined, undefined, { cast, seat: seat.id })).toEqual({ ok: true });

    expect(castWithAgent).toHaveBeenCalledTimes(1);
    expect(vi.mocked(castWithAgent).mock.calls[0][0]).toMatchObject({ worldId: w.worldId, seq: await pinFor(db, w.worldId), policy: cast, entry: { id: seat.id, role: "lodger" }, unit: `ask/${waiting.id}/casting` });
    // The material the agent and the planner read stops at the seat's part: Cole, met only in the third chapter, is not in it.
    expect(vi.mocked(castWithAgent).mock.calls[0][0].material.candidates.map((c) => c.name)).not.toContain("Cole");
    expect(input()).toMatchObject({ entry: { id: seat.id }, chosen: agent.chosen, settings: { cast, seat: seat.id, protagonist: { name: PROTAGONIST, about: "lodger" } } });
    expect(input().casting!.candidates.map((c) => c.name)).not.toContain("Cole");
    expect(input().world.characters.map((c) => c.name)).not.toContain("Cole");
    expect(input().world.characters.every((c) => !c.description.includes("deckhand"))).toBe(true);
    expect(input().world).toEqual(await loadWorldMaterial(db, w.worldId, await pinFor(db, w.worldId), { asOf: part(1) }));

    // The plan keeps the policy and the seat it was made for; the story begun from it is under them.
    const row = await db.selectFrom("story_plan_pool").select(["id", "plan"]).where("id", "=", waiting.id).executeTakeFirstOrThrow();
    // The seat's part of the book stays on the plan, which is what the writer and the grader read the world by, and the protagonist's line says how they come in.
    expect(StoryPlan.parse(row.plan)).toMatchObject({ castPolicy: cast, seat: seat.id, asOf: part(1), telling: { viewpoints: [{ about: "Lodger. A typewriter girl." }] } });
    const started = await startFromTitle(db, row.id, {}, `begin/${randomUUID()}`);
    expect(started).toMatchObject({ fresh: true });
    const story = await loadStory(db, (started as { storyId: string }).storyId);
    expect(story.settings).toMatchObject({ cast, seat: seat.id });
  });

  it("casts from the shortlist alone when the agent does not finish, and never runs the agent for the default cast or the shelf", async () => {
    agent.chosen = null;
    const [seat] = (await castPickerOf(db, w.worldId)).seats;
    const waiting = await request(randomUUID(), { seat: seat.id });
    expect(await planAsked(db, waiting.id, w.worldId, undefined, undefined, { seat: seat.id })).toEqual({ ok: true });
    expect(castWithAgent).toHaveBeenCalledTimes(1);
    expect(input().chosen).toBeUndefined();
    expect(input().entry).toMatchObject({ id: seat.id });

    vi.mocked(castWithAgent).mockClear();
    await ready();
    const plain = await request(randomUUID(), {});
    expect(await planAsked(db, plain.id, w.worldId)).toEqual({ ok: true });
    await ready();
    expect(await planAhead(db, w.worldId)).toBe(true);
    expect(castWithAgent).not.toHaveBeenCalled();
    expect(input()).not.toHaveProperty("entry");
    expect(input().settings).toEqual({ protagonist: { name: PROTAGONIST, about: "" }, tone: "tense", person: "third" });
    const shelved = await db.selectFrom("story_plan_pool").select("plan").where("taken_at", "is", null).execute();
    expect(shelved.every((r) => !("castPolicy" in (r.plan as object)) && !("seat" in (r.plan as object)))).toBe(true);
  });

  it("plans a genre other than the mystery in its own pack: the agent casts its roles and the planner is told the genre", async () => {
    const waiting = await request(randomUUID(), { cast });
    expect(await planAsked(db, waiting.id, w.worldId, undefined, undefined, { cast }, "romance")).toEqual({ ok: true });
    expect(vi.mocked(castWithAgent).mock.calls[0][0].pack).toMatchObject({ id: "romance" });
    expect(input()).toMatchObject({ genre: "romance", settings: { cast } });
    // The mystery is the planner's own default and is not named.
    await ready();
    const plain = await request(randomUUID(), { cast });
    expect(await planAsked(db, plain.id, w.worldId, undefined, undefined, { cast }, "mystery")).toEqual({ ok: true });
    expect(input()).not.toHaveProperty("genre");
    expect(await planAsked(db, plain.id, w.worldId, undefined, undefined, { cast }, "no-such-genre")).toEqual({ ok: false, problems: ["the genre no-such-genre is not one this build has"] });
  });

  it("refuses a seat the world does not have", async () => {
    const waiting = await request(randomUUID(), { seat: "no-such-seat" });
    expect(await planAsked(db, waiting.id, w.worldId, undefined, undefined, { seat: "no-such-seat" })).toEqual({ ok: false, problems: ["the entry point chosen is not in this world"] });
  });
});

describe("the edition page's way to a custom book", () => {
  const people = [
    { id: "holmes", name: "Sherlock Holmes", line: "" },
    { id: "watson", name: "Dr. Watson", line: "" },
    { id: "hudson", name: "Mrs. Hudson", line: "" },
  ];
  const picker = { people, seats: [{ id: "s1", role: "a new client at Baker Street", text: "A client waits." }] };

  it("carries the cast and seat to the world's page and reads them back, and ignores a damaged link", () => {
    const cast: CastSettings = { default: "leads-central", presence: { holmes: "featured", hudson: "absent" } };
    const href = askHref("holmes-london", "short", { cast, seat: "s1" });
    const url = new URL(href, "https://x.test");
    expect(url.searchParams.get("ask")).toBe("short");
    expect(startCastOf(url.searchParams.get("cast") ?? undefined, url.searchParams.get("seat") ?? undefined)).toEqual({ cast, seat: "s1" });
    expect(askHref("holmes-london", "medium")).toBe("/w/holmes-london?ask=medium");
    expect(startCastOf("{not json", undefined)).toEqual({});
    expect(startCastOf(JSON.stringify({ default: "everyone", presence: {} }), "")).toEqual({});
    expect(castNote()).toBe("This cast and way in are set for you alone, and then wait on your shelf.");
  });

  it("prints what the reader chose as one line, and nothing for the default", () => {
    expect(castLine({ cast: DEFAULT_CAST, seat: "", picker })).toBeNull();
    expect(castLine({ cast: { default: "leads-central", presence: { holmes: "featured", watson: "cameo", hudson: "absent" } }, seat: "s1", picker })).toBe(
      "The leading people at the centre. Sherlock Holmes featured. Dr. Watson in a cameo. Without Mrs. Hudson. Coming in as a new client at Baker Street.",
    );
    expect(castLine({ cast: { default: "leads-absent", presence: {} }, seat: "", picker })).toBe("Without the leading people.");
  });
});

describe("a plan given its protagonist's name", () => {
  it("keeps a line the name makes too long, cut at a word, and every other line whole", () => {
    // The planner's lines are held to their limit with the placeholder in them, which may be shorter than the name.
    const long = `${"word ".repeat(114)}then {{protagonist}} waits for news`.slice(0, 600);
    const plan = StoryPlan.parse({ ...PLAN, endings: { ...PLAN.endings, dark: long, hopeful: "{{protagonist}} goes home." } });
    const named = personalise(plan, "Miss Wilhelmina Featherstonehaugh");
    expect(named?.endings.hopeful).toBe("Miss Wilhelmina Featherstonehaugh goes home.");
    expect(named!.endings.dark.length).toBeLessThanOrEqual(600);
    expect(named!.endings.dark).toMatch(/word then Miss/);
    // So does a plan stored in the older form, which is read as today's.
    const stored = toV2(StoryPlan.parse(PLAN));
    const older = personalise({ ...stored, endings: { ...stored.endings, dark: long } }, "Miss Wilhelmina Featherstonehaugh");
    expect(older?.endings.dark).toBe(named!.endings.dark);
    // A plan wrong in any other way is still refused.
    expect(personalise({ ...plan, title: "" }, "Ann")).toBeNull();
  });
});
