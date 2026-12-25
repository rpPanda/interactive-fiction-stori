import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openingTerms } from "@/app/t/[slug]/edition/terms";
import { ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import type { ReadingExperienceV1 } from "@/lib/reading-experience";
import type { Db } from "@/src/db";
import { SHELF_ADULT_ABOUT } from "@/src/story/age";
import { askForTitle } from "@/src/story/ask";
import { freezeTitleExperience } from "@/src/story/experience";
import { personalise, startFromTitle } from "@/src/story/pool";
import { StoryPlan } from "@/src/story/plan";
import type { Settings } from "@/src/story/state";
import type { Terms } from "@/src/story/terms";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { titleSlug, titleStartPolicy, type TitleStartPolicy } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { ensureReaderWorld } from "@/src/world/reader-world";
import { pinFor } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

// The edition's terms as its book sends them to the start: what openingTerms records, as the reading page takes it.
function sent(policy: TitleStartPolicy, picked: Parameters<typeof openingTerms>[1]): Terms {
  const record = openingTerms(policy, picked);
  return {
    tone: record.tone,
    canon: record.canon ?? undefined,
    narration: record.narration ?? undefined,
    protagonistPronouns: record.protagonistPronouns ?? undefined,
    protagonistAbout: record.protagonistAbout ?? undefined,
    printedFor: "Ada Lovelace",
  };
}

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join("{{protagonist}}").split("Hester").join("{{protagonist}}")) as typeof PLAN;
const about = "A typewriter girl at a City shipping office.";
const owner = `anon_${"1".repeat(32)}`;
const SENTENCE = "Agnes opened the ledger as the lamps went out.";

const titlePlan = (title: string, leadAbout = about) => ({
  ...placeholdered,
  title,
  telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: leadAbout }], person: "third" },
});

const experience = (allowPronouns: boolean): ReadingExperienceV1 => ({
  version: 1,
  source: "custom",
  recipe: "gaslight",
  kit: structuredClone(PUBLISHED_KITS.austen),
  interlude: "memory",
  effect: "still",
  interior: "existing",
  chapters: [],
  allowPronouns,
});

