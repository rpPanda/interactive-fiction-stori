import { createHash, randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { DEFAULT_DATABASE_URL, type Db } from "@/src/db";
import { strictProblems, strictSchema } from "@/src/llm/strict-schema";
import { getPack } from "@/src/packs";
import { StoryPlan } from "@/src/story/plan";
import { toV2 } from "@/src/story/plan-v2";
import { PlannerOutputTagged, plannedTags, shortPlannersOf } from "@/src/story/planner";
import { buildWorld } from "./world-fixture";
import { createTestDb } from "./test-db";

const backfillMock = vi.hoisted(() => ({ callStructured: vi.fn() }));
vi.mock("@/src/llm/call", () => ({ callStructured: backfillMock.callStructured }));

import { backfillMode, mayRunTagBackfill, dryRunTags, formatDryRun, runTagBackfill, TAG_BACKFILL_PROMPT } from "@/scripts/backfill-tags";
import {
  BONDS,
  BondTagSchema,
  CONTENT_NOTICES,
  ContentNoticeSchema,
  ENDINGS,
  EndingTagSchema,
  ERAS,
  EraTagSchema,
  KIND_TAGS,
  KindTagSchema,
  MOODS,
  MoodTagSchema,
  PACES,
  PaceTagSchema,
  PLOTS,
  PlotTagSchema,
  PROTAGONISTS,
  ProtagonistTagSchema,
  RATING_MARKS,
  SETTINGS,
  SettingTagSchema,
  STAKES,
  StakeTagSchema,
  StoryTagsSchema,
  STRUCTURES,
  StructureTagSchema,
  THEMES,
  ThemeTagSchema,
  TROPES,
  TropeTagSchema,
  checkTags,
  type StoryTags,
} from "@/src/story/tags";

const baseTags = (overrides: Partial<StoryTags> = {}): StoryTags => ({
  kind: ["Magic system"],
  moods: ["Cosy", "Lighthearted"],
  pace: ["Steady"],
  era: ["Contemporary"],
  setting: [],
  themes: ["Loyalty"],
  bonds: [],
  tropes: [],
  plot: [],
  stakes: ["Reputation or honour"],
  protagonist: [],
  structure: [],
  ending: ["Happy"],
  notices: [],
  ...overrides,
});

describe("story tags", () => {
  it("accepts tags only from the closed lists", () => {
    expect(KindTagSchema.options).toEqual([
      "Magic system",
      "Dragons",
      "Space",
      "Artificial intelligence",
      "Haunting",
      "Monsters",
      "Whodunit",
      "Locked room",
      "Slow burn",
      "Forced proximity",
      "Conspiracy",
      "Countdown",
      "Treasure hunt",
      "Expedition",
      "Real historical figures",
      "Historical events",
      "Character study",
      "Moral ambiguity",
      "Satire",
      "Farce",
      "Personal crisis",
      "Public scandal",
      "Everyday routine",
      "Neighbours",
      "Battlefield",
      "Home front",
      "Frontier",
      "Gold rush",
      "Gods and spirits",
      "Folk tale retold",
      "Election or coup",
      "Diplomacy",
      "Team",
      "Tournament",
      "Leaving home",
      "First real responsibility",
      "Generations",
      "Inheritance",
      "Stranded",
      "Disaster",
      "Surveillance state",
      "Rebellion",
      "Ordinary magic",
      "Dreamlike town",
    ]);
    expect(MoodTagSchema.options).toEqual([
      "Cosy",
      "Lighthearted",
      "Funny",
      "Wry",
      "Hopeful",
      "Tender",
      "Melancholy",
      "Emotional",
      "Tense",
      "Eerie",
      "Dark",
      "Grim",
    ]);
    expect(PaceTagSchema.options).toEqual(["Slow", "Steady", "Fast"]);
    expect(EraTagSchema.options).toEqual([
      "Ancient",
      "Medieval",
      "Early modern",
      "Regency",
      "Victorian",
      "Early 20th century",
      "Mid-century",
      "Contemporary",
      "Future",
    ]);
    expect(SettingTagSchema.options).toEqual(["City", "Countryside", "Coast or island", "At sea", "Court or palace", "School or university", "Workplace"]);
    expect(ThemeTagSchema.options).toEqual(["Family secrets", "Ambition", "Loyalty", "Betrayal", "Redemption", "Second chances", "Grief", "Justice"]);
    expect(BondTagSchema.options).toEqual(["Mentorship", "Partners in crime", "Unlikely alliance", "Siblings", "Old friends"]);
    expect(TropeTagSchema.options).toEqual(["Enemies to lovers", "Found family", "Chosen one", "Reluctant hero", "Mistaken identity"]);
    expect(PlotTagSchema.options).toEqual(["Escape", "Rescue", "Pursuit", "Heist", "Quest"]);
    expect(StakeTagSchema.options).toEqual(["Life or death", "A community at risk", "Freedom", "Reputation or honour", "A fortune or livelihood", "A nation or world"]);
    expect(ProtagonistTagSchema.options).toEqual(["Investigator", "Soldier", "Outlaw", "Scholar or artist", "Parent", "Anti-hero", "Queer lead", "Teen"]);
    expect(StructureTagSchema.options).toEqual(["Many choices", "Few choices", "Several endings", "Puzzles"]);
    expect(EndingTagSchema.options).toEqual(["Happy", "Bittersweet", "Open", "Unhappy"]);
    expect(ContentNoticeSchema.options).toEqual([
      "Violence (not graphic)",
      "Death of a character",
      "Self-harm or suicide",
      "Abuse (off page)",
      "Sexual content (not explicit)",
      "Sexual assault (off page)",
      "Kidnapping or captivity",
      "Torture (off page)",
      "Drugs or alcohol",
      "Strong language",
      "Animal harm",
      "Child in danger",
      "Racism or slurs",
      "War or atrocity",
    ]);

    expect(KIND_TAGS).toHaveLength(44);
    expect(
      [MOODS, PACES, ERAS, SETTINGS, THEMES, BONDS, TROPES, PLOTS, STAKES, PROTAGONISTS, STRUCTURES, ENDINGS]
        .flat()
        .length,
    ).toBe(76);
    expect(CONTENT_NOTICES).toHaveLength(14);
    expect(RATING_MARKS).toEqual({ Tense: "T", Eerie: "T", Teen: "T", Dark: "A", Grim: "A" });
    expect(StoryTagsSchema.safeParse(baseTags()).success).toBe(true);
    expect(checkTags({ ...baseTags(), kind: ["Fantasy"] }, "adults")).toBeNull();
    expect(checkTags({ ...baseTags(), moods: ["Cosy", "Unknown"] }, "adults")).toBeNull();
    expect(checkTags({ ...baseTags(), extra: [] }, "adults")).toBeNull();
    expect(checkTags({ ...baseTags(), pace: "Fast" }, "adults")).toBeNull();
  });

  it("checkTags enforces the counts, the rating gate and the teen rule", () => {
    const valid = baseTags();
    expect(checkTags(valid, "everyone")).toEqual(valid);
    expect(checkTags({ ...valid, kind: ["Magic system", "Dragons"], moods: ["Cosy", "Lighthearted", "Funny"], themes: ["Loyalty", "Justice"] }, "everyone")).not.toBeNull();

    for (const missing of [
      { ...valid, pace: [] },
      { ...valid, ending: [] },
      { ...valid, era: [] },
      { ...valid, moods: ["Cosy"] },
      { ...valid, themes: [] },
      { ...valid, kind: [] },
      { ...valid, stakes: [] },
    ]) {
      expect(checkTags(missing, "adults")).toBeNull();
    }

    for (const overLimit of [
      { ...valid, moods: ["Cosy", "Lighthearted", "Funny", "Wry"] },
      { ...valid, themes: ["Loyalty", "Justice", "Grief"] },
      { ...valid, kind: ["Magic system", "Dragons", "Ordinary magic"] },
      { ...valid, setting: ["City", "Workplace"] },
      { ...valid, bonds: ["Mentorship", "Siblings"] },
      { ...valid, tropes: ["Found family", "Chosen one", "Reluctant hero"] },
      { ...valid, plot: ["Escape", "Quest"] },
      { ...valid, protagonist: ["Investigator", "Soldier"] },
      { ...valid, structure: ["Many choices", "Few choices", "Puzzles"] },
      { ...valid, notices: ["Violence (not graphic)", "Death of a character", "Self-harm or suicide", "Abuse (off page)", "Strong language", "War or atrocity"] },
    ]) {
      expect(checkTags(overLimit, "adults")).toBeNull();
    }

    const twelveDescriptive = {
      ...valid,
      setting: ["City"],
      bonds: ["Mentorship"],
      tropes: ["Found family"],
      plot: ["Escape"],
    };
    expect(checkTags({ ...twelveDescriptive, notices: ["Violence (not graphic)", "Death of a character", "Self-harm or suicide", "Abuse (off page)", "Strong language"] }, "adults")).not.toBeNull();
    expect(checkTags({ ...twelveDescriptive, protagonist: ["Investigator"] }, "adults")).toBeNull();
    expect(checkTags({ ...valid, moods: ["Cosy", "Cosy"] }, "adults")).toBeNull();

    for (const tag of ["Tense", "Eerie"] as const) {
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "everyone")).toBeNull();
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "teens")).not.toBeNull();
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "adults")).not.toBeNull();
    }
    for (const tag of ["Dark", "Grim"] as const) {
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "everyone")).toBeNull();
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "teens")).toBeNull();
      expect(checkTags({ ...valid, moods: ["Cosy", tag] }, "adults")).not.toBeNull();
    }
    expect(checkTags({ ...valid, protagonist: ["Teen"] }, "everyone")).toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"] }, "teens")).not.toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"], kind: ["Slow burn"] }, "teens")).toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"], kind: ["Forced proximity"] }, "teens")).toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"], tropes: ["Enemies to lovers"] }, "teens")).toBeNull();
    expect(checkTags({ ...valid, protagonist: ["Teen"], tropes: ["Found family"] }, "teens")).not.toBeNull();
  });
});

