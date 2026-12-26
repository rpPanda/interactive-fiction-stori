// The reading page wears the kit the author set in the world's log (kit.set, kit.lock, look.set), as of the version the story
// pinned: a kit set later never changes a book already begun, a stored kit that fails the floor is not worn, and the story's
// mood is moved on top of the kit it is read in.
import { confirmFixtureBook } from "./rights-fixture";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import SOURCES from "@/lib/look-drafts/sources.json";
import { checkKit, checkKitForSave, type Kit } from "@/lib/kit";
import { applyMood } from "@/lib/kit-mood";
import { FONTS, lookData, lookFontFiles, lookStyle } from "@/lib/look";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import { createDb, type Db } from "@/src/db";
import { currentKit, currentKitForWorld, loggedKit, NEUTRAL_KIT, NEUTRAL_LOOK } from "@/src/looks/current";
import { moodFor } from "@/src/story/mood";
import { createStoryIn } from "@/src/story/store";
import { applyEdits } from "@/src/world/edits";
import { loadOperations } from "@/src/world/log";
import { OPERATION_SCHEMA_VERSION } from "@/src/world/operations";
import { publishedPin } from "@/src/world/snapshot";
import { worldLook } from "@/app/w/[world]/look";
import { createTestDb } from "./test-db";

vi.mock("next/server", () => ({ after: (work: () => unknown) => void work() }));

const actor = "author:test";
const austen = (): Kit => structuredClone(PUBLISHED_KITS.austen);
const withName = (name: string, over: Partial<Kit> = {}): Kit => ({ ...austen(), name, ...over });

