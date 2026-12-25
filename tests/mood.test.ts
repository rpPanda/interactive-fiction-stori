// G5: the director's mood. A variant moves only variables the kit leaves open, within the author's ranges; every one passes
// checkKit as applied (the day inks and the night inks); the page applies it through the kit's own variables; it is kept in
// the story's settings and handed to the page by the story's view.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { checkKit, VARIABLES, type Kit, type Lock } from "@/lib/kit";
import { applyMood, MoodSchema, setVariable, type Mood } from "@/lib/kit-mood";
import { lookData, lookStyle } from "@/lib/look";
import type { Db } from "@/src/db";
import { askForTitle } from "@/src/story/ask";
import { moodFor, MOODS, pickMood, variantFor } from "@/src/story/mood";
import { PROTAGONIST } from "@/src/story/pool";
import { Settings } from "@/src/story/state";
import { createStory, loadStory } from "@/src/story/store";
import { titleSlug } from "@/src/story/titles";
import { storyView } from "@/src/story/view";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { pinFor } from "@/src/world/snapshot";
import { holmesKit, withPath } from "./kit-author-fixture";
import { writeTemplate } from "./shelf-fixture";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

vi.mock("@/src/story/play", async (original) => ({ ...(await original<typeof import("@/src/story/play")>()), prepare: vi.fn(async () => ({})) }));

/** The kit with these variables open, each to the lock given, and nothing else. */
const opened = (locks: Record<string, Lock>): Kit => ({ ...holmesKit(), locks });
/** The kit with every list and range variable open to all it may be. */
function allOpen(base: Kit = holmesKit()): Kit {
  const locks: Record<string, Lock> = {};
  for (const v of VARIABLES) {
    if (v.kind === "choice") locks[v.path] = { open: [...v.values] };
    else if (v.kind === "range") locks[v.path] = { open: [v.min, v.max] };
  }
  return { ...base, locks };
}
const diff = (a: unknown, b: unknown, at = ""): string[] =>
  typeof a === "object" && a !== null && typeof b === "object" && b !== null
    ? [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], at ? `${at}.${k}` : k))
    : a === b
      ? []
      : [at];

