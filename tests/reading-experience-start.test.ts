import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import type { ReadingExperienceV1 } from "@/lib/reading-experience";
import type { Db } from "@/src/db";
import { SHELF_ADULT_ABOUT } from "@/src/story/age";
import { askForTitle } from "@/src/story/ask";
import { freezeTitleExperience, readEditionExperience } from "@/src/story/experience";
import { moodFor } from "@/src/story/mood";
import { personalise, startFromTitle } from "@/src/story/pool";
import { StoryPlan } from "@/src/story/plan";
import type { Settings } from "@/src/story/state";
import type { Terms } from "@/src/story/terms";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { titleSlug, titleStartPolicy } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { ensureReaderWorld } from "@/src/world/reader-world";
import { pinFor } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join("{{protagonist}}").split("Hester").join("{{protagonist}}")) as typeof PLAN;
const about = "A typewriter girl at a City shipping office.";
const owner = `anon_${"1".repeat(32)}`;
const other = `anon_${"2".repeat(32)}`;
const SENTENCE = "Agnes opened the ledger as the lamps went out.";

const titlePlan = (title: string, leadAbout = about) => ({
  ...placeholdered,
  title,
  telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: leadAbout }], person: "third" },
});

const experience = (kit: ReadingExperienceV1["kit"], allowPronouns = false): ReadingExperienceV1 => ({
  version: 1,
  source: "custom",
  recipe: "gaslight",
  kit: structuredClone(kit),
  interlude: "memory",
  effect: "still",
  interior: "existing",
  chapters: [],
  allowPronouns,
});