describe("tags in planned and stored stories", () => {
  it("a plan without tags still parses, and malformed stored tags read as untagged", () => {
    const plan = StoryPlan.parse(PLAN);
    expect(plan.tags).toBeUndefined();
    expect(StoryPlan.parse({ ...plan, tags: baseTags() }).tags).toEqual(baseTags());
    expect(StoryPlan.parse({ ...plan, tags: { kind: ["Fantasy"] } }).tags).toBeUndefined();
  });

  it("the planner keeps only tags that pass for the world's rating, and malformed tags never fail its answer", () => {
    expect(PlannerOutputTagged.shape.tags.parse({ kind: ["Fantasy"] })).toBeUndefined();
    expect(PlannerOutputTagged.shape.tags.parse("{}")).toBeUndefined();
    expect(plannedTags(baseTags({ moods: ["Cosy", "Dark"] }), "teens")).toBeUndefined();
    expect(plannedTags(baseTags({ moods: ["Cosy", "Dark"] }), "adults")).toEqual(baseTags({ moods: ["Cosy", "Dark"] }));
    expect(plannedTags(undefined, "adults")).toBeUndefined();
    expect(plannedTags(baseTags(), null)).toBeUndefined();
  });

  it("a plan with tags can be shown back to the planner for repair", () => {
    const plan = StoryPlan.parse({ ...PLAN, tags: baseTags() });
    expect(plan.tags).toEqual(baseTags());
    expect(() => toV2(plan)).not.toThrow();
  });

  it("the tagged short planner's answer schema is in the subset a strict structured call takes", () => {
    const { wire } = strictSchema(shortPlannersOf(getPack("genre", "mystery")!).plan.schema);
    expect(strictProblems(wire)).toEqual([]);
  });
});

