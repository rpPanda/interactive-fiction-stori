import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { PLAN, PLAN_V2 } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { askedTitle, askForTitle, waitingRequest } from "@/src/story/ask";
import { SHELF_ADULT_ABOUT } from "@/src/story/age";
import { allowedGenres, shelfSlots } from "@/src/story/genres";
import { PROTAGONIST, freePlans, planAhead, startFromTitle } from "@/src/story/pool";
import { StoryPlan } from "@/src/story/plan";
import { loadStory } from "@/src/story/store";
import { writeChapter } from "@/src/story/telling/write";
import { eligibleTitles, titlesInWorld } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { shelvePlan } from "./shelf-fixture";
import { createTestDb } from "./test-db";

// Nothing here may reach a model: planning, the writer and every small call are answered below.
const planner = vi.hoisted(() => ({ calls: [] as { genre?: string; length?: string }[], plans: {} as Record<string, () => unknown> }));
vi.mock("@/src/story/planner", async (original) => ({
  ...(await original<typeof import("@/src/story/planner")>()),
  planStory: vi.fn(async (_db: unknown, input: { genre?: string; length?: string }) => {
    planner.calls.push({ genre: input.genre, length: input.length });
    return { ok: true, plan: planner.plans[input.genre ?? "mystery"](), callIds: [] };
  }),
}));
// Every reservation against the site's budget is counted, and made as it always is.
const spend = vi.hoisted(() => ({ reserved: [] as number[] }));
vi.mock("@/src/llm/spend", async (original) => {
  const real = await original<typeof import("@/src/llm/spend")>();
  return { ...real, reserveSiteSpend: vi.fn(async (...args: Parameters<typeof real.reserveSiteSpend>) => (spend.reserved.push(args[1]), real.reserveSiteSpend(...args))) };
});
vi.mock("@/src/llm/call", () => ({ callStructured: vi.fn(async () => ({ ok: false, error: "stubbed", attemptIds: [] })) }));
vi.mock("@/src/llm/providers", async (original) => ({ ...(await original<typeof import("@/src/llm/providers")>()), namedChoice: () => ({}), roleChoice: () => ({}) }));
vi.mock("@/src/story/telling/write", async (original) => ({
  ...(await original<typeof import("@/src/story/telling/write")>()),
  writeChapter: vi.fn(async (db: Db, k: { storyId: string; number: number; branch: string }) => {
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(["The lamps went out on Brook Street at nine."]), complete: true }).where("story_id", "=", k.storyId).where("number", "=", k.number).where("branch", "=", k.branch).execute();
  }),
}));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";
const MYSTERY = { genre: "mystery", length: "short" as const };
const ROMANCE = { genre: "romance", length: "short" as const };

/** A plan made ahead, as the planner makes it: the protagonist's name is the placeholder, the viewpoint is the title's own. */
const ahead = (plan: unknown, title: string, viewpoint: { name: string; about: string }) => {
  const swapped = JSON.parse(JSON.stringify(plan).split("Hester Dunn").join(PROTAGONIST).split("Harriet Long").join(PROTAGONIST).split("Hester").join(PROTAGONIST).split("Harriet").join(PROTAGONIST));
  return { ...swapped, title, telling: { mode: "close", viewpoints: [viewpoint], person: "third", span: null } };
};
const mysteryPlan = () => ahead(PLAN, "A Case Asked For", { name: "Agnes Pell", about: "A typewriter girl at a City shipping office." });
const romancePlan = () => ahead(ROMANCE_SHORT, "A Winter Assembly Asked For", { name: "Agnes Pell", about: "A typewriter girl at a City shipping office." });

/** Each plan the planner makes invents other surnames, as a real one does: a plan too like a recent one is refused (recent.ts). */
let made = 0;
const varied = (make: () => unknown, names: string[]) => () => {
  const tag = String.fromCharCode(97 + made++ + 1);
  return names.reduce((json, name) => json.split(name).join(`${name}${tag}`), JSON.stringify(make()));
};
const planning = (make: () => unknown, names: string[]) => () => JSON.parse(varied(make, names)() as string) as unknown;

