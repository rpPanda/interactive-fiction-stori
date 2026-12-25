// A picture is drawn in the image style its plan's world asked for, not the one the world asks for now: the style travels
// with the draw request (model, size, quality, reservation) and into the picture's key, address and record. Two styles of
// one place sit side by side, each served to the plans that asked for it, and an address keeps serving its own picture.
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/plates/[world]/[place]/route";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PUBLISHED, PUBLISHED_KITS } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import type { ImagePack } from "@/src/packs/image";
import { plateFor, platesFor, openingPlace, planOpenings, readingPlaces } from "@/src/plates";
import { drawFrontispiece } from "@/src/art/frontispiece";
import { drawPlates, redrawPlace } from "@/src/plates/draw";
import { isDrawn, readPlate, writePlate } from "@/src/plates/files";
import { PROTAGONIST } from "@/src/story/pool";
import { createStory } from "@/src/story/store";
import { titlesInWorld, type Title } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";
import { writeTemplate } from "./shelf-fixture";
import { buildWorld } from "./world-fixture";

// Two more styles than the one pack built, asked of the world by the name of its look at that version of the world.
vi.mock("@/src/plates/style", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/src/plates/style")>();
  const own: Record<string, () => ImagePack> = {
    "Chalk look": () => ({ ...real.defaultImageStyle(), id: "chalk-test", version: 2, size: "1024x1024", quality: "low", medium: "Chalk on slate" }),
    "Piece look": () => ({ ...real.defaultImageStyle(), id: "piece-test", version: 1, kinds: ["headpiece"] }),
  };
  const imageStyleOf = (stored: unknown) => own[(stored as { name?: string } | null)?.name ?? ""]?.() ?? real.imageStyleOf(stored);
  return {
    ...real,
    imageStyleOf,
    styleAt: async (db: Db, worldId: string, seq?: number | string | null) => imageStyleOf(await real.storedLook(db, worldId, seq)),
    imagePackOf: (ref: string) => Object.values(own).map((f) => f()).find((s) => real.styleRef(s) === ref) ?? real.imagePackOf(ref),
    ceilingOf: (style: ImagePack) => (style.id === "chalk-test" ? 0.03 : real.ceilingOf(style)),
  };
});

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const opening = (title: string, place: string) => ({
  ...placeholdered,
  title,
  acts: placeholdered.acts.map((a, i) => (i === 0 ? { ...a, place } : a)),
  telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" },
});

const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
/** A picture that says what it was drawn with, so a test can tell whose bytes it was served. */
const marked = (note: string) => Buffer.concat([WEBP, Buffer.from(note)]);