describe("tag backfill", () => {
  it("pins the prompt version, schema, and system text", () => {
    const pin = createHash("sha256")
      .update(JSON.stringify({
        id: TAG_BACKFILL_PROMPT.id,
        version: TAG_BACKFILL_PROMPT.version,
        schema: strictSchema(TAG_BACKFILL_PROMPT.schema),
        system: TAG_BACKFILL_PROMPT.system,
        rendered: TAG_BACKFILL_PROMPT.render({ plan: StoryPlan.parse(PLAN), rating: "adults" }),
      }))
      .digest("hex")
      .slice(0, 16);

    expect(pin).toBe("3f6e160ae4002cba");
  });

  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousEnv = {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY,
    SPEND_SITE: process.env.SPEND_SITE,
    STORY_MONTHLY_USD: process.env.STORY_MONTHLY_USD,
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = DEFAULT_DATABASE_URL;
    const testDb = await createTestDb();
    db = testDb.db;
    drop = testDb.drop;
    process.env.DATABASE_URL = testDb.url;
    worldId = (await buildWorld(db)).worldId;
  });

  beforeEach(async () => {
    await db.deleteFrom("story_plan_pool").where("world_id", "=", worldId).execute();
    backfillMock.callStructured.mockReset();
    process.env.OPENAI_API_KEY = "mock-only-key";
    process.env.SPEND_SITE = "tags-test";
    process.env.STORY_MONTHLY_USD = "5";
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  afterAll(async () => {
    await drop?.();
    if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabaseUrl;
  });

  async function addPlan(title: string) {
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({
      id,
      world_id: worldId,
      world_seq: null,
      plan: JSON.stringify({ ...PLAN, title }),
    }).execute();
    return id;
  }

  const mockTags = baseTags();

  it("defaults the CLI to dry-run and rejects conflicting or unbounded run flags", () => {
    expect(backfillMode({ run: false, "dry-run": false })).toBe("dry-run");
    expect(backfillMode({ run: false, "dry-run": true })).toBe("dry-run");
    expect(backfillMode({ run: true, "dry-run": false, "max-titles": "1", "max-usd": "1" })).toBe("run");
    expect(backfillMode({ run: true, "dry-run": true, "max-titles": "1", "max-usd": "1" })).toBeNull();
    expect(backfillMode({ run: false, "dry-run": false, "max-titles": "1" })).toBeNull();
  });

  it("names the exact database target for the write confirmation", () => {
    const cloudUrl = "postgres://u:p@db.example.test:5432/neondb";
    expect(mayRunTagBackfill(cloudUrl, "run", "db.example.test:5432/neondb")).toBe(true);
    expect(mayRunTagBackfill(cloudUrl, "run", "localhost:5432/neondb")).toBe(false);
    expect(mayRunTagBackfill(cloudUrl, "run", undefined)).toBe(false);
    expect(mayRunTagBackfill(cloudUrl, "dry-run", undefined)).toBe(true);
  });

  it("the backfill dry run makes no call and no write", async () => {
    const id = await addPlan("Backfill fixture title");
    delete process.env.OPENAI_API_KEY;

    const report = await dryRunTags(db);
    const output = formatDryRun(report);

    expect(report.titleCount).toBe(1);
    expect(output).toContain("World 1: 1 untagged title");
    expect(output).toContain("Assumed");
    expect(output).not.toContain("Backfill fixture title");
    expect(output).not.toContain(id);
    expect(backfillMock.callStructured).not.toHaveBeenCalled();
    const stored = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", id).executeTakeFirstOrThrow();
    expect(StoryPlan.parse(stored.plan).tags).toBeUndefined();
  });

  it("refuses a paid run without the site marker and monthly spend limit", async () => {
    await expect(runTagBackfill(db, { maxTitles: 201, maxUsd: 2.5 })).rejects.toThrow("--max-titles must be an integer from 1 to 200.");
    delete process.env.SPEND_SITE;
    await expect(runTagBackfill(db, { maxTitles: 1, maxUsd: 2.5 })).rejects.toThrow("SPEND_SITE is required");

    process.env.SPEND_SITE = "tags-test";
    delete process.env.STORY_MONTHLY_USD;
    await expect(runTagBackfill(db, { maxTitles: 1, maxUsd: 2.5 })).rejects.toThrow("STORY_MONTHLY_USD");
    expect(backfillMock.callStructured).not.toHaveBeenCalled();
  });

  it("keeps an estimated call outside the dollar cap", async () => {
    await addPlan("Over-budget fixture");
    const report = await dryRunTags(db);

    const result = await runTagBackfill(db, { maxTitles: 1, maxUsd: report.assumedPerTitleUsd / 2 });

    expect(result.processed).toBe(0);
    expect(backfillMock.callStructured).not.toHaveBeenCalled();
  });

  it("the backfill stops at its title cap and leaves later plans untouched", async () => {
    await addPlan("First backfill fixture");
    const second = await addPlan("Second backfill fixture");
    let reservedSites: string[] = [];
    backfillMock.callStructured.mockImplementation(async () => {
      reservedSites = (await db.selectFrom("spend_reservation").select("site").where("site", "=", "tags-test").execute())
        .flatMap(({ site }) => (site ? [site] : []));
      return {
      ok: true,
      output: { tags: mockTags },
      callId: "mock",
      costUsd: 0,
      attemptIds: [],
      };
    });

    const result = await runTagBackfill(db, { maxTitles: 1, maxUsd: 2.5 });

    expect(result.processed).toBe(1);
    expect(backfillMock.callStructured).toHaveBeenCalledTimes(1);
    expect(reservedSites).toEqual(["tags-test"]);
    expect(backfillMock.callStructured.mock.calls[0][0]).toMatchObject({
      stage: "story-plan",
      tier: "small",
      noRetry: true,
    });
    const stored = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", second).executeTakeFirstOrThrow();
    expect(StoryPlan.parse(stored.plan).tags).toBeUndefined();
    expect(await db.selectFrom("spend_reservation").select("id").where("site", "=", "tags-test").execute()).toEqual([]);
  });

  it("skips invalid plans and tag sets so later titles can still be backfilled", async () => {
    const invalidPlanId = randomUUID();
    const invalidTagsPlanId = await addPlan("Invalid output fixture");
    const validPlanId = await addPlan("Valid output fixture");
    await db.insertInto("story_plan_pool").values({
      id: invalidPlanId,
      world_id: worldId,
      world_seq: null,
      plan: JSON.stringify({ title: "Malformed stored plan" }),
      created_at: new Date("2020-01-01T00:00:00Z"),
    }).execute();
    await db.updateTable("story_plan_pool").set({ created_at: new Date("2021-01-01T00:00:00Z") }).where("id", "=", invalidTagsPlanId).execute();
    await db.updateTable("story_plan_pool").set({ created_at: new Date("2022-01-01T00:00:00Z") }).where("id", "=", validPlanId).execute();

    backfillMock.callStructured
      .mockResolvedValueOnce({
        ok: true,
        output: { tags: { ...mockTags, pace: [] } },
        callId: "bad-tags",
        costUsd: 0,
        attemptIds: [],
      })
      .mockResolvedValueOnce({
        ok: true,
        output: { tags: mockTags },
        callId: "good-tags",
        costUsd: 0,
        attemptIds: [],
      });

    const result = await runTagBackfill(db, { maxTitles: 2, maxUsd: 2.5 });

    expect(result).toMatchObject({ processed: 1, skipped: 2, attempted: 2, remaining: 2 });
    expect(backfillMock.callStructured).toHaveBeenCalledTimes(2);
    const invalidPlan = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", invalidPlanId).executeTakeFirstOrThrow();
    const invalidTagsPlan = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", invalidTagsPlanId).executeTakeFirstOrThrow();
    const validPlan = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", validPlanId).executeTakeFirstOrThrow();
    expect(StoryPlan.safeParse(invalidPlan.plan).success).toBe(false);
    expect(StoryPlan.parse(invalidTagsPlan.plan).tags).toBeUndefined();
    expect(StoryPlan.parse(validPlan.plan).tags).toEqual(mockTags);
  });

  it("the backfill's second run finds nothing and makes no model call", async () => {
    await addPlan("Idempotent backfill fixture");
    backfillMock.callStructured.mockResolvedValue({
      ok: true,
      output: { tags: mockTags },
      callId: "mock",
      costUsd: 0,
      attemptIds: [],
    });

    expect((await runTagBackfill(db, { maxTitles: 1, maxUsd: 2.5 })).processed).toBe(1);
    backfillMock.callStructured.mockClear();
    expect((await runTagBackfill(db, { maxTitles: 1, maxUsd: 2.5 })).processed).toBe(0);
    expect(backfillMock.callStructured).not.toHaveBeenCalled();
  });
});
