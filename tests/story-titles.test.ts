import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestConfirmedBook } from "./rights-fixture";
import type { Db } from "@/src/db";
import { PROTAGONIST, freePlans, lengthToBegin, personalise, startFromTitle } from "@/src/story/pool";
import { recentPlans } from "@/src/story/recent";
import { DIRECTOR_VERSION } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { plannerPrompt } from "@/src/story/planner";
import { CANON_LINE } from "@/src/story/terms";
import { chapterContext } from "@/src/story/telling/context";
import { storyView } from "@/src/story/view";
import { castSheetProblems } from "@/src/story/headless";
import { askForTitle } from "@/src/story/ask";
import { assignAddresses, eligibleTitles, findTitle, listedTitles, worldBySlug, worldPage, worldSlug, nextEndingTitle, nextTitle, nightOf, readyWorldsWithTitles, titleByPlanId, titleBySlug, titleSlug, titlesInWorld, tonightsTitles } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { appendInTransaction } from "@/src/world/log";
import { markReady, setRating, unmarkReady } from "@/src/world/ready";
import { pinFor } from "@/src/world/snapshot";
import { shelvePlan, writeTemplate } from "./shelf-fixture";
import { createTestDb } from "./test-db";

// begin() prepares the first chapter with models; nothing here may reach one.
vi.mock("@/src/story/play", async (original) => ({ ...(await original<typeof import("@/src/story/play")>()), prepare: vi.fn(async () => ({})) }));

const look = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
const actor = "author:test";
const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const viewpoint = { name: "Agnes Pell", about: "A typewriter girl at a City shipping office, who reads every letter she copies." };

/** A plan as the planner leaves it for the shelf: the placeholder in the story, the viewpoint character invented. */
const shelved = (title: string, name = viewpoint.name) => ({ ...placeholdered, title, telling: { mode: "close", viewpoints: [{ ...viewpoint, name }], person: "third" } });

