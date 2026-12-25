// The reading page's first paint is already the reader's own: the kit their story pinned (named by a cookie, not the newest kit
// the author has set since) and the light they chose (not the device's), both in the markup the server sends, and in the static
// shell shown before the server has answered. Rendered to a string; the browser check is for the swap that no longer happens.
import { confirmFixtureBook } from "./rights-fixture";
import { randomUUID, createHash } from "node:crypto";
import runInNewContext from "node:vm";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import SOURCES from "@/lib/look-drafts/sources.json";
import { comfortOf, NIGHT_COOKIE, SHELL_SCRIPT, STORY_COOKIE, storyOfCookie, withStory } from "@/lib/comfort-cookie";
import type { Kit } from "@/lib/kit";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { createStoryIn } from "@/src/story/store";
import { applyEdits } from "@/src/world/edits";
import { kitForFirstPaint } from "@/app/t/[slug]/read/first-kit";
import { createTestDb } from "./test-db";

vi.mock("next/server", () => ({ after: (work: () => unknown) => void work() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const actor = "author:test";
const kitNamed = (name: string, texture: Kit["paper"]["texture"]): Kit => ({ ...structuredClone(PUBLISHED_KITS.austen), name, paper: { ...PUBLISHED_KITS.austen.paper, texture } });
const [A, B, C] = [randomUUID(), randomUUID(), randomUUID()];

describe("the story cookie", () => {
  it("names a story for a title, keeps the latest few, and forgets one", () => {
    let value = withStory(undefined, "holmes-a", A);
    value = withStory(value, "pride-b", B);
    expect(storyOfCookie((n) => (n === STORY_COOKIE ? value : undefined), "holmes-a")).toBe(A);
    expect(storyOfCookie((n) => (n === STORY_COOKIE ? value : undefined), "pride-b")).toBe(B);
    expect(storyOfCookie(() => value, "another")).toBeNull();
    // A new edition of a title replaces its story, at the front; only four titles are kept.
    value = withStory(value, "holmes-a", C);
    expect(value.split("|")[0]).toBe(`holmes-a:${C}`);
    for (const slug of ["t1", "t2", "t3", "t4"]) value = withStory(value, slug, randomUUID());
    expect(value.split("|")).toHaveLength(4);
    expect(storyOfCookie(() => value, "holmes-a")).toBeNull();
    expect(withStory(withStory(undefined, "holmes-a", A), "holmes-a", null)).toBe("");
  });

  it("names only well-formed stories: nothing from a cookie is taken for a story id that is not one", () => {
    for (const bad of ["holmes-a:not-an-id", `Holmes:${A}`, `:${A}`, `holmes-a:${A}x`, `holmes-a;${A}`, ""]) expect(storyOfCookie(() => bad, "holmes-a")).toBeNull();
    expect(storyOfCookie(() => `holmes-a:${A}|../../etc:${B}`, "holmes-a")).toBe(A);
    expect(storyOfCookie(() => `holmes-a:${A}|../../etc:${B}`, "../../etc")).toBeNull();
    expect(withStory(undefined, "Bad Slug", A)).toBe("");
    expect(withStory(undefined, "holmes-a", "x")).toBe("");
  });
});

describe("the first paint wears the story's own kit", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  let pinned: string;
  let newer: string;
  let titleSlug: string;
  let sibling: string;
  let legacy: string;
  let titlePlanId: string;
  const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => {
    const result = await applyEdits(db, worldId, bodies, actor);
    expect(result.rejected).toEqual([]);
    return result.applied.at(-1)!.seq;
  };

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    (globalThis as { lookDb?: Db }).lookDb = db;
    const workId = randomUUID();
    await db.insertInto("work").values({ id: workId, slug: SOURCES.austen, title: "A book", file_sha256: "0".repeat(64), rights_basis: "public_domain_us", report: {} }).execute();
    await confirmFixtureBook(db, workId);
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Built" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", worldId).execute();
    await edit({ kind: "world.profile.set", field: "period", text: "A winter.", passages: [] });
    const first = await edit({ kind: "kit.set", kit: kitNamed("First kit", "laid"), source: "by hand" });
    await edit({ kind: "version.publish", label: "First" });
    pinned = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test", first);
    // Another title's story in the same world, begun on the first kit: a cookie for this title must not paint it.
    sibling = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test", first);
    await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ copyOf: randomUUID() }), taken_at: new Date(), story_id: sibling, begin_key: randomUUID() }).execute();
    // The author sets another kit and publishes it, after this story began.
    await edit({ kind: "kit.set", kit: kitNamed("Newer kit", "wove"), source: "by hand" });
    await edit({ kind: "version.publish", label: "Second" });
    newer = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    // Both stories are copies of one title, as beginning a title makes them: the cookie is believed only for a copy of that title.
    titlePlanId = randomUUID();
    titleSlug = `holmes-a-${titlePlanId.slice(0, 8)}`;
    for (const story of [pinned, newer]) {
      await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ copyOf: titlePlanId }), taken_at: new Date(), story_id: story, begin_key: randomUUID() }).execute();
    }
    // A story begun before copies was linked to its title's own row, which wears the kit frozen for it when it was published.
    legacy = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test", first);
    await db.insertInto("story_plan_pool").values({ id: titlePlanId, world_id: worldId, plan: JSON.stringify({ title: "A title" }), taken_at: new Date(), story_id: legacy, begin_key: randomUUID() }).execute();
    await db.insertInto("story_plan_pool_experience").values({ pool_id: titlePlanId, experience: JSON.stringify({ version: 1, source: "world", recipe: null, kit: kitNamed("Title kit", "laid"), interlude: "memory", effect: "still", interior: "existing", chapters: [], allowPronouns: false }) }).execute();
  });
  afterAll(async () => {
    delete (globalThis as { lookDb?: Db }).lookDb;
    await drop();
  });

  const jar = (cookies: Record<string, string>) => (name: string) => cookies[name];
  const paint = async (cookies: Record<string, string>, slug = titleSlug) => {
    const kit = await kitForFirstPaint(db, { slug, planId: titlePlanId, genre: "mystery", chapters: 3, world: { id: worldId } }, jar(cookies));
    const { ReaderShell } = await import("@/app/t/[slug]/read/Reader");
    return { kit, html: renderToString(createElement(ReaderShell, { look: kit, first: comfortOf(jar(cookies)) })) };
  };

  it("is the kit the story pinned where the cookie names it, and the title's own look where it does not", async () => {
    const own = await paint({ [STORY_COOKIE]: withStory(undefined, titleSlug, pinned) });
    expect(own.kit.name).toBe("First kit");
    expect(own.html).toContain('data-texture="laid"');
    expect(own.html).not.toContain('data-texture="wove"');
    // A story begun after the newer kit wears it, and one begun before copies (linked to the title's own row) wears its own; a title the cookie says nothing of wears the kit frozen for it.
    expect((await paint({ [STORY_COOKIE]: withStory(undefined, titleSlug, newer) })).html).toContain('data-texture="wove"');
    expect((await paint({ [STORY_COOKIE]: withStory(undefined, titleSlug, legacy) })).kit.name).toBe("First kit");
    expect((await paint({ [STORY_COOKIE]: withStory(undefined, "holmes-a", pinned) }, "another-title")).kit.name).toBe("Title kit");
    expect((await paint({})).kit.name).toBe("Title kit");
  });

  it("never wears the kit of a story that is not in this title's world, or that does not exist", async () => {
    expect((await paint({ [STORY_COOKIE]: withStory(undefined, titleSlug, randomUUID()) })).kit.name).toBe("Title kit");
    const other = randomUUID();
    await db.insertInto("world").values({ id: other, name: "Another" }).execute();
    const elsewhere = await createStoryIn(db, other, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    expect((await paint({ [STORY_COOKIE]: withStory(undefined, titleSlug, elsewhere) })).kit.name).toBe("Title kit");
  });

  it("never wears the kit of a story begun from another title, even in this world or from one whose id starts the same", async () => {
    expect((await paint({ [STORY_COOKIE]: withStory(undefined, titleSlug, sibling) })).kit.name).toBe("Title kit");
    const lookalike = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ copyOf: `${titlePlanId.slice(0, 8)}${randomUUID().slice(8)}` }), taken_at: new Date(), story_id: lookalike, begin_key: randomUUID() }).execute();
    expect((await paint({ [STORY_COOKIE]: withStory(undefined, titleSlug, lookalike) })).kit.name).toBe("Title kit");
  });

  it("wears the kit its world pinned where the story's own pinned presentation no longer validates", async () => {
    const { world_seq: seq } = await db.selectFrom("story").select("world_seq").where("id", "=", pinned).executeTakeFirstOrThrow();
    const damaged = await createStoryIn(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test", seq);
    await db.insertInto("story_plan_pool").values({ id: randomUUID(), world_id: worldId, plan: JSON.stringify({ copyOf: titlePlanId }), taken_at: new Date(), story_id: damaged, begin_key: randomUUID() }).execute();
    await db.insertInto("story_reading_experience").values({ story_id: damaged, experience: JSON.stringify({ kit: kitNamed("Damaged kit", "wove") }) }).execute();
    expect((await paint({ [STORY_COOKIE]: withStory(undefined, titleSlug, damaged) })).kit.name).toBe("First kit");
  });

  it("is in the reader's own light: the shell the server sends carries the mode they chose, and follows the device only where none is", async () => {
    expect((await paint({ [NIGHT_COOKIE]: "night" })).html).toContain('data-mode="night"');
    expect((await paint({ [NIGHT_COOKIE]: "day" })).html).toContain('data-mode="day"');
    expect((await paint({})).html).toContain('data-mode="auto"');
    expect((await paint({ [NIGHT_COOKIE]: "dusk" })).html).toContain('data-mode="auto"');
  });
});