describe("an edition's terms begin the book they were opened with", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;

  async function template(id: string, plan: StoryPlan, frozen?: ReadingExperienceV1) {
    const viewpoint = plan.telling!.viewpoints[0];
    const named = personalise(plan, viewpoint.name)!;
    const settings: Settings = { protagonist: { name: viewpoint.name, about: viewpoint.about }, tone: "tense", person: "third" };
    const templateId = await createStory(db, worldId, { kind: "story.start", plan: named, settings }, "shelf");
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
    await db.updateTable("story_plan_pool").set({ story_id: templateId }).where("id", "=", id).execute();
    if (frozen) {
      const result = await db.transaction().execute((trx) => freezeTitleExperience(trx, id, frozen, named.acts.length));
      expect(result).toEqual({ ok: true, inserted: true });
    }
  }

  async function addTitle(title: string, options: { plan?: unknown; frozen?: ReadingExperienceV1 } = {}) {
    const id = randomUUID();
    const plan = StoryPlan.parse(options.plan ?? titlePlan(title));
    await db
      .insertInto("story_plan_pool")
      .values({ id, world_id: worldId, plan: JSON.stringify(plan), world_seq: await pinFor(db, worldId) })
      .execute();
    await template(id, plan, options.frozen);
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

  it("begins a catalogue title on its approved tone, refusing a stale one", async () => {
    const id = await addTitle("The Shelf Ledger");
    const policy = await titleStartPolicy(db, titleSlug("The Shelf Ledger", id));
    expect(policy).toMatchObject({
      requested: false,
      allowPronouns: true,
      controls: { protagonistAbout: false, printedFor: true },
      locked: { tone: "tense", canon: "keep", length: "short" },
    });

    expect(await startFromTitle(db, id, { tone: "wry" }, randomUUID())).toEqual({ none: "terms" });
    const begun = await startFromTitle(
      db,
      id,
      sent(policy!, { tone: "wry", canon: "depart", narration: { tense: "present" }, protagonistPronouns: "she", protagonistAbout: "" }),
      randomUUID(),
    );
    expect(begun).toMatchObject({ fresh: true });
    if (!("storyId" in begun)) return;
    expect((await loadStory(db, begun.storyId)).settings).toMatchObject({ tone: "tense", canon: "keep", protagonist: { pronouns: "she" } });
  });

  it("leaves out pronouns an author title does not allow, and begins one that does", async () => {
    const closed = await addTitle("The Closed Ledger", { frozen: experience(false) });
    const closedPolicy = await titleStartPolicy(db, titleSlug("The Closed Ledger", closed));
    expect(closedPolicy).toMatchObject({ allowPronouns: false });
    expect(await startFromTitle(db, closed, { protagonistPronouns: "she" }, randomUUID())).toEqual({ none: "terms" });
    const closedBegun = await startFromTitle(db, closed, sent(closedPolicy!, { tone: "tense", canon: "keep", narration: undefined, protagonistPronouns: "she", protagonistAbout: "" }), randomUUID());
    expect(closedBegun).toMatchObject({ fresh: true });
    if (!("storyId" in closedBegun)) return;
    expect((await loadStory(db, closedBegun.storyId)).settings?.protagonist.pronouns).toBeUndefined();

    const open = await addTitle("The Open Ledger", { frozen: experience(true) });
    const openPolicy = await titleStartPolicy(db, titleSlug("The Open Ledger", open));
    expect(openPolicy).toMatchObject({ allowPronouns: true });
    const openBegun = await startFromTitle(db, open, sent(openPolicy!, { tone: "tense", canon: "keep", narration: undefined, protagonistPronouns: "she", protagonistAbout: "" }), randomUUID());
    expect(openBegun).toMatchObject({ fresh: true });
    if (!("storyId" in openBegun)) return;
    expect((await loadStory(db, openBegun.storyId)).settings).toMatchObject({ protagonist: { pronouns: "she" } });
  });

  it("begins an adult-only title for an adult reader, and refuses a minor's age", async () => {
    const romancePlan = JSON.parse(JSON.stringify(ROMANCE_SHORT).split("Harriet Long").join("Agnes Pell").split("Harriet").join("Agnes Pell"));
    const adult = await addTitle("The Adult Ledger", {
      plan: { ...romancePlan, title: "The Adult Ledger", telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: SHELF_ADULT_ABOUT }], person: "third" } },
    });
    const policy = await titleStartPolicy(db, titleSlug("The Adult Ledger", adult));
    expect(policy).toMatchObject({ controls: { protagonistAbout: true } });
    expect(await startFromTitle(db, adult, sent(policy!, { tone: "tense", canon: "keep", narration: undefined, protagonistPronouns: null, protagonistAbout: "I am 16" }), randomUUID())).toEqual({
      none: "age",
    });
    expect(await startFromTitle(db, adult, sent(policy!, { tone: "tense", canon: "keep", narration: undefined, protagonistPronouns: null, protagonistAbout: "I am 34" }), randomUUID())).toMatchObject({
      fresh: true,
    });
  });

  it("begins a requested title on the tone and closeness the reader chose", async () => {
    await ensureReaderWorld(db, owner, worldId);
    const requestKey = randomUUID();
    expect(await askForTitle(db, worldId, requestKey, Infinity, { readerId: owner, keyOwner: null })).toMatchObject({ ok: true });
    const row = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${requestKey}`).executeTakeFirstOrThrow();
    const plan = titlePlan("The Requested Ledger");
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(plan), world_seq: await pinFor(db, worldId) }).where("id", "=", row.id).execute();
    await template(row.id, StoryPlan.parse(plan));

    const policy = await titleStartPolicy(db, titleSlug("The Requested Ledger", row.id), { readerId: owner });
    expect(policy).toMatchObject({ requested: true, locked: null, controls: { tone: true, narration: true, canon: true } });
    const begun = await startFromTitle(db, row.id, sent(policy!, { tone: "light", canon: "after", narration: undefined, protagonistPronouns: "he", protagonistAbout: "" }), randomUUID(), Infinity, {
      readerId: owner,
      keyOwner: null,
    });
    expect(begun).toMatchObject({ fresh: true });
    if (!("storyId" in begun)) return;
    expect((await loadStory(db, begun.storyId)).settings).toMatchObject({ tone: "light", canon: "keep", protagonist: { pronouns: "he" } });
  });
});