describe("titles", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let workId: string;
  const worldWith = async (name: string, ready: boolean) => {
    const id = randomUUID();
    await db.insertInto("world").values({ id, name }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", id).execute();
    if (ready) {
      await applyEdits(db, id, [{ kind: "look.set", look, source: "published" }], actor);
      await setRating(db, id, "teens", actor);
      await markReady(db, id, actor);
    }
    return id;
  };
  const shelve = (worldId: string, plan: unknown, createdAt = new Date("2026-01-01")) => shelvePlan(db, worldId, plan, createdAt);
  const requestTitle = async (worldId: string, plan: unknown) => {
    const askKey = randomUUID();
    expect(await askForTitle(db, worldId, askKey)).toMatchObject({ ok: true, fresh: true });
    const row = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${askKey}`).executeTakeFirstOrThrow();
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(plan), world_seq: await pinFor(db, worldId) }).where("id", "=", row.id).execute();
    await writeTemplate(db, row.id);
    return row.id;
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    ({ workId } = await ingestConfirmedBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" }));
    (globalThis as { storyDb?: Db }).storyDb = db;
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await drop();
  });

  it("takes a title's length and chapters from its plan, short when the plan records none", async () => {
    const worldId = await worldWith("Length world", true);
    const mediumId = await shelve(worldId, shelved("Ten Chapters"));
    const shortId = await shelve(worldId, shelved("Three Chapters"));
    // Only what the title page reads is changed: the row is listed, and the plan is not run.
    const medium = { ...shelved("Ten Chapters"), length: "medium", acts: [...placeholdered.acts, ...placeholdered.acts, ...placeholdered.acts] };
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(medium) }).where("id", "=", mediumId).execute();
    const listed = await titlesInWorld(db, worldId);
    expect(listed.find((t) => t.planId === mediumId)).toMatchObject({ length: "medium", chapters: 9 });
    expect(listed.find((t) => t.planId === shortId)).toMatchObject({ length: "short", chapters: 3 });
  });

  it("begins a plan at the length it was made for, and refuses a longer length asked of a short plan", () => {
    expect(lengthToBegin(undefined, undefined)).toBe("short");
    expect(lengthToBegin("short", "short")).toBe("short");
    expect(lengthToBegin("short", "medium")).toBeNull();
    expect(lengthToBegin(undefined, "novel")).toBeNull();
    expect(lengthToBegin("medium", undefined)).toBe("medium");
    expect(lengthToBegin("medium", "short")).toBe("medium");
    expect(lengthToBegin("novel", "medium")).toBe("novel");
  });

  it("offers only complete plans in worlds that are ready, with the viewpoint's name in place of the placeholder and nothing secret", async () => {
    const ready = await worldWith("Ready world", true);
    const notReady = await worldWith("Unready world", false);
    const id = await shelve(ready, shelved("The Lamplighter’s Ledger"));
    await shelve(ready, { ...shelved("No telling"), telling: null });
    await shelve(ready, { ...shelved("Old rules"), endings: { solved: "S." } });
    await shelve(notReady, shelved("Behind a door"));

    const titles = await titlesInWorld(db, ready);
    expect(titles.map((t) => t.title)).toEqual(["The Lamplighter’s Ledger"]);
    expect(await titlesInWorld(db, notReady)).toEqual([]);
    const [t] = titles;
    expect(t).toMatchObject({
      slug: `the-lamplighters-ledger-${id.slice(0, 8)}`,
      planId: id,
      world: { id: ready, name: "Ready world" },
      genre: "mystery",
      rating: "teens",
      length: "short",
      tellingLine: "Through Agnes Pell’s eyes",
    });
    expect(t.book).toBeTruthy();
    const text = JSON.stringify(t);
    expect(text).not.toContain(PROTAGONIST);
    expect(text).toContain("Agnes Pell");
    for (const secret of [PLAN_V2.secrets.truth, PLAN_V2.secrets.motive, PLAN_V2.secrets.means, ...PLAN_V2.clues.flatMap((c) => [c.text, c.meaning]), ...PLAN.cast.map((c) => c.sheet)]) expect(text).not.toContain(secret);
    expect(t.cast.map((c) => c.name)).toContain("Mr. Josiah Hurd");
    expect(Object.keys(t.cast[0]).sort()).toEqual(["inWorld", "name", "part"]);

    const worlds = await readyWorldsWithTitles(db);
    expect(worlds.find((w) => w.id === ready)).toMatchObject({ name: "Ready world", titles: 1, rating: "teens" });
    expect(worlds.some((w) => w.id === notReady)).toBe(false);
  });

  it("renders an unnamed protagonist in old public descriptions without altering the stored plan", async () => {
    const worldId = await worldWith("Unnamed viewpoint world", true);
    const plan = {
      ...shelved("Unnamed protagonist", PROTAGONIST),
      blurb: `${PROTAGONIST} visits the school. Later, ${PROTAGONIST} returns.`,
      cast: [...placeholdered.cast, { ...placeholdered.cast[0], name: PROTAGONIST, part: "A visitor." }],
    };
    const id = await shelve(worldId, shelved("Unnamed protagonist"));
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(plan) }).where("id", "=", id).execute();
    const [title] = await titlesInWorld(db, worldId);
    expect(title.blurb).toBe("The protagonist visits the school. Later, the protagonist returns.");
    expect(title.cast.at(-1)?.name).toBe("The protagonist");
    expect(title.telling.viewpoints[0].name).toBe("The protagonist");
    const stored = await db.selectFrom("story_plan_pool").select("plan").where("id", "=", id).executeTakeFirstOrThrow();
    expect((stored.plan as { blurb: string }).blurb).toBe(plan.blurb);
  });

  it("does not list a title whose public text gives away a clue, a later beat or the ending", async () => {
    const worldId = await worldWith("Leaky world", true);
    await shelve(worldId, shelved("Clean"));
    await shelve(worldId, { ...shelved("Clue in blurb"), blurb: `${shelved("x").blurb} Then ${PLAN_V2.clues[0].text}` });
    await shelve(worldId, { ...shelved("Beat in hook"), hook: PLAN.acts[2].beats[0] });
    await shelve(worldId, { ...shelved("Ending in stakes"), stakes: PLAN.endings.dark });
    // The first chapter's own first sentence is public too.
    const opening = await shelvePlan(db, worldId, shelved("Sentence is a later beat"), new Date("2026-01-01"), false);
    await writeTemplate(db, opening, PLAN.acts[1].beats[0]);
    expect((await titlesInWorld(db, worldId)).map((t) => t.title)).toEqual(["Clean"]);
  });

  it("does not list a title whose cast parts or viewpoint line repeat what the story keeps for later", async () => {
    const worldId = await worldWith("Public fields world", true);
    const nine = (text: string) => text.split(" ").slice(0, 9).join(" ");
    const base = shelved("Fine");
    await shelve(worldId, base);
    await shelve(worldId, { ...shelved("Part gives it away"), cast: base.cast.map((c, i) => (i === 1 ? { ...c, part: nine(PLAN_V2.clues[0].meaning) } : c)) });
    await shelve(worldId, { ...shelved("Line gives it away"), telling: { ...base.telling, viewpoints: [{ name: viewpoint.name, about: nine(PLAN.acts[2].beats[0]) }] } });
    expect((await titlesInWorld(db, worldId)).map((t) => t.title)).toEqual(["Fine"]);
    // The planner's own check refuses such a plan too.
    expect(castSheetProblems({ ...(base as unknown as typeof PLAN), cast: base.cast.map((c, i) => (i === 1 ? { ...c, part: nine(PLAN_V2.clues[0].meaning) } : c)) }).length).toBeGreaterThan(0);
  });

  it("counts only titles listed or being written toward a shelf's target, not failed or hidden ones", async () => {
    const worldId = await worldWith("Count world", true);
    await shelve(worldId, shelved("Listed"));
    await shelvePlan(db, worldId, shelved("Being written"), new Date("2026-01-01"), false);
    const failed = await shelve(worldId, shelved("Failed"));
    const template = (await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", failed).executeTakeFirstOrThrow()).story_id!;
    await db.updateTable("story_chapter").set({ complete: false, error: "stubbed" }).where("story_id", "=", template).execute();
    await shelve(worldId, { ...shelved("Hidden"), stakes: PLAN.endings.dark });
    expect(await eligibleTitles(db, worldId)).toBe(2);
    expect(await freePlans(db, worldId)).toBe(4);
  });

  it("gives two ready worlds of one name different slugs, keeps the first's, and resolves both", async () => {
    const first = await worldWith("Twin Name", true);
    const second = await worldWith("Twin  name!", true);
    const slugFirst = await worldSlug(db, first);
    const slugSecond = await worldSlug(db, second);
    expect(slugFirst).toBe("twin-name");
    expect(slugSecond).toBe(`twin-name-${second.replace(/-/g, "").slice(0, 8)}`);
    expect(await worldBySlug(db, slugFirst!)).toMatchObject({ id: first });
    expect(await worldBySlug(db, slugSecond!)).toMatchObject({ id: second });
    expect((await worldPage(db, second))?.slug).toBe(slugSecond);
    expect((await readyWorldsWithTitles(db)).filter((w) => w.name.toLowerCase().startsWith("twin")).map((w) => w.slug)).toEqual([slugFirst, slugSecond]);
    // A title carries the slug of its own world.
    await shelve(second, shelved("In the second"));
    expect((await titlesInWorld(db, second))[0].world.slug).toBe(slugSecond);
    expect(await worldSlug(db, randomUUID())).toBeNull();
  });

  it("backfills ready-world addresses in their old order and changes nothing on a second run", async () => {
    const first = await worldWith("Backfill twins", true);
    const second = await worldWith("Backfill twins!", true);
    const before = await db.selectFrom("world").select(["id", "address"]).where("id", "in", [first, second]).orderBy("id").execute();
    expect(before.every((world) => world.address !== null)).toBe(true);
    expect(before).toContainEqual({ id: first, address: "backfill-twins" });
    expect(before).toContainEqual({ id: second, address: `backfill-twins-${second.replace(/-/g, "").slice(0, 8)}` });

    await db.updateTable("world").set({ address: null }).where("id", "in", [first, second]).execute();
    await assignAddresses(db);
    const once = await db.selectFrom("world").select(["id", "address"]).where("id", "in", [first, second]).orderBy("id").execute();
    expect(once).toEqual(before);

    await assignAddresses(db);
    const twice = await db.selectFrom("world").select(["id", "address"]).where("id", "in", [first, second]).orderBy("id").execute();
    expect(twice).toEqual(once);
  });

  it("backfills older ready worlds before a newly ready world can claim their address", async () => {
    const older = await worldWith("Legacy address twin", true);
    await db.updateTable("world").set({ address: null }).where("id", "=", older).execute();

    const newer = await worldWith("Legacy address twin", true);
    expect(await worldSlug(db, older)).toBe("legacy-address-twin");
    expect(await worldSlug(db, newer)).toBe(`legacy-address-twin-${newer.replace(/-/g, "").slice(0, 8)}`);
  });

  it("keeps an unready world's address reserved and preserves an address when it is ready again", async () => {
    const held = await worldWith("Held address", true);
    const heldAddress = (await db.selectFrom("world").select("address").where("id", "=", held).executeTakeFirstOrThrow()).address;
    await unmarkReady(db, held, actor);

    const newcomer = await worldWith("Held address", true);
    const newcomerAddress = `held-address-${newcomer.replace(/-/g, "").slice(0, 8)}`;
    expect(await worldSlug(db, newcomer)).toBe(newcomerAddress);
    expect((await db.selectFrom("world").select("address").where("id", "=", held).executeTakeFirstOrThrow()).address).toBe(heldAddress);

    await unmarkReady(db, newcomer, actor);
    await markReady(db, newcomer, actor);
    expect((await db.selectFrom("world").select("address").where("id", "=", newcomer).executeTakeFirstOrThrow()).address).toBe(newcomerAddress);
  });

  it("finds a title whose raw title has the placeholder by the slug it is listed under", async () => {
    const worldId = await worldWith("Placeholder world", true);
    const id = await shelve(worldId, shelved(`${PROTAGONIST}’s Ledger`));
    const [title] = await titlesInWorld(db, worldId);
    expect(title.slug).toBe(`agnes-pells-ledger-${id.slice(0, 8)}`);
    expect((await titleBySlug(db, title.slug))?.planId).toBe(id);
  });

  it("lists a title only once its first chapter and offer are written", async () => {
    const worldId = await worldWith("Unwritten world", true);
    const written = await shelve(worldId, shelved("Written"));
    const unwritten = await shelvePlan(db, worldId, shelved("Unwritten"), new Date("2026-01-02"), false);
    expect((await titlesInWorld(db, worldId)).map((t) => t.planId)).toEqual([written]);
    expect((await readyWorldsWithTitles(db)).find((w) => w.id === worldId)?.titles).toBe(1);
    expect((await nextTitle(db, worldId, titleSlug("Written", written)))).toBeNull();
    expect((await tonightsTitles(db, new Date("2027-03-01T22:00:00Z"))).some((t) => t.planId === unwritten)).toBe(false);
    expect((await findTitle(db, titleSlug("Unwritten", unwritten))).ok).toBe(false);
    await writeTemplate(db, unwritten);
    expect((await titlesInWorld(db, worldId)).map((t) => t.planId)).toEqual([written, unwritten]);
  });

  it("lists a title as its plan now reads once the plan changes, and drops it once the plan is no longer a title", async () => {
    const worldId = await worldWith("Changing plan world", true);
    const id = await shelve(worldId, shelved("Before the edit"));
    expect(await titlesInWorld(db, worldId)).toMatchObject([{ planId: id, title: "Before the edit" }]);
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify({ ...shelved("After the edit"), hook: "A new hook for the same story." }) }).where("id", "=", id).execute();
    expect(await titlesInWorld(db, worldId)).toMatchObject([{ planId: id, title: "After the edit", hook: "A new hook for the same story." }]);
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify({ ...shelved("After the edit"), title: "" }) }).where("id", "=", id).execute();
    expect(await titlesInWorld(db, worldId)).toEqual([]);
  });

  it("finds a title by its slug, and not once renamed or not ready", async () => {
    const worldId = await worldWith("Slug world", true);
    const id = await shelve(worldId, shelved("Caf\u00e9 Noir, Nine O’Clock!"));
    const slug = titleSlug("Caf\u00e9 Noir, Nine O’Clock!", id);
    expect(slug).toBe(`cafe-noir-nine-oclock-${id.slice(0, 8)}`);
    expect((await titleBySlug(db, slug))?.planId).toBe(id);
    expect(await titleBySlug(db, `another-name-${id.slice(0, 8)}`)).toBeNull();
    expect(await titleBySlug(db, "no-id-here")).toBeNull();
    expect(await titleBySlug(db, "gone-00000000")).toBeNull();

    const hidden = await worldWith("Slug unready", false);
    const hiddenId = await shelve(hidden, shelved("Hidden"));
    expect(await findTitle(db, titleSlug("Hidden", hiddenId))).toEqual({ ok: false, reason: "not-ready" });
  });

  it("finds a saved title by plan ID only while the current title is on the shelf", async () => {
    const worldId = await worldWith("Saved title world", true);
    const id = await shelve(worldId, shelved(`${PROTAGONIST}’s Ledger`));
    const title = await titleByPlanId(db, id);
    expect(title).toMatchObject({ planId: id, slug: titleSlug("Agnes Pell’s Ledger", id) });

    const hidden = await shelve(worldId, shelved("Taken off the shelf"));
    await applyEdits(db, worldId, [{ kind: "title.desk.set", planId: hidden, desk: { status: "unlisted" } }], actor);
    expect(await titleByPlanId(db, hidden)).toBeNull();

    const unreadyWorld = await worldWith("Saved title unready world", false);
    const unready = await shelve(unreadyWorld, shelved("Not ready"));
    expect(await titleByPlanId(db, unready)).toBeNull();
  });

  it("reads each world's publish, controls and desk together: controls stay at the pin, the desk moves at once", async () => {
    const published = await worldWith("Pinned shelf world", true);
    const unpublished = await worldWith("Unpublished shelf world", true);
    await shelve(published, shelved("Pinned Open"));
    const taken = await shelve(published, shelved("Pinned Taken"));
    const approved = await shelve(unpublished, shelved("Unpublished Approved"));
    await shelve(unpublished, shelved("Unpublished Waiting"));
    await db.updateTable("story_plan_pool").set({ world_seq: await pinFor(db, published) }).where("world_id", "=", published).execute();
    const edit = async (worldId: string, ...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, worldId, bodies, actor)).rejected).toEqual([]);
    await edit(published, { kind: "version.publish", label: "v1" });
    await edit(published, { kind: "world.controls.set", controls: { approval: true } }, { kind: "title.desk.set", planId: taken, desk: { status: "unlisted" } });
    await edit(unpublished, { kind: "world.controls.set", controls: { approval: true } }, { kind: "title.desk.set", planId: approved, desk: { status: "approved" } });
    const listed = (await listedTitles(db)).filter((t) => t.world.id === published || t.world.id === unpublished);
    expect(listed.map((t) => t.title).sort()).toEqual(["Pinned Open", "Unpublished Approved"]);
  });

  it("gives every title in a stable nightly order, spread over the ready worlds", async () => {
    const a = await worldWith("Night A", true);
    const b = await worldWith("Night B", true);
    const old = new Date("2099-02-01T00:00:00Z");
    for (const [w, n] of [[a, 4], [b, 4]] as const) for (let i = 0; i < n; i++) await shelve(w, shelved(`Night ${w.slice(0, 4)} ${i}`), old);
    const now = new Date("2099-03-01T22:30:00Z");
    const first = await tonightsTitles(db, now);
    const again = await tonightsTitles(db, new Date("2099-03-01T03:00:00Z"));
    expect(first.filter((t) => t.world.id === a || t.world.id === b)).toHaveLength(8);
    expect(again.map((t) => t.slug)).toEqual(first.map((t) => t.slug));
    expect(new Set(first.map((t) => t.world.id)).size).toBeGreaterThan(1);
    // Midnight in London is not midnight UTC in summer.
    expect(nightOf(new Date("2026-06-30T23:30:00Z")).date).toBe("2026-07-01");
    expect(nightOf(new Date("2026-06-30T23:30:00Z")).startsAt.toISOString()).toBe("2026-06-30T23:00:00.000Z");
    // Before anything was listed there is nothing to show, not a set that changes as titles arrive.
    expect(await tonightsTitles(db, new Date("2000-01-05T22:00:00Z"))).toEqual([]);
    // Titles added during the night follow the existing picks.
    for (let i = 0; i < 6; i++) await shelve(a, shelved(`Added tonight ${i}`), new Date("2099-03-01T12:00:00Z"));
    expect((await tonightsTitles(db, now)).map((t) => t.slug).slice(0, first.length)).toEqual(first.map((t) => t.slug));
    const tomorrow = await tonightsTitles(db, new Date("2099-03-02T12:00:00Z"));
    expect(tomorrow.length).toBeGreaterThanOrEqual(first.length + 6);
  });

  it("names another title in the same world, never the one being left", async () => {
    const worldId = await worldWith("Next world", true);
    const ids = [await shelve(worldId, shelved("First"), new Date("2026-01-01")), await shelve(worldId, shelved("Second"), new Date("2026-01-02")), await shelve(worldId, shelved("Third"), new Date("2026-01-03"))];
    const slugs = ["First", "Second", "Third"].map((t, i) => titleSlug(t, ids[i]));
    expect((await nextTitle(db, worldId, slugs[0]))?.slug).toBe(slugs[1]);
    expect((await nextTitle(db, worldId, slugs[2]))?.slug).toBe(slugs[0]);
    const now = new Date("2099-03-01T22:00:00Z");
    expect((await nextEndingTitle(db, worldId, slugs[0], now))?.slug).toBe(slugs[1]);
    expect((await nextEndingTitle(db, worldId, slugs[1], now))?.slug).toBe(slugs[2]);
    expect((await nextEndingTitle(db, worldId, slugs[2], now))?.slug).toBe(slugs[0]);
    const alone = await worldWith("Alone", true);
    const only = await shelve(alone, shelved("Only"));
    expect(await nextTitle(db, alone, titleSlug("Only", only))).toBeNull();
  });

  it("offers another title from tonight's shelf when the current world has no other title", async () => {
    const alone = await worldWith("Ending alone", true);
    const other = await worldWith("Ending elsewhere", true);
    const only = await shelve(alone, shelved("Only ending title"));
    const fallback = await shelve(other, shelved("Another ending title"));
    const currentSlug = titleSlug("Only ending title", only);
    const now = new Date("2099-03-01T22:00:00Z");

    const next = await nextEndingTitle(db, alone, currentSlug, now);
    const tonight = await tonightsTitles(db, now);

    expect(next?.slug).not.toBe(currentSlug);
    expect(tonight.some((title) => title.slug === titleSlug("Another ending title", fallback))).toBe(true);
    expect(tonight.some((title) => title.slug === next?.slug)).toBe(true);
  });

  it("begins a copy of a title: many readers, the title stays free, the same key gives the same story", async () => {
    const worldId = await worldWith("Begin world", true);
    const id = await shelve(worldId, shelved("Open To All"));
    const plan = personalise(shelved("Open To All"), viewpoint.name)!;
    const templateStoryId = await createStory(
      db,
      worldId,
      { kind: "story.start", plan, settings: { protagonist: viewpoint, tone: "tense", person: "third" } },
      "shelf",
    );
    const actions = plan.actions.filter((action) => action.after === 1 && !action.requires.reveals.length && !action.requires.flags.length).slice(0, 2);
    await db
      .insertInto("story_chapter")
      .values({ story_id: templateStoryId, number: 1, branch: "", brief: JSON.stringify({}), title: "One", paragraphs: JSON.stringify([`${PROTAGONIST} opens the ledger.`]), complete: true })
      .execute();
    await appendStoryOperations(
      db,
      templateStoryId,
      [{
        kind: "choice.offer",
        after: 1,
        choices: actions.map((action) => ({
          action: action.key,
          label: `${PROTAGONIST} chooses ${action.label}`,
          told: `${PROTAGONIST} chooses ${action.label}`,
          title: `${PROTAGONIST}'s choice`,
        })),
      }],
      "director",
    );
    await db.updateTable("story_plan_pool").set({ story_id: templateStoryId }).where("id", "=", id).execute();
    const { begin } = await import("@/src/story/service");
    const slug = titleSlug("Open To All", id);
    const key = randomUUID();

    const [one, same] = await Promise.all([begin(slug, {}, key), begin(slug, {}, key)]);
    expect(one).toMatchObject({ ok: true, worldId });
    expect(same).toEqual(one);
    const { prepare } = await import("@/src/story/play");
    const storiesBeforeRefusal = await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute();
    const preparesBeforeRefusal = vi.mocked(prepare).mock.calls.length;
    expect(await begin(slug, { tone: "wry" }, randomUUID())).toEqual({ ok: false, reason: "bad-terms", worldId });
    expect(await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute()).toHaveLength(storiesBeforeRefusal.length);
    expect(vi.mocked(prepare).mock.calls).toHaveLength(preparesBeforeRefusal);

    const requestedId = await requestTitle(worldId, shelved("Wry Request"));
    const requestedSlug = titleSlug("Wry Request", requestedId);
    const other = await begin(requestedSlug, { tone: "wry" }, randomUUID());
    expect(other.ok && one.ok && other.storyId !== one.storyId).toBe(true);
    expect((await loadStory(db, (other as { storyId: string }).storyId)).settings?.tone).toBe("wry");
    expect(await begin(slug, {}, key)).toEqual(one);

    const state = await loadStory(db, (one as { storyId: string }).storyId);
    const firstChapter = await db.selectFrom("story_chapter").select("paragraphs").where("story_id", "=", (one as { storyId: string }).storyId).where("number", "=", 1).where("branch", "=", "").executeTakeFirstOrThrow();
    expect(firstChapter.paragraphs).toEqual([`${viewpoint.name} opens the ledger.`]);
    expect(state.offered[1]?.map((choice) => choice.label)).toEqual(actions.map((action) => `${viewpoint.name} chooses ${action.label}`));
    // A reader who changed nothing of how it is told has no narration recorded. New stories keep the release checks and default to one whole-chapter call.
    expect(state.settings).toEqual({ protagonist: viewpoint, tone: "tense", person: "third", canon: "keep", length: "short", director: DIRECTOR_VERSION, outputCheck: true });
    expect(JSON.stringify(state.plan)).not.toContain(PROTAGONIST);
    // Narration the reader changed is recorded, and so a story told so is written under the telling profile; a person alone is not narration.
    const told = await begin(requestedSlug, { narration: { tense: "present", author: "gothic" } }, randomUUID());
    expect((await loadStory(db, (told as { storyId: string }).storyId)).settings?.narration).toEqual({ tense: "present", teller: { kind: "protagonist", name: null }, author: { id: "gothic", version: 1 } });
    const second = await begin(requestedSlug, { narration: { person: "second" } }, randomUUID());
    expect((await loadStory(db, (second as { storyId: string }).storyId)).settings).toMatchObject({ person: "second" });
    expect((await loadStory(db, (second as { storyId: string }).storyId)).settings?.narration).toBeUndefined();
    // An author the plan does not allow is dropped to the default, as a teller is: the story begins, told the default way.
    const unknown = await begin(requestedSlug, { narration: { author: "nobody-at-all" } }, randomUUID());
    expect(unknown.ok).toBe(true);
    expect((await loadStory(db, (unknown as { storyId: string }).storyId)).settings?.narration).toBeUndefined();

    expect(await freePlans(db, worldId)).toBe(1);
    expect((await titlesInWorld(db, worldId)).map((t) => t.planId)).toEqual([id]);
    const copies = (await db.selectFrom("story_plan_pool").select(["story_id", "begin_key"]).where("world_id", "=", worldId).where("begin_key", "is not", null).execute()).filter((row) => !row.begin_key?.startsWith("ask/"));
    expect(copies).toHaveLength(5);
    // A copy is not counted again as a recent plan.
    expect((await recentPlans(db, worldId)).map((r) => r.title)).toEqual(["Wry Request", "Open To All"]);
  });

  it("cleans a legacy protagonist placeholder from the story view without changing the copied plan", async () => {
    const worldId = await worldWith("Legacy viewpoint world", true);
    const planId = await shelve(worldId, shelved("Legacy viewpoint", PROTAGONIST));
    const template = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", planId).executeTakeFirstOrThrow();
    if (!template.story_id) throw new Error("title template was not written");
    await db
      .updateTable("story_chapter")
      .set({ title: PROTAGONIST, paragraphs: JSON.stringify([`${PROTAGONIST} opens ${PROTAGONIST}'s ledger.`]) })
      .where("story_id", "=", template.story_id)
      .where("number", "=", 1)
      .where("branch", "=", "")
      .execute();

    const started = await startFromTitle(db, planId, {}, randomUUID());
    if (!("storyId" in started)) throw new Error("title did not start");
    const stored = await loadStory(db, started.storyId);
    expect(stored.plan?.telling?.viewpoints[0].name).toBe(PROTAGONIST);
    const [choice] = stored.offered[1];
    if (!choice) throw new Error("title template had no first choice");
    for (const offered of stored.offered[1]) {
      await db
        .insertInto("story_chapter")
        .values({ story_id: started.storyId, number: 2, branch: offered.action, brief: JSON.stringify({}), title: "Later", paragraphs: JSON.stringify([]), complete: false })
        .execute();
    }
    await appendStoryOperations(db, started.storyId, [{ kind: "choice.make", after: 1, action: choice.action }], "test");

    const view = await storyView(db, started.storyId);
    expect(view?.viewpoint).toBeNull();
    expect(view?.chapters[0].title).toBe("The protagonist");
    expect(view?.chapters[0].paragraphs[0].text).toBe("The protagonist opens the protagonist's ledger.");
    expect(view?.chapters[0].choices.some((offered) => offered.label.includes("The protagonist"))).toBe(true);
    expect(view?.chapters[0].chosen?.told).toContain("The protagonist");
    expect(JSON.stringify(view)).not.toContain(PROTAGONIST);
  });

  it("refuses a world that is not ready, a title that is gone, and begins past the hourly limit", async () => {
    const { begin } = await import("@/src/story/service");
    const closed = await worldWith("Closed world", false);
    const id = await shelve(closed, shelved("Not Yet"));
    expect(await begin(titleSlug("Not Yet", id), {}, randomUUID())).toEqual({ ok: false, reason: "not-ready" });
    expect(await begin("nothing-00000000", {}, randomUUID())).toEqual({ ok: false, reason: "no-title" });

    const open = await worldWith("Limit world", true);
    const planId = await shelve(open, shelved("Busy Title"));
    const begun = Number((await db.selectFrom("story_plan_pool").select((eb) => eb.fn.countAll<string>().as("n")).where("taken_at", "is not", null).executeTakeFirstOrThrow()).n);
    expect(await startFromTitle(db, planId, { tone: "tense" }, randomUUID(), begun + 1)).toMatchObject({ fresh: true });
    expect(await startFromTitle(db, planId, { tone: "tense" }, randomUUID(), begun + 1)).toEqual({ none: "busy" });
    expect(await startFromTitle(db, randomUUID(), { tone: "tense" }, randomUUID())).toEqual({ none: "gone" });
  });

  it("carries the edition's terms: canon reaches the writer, the printed-for name reaches only the colophon", async () => {
    const worldId = await worldWith("Terms world", true);
    const id = await shelve(worldId, shelved("Terms Title"));
    const { begin } = await import("@/src/story/service");
    const slug = titleSlug("Terms Title", id);
    expect(await begin(slug, { tone: "gloomy" as "dark" }, randomUUID())).toEqual({ ok: false, reason: "bad-terms" });
    // A short plan cannot be begun as a novel, and "begins after they end" only on a plan made for it.
    expect(await begin(slug, { length: "novel" }, randomUUID())).toMatchObject({ ok: false, reason: "bad-terms" });
    expect(await begin(slug, { canon: "after" }, randomUUID())).toMatchObject({ ok: false, reason: "bad-terms" });
    expect((await begin(slug, { length: "short", canon: "keep" }, randomUUID())).ok).toBe(true);

    const { prepare } = await import("@/src/story/play");
    const storiesBeforeRefusal = await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute();
    const preparesBeforeRefusal = vi.mocked(prepare).mock.calls.length;
    expect(await begin(slug, { canon: "depart" }, randomUUID())).toEqual({ ok: false, reason: "bad-terms", worldId });
    expect(await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute()).toHaveLength(storiesBeforeRefusal.length);
    expect(vi.mocked(prepare).mock.calls).toHaveLength(preparesBeforeRefusal);

    const requestedId = await requestTitle(worldId, shelved("Canon Request"));
    const requestedSlug = titleSlug("Canon Request", requestedId);
    const begun = await begin(requestedSlug, { canon: "depart", printedFor: "  Ines Hart ", protagonistPronouns: "she" }, randomUUID());
    if (!begun.ok) throw new Error("begin failed");
    const state = await loadStory(db, begun.storyId);
    expect(state.settings).toMatchObject({ canon: "depart", printedFor: "Ines Hart", tone: "tense" });
    expect(state.settings?.protagonist.pronouns).toBe("she");
    expect((await storyView(db, begun.storyId))?.printedFor).toBe("Ines Hart");
    // The page is told whose story it is with: from the plan's telling, else the protagonist's name.
    expect((await storyView(db, begun.storyId))?.viewpoint).toBe("Agnes Pell");
    const untold = await createStory(db, worldId, { kind: "story.start", plan: { ...PLAN, telling: null }, settings: SETTINGS }, "test");
    expect((await storyView(db, untold))?.viewpoint).toBe(SETTINGS.protagonist.name);

    const world = { id: worldId, name: "Terms world", rating: null, profile: [], voice: [], characters: [], places: [] };
    const brief = { chapter: { number: 1, of: 3 }, setting: { place: "", time: "" }, present: [], must: [], should: [], may: [], mustNot: [], hook: "", targetWords: 100 };
    const context = chapterContext(state, brief, world, [], "", false);
    expect(context.voice.profile).toContain(CANON_LINE.depart);
    expect(JSON.stringify(context)).not.toContain("Ines Hart");
    expect(JSON.stringify(plannerPrompt.render({ world, settings: state.settings! }))).not.toContain("Ines Hart");

    const plain = await begin(slug, {}, randomUUID());
    if (!plain.ok) throw new Error("begin failed");
    expect((await storyView(db, plain.storyId))?.printedFor).toBeNull();
    expect((await loadStory(db, plain.storyId)).settings).toMatchObject({ canon: "keep" });
  });

  it("uses the canon the opening was written under, not an after default, for a non-after title", async () => {
    const worldId = await worldWith("Canon default world", true);
    expect((await applyEdits(db, worldId, [{ kind: "world.controls.set", controls: { canon: "after" } }], actor)).rejected).toEqual([]);
    const planId = randomUUID();
    const plan = { ...shelved("Canon default opening"), canon: undefined };
    await db.insertInto("story_plan_pool").values({ id: planId, world_id: worldId, world_seq: await pinFor(db, worldId), plan: JSON.stringify(plan) }).execute();
    const templateId = await writeTemplate(db, planId);
    const templateOpening = await db.selectFrom("story_chapter").select(["title", "paragraphs"]).where("story_id", "=", templateId).where("number", "=", 1).where("branch", "=", "").executeTakeFirstOrThrow();
    expect((await loadStory(db, templateId)).settings?.canon).toBeUndefined();

    const started = await startFromTitle(db, planId, {}, randomUUID());
    if (!("storyId" in started)) throw new Error(`title did not begin: ${started.none}`);
    expect((await loadStory(db, started.storyId)).settings?.canon).toBe("keep");
    expect(await db.selectFrom("story_chapter").select(["complete", "title", "paragraphs"]).where("story_id", "=", started.storyId).where("number", "=", 1).where("branch", "=", "").executeTakeFirstOrThrow()).toMatchObject({
      complete: true,
      title: templateOpening.title,
      paragraphs: templateOpening.paragraphs,
    });
  });

  it("offers as its card closeness one the start takes, not the world's after default, for a plan that keeps", async () => {
    const worldId = await worldWith("Card closeness world", true);
    expect((await applyEdits(db, worldId, [{ kind: "world.controls.set", controls: { canon: "after" } }], actor)).rejected).toEqual([]);
    const id = await requestTitle(worldId, { ...shelved("Card closeness"), canon: undefined });
    const slug = titleSlug("Card closeness", id);
    const offered = (await titleBySlug(db, slug))?.defaults.canon;
    expect(offered).toBe("keep");
    expect(await startFromTitle(db, id, { canon: offered }, randomUUID())).toMatchObject({ fresh: true });
  });

  it("refuses a non-after shelf title in an after-firmness world without creating a story", async () => {
    const worldId = await worldWith("After firmness world", true);
    expect((await applyEdits(db, worldId, [{ kind: "world.controls.set", controls: { firmness: "after" } }], actor)).rejected).toEqual([]);
    const planId = randomUUID();
    const plan = { ...shelved("Non-after plan in after world"), canon: undefined };
    await db.insertInto("story_plan_pool").values({ id: planId, world_id: worldId, world_seq: await pinFor(db, worldId), plan: JSON.stringify(plan) }).execute();
    const templateId = await writeTemplate(db, planId);
    expect((await loadStory(db, templateId)).settings?.canon).toBeUndefined();
    const before = await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute();

    expect(await startFromTitle(db, planId, {}, randomUUID())).toEqual({ none: "terms" });
    expect(await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute()).toEqual(before);
  });

  it("does not copy an after opening when a non-after title starts at keep", async () => {
    const worldId = await worldWith("After opening world", true);
    expect((await applyEdits(db, worldId, [{ kind: "world.controls.set", controls: { canon: "after" } }], actor)).rejected).toEqual([]);
    const planId = randomUUID();
    const plan = { ...shelved("After opening, keep start"), canon: undefined };
    const templatePlan = personalise(plan, viewpoint.name);
    if (!templatePlan) throw new Error("title plan could not be personalised");
    const templateId = await createStory(db, worldId, {
      kind: "story.start",
      plan: templatePlan,
      settings: { protagonist: viewpoint, tone: "tense", person: "third", canon: "after" },
    }, "shelf");
    const paragraphs = ["The title opening was written after the books ended."];
    await db.insertInto("story_chapter").values({
      story_id: templateId,
      number: 1,
      branch: "",
      brief: JSON.stringify({}),
      title: "An after opening",
      paragraphs: JSON.stringify(paragraphs),
      complete: true,
    }).execute();
    const actions = templatePlan.actions.filter((action) => action.after === 1 && !action.requires.reveals.length && !action.requires.flags.length).slice(0, 2);
    await appendStoryOperations(db, templateId, [{
      kind: "choice.offer",
      after: 1,
      choices: actions.map((action) => ({ action: action.key, label: action.label, told: action.label, title: `After ${action.key}` })),
    }], "director");
    await db.insertInto("story_plan_pool").values({
      id: planId,
      world_id: worldId,
      world_seq: await pinFor(db, worldId),
      plan: JSON.stringify(plan),
      story_id: templateId,
    }).execute();

    const started = await startFromTitle(db, planId, {}, randomUUID());
    if (!("storyId" in started)) throw new Error(`title did not begin: ${started.none}`);
    expect((await loadStory(db, started.storyId)).settings?.canon).toBe("keep");
    expect(await db.selectFrom("story_chapter").select("number").where("story_id", "=", started.storyId).where("number", "=", 1).where("branch", "=", "").executeTakeFirst()).toBeUndefined();
  });

  it("makes no story, and accepts no ask, for a world taken off the shelf after the caller looked", async () => {
    const worldId = await worldWith("Racing world", true);
    const planId = await shelve(worldId, shelved("Raced"));
    const slug = titleSlug("Raced", planId);
    expect((await findTitle(db, slug)).ok).toBe(true);

    // The outer check passed; the unready lands before the transaction.
    await unmarkReady(db, worldId, actor);
    const stories = async () => Number((await db.selectFrom("story").select((eb) => eb.fn.countAll<string>().as("n")).where("world_id", "=", worldId).executeTakeFirstOrThrow()).n);
    const before = await stories();
    expect(await startFromTitle(db, planId, {}, randomUUID())).toEqual({ none: "not-ready" });
    expect(await askForTitle(db, worldId, randomUUID())).toEqual({ ok: false, reason: "not-ready" });
    expect(await stories()).toBe(before);

    // And truly at once: the unready holds the world's lock while a begin and an ask wait for it.
    const again = await worldWith("Racing world two", true);
    const secondPlan = await shelve(again, shelved("Raced again"));
    let landed = false;
    const unready = db.transaction().execute(async (trx) => {
      await trx.selectFrom("world").select("id").where("id", "=", again).forUpdate().executeTakeFirstOrThrow();
      const racing = [
        startFromTitle(db, secondPlan, {}, randomUUID()).then((r) => ({ r, landed })),
        askForTitle(db, again, randomUUID()).then((r) => ({ r, landed })),
      ];
      await new Promise((resolve) => setTimeout(resolve, 300));
      await appendInTransaction(trx, again, [{ body: { kind: "world.unready" }, layer: "curator", actor }]);
      landed = true;
      return racing;
    });
    const [begun, asked] = await Promise.all(await unready);
    expect(begun).toEqual({ r: { none: "not-ready" }, landed: true });
    expect(asked).toEqual({ r: { ok: false, reason: "not-ready" }, landed: true });
    expect(await stories()).toBe(before);
    expect(Number((await db.selectFrom("story").select((eb) => eb.fn.countAll<string>().as("n")).where("world_id", "=", again).executeTakeFirstOrThrow()).n)).toBe(1); // the title's own template only
  });

  it("personalises a plan's placeholder with the name given", () => {
    const plan = personalise(shelved("Any"), "Agnes Pell")!;
    expect(JSON.stringify(plan)).not.toContain(PROTAGONIST);
    expect(JSON.stringify(plan)).toContain("Agnes Pell");
  });
});