describe("the kit the reading page wears", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  const seqs: Record<string, number> = {};
  const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => {
    const result = await applyEdits(db, worldId, bodies, actor);
    expect(result.rejected).toEqual([]);
    return result.applied.at(-1)!.seq;
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    (globalThis as { lookDb?: Db; storyDb?: Db }).lookDb = db;
    (globalThis as { lookDb?: Db; storyDb?: Db }).storyDb = db;
    // A world built from the book Austen's published look is for, with a profile (which marks a built world), open to readers.
    const workId = randomUUID();
    await db.insertInto("work").values({ id: workId, slug: SOURCES.austen, title: "A book", file_sha256: "0".repeat(64), rights_basis: "public_domain_us", report: {} }).execute();
    await confirmFixtureBook(db, workId);
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Built" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    seqs.start = await edit({ kind: "world.profile.set", field: "period", text: "A winter.", passages: [] });
  });
  afterAll(async () => {
    delete (globalThis as { lookDb?: Db; storyDb?: Db }).lookDb;
    delete (globalThis as { lookDb?: Db; storyDb?: Db }).storyDb;
    await drop();
  });

  it("is the published kit of the book until the log sets one, and then the kit the log holds, whole, with its locks", async () => {
    expect(await currentKitForWorld(worldId, { db, seq: null })).toBe(PUBLISHED_KITS.austen);
    expect(await currentKitForWorld(worldId, { db })).toBe(PUBLISHED_KITS.austen);

    const kit = withName("First kit", { paper: { ...austen().paper, texture: "laid" } });
    seqs.first = await edit({ kind: "kit.set", kit, source: "by hand" });
    seqs.lock = await edit({ kind: "kit.lock", path: "paper.vignette", lock: { open: [0, 0.5] } }, { kind: "kit.lock", path: "breaks.scene", lock: { open: ["blank", "dots", "fleuron"] } });
    const worn = await currentKitForWorld(worldId, { db, seq: null });
    expect(worn).toEqual({ ...kit, locks: { "paper.vignette": { open: [0, 0.5] }, "breaks.scene": { open: ["blank", "dots", "fleuron"] } } });
    expect(worn.night).toEqual(PUBLISHED_KITS.austen.night);
    expect(checkKit(worn).problems).toEqual([]);
    expect(lookData(worn)["data-texture"]).toBe("laid");
  });

  it("wears a logged look as the published kit when it is the published look, and with every new variable at its default when it is another", async () => {
    expect(loggedKit(PUBLISHED.austen)).toBe(PUBLISHED_KITS.austen);
    expect(loggedKit(structuredClone(PUBLISHED.holmes))).toBe(PUBLISHED_KITS.holmes);
    const other = { ...PUBLISHED.austen, name: "Logged proof", colors: { ...PUBLISHED.austen.colors, ground: "#f4efe4", leaf: "#ebe3d2" } };
    expect(loggedKit(other)).toMatchObject({ name: "Logged proof", paper: { texture: "none" }, locks: {} });
    expect(loggedKit(other)?.night).toBeUndefined();
  });

  it("keeps a story's kit as of its pin: a kit set after it began never reaches it, a new story gets the version it would pin", async () => {
    seqs.pinned = await edit({ kind: "version.publish", label: "First" });
    expect(await publishedPin(db, worldId)).toBe(seqs.pinned);
    seqs.later = await edit({ kind: "kit.set", kit: withName("Later kit"), source: "by hand" });
    const name = async (seq: number | null | "new") => (await currentKitForWorld(worldId, { db, seq })).name;
    expect(await name(seqs.first)).toBe("First kit");
    expect(await name(seqs.pinned)).toBe("First kit");
    expect(await name(seqs.later)).toBe("Later kit");
    expect(await name(null)).toBe("Later kit");
    // A title begun now is read in the published version, not the author's work in progress.
    expect(await name("new")).toBe("First kit");
    expect(await name(seqs.start)).toBe(PUBLISHED_KITS.austen.name);
    // The world's page is set in the same one.
    expect((await worldLook(db, worldId))?.name).toBe("First kit");

    // The story is read in its own world's version, whatever the page was given.
    const old = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test", seqs.pinned);
    const live = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test", seqs.later);
    const unpinned = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await db.updateTable("story").set({ world_seq: null }).where("id", "=", unpinned).execute();
    const { readStoryKit } = await import("@/app/t/[slug]/read/actions");
    expect((await readStoryKit(old))?.name).toBe("First kit");
    expect((await readStoryKit(live))?.name).toBe("Later kit");
    expect((await readStoryKit(unpinned))?.name).toBe("Later kit"); // no pin: live
    expect(await readStoryKit(randomUUID())).toBeNull();
    expect(await readStoryKit("not-an-id")).toBeNull();
  });

  it("does not wear a stored kit that fails the floor: the published kit of the book instead, and a story pinned before it keeps what it had", async () => {
    const good = (await currentKitForWorld(worldId, { db, seq: seqs.later })).name;
    const unreadable = { ...withName("Faint kit"), colors: { ...austen().colors, ink: austen().colors.ground } };
    expect(checkKit(unreadable).problems.length).toBeGreaterThan(0);
    expect(loggedKit(unreadable)).toBeNull();
    expect(loggedKit({ ...withName("Heavy kit"), night: { ...austen().night!, colors: { ...austen().night!.colors, ink2: austen().night!.colors.ground } } })).toBeNull();
    expect(loggedKit({ ...PUBLISHED.austen, colors: { ...PUBLISHED.austen.colors, ink: PUBLISHED.austen.colors.ground } })).toBeNull();
    expect(loggedKit({ kit: 1, name: "Not a kit" })).toBeNull();
    expect(loggedKit(null)).toBeNull();

    // The stored one (the log's own checks would not have let it in, so it is put in the way a hand edit would).
    const stored = await db.selectFrom("world_derived").select("look").where("world_id", "=", worldId).executeTakeFirstOrThrow();
    await db.updateTable("world_derived").set({ look: JSON.stringify({ ...(stored.look as object), look: unreadable }) as never }).where("world_id", "=", worldId).execute();
    expect(await currentKitForWorld(worldId, { db, seq: null })).toBe(PUBLISHED_KITS.austen);
    expect((await currentKitForWorld(worldId, { db, seq: seqs.later })).name).toBe(good);
    expect((await currentKitForWorld(worldId, { db, seq: seqs.pinned })).name).toBe("First kit");
    expect(await worldLook(db, worldId)).toMatchObject({ name: "First kit" });
    await db.updateTable("world_derived").set({ look: stored.look as never }).where("world_id", "=", worldId).execute();
  });

  it("wears the kit it last had when the database does not answer, else neutral paper, and never another world's", async () => {
    const down = createDb("postgres://eoo:eoo@127.0.0.1:1/eoo");
    try {
      expect(checkKit(NEUTRAL_KIT).problems).toEqual([]);
      expect(NEUTRAL_KIT).toEqual({ ...NEUTRAL_KIT, ...{ name: NEUTRAL_LOOK.name, locks: {} } });
      expect(Object.values(PUBLISHED_KITS)).not.toContainEqual(NEUTRAL_KIT);
      expect(await currentKitForWorld(randomUUID(), { db: down })).toEqual(NEUTRAL_KIT);
      // This world answered, at this version and at "new": it wears those after the database goes.
      expect((await currentKitForWorld(worldId, { db, seq: seqs.pinned })).name).toBe("First kit");
      expect((await currentKitForWorld(worldId, { db, seq: null })).name).toBe("Later kit");
      expect((await currentKitForWorld(worldId, { db: down, seq: seqs.pinned })).name).toBe("First kit");
      expect((await currentKitForWorld(worldId, { db: down, seq: null })).name).toBe("Later kit");
      // A version it never read here (and no process has kept) wears the last it read, not paper that is nobody's.
      expect((await currentKitForWorld(worldId, { db: down, seq: 987_654 })).name).toBe("Later kit");
      // A world with neither a logged nor a published kit is neutral when the database answers.
      const stranger = randomUUID();
      await db.insertInto("world").values({ id: stranger, name: "Stranger" }).execute();
      expect(await currentKitForWorld(stranger, { db })).toEqual(NEUTRAL_KIT);
      expect(await currentKit("holmes", down)).toBe(PUBLISHED_KITS.holmes);
    } finally {
      await down.destroy();
    }
  });

  it("is moved by the story's mood on top, only within what the kit it is read in leaves open", async () => {
    const kitAtPin = await currentKitForWorld(worldId, { db, seq: seqs.lock });
    expect(Object.keys(kitAtPin.locks).sort()).toEqual(["breaks.scene", "paper.vignette"]);
    // The kit the story pinned gives it its mood, as the director picks it when the story begins.
    const mood = await moodFor(db, worldId, seqs.lock, { tone: "dark", genre: "mystery" });
    expect(mood).toEqual({ id: "lamplit", set: { "paper.vignette": 0.5, "breaks.scene": "fleuron" } });
    const worn = applyMood(kitAtPin, mood);
    expect(worn).toMatchObject({ name: "First kit", paper: { texture: "laid", vignette: 0.5 }, breaks: { scene: "fleuron" } });
    expect(lookStyle(worn)["--vignette" as never]).toBe("0.5");
    expect(lookData(worn)["data-scene"]).toBe("fleuron");
    expect(lookData(worn)["data-texture"]).toBe("laid"); // what the mood leaves is the author's
    expect(worn.night).toEqual(kitAtPin.night);

    // Read in another kit, the same mood moves only what that kit leaves open: the "Later kit" (set after) has locked everything.
    const later = await currentKitForWorld(worldId, { db, seq: seqs.later });
    expect(later.locks).toEqual({});
    expect(applyMood(later, mood)).toBe(later);
    expect(await moodFor(db, worldId, seqs.later, { tone: "dark", genre: "mystery" })).toBeNull();

    // The first paint and the hydrated page read the same kit: a story begun with its mood is read in the kit with it moved on top.
    const { readStoryKit } = await import("@/app/t/[slug]/read/actions");
    const moody = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, mood: mood! } }, actor, seqs.lock);
    expect(await readStoryKit(moody)).toEqual(worn);
  });

  it("keeps a pinned kit in its font after that family is retired from new saves", async () => {
    const kit = withName("Retired type", {
      heading: { ...austen().heading, family: "Literata", weight: 700 },
    });
    const seq = await edit({ kind: "kit.set", kit, source: "by hand" });
    const story = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, actor, seq);
    const font = FONTS.find((candidate) => candidate.family === "Literata")!;
    const wasRetired = font.retired;
    font.retired = true;
    try {
      const { readStoryKit } = await import("@/app/t/[slug]/read/actions");
      const worn = await readStoryKit(story);
      expect(worn).toMatchObject({ name: "Retired type", heading: { family: "Literata", weight: 700 } });
      expect(checkKit(worn).problems).toEqual([]);
      expect(checkKitForSave(worn).problems.map((problem) => problem.field)).toContain("heading.family");
      expect(lookStyle(worn!)["--head" as never]).toContain("Literata");
      expect(lookFontFiles(worn!)).toContain("/fonts/literata/400.woff2");
    } finally {
      font.retired = wasRetired;
    }
  });

  it("replays a pre-floor dark-day kit and keeps it on the pinned reading page", async () => {
    const dark = {
      ...withName("Old dark page"),
      colors: { ground: "#171a1d", leaf: "#292e33", ink: "#f3efe8", ink2: "#c4cbd1", hair: "#535b63" },
    };
    expect(checkKit(dark).problems).toEqual([]);
    expect(checkKitForSave(dark).problems.map((problem) => problem.field)).toContain("colors.ground");

    const seq = (await loadOperations(db, worldId)).at(-1)!.seq + 1;
    const body = { kind: "kit.set" as const, kit: dark, source: "before the save floor" };
    await db.insertInto("operation").values({
      world_id: worldId,
      seq,
      id: randomUUID(),
      kind: body.kind,
      schema_version: OPERATION_SCHEMA_VERSION,
      payload: JSON.stringify(body),
      layer: "curator",
      actor,
      proposal_id: null,
    }).execute();

    const story = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, actor, seq);
    const { readStoryKit } = await import("@/app/t/[slug]/read/actions");
    expect(await readStoryKit(story)).toMatchObject({ name: "Old dark page", colors: dark.colors });
  });
});