describe("pictures drawn in the style a plan's world asked for", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;
  let dir: string;
  let lanternTitle: Title;
  let quellTitle: Title;
  let chalkLanternTitle: Title;
  let lantern: string;
  const base = PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED];
  const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => {
    const result = await applyEdits(db, world.worldId, bodies, world.actor);
    expect(result.rejected).toEqual([]);
    return result.applied.at(-1)!.seq;
  };
  const shelve = async (title: string, line: string, seq: number) => {
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({ id, world_id: world.worldId, world_seq: seq, plan: JSON.stringify(opening(title, line)) }).execute();
    await writeTemplate(db, id);
    return id;
  };
  /** What each request sent, with the reservation recorded as it left; each picture drawn says what it was asked for. */
  const sending = (note = "drawn") => {
    const sent: { body: Record<string, unknown>; reserved: { cost_usd: string; settings: unknown }[] }[] = [];
    const fetch = vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
      const reserved = await db.selectFrom("model_call").select(["cost_usd", "settings"]).where("stage", "=", "plate").where("error", "=", "in flight").execute();
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ body, reserved: reserved as never });
      return new Response(JSON.stringify({ data: [{ b64_json: marked(`${note} ${body.size} ${body.quality}`).toString("base64") }], usage: { input_tokens: 100, output_tokens: 439 } }));
    });
    return { sent, fetch: fetch as unknown as typeof globalThis.fetch };
  };
  const get = async (src: string) => {
    const [pathname] = src.split("?");
    const [, , world_, place] = pathname.split("/");
    const response = await GET(new Request(`http://x${src}`), { params: Promise.resolve({ world: world_, place }) } as never);
    return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) };
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    (globalThis as { storyDb?: Db }).storyDb = db;
    vi.stubEnv("PLATES_DIR", (dir = await mkdtemp(path.join(tmpdir(), "pinned-style-"))));
    world = await buildWorld(db);
    await setRating(db, world.worldId, "teens", world.actor);
    await edit({ kind: "look.set", look: base, source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, world.worldId, world.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", world.worldId).execute();
    // A plan made while the world was drawn in the default style; the world then asks for another, and two more plans are
    // made, one of them for the same place as the first.
    const pinned = await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps, still.", passages: [] });
    const lanternPlan = await shelve("Lantern Title", "The common room of the Blue Lantern", pinned);
    const chalk = await edit({ kind: "look.set", look: { ...base, name: "Chalk look" }, source: "builder" });
    const quellPlan = await shelve("Quell Title", "The harbour at Quell", chalk);
    const chalkLanternPlan = await shelve("Chalk Lantern Title", "The common room of the Blue Lantern", chalk);
    const titles = await titlesInWorld(db, world.worldId);
    lanternTitle = titles.find((t) => t.planId === lanternPlan)!;
    quellTitle = titles.find((t) => t.planId === quellPlan)!;
    chalkLanternTitle = titles.find((t) => t.planId === chalkLanternPlan)!;
    lantern = (await openingPlace(db, lanternTitle))!.id;
    expect(await openingPlace(db, quellTitle)).not.toBeNull();
    expect((await openingPlace(db, chalkLanternTitle))!.id).toBe(lantern);
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    delete (globalThis as { storyDb?: Db }).storyDb;
    await rm(dir, { recursive: true, force: true });
    await drop();
  });

  it("draws two styles of one place, each sent and reserved as its own plan's style, though the world now asks for another", async () => {
    const { sent, fetch } = sending();
    const report = await drawPlates(db, { limit: 5, dir, apiKey: "k", fetch });
    expect(report.drawn.map((d) => `${d.placeName} ${d.style}`).sort()).toEqual(["Blue Lantern chalk-test@2", "Blue Lantern plate-landscape@1", "Quell chalk-test@2"]);
    const wide = sent.filter((s) => s.body.size === "1536x1024");
    const square = sent.filter((s) => s.body.size === "1024x1024");
    expect(wide).toHaveLength(1);
    expect(String(wide[0].body.prompt)).toContain("Blue Lantern");
    expect(wide[0].body).toMatchObject({ model: "gpt-image-2.5-flare", quality: "medium" });
    expect(wide[0].reserved).toEqual([{ cost_usd: "0.060000", settings: { size: "1536x1024", quality: "medium", style: "plate-landscape@1" } }]);
    expect(square).toHaveLength(2);
    for (const s of square) {
      expect(s.body).toMatchObject({ quality: "low" });
      expect(String(s.body.prompt)).toContain("Medium: Chalk on slate.");
      expect(s.reserved).toEqual([{ cost_usd: "0.030000", settings: { size: "1024x1024", quality: "low", style: "chalk-test@2" } }]);
    }
    // The default style keeps the bare name; another is named in the file, each with its own record.
    const record = async (name: string) => JSON.parse(await readFile(path.join(dir, world.worldId, name), "utf8"));
    expect(await record(`${lanternTitle.planId}.json`)).toEqual({ rating: expect.any(String), style: "plate-landscape@1" });
    expect(await record(`${chalkLanternTitle.planId}.chalk-test.2.json`)).toEqual({ rating: expect.any(String), style: "chalk-test@2" });
    expect(await isDrawn(world.worldId, quellTitle.planId, dir, "chalk-test@2")).toBe(true);
    expect(await isDrawn(world.worldId, quellTitle.planId, dir)).toBe(false);
    // Nothing more is wanted: each plan's place is drawn in its own style.
    expect((await drawPlates(db, { limit: 5, dir, dryRun: true })).wouldDraw).toEqual([]);
  });

  it("serves each plan the picture of its own style, at an address that names the style", async () => {
    const world_ = world.worldId;
    const src = async (title: Title) => (await plateFor(db, title, dir))?.src ?? null;
    expect(await src(lanternTitle)).toMatch(new RegExp(`^/plates/${world_}/${lanternTitle.planId}\\.webp\\?v=[0-9a-f]{8}-teens$`));
    expect(await src(chalkLanternTitle)).toMatch(new RegExp(`^/plates/${world_}/${chalkLanternTitle.planId}\\.chalk-test\\.2\\.webp\\?v=[0-9a-f]{8}-teens$`));
    expect(await src(quellTitle)).toMatch(new RegExp(`^/plates/${world_}/${quellTitle.planId}\\.chalk-test\\.2\\.webp\\?v=`));
    const all = await platesFor(db, [lanternTitle, chalkLanternTitle, quellTitle], dir);
    expect(Object.values(all).map((p) => p?.src)).toEqual([await src(lanternTitle), await src(chalkLanternTitle), await src(quellTitle)]);

    const first = await get((await src(lanternTitle))!);
    const second = await get((await src(chalkLanternTitle))!);
    expect(first).toEqual({ status: 200, bytes: marked("drawn 1536x1024 medium") });
    expect(second).toEqual({ status: 200, bytes: marked("drawn 1024x1024 low") });

    // A plan whose style has no picture of the place is shown none, whatever other styles have.
    await rm(path.join(dir, world_, `${chalkLanternTitle.planId}.chalk-test.2.webp`));
    expect(await src(chalkLanternTitle)).toBeNull();
    expect(await src(lanternTitle)).not.toBeNull();
    await writePlate(world_, chalkLanternTitle.planId, marked("drawn 1024x1024 low"), chalkLanternTitle.rating, dir, "chalk-test@2");
  });

  it("gives the reading page only named, drawn places in the story's pinned style and current rating", async () => {
    const pin = (await planOpenings(db, [lanternTitle.planId])).get(lanternTitle.planId)?.seq;
    expect(pin).not.toBeNull();
    const storyId = await createStory(db, world.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await db.updateTable("story").set({ world_seq: pin! }).where("id", "=", storyId).execute();
    const text = ["They waited in the Blue Lantern.", "They walked to the harbour at Quell.", "The room was still."];
    const file = await writePlate(world.worldId, lantern, marked("place plate"), "teens", dir, "plate-landscape@1");
    try {
      const found = await readingPlaces(db, storyId, text, dir);
      const quell = (await openingPlace(db, quellTitle))!.id;
      expect(found.placeIds).toEqual([lantern, quell, null]); // Quell has no place plate in the pinned style.
      expect(found.places).toEqual({
        [lantern]: {
          name: "Blue Lantern",
          plate: {
            src: expect.stringMatching(new RegExp(`^/plates/${world.worldId}/${lantern}\\.webp\\?v=`)),
            alt: "An illustration of Blue Lantern.",
            width: 1536,
            height: 1024,
            unoptimized: true,
          },
        },
      });

      await setRating(db, world.worldId, "everyone", world.actor);
      expect(await readingPlaces(db, storyId, text, dir)).toEqual({ placeIds: [lantern, quell, null], places: {} });

      await setRating(db, world.worldId, "teens", world.actor);
      await rm(file.replace(/\.webp$/, ".json"), { force: true });
      await expect(readingPlaces(db, storyId, text, dir)).resolves.toEqual({ placeIds: [lantern, quell, null], places: {} });
    } finally {
      await setRating(db, world.worldId, "teens", world.actor);
      await Promise.all([rm(file, { force: true }), rm(file.replace(/\.webp$/, ".json"), { force: true })]);
    }
  });

  it.each([
    ["turns interior art off", JSON.stringify({ version: 1, source: "world", recipe: null, kit: PUBLISHED_KITS.austen, interlude: "memory", effect: "still", interior: "off", chapters: [], allowPronouns: false })],
    ["no longer validates, so is taken as off", JSON.stringify({ interior: "existing" })],
  ])("shows no places and draws no picture for an edition whose pinned experience %s", async (_, experience) => {
    const pin = (await planOpenings(db, [lanternTitle.planId])).get(lanternTitle.planId)?.seq;
    const storyId = await createStory(db, world.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await db.updateTable("story").set({ world_seq: pin! }).where("id", "=", storyId).execute();
    await db.insertInto("story_reading_experience").values({ story_id: storyId, experience }).execute();
    const file = await writePlate(world.worldId, lantern, marked("place plate"), "teens", dir, "plate-landscape@1");
    try {
      expect(await readingPlaces(db, storyId, ["They waited in the Blue Lantern."], dir)).toEqual({ placeIds: [null], places: {} });
      expect(await drawFrontispiece(db, storyId, { dir, apiKey: "k", fetch: () => Promise.reject(new Error("drawn")) })).toBeNull();
    } finally {
      await rm(file, { force: true });
      await rm(file.replace(/\.webp$/, ".json"), { force: true });
    }
  });

  it("keeps an address serving the picture it named when another style is redrawn, and a redraw replaces only its own style's file", async () => {
    const old = (await plateFor(db, lanternTitle, dir))!.src;
    const before = await get(old);
    const { sent, fetch } = sending("redrawn");
    const done = await redrawPlace(db, world.worldId, lantern, { dir, apiKey: "k", fetch });
    expect(done.drawn.map((d) => d.style)).toEqual(["chalk-test@2"]);
    expect(sent[0].body).toMatchObject({ size: "1024x1024", quality: "low" });
    expect(sent[0].reserved[0]).toMatchObject({ cost_usd: "0.030000" });

    expect(await get(old)).toEqual(before); // the default style's picture, as it was
    expect(Buffer.from((await readPlate(world.worldId, lantern, dir, "chalk-test@2"))!)).toEqual(marked("redrawn 1024x1024 low"));
    expect((await get((await plateFor(db, chalkLanternTitle, dir))!.src)).bytes).toEqual(marked("drawn 1024x1024 low"));

    await edit({ kind: "look.set", look: { ...base, name: "Piece look" }, source: "builder" });
    const never = vi.fn();
    await expect(redrawPlace(db, world.worldId, lantern, { dir, apiKey: "k", fetch: never as never })).rejects.toThrow(/piece-test@1, which does not draw place pictures/);
    expect(never).not.toHaveBeenCalled();
  });

  it("still serves a picture drawn before styles at its bare name, to plans of the default style only", async () => {
    const place = randomUUID();
    const legacy = path.join(dir, world.worldId, `${place}.webp`);
    expect(await writePlate(world.worldId, place, marked("old"), "teens", dir)).toBe(legacy);
    expect(await readFile(path.join(dir, world.worldId, `${place}.json`), "utf8")).toBe('{"rating":"teens"}');
    expect(await get(`/plates/${world.worldId}/${place}.webp`)).toEqual({ status: 200, bytes: marked("old") });
    expect(await get(`/plates/${world.worldId}/${place}.chalk-test.2.webp`)).toMatchObject({ status: 404 });
    expect(await isDrawn(world.worldId, place, dir, "plate-landscape@1")).toBe(true);
    expect(await isDrawn(world.worldId, place, dir, "chalk-test@2")).toBe(false);
    // A name that is not exactly a picture's is not one.
    for (const name of [`${place}.plate-landscape.1.webp`, `${place}..2.webp`, `${place}.chalk-test.0.webp`, `${place}.chalk-test.2.png`]) expect((await get(`/plates/${world.worldId}/${name}`)).status, name).toBe(404);
  });
});