describe("tonight's titles while titles arrive", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());

  it("keeps the picks made at the start, then appends titles in listing order", async () => {
    const { workId } = await ingestConfirmedBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" });
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Arriving world" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    await applyEdits(db, worldId, [{ kind: "look.set", look, source: "published" }], actor);
    await setRating(db, worldId, "teens", actor);
    await markReady(db, worldId, actor);
    const list = (title: string, at: string) => shelvePlan(db, worldId, shelved(title), new Date(at));
    // June: London is an hour ahead of UTC, so this night runs from 23:00 UTC the day before to 23:00 UTC.
    const at = (hour: string) => new Date(`2027-06-01T${hour}:00Z`);
    const slugsAt = async (hour: string) => (await tonightsTitles(db, at(hour))).map((t) => t.title);

    await list("Early A", "2027-01-01T00:00:00Z");
    await list("Early B", "2027-01-02T00:00:00Z");
    const atStart = await slugsAt("00:30");
    expect([...atStart].sort()).toEqual(["Early A", "Early B"]);

    // Listed during the night, out of order of their titles: the earliest-listed newcomer takes the third place.
    await list("Late 2", "2027-06-01T02:00:00Z");
    await list("Late 1", "2027-06-01T01:00:00Z");
    await list("Late 3", "2027-06-01T03:00:00Z");
    expect(await slugsAt("00:30")).toEqual(atStart);
    const three = await slugsAt("01:30");
    expect(three.slice(0, 2)).toEqual(atStart);
    expect(three[2]).toBe("Late 1");
    expect(await slugsAt("02:30")).toEqual([...three, "Late 2"]);
    expect(await slugsAt("22:00")).toEqual([...three, "Late 2", "Late 3"]);

    // Later titles append without displacing earlier ones.
    await list("Late 4", "2027-06-01T05:00:00Z");
    const six = await slugsAt("22:00");
    expect(six).toEqual([...three, "Late 2", "Late 3", "Late 4"]);
    await list("Late 5", "2027-06-01T06:00:00Z");
    expect(await slugsAt("22:00")).toEqual([...six, "Late 5"]);
  });
});
