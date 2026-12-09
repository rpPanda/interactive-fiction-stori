// A picture is drawn in the image style its plan's world asked for, not the one the world asks for now: the style travels
// with the draw request (model, size, quality, reservation) and into the picture's record, and a picture is shown only
// for a plan whose world asked for the style it was drawn in.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import type { ImagePack } from "@/src/packs/image";
import { plateFor, platesFor, openingPlace } from "@/src/plates";
import { drawPlates, redrawPlace } from "@/src/plates/draw";
import { plateStyle, writePlate } from "@/src/plates/files";
import { PROTAGONIST } from "@/src/story/pool";
import { titlesInWorld, type Title } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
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

describe("pictures drawn in the style a plan's world asked for", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;
  let dir: string;
  let lanternTitle: Title;
  let quellTitle: Title;
  let lantern: string;
  let quell: string;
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
  /** What each request sent, with the reservation recorded as it left. */
  const sending = () => {
    const sent: { body: Record<string, unknown>; reserved: { cost_usd: string; settings: unknown }[] }[] = [];
    const fetch = vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
      const reserved = await db.selectFrom("model_call").select(["cost_usd", "settings"]).where("stage", "=", "plate").where("error", "=", "in flight").execute();
      sent.push({ body: JSON.parse(String(init?.body)), reserved: reserved as never });
      return new Response(JSON.stringify({ data: [{ b64_json: WEBP.toString("base64") }], usage: { input_tokens: 100, output_tokens: 439 } }));
    });
    return { sent, fetch: fetch as unknown as typeof globalThis.fetch };
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    world = await buildWorld(db);
    dir = await mkdtemp(path.join(tmpdir(), "pinned-style-"));
    const first = await edit({ kind: "look.set", look: base, source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, world.worldId, world.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", world.worldId).execute();
    // One plan made while the world was drawn in the default style; the world then asks for another, and a second plan is made.
    const pinned = await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps, still.", passages: [] });
    const lanternPlan = await shelve("Lantern Title", "The common room of the Blue Lantern", pinned);
    const chalk = await edit({ kind: "look.set", look: { ...base, name: "Chalk look" }, source: "builder" });
    const quellPlan = await shelve("Quell Title", "The harbour at Quell", chalk);
    expect(first).toBeLessThan(pinned);
    const titles = await titlesInWorld(db, world.worldId);
    lanternTitle = titles.find((t) => t.planId === lanternPlan)!;
    quellTitle = titles.find((t) => t.planId === quellPlan)!;
    lantern = (await openingPlace(db, lanternTitle))!.id;
    quell = (await openingPlace(db, quellTitle))!.id;
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
    await drop();
  });

  it("sends and reserves each draw with its own plan's style, though the world now asks for another", async () => {
    const { sent, fetch } = sending();
    const report = await drawPlates(db, { limit: 5, dir, apiKey: "k", fetch });
    expect(report.drawn.map((d) => [d.placeName, d.style]).sort()).toEqual([["Blue Lantern", "plate-landscape@1"], ["Quell", "chalk-test@2"]]);
    const to = (name: string) => sent.find((s) => String(s.body.prompt).includes(name))!;
    expect(to("Blue Lantern").body).toMatchObject({ model: "gpt-image-2.5-flare", size: "1536x1024", quality: "medium" });
    expect(to("Blue Lantern").reserved).toEqual([{ cost_usd: "0.060000", settings: { size: "1536x1024", quality: "medium", style: "plate-landscape@1" } }]);
    expect(to("Quell").body).toMatchObject({ size: "1024x1024", quality: "low" });
    expect(String(to("Quell").body.prompt)).toContain("Medium: Chalk on slate.");
    expect(to("Quell").reserved).toEqual([{ cost_usd: "0.030000", settings: { size: "1024x1024", quality: "low", style: "chalk-test@2" } }]);
    expect(await plateStyle(world.worldId, lantern, dir)).toBe("plate-landscape@1");
    expect(await plateStyle(world.worldId, quell, dir)).toBe("chalk-test@2");
  });

  it("shows a picture only for a plan whose world asked for the style it was drawn in, and a picture with no style record as the default's", async () => {
    const served = async (title: Title) => (await plateFor(db, title, dir))?.src ?? null;
    expect(await served(lanternTitle)).toContain(lantern);
    expect(await served(quellTitle)).toContain(quell);
    expect(Object.values(await platesFor(db, [lanternTitle, quellTitle], dir)).map((p) => p !== null)).toEqual([true, true]);

    await writePlate(world.worldId, quell, WEBP, quellTitle.rating, dir, "plate-landscape@1");
    expect(await served(quellTitle)).toBeNull();
    expect((await platesFor(db, [lanternTitle, quellTitle], dir))[quellTitle.slug]).toBeNull();
    expect(await served(lanternTitle)).toContain(lantern);

    await writePlate(world.worldId, lantern, WEBP, lanternTitle.rating, dir, "chalk-test@2");
    expect(await served(lanternTitle)).toBeNull();

    // Pictures from before styles were recorded are the default style's, as they were.
    await writePlate(world.worldId, lantern, WEBP, lanternTitle.rating, dir);
    expect(await served(lanternTitle)).toContain(lantern);
    await writePlate(world.worldId, quell, WEBP, quellTitle.rating, dir);
    expect(await served(quellTitle)).toBeNull();
  });

  it("redraws in the world's style as it stands, and refuses a style that does not draw places", async () => {
    const { sent, fetch } = sending();
    const done = await redrawPlace(db, world.worldId, lantern, { dir, apiKey: "k", fetch });
    expect(done.drawn.map((d) => d.style)).toEqual(["chalk-test@2"]);
    expect(sent[0].body).toMatchObject({ size: "1024x1024", quality: "low" });
    expect(sent[0].reserved[0]).toMatchObject({ cost_usd: "0.030000" });
    expect(await plateStyle(world.worldId, lantern, dir)).toBe("chalk-test@2");

    await edit({ kind: "look.set", look: { ...base, name: "Piece look" }, source: "builder" });
    const never = vi.fn();
    await expect(redrawPlace(db, world.worldId, lantern, { dir, apiKey: "k", fetch: never as never })).rejects.toThrow(/piece-test@1, which does not draw place pictures/);
    expect(never).not.toHaveBeenCalled();
  });
});