describe("a mood moves only what the kit leaves open", () => {
  const kit = opened({
    "paper.vignette": { open: [0, 0.5] },
    "breaks.scene": { open: ["blank", "dots", "fleuron"] },
    "openings.headpiece": { open: ["none", "rule"] },
  });

  it("is held to the author's ranges and lists: a range is clamped, a value off its list is dropped, a fixed variable is left", () => {
    expect(checkKit(kit).problems).toEqual([]);
    const mood = pickMood(kit, { tone: "dark", genre: "mystery" })!;
    // Lamplit wishes a vignette of 0.9 (clamped to the 0.5 the author allows), vellum paper (fixed: left), a fleuron break
    // (open) and an ornament headpiece (not on the open list: left).
    expect(mood).toEqual({ id: "lamplit", set: { "paper.vignette": 0.5, "breaks.scene": "fleuron" } });
    const moved = applyMood(kit, mood);
    expect(diff(kit, moved).sort()).toEqual(["breaks.scene", "paper.vignette"]);
    expect(moved.paper.vignette).toBe(0.5);
    expect(moved.breaks.scene).toBe("fleuron");
    expect(checkKit(moved).problems).toEqual([]);
  });

  it("gives a kit that leaves nothing open no mood, whatever the tone and genre", () => {
    for (const tone of ["light", "wry", "tense", "dark"]) for (const genre of ["mystery", "romance", undefined]) expect(pickMood(holmesKit(), { tone, genre }), `${tone}/${genre}`).toBeNull();
    const mood = { id: "hush", set: { "motion.tempo": "slow" } } satisfies Mood;
    expect(applyMood(holmesKit(), mood)).toEqual(holmesKit());
  });

  it("trusts nothing it is given: a locked variable, a value out of range or off the list, an unknown path and a look with no kit are left as they are", () => {
    const worn = kit;
    for (const set of [{ "motion.reveal": "bleed" }, { "paper.vignette": 0.9 }, { "breaks.scene": "asterism" }, { "colors.ink": "#000000" }, { "nothing.here": "x" }, { "paper.vignette": "dark" }] as Mood["set"][]) {
      expect(applyMood(worn, { id: "x", set }), JSON.stringify(set)).toBe(worn);
    }
    expect(applyMood(worn, null)).toBe(worn);
    expect(applyMood(worn, undefined)).toBe(worn);
    const look = { ...holmesKit() } as Record<string, unknown>;
    delete look.kit;
    expect(applyMood(look as never, { id: "x", set: { "motion.tempo": "slow" } })).toBe(look);
    // One that may and one that may not: the one that may is applied.
    const half = applyMood(worn, { id: "x", set: { "paper.vignette": 0.3, "motion.reveal": "bleed" } });
    expect(diff(worn, half)).toEqual(["paper.vignette"]);
  });

  it("every variant, in any kit that opens everything, passes checkKit as applied, day and night", () => {
    const open = allOpen();
    expect(open.night).toBeDefined();
    expect(checkKit(open).problems).toEqual([]);
    let moved = 0;
    for (const variant of MOODS) {
      const mood = variantFor(open, variant);
      // The house kit is already as spare as the spare variant: it has nothing to move.
      if (!Object.keys(mood.set).length) continue;
      moved += 1;
      const applied = applyMood(open, mood);
      expect(applied, variant.id).not.toBe(open);
      expect(checkKit(applied).problems, variant.id).toEqual([]);
      expect(applied.night).toEqual(open.night);
      expect(applied.colors).toEqual(open.colors);
    }
    expect(moved).toBeGreaterThanOrEqual(MOODS.length - 1);
  });

  it("refuses a variant whose result breaks the floor, and passes over it for the next", () => {
    // Foxed paper and a seal already weigh 15 KB of the 20 KB the textures and ornaments may; a fleuron and an ornament headpiece
    // would take it over.
    const heavy = opened({
      "breaks.scene": { open: ["blank", "fleuron"] },
      "openings.headpiece": { open: ["none", "ornament"] },
      "motion.tempo": { open: ["measured", "slow"] },
    });
    const near = withPath(withPath(heavy, "paper.texture", "foxing"), "choices.mark", "seal");
    expect(checkKit(near).problems).toEqual([]);
    const ornate = variantFor(near, MOODS.find((v) => v.id === "ornate")!);
    expect(ornate.set).toEqual({ "breaks.scene": "fleuron", "openings.headpiece": "ornament" });
    expect(checkKit(setVariable(setVariable(near, "breaks.scene", "fleuron"), "openings.headpiece", "ornament")).problems[0].message).toMatch(/weigh .* KB; the most is 20 KB/);
    expect(applyMood(near, ornate)).toBe(near);
    // A wry story leans to ornate first; it is passed over for the next that fits.
    expect(pickMood(near, { tone: "wry" })).toEqual({ id: "hush", set: { "motion.tempo": "slow" } });
  });

  it("will not move a kit whose night inks already fail the floor", () => {
    const bad = withPath(opened({ "motion.tempo": { open: ["measured", "slow"] } }), "night.colors.ink2", "#1f2733");
    expect(checkKit(bad).problems.some((p) => p.field.startsWith("night."))).toBe(true);
    expect(pickMood(bad, { tone: "tense" })).toBeNull();
    expect(applyMood(bad, { id: "hush", set: { "motion.tempo": "slow" } })).toBe(bad);
  });

  it("leans to the variant the tone and the genre ask for", () => {
    const open = allOpen();
    const pick = (tone: string, genre?: string) => pickMood(open, { tone, genre })?.id;
    expect(pick("dark", "mystery")).toBe("lamplit");
    expect(pick("light", "romance")).toBe("bright");
    expect(pick("tense")).toBe("brisk");
    expect(pick("wry", "romance")).toBe("ornate");
    expect(pick("dark")).toBe("lamplit");
  });
});

describe("the page applies a mood through the kit's own variables", () => {
  it("sets the same CSS variables and attributes a kit does, and leaves the reader's comfort alone", () => {
    const kit = opened({ "paper.vignette": { open: [0, 1] }, "motion.tempo": { open: ["slow", "measured", "brisk"] }, "breaks.scene": { open: ["blank", "dots"] } });
    const moved = applyMood(kit, { id: "hush", set: { "paper.vignette": 0.6, "motion.tempo": "slow", "breaks.scene": "dots" } });
    expect(lookStyle(kit)["--vignette" as never]).toBe("0");
    expect(lookStyle(moved)["--vignette" as never]).toBe("0.6");
    expect(lookStyle(moved)["--arrive-ms" as never]).toBe("2375ms");
    expect(lookData(moved)["data-scene"]).toBe("dots");
    expect(lookData(moved)["data-tempo"]).toBe("slow");
    // Night inks, text size and the inks themselves are not variables a mood can name.
    expect(lookStyle(moved)["--night-ink" as never]).toBe(lookStyle(kit)["--night-ink" as never]);
    expect(lookStyle(moved)["--body-size" as never]).toBe(lookStyle(kit)["--body-size" as never]);
    expect(applyMood(kit, { id: "x", set: { "night.colors.ink": "#ffffff" } })).toBe(kit);
  });
});