describe("reading experience when a title begins", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;

  async function addTitle(
    title: string,
    options: {
      settings?: Settings;
      frozen?: ReadingExperienceV1;
      beginKey?: string;
      readerWorldId?: string | null;
      plan?: unknown;
    } = {},
  ) {
    const id = randomUUID();
    const plan = StoryPlan.parse(options.plan ?? titlePlan(title));
    const viewpoint = plan.telling?.viewpoints[0];
    if (!viewpoint) throw new Error("The test title plan needs a viewpoint.");
    await db
      .insertInto("story_plan_pool")
      .values({
        id,
        world_id: worldId,
        plan: JSON.stringify(plan),
        world_seq: await pinFor(db, worldId),
        ...(options.beginKey ? { begin_key: options.beginKey, taken_at: new Date() } : {}),
        ...(options.readerWorldId ? { reader_world_id: options.readerWorldId } : {}),
      })
      .execute();

    const named = personalise(plan, viewpoint.name);
    if (!named) throw new Error("The test title plan could not be personalised.");
    const settings: Settings = options.settings ?? {
      protagonist: { name: viewpoint.name, about: viewpoint.about },
      tone: "tense",
      person: "third",
    };
    const templateId = await createStory(db, worldId, { kind: "story.start", plan: named, settings }, "shelf");
    await db
      .insertInto("story_chapter")
      .values({
        story_id: templateId,
        number: 1,
        branch: "",
        brief: JSON.stringify({}),
        title: "The Ledger",
        paragraphs: JSON.stringify([SENTENCE]),
        complete: true,
      })
      .execute();
    const actions = named.actions.filter((action) => action.after === 1 && !action.requires.reveals.length && !action.requires.flags.length).slice(0, 2);
    await appendStoryOperations(
      db,
      templateId,
      [
        {
          kind: "choice.offer",
          after: 1,
          choices: actions.map((action) => ({ action: action.key, label: action.label, told: action.label, title: `After ${action.key}` })),
        },
      ],
      "director",
    );
    await db.updateTable("story_plan_pool").set({ story_id: templateId }).where("id", "=", id).execute();

    if (options.frozen) {
      const result = await db.transaction().execute((trx) => freezeTitleExperience(trx, id, options.frozen, named.acts.length));
      expect(result).toEqual({ ok: true, inserted: true });
    }
    return id;
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const world = await buildWorld(db);
    worldId = world.worldId;
    const edits = await applyEdits(
      db,
      worldId,
      [
        { kind: "look.set", look: PUBLISHED.holmes, source: "published" },
        { kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] },
      ],
      world.actor,
    );
    expect(edits.rejected).toEqual([]);
    await markReady(db, worldId, world.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
  });

  afterAll(async () => drop());

  it("projects and enforces the exact template terms, normalizes omissions, and reuses its prepared opening", async () => {
    const plan = titlePlan("The Present Ledger");
    const settings: Settings = {
      protagonist: { name: "Agnes Pell", about },
      tone: "dark",
      person: "second",
      canon: "keep",
      narration: {
        tense: "present",
        teller: { kind: "protagonist", name: null },
        author: { id: "world-voice", version: 1 },
      },
    };
    const id = await addTitle("The Present Ledger", { settings, plan });
    const policy = await titleStartPolicy(db, titleSlug("The Present Ledger", id));

    expect(policy).toMatchObject({
      requested: false,
      allowPronouns: true,
      controls: {
        tone: false,
        narration: false,
        canon: false,
        length: false,
        cast: false,
        seat: false,
        protagonistPronouns: true,
        protagonistAbout: false,
        printedFor: true,
      },
      locked: {
        tone: "dark",
        narration: {
          person: "second",
          tense: "present",
          teller: { kind: "protagonist", name: null },
          voice: { id: "world-voice", version: 1 },
        },
        canon: "keep",
        length: "short",
        cast: true,
        seat: true,
      },
    });

    const conflicts = [
      { tone: "wry" },
      { narration: { person: "third" as const } },
      { narration: { tense: "past" as const } },
      { narration: { teller: { kind: "third-party" as const, name: "Hester Dunn" } } },
      { narration: { author: "doyle" } },
      { canon: "depart" },
      { length: "medium" },
    ] satisfies Terms[];
    for (const terms of conflicts) {
      expect(await startFromTitle(db, id, terms, randomUUID()), JSON.stringify(terms)).toEqual({ none: "terms" });
    }

    const begun = await startFromTitle(db, id, {}, randomUUID());
    expect(begun).toMatchObject({ fresh: true });
    if (!("storyId" in begun)) return;
    const story = await loadStory(db, begun.storyId);
    expect(story.settings).toMatchObject({
      tone: "dark",
      person: "second",
      canon: "keep",
      narration: settings.narration,
    });
    expect(
      await db
        .selectFrom("story_chapter")
        .select(["complete", "paragraphs"])
        .where("story_id", "=", begun.storyId)
        .where("number", "=", 1)
        .where("branch", "=", "")
        .executeTakeFirstOrThrow(),
    ).toMatchObject({ complete: true, paragraphs: [SENTENCE] });
  });

  it("pins each valid frozen kit in the same start and gives legacy starts no snapshot", async () => {
    const firstExperience = experience(PUBLISHED_KITS.austen, false);
    const secondExperience = experience(PUBLISHED_KITS.holmes, true);
    const first = await addTitle("The Silhouette Ledger", {
      settings: { protagonist: { name: "Agnes Pell", about }, tone: "dark", person: "third" },
      frozen: firstExperience,
    });
    const second = await addTitle("The Fog Ledger", {
      settings: { protagonist: { name: "Agnes Pell", about }, tone: "light", person: "third" },
      frozen: secondExperience,
    });
    const legacy = await addTitle("The Old Ledger");

    const [firstStart, secondStart] = await Promise.all([
      startFromTitle(db, first, {}, randomUUID()),
      startFromTitle(db, second, { protagonistPronouns: "he" }, randomUUID()),
    ]);
    expect(firstStart).toMatchObject({ fresh: true });
    expect(secondStart).toMatchObject({ fresh: true });
    if (!("storyId" in firstStart) || !("storyId" in secondStart)) return;

    expect(await db.transaction().execute((trx) => readEditionExperience(trx, firstStart.storyId))).toMatchObject(firstExperience);
    expect(await db.transaction().execute((trx) => readEditionExperience(trx, secondStart.storyId))).toMatchObject(secondExperience);
    expect(await loadStory(db, secondStart.storyId)).toMatchObject({ settings: { protagonist: { pronouns: "he" } } });
    const firstMood = await moodFor(db, worldId, await pinFor(db, worldId), { tone: "dark", genre: "mystery" }, firstExperience.kit);
    const secondMood = await moodFor(db, worldId, await pinFor(db, worldId), { tone: "light", genre: "mystery" }, secondExperience.kit);
    expect((await loadStory(db, firstStart.storyId)).settings?.mood ?? null).toEqual(firstMood);
    expect((await loadStory(db, secondStart.storyId)).settings?.mood ?? null).toEqual(secondMood);

    expect(await startFromTitle(db, first, { protagonistPronouns: "she" }, randomUUID())).toEqual({ none: "terms" });
    const oldStart = await startFromTitle(db, legacy, { protagonistPronouns: "she" }, randomUUID());
    expect(oldStart).toMatchObject({ fresh: true });
    if (!("storyId" in oldStart)) return;
    expect(await db.transaction().execute((trx) => readEditionExperience(trx, oldStart.storyId))).toBeNull();
    expect(await loadStory(db, oldStart.storyId)).toMatchObject({ settings: { protagonist: { pronouns: "she" } } });
  });

  it("recognizes only request-linked rows as requests and preserves private request visibility and controls", async () => {
    const ordinary = await addTitle("The Private-Looking Ledger");
    const ordinaryPolicy = await titleStartPolicy(db, titleSlug("The Private-Looking Ledger", ordinary), "engine");
    expect(ordinaryPolicy?.requested).toBe(false);

    await ensureReaderWorld(db, owner, worldId);
    const requestKey = randomUUID();
    expect(await askForTitle(db, worldId, requestKey, Infinity, { readerId: owner, keyOwner: null })).toMatchObject({ ok: true });
    const row = await db.selectFrom("story_plan_pool").select(["id", "reader_world_id"]).where("begin_key", "=", `ask/${requestKey}`).executeTakeFirstOrThrow();
    const plan = titlePlan("The Requested Ledger");
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(plan), world_seq: await pinFor(db, worldId) }).where("id", "=", row.id).execute();
    const parsed = plan;
    const viewpoint = parsed.telling.viewpoints[0];
    const named = personalise(parsed, viewpoint.name)!;
    const templateId = await createStory(
      db,
      worldId,
      {
        kind: "story.start",
        plan: named,
        settings: { protagonist: { name: viewpoint.name, about: viewpoint.about }, tone: "tense", person: "third" },
      },
      "shelf",
    );
    await db
      .insertInto("story_chapter")
      .values({ story_id: templateId, number: 1, branch: "", brief: JSON.stringify({}), title: "The Ledger", paragraphs: JSON.stringify([SENTENCE]), complete: true })
      .execute();
    const actions = named.actions.filter((action) => action.after === 1 && !action.requires.reveals.length && !action.requires.flags.length).slice(0, 2);
    await appendStoryOperations(
      db,
      templateId,
      [{ kind: "choice.offer", after: 1, choices: actions.map((action) => ({ action: action.key, label: action.label, told: action.label, title: `After ${action.key}` })) }],
      "director",
    );
    await db.updateTable("story_plan_pool").set({ story_id: templateId }).where("id", "=", row.id).execute();

    const slug = titleSlug("The Requested Ledger", row.id);
    expect((await db.selectFrom("story_plan_pool").select("reader_world_id").where("id", "=", row.id).executeTakeFirstOrThrow()).reader_world_id).toBe(row.reader_world_id);
    expect(await titleStartPolicy(db, slug, { readerId: owner })).toMatchObject({
      requested: true,
      locked: null,
      controls: { tone: true, narration: true, canon: true },
    });
    expect(await titleStartPolicy(db, slug, { readerId: other })).toBeNull();
    expect(await startFromTitle(db, row.id, { tone: "light", canon: "depart" }, randomUUID(), Infinity, { readerId: other, keyOwner: null })).toEqual({ none: "gone" });
    expect(await startFromTitle(db, row.id, { tone: "light", canon: "depart" }, randomUUID(), Infinity, { readerId: owner, keyOwner: null })).toMatchObject({ fresh: true });
  });

  it("keeps begin-key retries and historical resumes ahead of the current title lookup", async () => {
    const id = await addTitle("The Retry Ledger");
    const key = randomUUID();
    const first = await startFromTitle(db, id, {}, key);
    expect(first).toMatchObject({ fresh: true });
    if (!("storyId" in first)) return;
    expect(await startFromTitle(db, randomUUID(), { tone: "dark" }, key)).toEqual({ storyId: first.storyId, fresh: false });

    const historical = randomUUID();
    await db.insertInto("story").values({ id: historical, world_id: worldId }).execute();
    await db
      .insertInto("story_plan_pool")
      .values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ copyOf: id }), taken_at: new Date(), story_id: historical, begin_key: `historical/${randomUUID()}` })
      .execute();
    const historicalKey = `historical/${randomUUID()}`;
    await db.updateTable("story_plan_pool").set({ begin_key: historicalKey }).where("story_id", "=", historical).execute();
    expect(await startFromTitle(db, randomUUID(), {}, historicalKey)).toEqual({ storyId: historical, fresh: false });
  });

  it("retains adult eligibility before applying title terms", async () => {
    const romancePlan = JSON.parse(JSON.stringify(ROMANCE_SHORT).split("Harriet Long").join("Agnes Pell").split("Harriet").join("Agnes Pell"));
    const minorPlan = {
      ...romancePlan,
      title: "The Minor Ledger",
      telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A 17-year-old clerk." }], person: "third" },
    };
    const minorId = await addTitle("The Minor Ledger", { plan: minorPlan });
    expect(await startFromTitle(db, minorId, {}, randomUUID())).toEqual({ none: "age" });
    expect(await startFromTitle(db, minorId, { protagonistAbout: SHELF_ADULT_ABOUT }, randomUUID())).toEqual({ none: "age" });

    const adultPlan = {
      ...romancePlan,
      title: "The Adult Ledger",
      telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A clerk." }], person: "third" },
    };
    const adultId = await addTitle("The Adult Ledger", { plan: adultPlan });
    expect(await startFromTitle(db, adultId, {}, randomUUID())).toEqual({ none: "age" });
    expect(await startFromTitle(db, adultId, { protagonistAbout: SHELF_ADULT_ABOUT }, randomUUID())).toMatchObject({ fresh: true });
  });
});