describe("a world's shelf and asks, in each genre it offers", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let workId: string;
  const world = async (name: string) => {
    const id = randomUUID();
    await db.insertInto("world").values({ id, name }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], actor);
    await setRating(db, id, "teens", actor);
    await markReady(db, id, actor);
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
  beforeEach(() => {
    spend.reserved = [];
    vi.mocked(writeChapter).mockClear();
    planner.calls = [];
    planner.plans = {
      mystery: planning(mysteryPlan, ["Pell", "Hurd", "Lisle", "Kettle", "Farrant", "Royce"]),
      romance: planning(romancePlan, ["Pell", "Fenwick", "Pritchard"]),
    };
  });

  it("offers every built genre by default, the mystery first, and stocks the shelf in each", async () => {
    const worldId = await world("Offered world");
    expect(await allowedGenres(db, worldId)).toEqual(["mystery", "romance"]);
    expect(await shelfSlots(db, worldId)).toEqual([MYSTERY, ROMANCE]);
  });

  it("by default tops each offered genre's shelf up to one title, and a refill at once or again plans no more", async () => {
    const { refillPool } = await import("@/src/story/service");
    const worldId = await world("Default refill world");
    await Promise.all([refillPool(worldId), refillPool(worldId)]);
    expect(planner.calls).toHaveLength(2);
    expect(planner.calls.filter((c) => c.genre === "romance")).toHaveLength(1);
    expect(await eligibleTitles(db, worldId, MYSTERY)).toBe(1);
    expect(await eligibleTitles(db, worldId, ROMANCE)).toBe(1);

    await refillPool(worldId);
    expect(planner.calls).toHaveLength(2);
  });

  it("writes the first chapter of a slot before planning the next slot", async () => {
    const { refillPool } = await import("@/src/story/service");
    const { planStory } = await import("@/src/story/planner");
    const shelf = await import("@/src/story/shelf");
    const worldId = await world("Ordered refill world");
    vi.mocked(planStory).mockClear();
    const firstChapter = vi.spyOn(shelf, "writeFirstChapter").mockResolvedValue();

    try {
      await refillPool(worldId, 1, [MYSTERY, ROMANCE]);

      const chapterGenres = await Promise.all(
        firstChapter.mock.calls.map(async ([, planId]) => {
          const row = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", planId).executeTakeFirstOrThrow();
          return StoryPlan.parse(row.plan).genre.id;
        }),
      );
      const events = [
        ...vi.mocked(planStory).mock.invocationCallOrder.map((order, index) => ({
          order,
          label: `plan ${planner.calls[index].genre ?? "mystery"}`,
        })),
        ...firstChapter.mock.invocationCallOrder.map((order, index) => ({
          order,
          label: `first chapter ${chapterGenres[index]}`,
        })),
      ]
        .sort((a, b) => a.order - b.order)
        .map((event) => event.label);

      expect(events).toEqual(["plan mystery", "first chapter mystery", "plan romance", "first chapter romance"]);
    } finally {
      firstChapter.mockRestore();
    }
  });

  it("plans the default one only in the genres a world offers", async () => {
    const { refillPool } = await import("@/src/story/service");
    const worldId = await world("Romance only world");
    await applyEdits(db, worldId, [{ kind: "world.controls.set", controls: { genres: ["romance"] } }], actor);
    await refillPool(worldId);
    expect(planner.calls.map((c) => c.genre)).toEqual(["romance"]);
    expect(await eligibleTitles(db, worldId, MYSTERY)).toBe(0);
    expect(await eligibleTitles(db, worldId, ROMANCE)).toBe(1);
  });

  it("sets a code-owned adult lead only on adult-only shelf plans", async () => {
    const worldId = await world("Shelf age world");
    await planAhead(db, worldId, ROMANCE);
    await planAhead(db, worldId, MYSTERY);
    const plans = await db.selectFrom("story_plan_pool").select(["id", "plan"]).where("world_id", "=", worldId).execute();
    const romance = plans.map((row) => StoryPlan.parse(row.plan)).find((plan) => plan.genre.id === "romance")!;
    const mystery = plans.map((row) => StoryPlan.parse(row.plan)).find((plan) => plan.genre.id === "mystery")!;
    expect(romance.telling?.viewpoints[0]?.about).toBe(SHELF_ADULT_ABOUT);
    expect(mystery.telling?.viewpoints[0]?.about).toBe("A typewriter girl at a City shipping office.");
    const romanceRow = plans.find((row) => StoryPlan.parse(row.plan).genre.id === "romance")!;
    const romanceStart = await startFromTitle(db, romanceRow.id, { protagonistAbout: "   " }, randomUUID());
    expect(romanceStart).toMatchObject({ storyId: expect.any(String) });
    expect((await loadStory(db, (romanceStart as { storyId: string }).storyId)).settings?.protagonist.about).toBe(SHELF_ADULT_ABOUT);
    // A lead described with the placeholder is given the name there too, in the plan and in the settings.
    const lead = romance.telling!.viewpoints[0];
    const described = { ...romance, telling: { ...romance.telling!, viewpoints: [{ ...lead, about: `${PROTAGONIST} is 23 years old.` }, ...romance.telling!.viewpoints.slice(1)] } };
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(described) }).where("id", "=", romanceRow.id).execute();
    const { storyId: namedId } = (await startFromTitle(db, romanceRow.id, {}, randomUUID())) as { storyId: string };
    // Not counted against the hour's limit, which the tests of this file share.
    await db.updateTable("story_plan_pool").set({ taken_at: new Date(Date.now() - 2 * 3_600_000) }).where("story_id", "=", namedId).execute();
    const named = await loadStory(db, namedId);
    expect(named.plan?.telling?.viewpoints[0].about).toBe(`${lead.name} is 23 years old.`);
    expect(named.settings?.protagonist.about).toBe(`${lead.name} is 23 years old.`);
    const mysteryRow = plans.find((row) => StoryPlan.parse(row.plan).genre.id === "mystery")!;
    const started = await startFromTitle(db, mysteryRow.id, { protagonistAbout: "I am 23 years old." }, randomUUID());
    expect(started).toMatchObject({ storyId: expect.any(String) });
    const story = await loadStory(db, (started as { storyId: string }).storyId);
    expect(story.settings?.protagonist.about).toBe("A typewriter girl at a City shipping office.");
  });

  it("plans a romance title for a world when its romance inventory is below target, and no more of a genre that is stocked", async () => {
    const { refillPool } = await import("@/src/story/service");
    const worldId = await world("Refill world");
    // The mystery shelf already holds one title, a plan made before genres had packs (it names none); the romance shelf holds none.
    await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify(ahead(PLAN_V2, "An Older Case", { name: "Agnes Pell", about: "A typist." })) }).execute();
    expect(await eligibleTitles(db, worldId, MYSTERY)).toBe(1);
    expect(await eligibleTitles(db, worldId, ROMANCE)).toBe(0);

    await refillPool(worldId, 1);
    expect(planner.calls).toEqual([{ genre: "romance", length: undefined }]);
    expect(await eligibleTitles(db, worldId, ROMANCE)).toBe(1);
    expect(await eligibleTitles(db, worldId, MYSTERY)).toBe(1);
    expect(await freePlans(db, worldId, ROMANCE)).toBe(1);
    expect(await freePlans(db, worldId)).toBe(2);

    // Each genre is at its target: nothing more is planned, and the titles carry their genre.
    await refillPool(worldId, 1);
    expect(planner.calls).toHaveLength(1);
    const titles = await titlesInWorld(db, worldId);
    expect(titles.map((t) => t.genre).sort()).toEqual(["mystery", "romance"]);
    expect(StoryPlan.parse((await db.selectFrom("story_plan_pool").select("plan").where("world_id", "=", worldId).execute()).map((r) => r.plan).find((p) => (p as { genre?: { id: string } }).genre?.id === "romance"))).toMatchObject({ genre: { id: "romance" } });
  });

  it("a refill message that names a genre fills only that genre's shelf", async () => {
    const { runWork } = await import("@/src/work");
    const worldId = await world("Message refill world");
    await runWork({ kind: "refill", worldId, genre: "romance" });
    expect(planner.calls.map((c) => c.genre)).toEqual(["romance"]);
    expect(await eligibleTitles(db, worldId, MYSTERY)).toBe(0);
  });

  it("keeps at most the target when separate workers plan the same slot concurrently", async () => {
    const { planAhead } = await import("@/src/story/pool");
    const worldId = await world("Concurrent refill world");
    await Promise.all([planAhead(db, worldId, ROMANCE, 1), planAhead(db, worldId, ROMANCE, 1)]);
    expect(await eligibleTitles(db, worldId, ROMANCE)).toBe(1);
  });

  it("fills only the genre it is told to, as plan-pool's --genre does", async () => {
    const { refillPool } = await import("@/src/story/service");
    const worldId = await world("One genre world");
    await refillPool(worldId, 2, [ROMANCE]);
    expect(planner.calls.map((c) => c.genre)).toEqual(["romance", "romance"]);
    expect(await eligibleTitles(db, worldId, MYSTERY)).toBe(0);
    expect(await eligibleTitles(db, worldId, ROMANCE)).toBe(2);
  });

  it("writes ahead only the openings of the slots it was told to fill: another genre's pending opening gets no reservation and no model call", async () => {
    const { refillPool, planReserve } = await import("@/src/story/service");
    const worldId = await world("Scoped world");
    // A mystery title, planned and waiting for its first chapter.
    const waiting = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: waiting, world_id: worldId, plan: JSON.stringify(ahead(PLAN_V2, "A Waiting Case", { name: "Agnes Pell", about: "A typist." })) }).execute();

    await refillPool(worldId, 1, [ROMANCE]);
    expect(planner.calls.map((c) => c.genre)).toEqual(["romance"]);
    // One plan and the one opening of the title it made; the mystery's was not reserved for, and was not written.
    expect(spend.reserved).toHaveLength(2);
    expect(spend.reserved[0]).toBe(planReserve("short"));
    expect(writeChapter).toHaveBeenCalledTimes(1);
    expect((await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", waiting).executeTakeFirstOrThrow()).story_id).toBeNull();

    // Left to fill every genre, the same refill plans nothing more (each genre has its one) and writes the one that waits.
    spend.reserved = [];
    await refillPool(worldId, 1);
    expect(planner.calls).toHaveLength(1);
    expect(spend.reserved).toHaveLength(1);
    expect(writeChapter).toHaveBeenCalledTimes(2);
    expect((await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", waiting).executeTakeFirstOrThrow()).story_id).not.toBeNull();
  });

  it("writes different genres in the same world when write-ahead runs overlap", async () => {
    const { writeAhead } = await import("@/src/story/service");
    const worldId = await world("Parallel openings world");
    const ids = [randomUUID(), randomUUID()];
    await db.insertInto("story_plan_pool").values([
      { id: ids[0], world_id: worldId, plan: JSON.stringify(mysteryPlan()) },
      { id: ids[1], world_id: worldId, plan: JSON.stringify(romancePlan()) },
    ]).execute();
    await Promise.all([writeAhead(worldId, [MYSTERY]), writeAhead(worldId, [ROMANCE])]);
    const rows = await db.selectFrom("story_plan_pool").select("story_id").where("id", "in", ids).execute();
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.story_id !== null)).toBe(true);
  });

  it("plans a romance for an ask for one, refuses a genre the world does not offer, and shows the title's genre", async () => {
    const { askForAnother, planAsked } = await import("@/src/story/service");
    const worldId = await world("Ask world");
    expect(await askForTitle(db, worldId, randomUUID(), Infinity, undefined, undefined, { genre: "western" })).toEqual({ ok: false, reason: "genre" });
    const key = randomUUID();
    expect(await askForAnother(worldId, key, undefined, undefined, { genre: "romance", protagonistAbout: "I am 23 years old." })).toEqual({ ok: true, fresh: true });
    expect(await waitingRequest(db, key)).toMatchObject({ stage: "plan", genre: "romance" });

    await planAsked(key);
    expect(planner.calls).toEqual([{ genre: "romance", length: undefined }]);
    expect(await askedTitle(db, key)).toMatchObject({ status: "ready", title: { genre: "romance", title: "A Winter Assembly Asked For" } });
    // An ask for the plain title stores no genre, and plans the mystery.
    const plain = randomUUID();
    await askForAnother(worldId, plain);
    expect(await waitingRequest(db, plain)).not.toHaveProperty("genre");
    planner.calls = [];
    await planAsked(plain);
    expect(planner.calls).toEqual([{ genre: undefined, length: undefined }]);
    expect(await askedTitle(db, plain)).toMatchObject({ title: { genre: "mystery" } });
  });

  it("refuses an adult-only ask without a specific adult age and carries a confirmed description into the plan", async () => {
    const worldId = await world("Ask age world");
    const refused = randomUUID();
    expect(await askForTitle(db, worldId, refused, Infinity, undefined, undefined, { genre: "romance" })).toEqual({ ok: false, reason: "age" });
    expect(await waitingRequest(db, refused)).toBeNull();
    expect(spend.reserved).toEqual([]);

    const minor = randomUUID();
    expect(await askForTitle(db, worldId, minor, Infinity, undefined, undefined, { genre: "romance", protagonistAbout: "I am 17 years old." })).toEqual({ ok: false, reason: "age" });
    expect(await waitingRequest(db, minor)).toBeNull();

    const accepted = randomUUID();
    expect(
      await askForTitle(db, worldId, accepted, Infinity, undefined, undefined, { genre: "romance", protagonistAbout: "I am 23 years old." }),
    ).toEqual({ ok: true, fresh: true });
    expect(await waitingRequest(db, accepted)).toMatchObject({ protagonistAbout: "I am 23 years old." });
    const { planAsked } = await import("@/src/story/service");
    await planAsked(accepted);
    const row = await db.selectFrom("story_plan_pool").select("plan").where("begin_key", "=", `ask/${accepted}`).executeTakeFirstOrThrow();
    expect(StoryPlan.parse(row.plan).telling?.viewpoints[0]?.about).toBe("I am 23 years old.");
  });

  it("does not carry a protagonist age request into mystery planning", async () => {
    const worldId = await world("Mystery ask age world");
    const key = randomUUID();
    expect(await askForTitle(db, worldId, key, Infinity, undefined, undefined, { protagonistAbout: "I am 23 years old." })).toEqual({ ok: true, fresh: true });
    expect(await waitingRequest(db, key)).not.toHaveProperty("protagonistAbout");
  });

  it("refuses to start, and does not list, an adult-only title whose stored lead age is unknown", async () => {
    const worldId = await world("Unknown title age world");
    await planAhead(db, worldId, ROMANCE);
    const row = await db.selectFrom("story_plan_pool").select(["id", "plan"]).where("world_id", "=", worldId).executeTakeFirstOrThrow();
    const plan = StoryPlan.parse(row.plan);
    const unknownLead = {
      ...plan,
      telling: {
        ...plan.telling!,
      viewpoints: plan.telling!.viewpoints.map((viewpoint, index) => (index === 0 ? { ...viewpoint, about: "Age not stated." } : viewpoint)),
      },
    };
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(unknownLead) }).where("id", "=", row.id).execute();
    const unstated = await shelvePlan(db, worldId, { ...unknownLead, title: "Age Not Stated" });
    const stated = await shelvePlan(db, worldId, { ...unknownLead, title: "Age Stated", telling: { ...unknownLead.telling, viewpoints: [{ ...unknownLead.telling.viewpoints[0], about: SHELF_ADULT_ABOUT }] } });
    expect((await titlesInWorld(db, worldId)).map((t) => t.planId)).toEqual([stated]);

    expect(await startFromTitle(db, unstated, {}, randomUUID())).toEqual({ none: "age" });
    expect(await startFromTitle(db, row.id, {}, randomUUID())).toEqual({ none: "age" });
    expect((await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", row.id).executeTakeFirstOrThrow()).story_id).toBeNull();
  });

  describe("the narration an ask carries", () => {
    const narrate = { author: "gothic", tense: "present" as const };
    const settingsOf = async (storyId: string) => (await loadStory(db, storyId)).settings!;
    /** Asks for a mystery with the narration, plans it, and returns the row a begin takes. */
    const asked = async (narration: object) => {
      const { askForAnother, planAsked } = await import("@/src/story/service");
      const worldId = await world(`Narration world ${randomUUID().slice(0, 6)}`);
      const key = randomUUID();
      await askForAnother(worldId, key, undefined, undefined, { narration } as never);
      expect(await waitingRequest(db, key)).toMatchObject({ narration });
      await planAsked(key);
      const row = await db.selectFrom("story_plan_pool").select(["id", "plan"]).where("begin_key", "=", `ask/${key}`).executeTakeFirstOrThrow();
      return { id: row.id, plan: StoryPlan.parse(row.plan) };
    };

    it("goes with the plan to the begin when it fits, and the begin tells the story that way", async () => {
      const teller = { kind: "chronicler" as const, name: "Dr. Watson" };
      const { id, plan } = await asked({ ...narrate, teller });
      expect(plan.narrationAsked).toEqual({ ...narrate, teller });
      const begun = await startFromTitle(db, id, {}, `begin/${randomUUID()}`);
      expect(begun).toMatchObject({ fresh: true });
      expect((await settingsOf((begun as { storyId: string }).storyId)).narration).toMatchObject({ tense: "present", teller, author: { id: "gothic" } });
    });

    it("falls back to the title's own teller, with no error, when the replanned cast has no one by that name", async () => {
      const { id, plan } = await asked({ ...narrate, teller: { kind: "chronicler", name: "Dr. Nobody" } });
      // The plan keeps what still fits.
      expect(plan.narrationAsked).toEqual(narrate);
      const begun = await startFromTitle(db, id, {}, `begin/${randomUUID()}`);
      expect((await settingsOf((begun as { storyId: string }).storyId)).narration).toMatchObject({ tense: "present", teller: { kind: "protagonist" }, author: { id: "gothic" } });
      // The same when the begin itself names a teller the plan does not allow: the default, not a refusal.
      const stale = await startFromTitle(db, id, { narration: { tense: "present", teller: { kind: "third-party", name: "Nobody At All" } } }, `begin/${randomUUID()}`);
      expect(stale).toMatchObject({ fresh: true });
      expect((await settingsOf((stale as { storyId: string }).storyId)).narration).toMatchObject({ tense: "present", teller: { kind: "protagonist" } });
    });

    it("gives way to what the reader sets when they begin, and an empty answer is the default", async () => {
      const { id } = await asked(narrate);
      // The reader's own choice wins over what the ask carried; told the default way, nothing of how it is told is recorded.
      const own = await startFromTitle(db, id, { narration: { tense: "past" } }, `begin/${randomUUID()}`);
      expect((await settingsOf((own as { storyId: string }).storyId)).narration).toBeUndefined();
      const empty = await startFromTitle(db, id, { narration: {} }, `begin/${randomUUID()}`);
      expect((await settingsOf((empty as { storyId: string }).storyId)).narration).toBeUndefined();
    });
  });
});