describe("a mood is kept with the story and handed to the page", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    ({ worldId } = await buildWorld(db));
    (globalThis as { storyDb?: Db }).storyDb = db;
  });
  afterAll(async () => {
    delete (globalThis as { storyDb?: Db }).storyDb;
    await drop();
  });

  it("is part of the story's settings: a mood of the vocabulary is kept, and one that is not is refused", () => {
    expect(Settings.safeParse({ ...SETTINGS, mood: { id: "hush", set: { "motion.tempo": "slow" } } }).success).toBe(true);
    expect(Settings.safeParse({ ...SETTINGS, mood: { id: "Hush!", set: {} } }).success).toBe(false);
    expect(MoodSchema.safeParse({ id: "hush", set: Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`v${i}`, 1])) }).success).toBe(false);
    expect(MoodSchema.safeParse({ id: "hush", set: { a: { nested: true } } }).success).toBe(false);
    expect(MoodSchema.safeParse({ id: "hush", set: {}, extra: 1 }).success).toBe(false);
  });

  it("is picked from the world's kit as its log records it at the story's pin, and is none for a world that leaves nothing open", async () => {
    const kit = opened({ "paper.vignette": { open: [0, 0.5] }, "breaks.scene": { open: ["blank", "dots", "fleuron"] } });
    expect(await moodFor(db, worldId, 0, { tone: "dark", genre: "mystery" })).toBeNull();
    const result = await applyEdits(db, worldId, [{ kind: "kit.set", kit: holmesKit(), source: "by hand" }], "author:test");
    expect(result.rejected).toEqual([]);
    expect(await moodFor(db, worldId, await pinFor(db, worldId), { tone: "dark", genre: "mystery" })).toBeNull();
    const opening = await applyEdits(db, worldId, [{ kind: "kit.set", kit, source: "by hand" }], "author:test");
    expect(opening.rejected).toEqual([]);
    const now = await pinFor(db, worldId);
    expect(await moodFor(db, worldId, now, { tone: "dark", genre: "mystery" })).toEqual({ id: "lamplit", set: { "paper.vignette": 0.5, "breaks.scene": "fleuron" } });
    // The story reads the world at its own pin, so a kit that opened later does not reach it.
    expect(await moodFor(db, worldId, now - 1, { tone: "dark", genre: "mystery" })).toBeNull();
  });

  it("is recorded in the settings of a story as it begins, from the tone the reader chose and the plan's genre", async () => {
    // The world's kit is the one the test before this set: two open variables.
    await markReady(db, worldId, "author:test");
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    const plan = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST));
    const shelfId = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: shelfId, world_id: worldId, world_seq: await pinFor(db, worldId), plan: JSON.stringify(plan) }).execute();
    await writeTemplate(db, shelfId);
    const storiesBefore = await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute();
    const { begin } = await import("@/src/story/service");
    const { prepare } = await import("@/src/story/play");
    const prepareCalls = vi.mocked(prepare).mock.calls.length;
    expect(await begin(titleSlug(plan.title, shelfId), { tone: "dark" }, randomUUID())).toEqual({ ok: false, reason: "bad-terms", worldId });
    expect(await db.selectFrom("story").select("id").where("world_id", "=", worldId).execute()).toEqual(storiesBefore);
    expect(vi.mocked(prepare).mock.calls).toHaveLength(prepareCalls);

    const askKey = randomUUID();
    expect(await askForTitle(db, worldId, askKey)).toMatchObject({ ok: true, fresh: true });
    const request = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${askKey}`).executeTakeFirstOrThrow();
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(plan), world_seq: await pinFor(db, worldId) }).where("id", "=", request.id).execute();
    await writeTemplate(db, request.id);
    const started = await begin(titleSlug(plan.title, request.id), { tone: "dark" }, randomUUID());
    if (!started.ok) throw new Error("requested title did not begin");
    expect(vi.mocked(prepare).mock.calls).toHaveLength(prepareCalls + 1);
    expect((await loadStory(db, started.storyId)).settings).toMatchObject({ tone: "dark", mood: { id: "lamplit", set: { "paper.vignette": 0.5, "breaks.scene": "fleuron" } } });
  });

  it("reaches the page in the story's view, and is none for a story that has none", async () => {
    const mood = { id: "hush", set: { "motion.tempo": "slow" } } satisfies Mood;
    const withMood = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: { ...SETTINGS, mood } }, "test");
    const without = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    expect((await loadStory(db, withMood)).settings?.mood).toEqual(mood);
    expect((await storyView(db, withMood))!.mood).toEqual(mood);
    expect((await storyView(db, without))!.mood).toBeNull();
  });
});