describe("the static shell", () => {
  // The shell is made before any request and cannot read cookies; its script sets the mode from the night cookie before the first paint.
  const run = (cookie: string) => {
    const main = { attrs: {} as Record<string, string>, setAttribute(name: string, value: string) { this.attrs[name] = value; } };
    const document = { cookie, currentScript: { previousElementSibling: main } };
    runInNewContext.runInNewContext(SHELL_SCRIPT, { document });
    return main.attrs;
  };

  it("takes the reader's chosen light from the cookie, and does nothing where none is chosen", () => {
    expect(run(`a=b; ${NIGHT_COOKIE}=day; c=d`)).toEqual({ "data-mode": "day" });
    expect(run(`${NIGHT_COOKIE}=night`)).toEqual({ "data-mode": "night" });
    expect(run("a=b")).toEqual({});
    expect(run(`x${NIGHT_COOKIE}=night`)).toEqual({});
    expect(run(`${NIGHT_COOKIE}=dusk`)).toEqual({});
  });

  it("is one constant script, so a content-security policy can allow it by its hash alone", () => {
    expect(SHELL_SCRIPT).not.toMatch(/\$\{|eval|Function\(|innerHTML|location|fetch|XMLHttp/);
    expect(createHash("sha256").update(SHELL_SCRIPT).digest("base64")).toHaveLength(44);
  });
});
