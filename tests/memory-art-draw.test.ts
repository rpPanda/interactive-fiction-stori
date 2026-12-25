import { mkdtemp, readdir, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { admitMemoryArt, claimMemoryArt, MEMORY_ART_STALE_AFTER_MS } from "@/src/art/memory-store";
import { drawMemoryArt } from "@/src/art/memory-draw";
import { presetModels } from "@/src/llm/catalog";
import { withKeyScope, type KeyScope } from "@/src/llm/scope";
import { KIND_CAP_USD } from "@/src/plates/kinds";
import { reconcileWork } from "@/src/work/reconcile";
import { createTestDb } from "./test-db";

const mocked = vi.hoisted(() => ({ state: null as unknown, style: null as unknown, world: null as unknown, closed: false }));
vi.mock("@/src/story/store", async (original) => ({ ...(await original<typeof import("@/src/story/store")>()), loadStory: async () => mocked.state }));
vi.mock("@/src/plates/context", async (original) => ({ ...(await original<typeof import("@/src/plates/context")>()), plateWorld: async () => mocked.world }));
vi.mock("@/src/plates/style", async (original) => ({ ...(await original<typeof import("@/src/plates/style")>()), styleAt: async () => mocked.style }));
vi.mock("@/src/world/ready", async (original) => ({ ...(await original<typeof import("@/src/world/ready")>()), readiness: async () => ({ rating: "teens" }) }));
vi.mock("@/src/publishing/gates", () => ({
  storyWorldGate: async () => (mocked.closed ? { closed: true } : null),
  mayGoOn: async () => !mocked.closed,
}));

const SITE_KEY = "sk-site-0000000000000000";
const READER_KEY = "sk-proj-READERKEY-0123456789abcdef";
const READER = `reader-${randomUUID()}`;
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const picture = () =>
  new Response(JSON.stringify({ data: [{ b64_json: WEBP.toString("base64") }], usage: { input_tokens: 120, input_tokens_details: { text_tokens: 120, image_tokens: 0 }, output_tokens: 439 } }));
const scopeOf = (owner: string, apiKey: string): KeyScope => ({ owner, provider: "openai", apiKey, models: presetModels("openai", "balanced") });
const authorizationOf = (fake: typeof fetch) => {
  const [input, init] = vi.mocked(fake).mock.calls[0] as unknown[];
  return new Headers(input instanceof Request ? input.headers : (init as RequestInit | undefined)?.headers).get("authorization");
};

const stationId = "550e8400-e29b-41d4-a716-446655440001";
const experience = (chapters: number[] = [1]) => ({
  version: 1,
  source: "world",
  recipe: null,
  kit: structuredClone(PUBLISHED_KITS.holmes),
  interlude: "memory",
  effect: "still",
  interior: "selected",
  chapters,
  allowPronouns: false,
});
const route = (over: Record<string, unknown> = {}) => ({ plan: { acts: [{}, {}, {}] }, chosen: [{ after: 1, action: "keep-the-letter" }], ...over }) as unknown;

let db: Awaited<ReturnType<typeof createTestDb>>["db"];
let drop: () => Promise<void>;
let dir: string;

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  dir = await mkdtemp(path.join(tmpdir(), "memory-draw-"));
  const { defaultImageStyle } = await import("@/src/plates/style");
  mocked.style = { ...defaultImageStyle(), kinds: ["place", "memory"] };
  mocked.world = {
    places: [{ id: stationId, name: "Baker Street Station", description: "A quiet station with pale stone walls.", mentions: 8, names: ["Baker Street Station", "Baker Street"] }],
    sheets: {},
    era: { period: "1890s", setting: "London" },
  };
});
afterAll(async () => {
  await drop();
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => {
  vi.stubEnv("MEMORY_ART_LIVE", "1");
  mocked.state = route();
  mocked.closed = false;
});
afterEach(() => {
  vi.unstubAllEnvs();
  mocked.style = { ...(mocked.style as object), kinds: ["place", "memory"] };
});

/** A world with a story whose chapter 1 is written and released, and whose experience selects the given chapters for a picture. */
async function edition(chapters = [1], gate: "released" | "held" = "released") {
  const worldId = randomUUID();
  const storyId = randomUUID();
  await db.insertInto("world").values({ id: worldId, name: `World ${worldId}`, visibility: "public" }).execute();
  await db.insertInto("story").values({ id: storyId, world_id: worldId, reader_id: READER, visibility: "private", world_seq: 1 }).execute();
  await db
    .insertInto("story_chapter")
    .values({
      story_id: storyId,
      number: 1,
      branch: "",
      brief: JSON.stringify({}),
      title: "One",
      complete: true,
      gate,
      paragraphs: JSON.stringify([{ id: "p1", text: "The lamp went out on Baker Street.", place: "Baker Street" }]),
    })
    .execute();
  await db.insertInto("story_reading_experience").values({ story_id: storyId, experience: JSON.stringify(experience(chapters)) }).execute();
  return { worldId, storyId };
}

const jobs = (storyId: string) => db.selectFrom("story_memory_art").selectAll().where("story_id", "=", storyId).execute();
const reservations = (worldId: string) => db.selectFrom("model_call").selectAll().where("unit", "like", `plate/${worldId}/memory/%`).execute();

describe("the memory picture of a finished chapter", () => {
  it("is off unless MEMORY_ART_LIVE is 1: no job, no reservation, no request", async () => {
    vi.stubEnv("MEMORY_ART_LIVE", "0");
    const { storyId, worldId } = await edition();
    const fake = vi.fn(async () => picture()) as unknown as typeof fetch;
    await drawMemoryArt(db, storyId, 1, { apiKey: SITE_KEY, dir, fetch: fake });
    expect(fake).not.toHaveBeenCalled();
    expect(await jobs(storyId)).toEqual([]);
    expect(await reservations(worldId)).toEqual([]);
  });

  it("draws one picture on the site's key for a confirmed choice, however many runs ask", async () => {
    const { storyId, worldId } = await edition();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const fake = vi.fn(async () => {
      await held;
      return picture();
    }) as unknown as typeof fetch;
    const options = { apiKey: SITE_KEY, dir, fetch: fake };
    const runs = [drawMemoryArt(db, storyId, 1, options), drawMemoryArt(db, storyId, 1, options)];
    await vi.waitFor(() => expect(fake).toHaveBeenCalledTimes(1));
    release();
    await Promise.all(runs);
    await drawMemoryArt(db, storyId, 1, options);

    expect(fake).toHaveBeenCalledTimes(1);
    const [job] = await jobs(storyId);
    expect(job).toMatchObject({ state: "ready", chapter: 1, rating: "teens" });
    const [call] = await reservations(worldId);
    expect(call).toMatchObject({ prompt_id: "plate-memory", key_owner: null, reader_id: READER, error: null });
    expect((await readdir(path.join(dir, worldId))).sort()).toEqual([`${job.piece_key}.memory.plate-landscape.1.json`, `${job.piece_key}.memory.plate-landscape.1.webp`]);
    expect(authorizationOf(fake)).toBe(`Bearer ${SITE_KEY}`);
  });

  it("is no job for a chapter with no committed choice, an unreleased chapter, or one the edition does not select", async () => {
    const cases: { name: string; prepare: () => Promise<{ storyId: string }>; state?: unknown; style?: string[]; closed?: boolean }[] = [
      { name: "unchosen", prepare: () => edition(), state: route({ chosen: [] }) },
      { name: "unverified", prepare: () => edition([1], "held") },
      { name: "unselected", prepare: () => edition([2]) },
      { name: "a style that draws no memory", prepare: () => edition(), style: ["place"] },
      { name: "a closed world", prepare: () => edition(), closed: true },
    ];
    for (const item of cases) {
      mocked.state = item.state ?? route();
      mocked.closed = item.closed ?? false;
      mocked.style = { ...(mocked.style as object), kinds: item.style ?? ["place", "memory"] };
      const { storyId } = await item.prepare();
      const fake = vi.fn(async () => picture()) as unknown as typeof fetch;
      await drawMemoryArt(db, storyId, 1, { apiKey: SITE_KEY, dir, fetch: fake });
      expect(fake, item.name).not.toHaveBeenCalled();
      expect(await jobs(storyId), item.name).toEqual([]);
    }
  });

  it("holds an outcome the provider may have billed, fails a refused one, and draws neither again", async () => {
    const unknown = await edition();
    const broken = vi.fn(async () => {
      throw new Error("socket hang up");
    }) as unknown as typeof fetch;
    await drawMemoryArt(db, unknown.storyId, 1, { apiKey: SITE_KEY, dir, fetch: broken });
    await drawMemoryArt(db, unknown.storyId, 1, { apiKey: SITE_KEY, dir, fetch: broken });
    expect(broken).toHaveBeenCalledTimes(1);
    expect(await jobs(unknown.storyId)).toMatchObject([{ state: "held" }]);

    const refused = await edition();
    const rejected = vi.fn(async () => new Response(JSON.stringify({ error: { message: "Your request was rejected." } }), { status: 400 })) as unknown as typeof fetch;
    await drawMemoryArt(db, refused.storyId, 1, { apiKey: SITE_KEY, dir, fetch: rejected });
    await drawMemoryArt(db, refused.storyId, 1, { apiKey: SITE_KEY, dir, fetch: rejected });
    expect(rejected).toHaveBeenCalledTimes(1);
    expect(await jobs(refused.storyId)).toMatchObject([{ state: "failed" }]);
  });

  it("never spends a reader's own key, even in that reader's key scope", async () => {
    const { storyId, worldId } = await edition();
    const fake = vi.fn(async () => picture()) as unknown as typeof fetch;
    await withKeyScope(scopeOf(READER, READER_KEY), () => drawMemoryArt(db, storyId, 1, { apiKey: SITE_KEY, dir, fetch: fake }));
    expect(authorizationOf(fake)).toBe(`Bearer ${SITE_KEY}`);
    const calls = await reservations(worldId);
    expect(calls).toHaveLength(1);
    expect(calls[0].key_owner).toBeNull();
  });

  it("deletes the picture it wrote when its claim was lost before it could be kept", async () => {
    const { storyId, worldId } = await edition();
    const lost = vi.fn(async () => {
      await db.updateTable("story_memory_art").set({ state: "held", claim_token: null }).where("story_id", "=", storyId).execute();
      return picture();
    }) as unknown as typeof fetch;
    await drawMemoryArt(db, storyId, 1, { apiKey: SITE_KEY, dir, fetch: lost });
    expect(await jobs(storyId)).toMatchObject([{ state: "held" }]);
    expect(await readdir(path.join(dir, worldId)).catch(() => [])).toEqual([]);
  });

  it("holds a claim its worker left behind through the periodic reconcile, and never draws that picture again", async () => {
    const dead = await edition();
    const live = await edition();
    const admit = (storyId: string) => admitMemoryArt(db, { editionId: storyId, chapter: 1, acceptedRoute: [], snapshot: 1, style: { id: "plate-landscape", version: 1 } }, "teens");
    const deadRow = await admit(dead.storyId);
    const liveRow = await admit(live.storyId);
    await claimMemoryArt(db, MEMORY_ART_STALE_AFTER_MS, deadRow.request_key);
    await claimMemoryArt(db, MEMORY_ART_STALE_AFTER_MS, liveRow.request_key);
    await db.updateTable("story_memory_art").set({ updated_at: sql<Date>`clock_timestamp() - interval '1 hour'` }).where("request_key", "=", deadRow.request_key).execute();

    await reconcileWork(db, { send: async () => undefined });
    expect(await jobs(dead.storyId)).toMatchObject([{ state: "held" }]);
    expect(await jobs(live.storyId)).toMatchObject([{ state: "drawing" }]);

    expect(await claimMemoryArt(db, MEMORY_ART_STALE_AFTER_MS, deadRow.request_key)).toBeNull();
    const fake = vi.fn(async () => picture()) as unknown as typeof fetch;
    await drawMemoryArt(db, dead.storyId, 1, { apiKey: SITE_KEY, dir, fetch: fake });
    expect(fake).not.toHaveBeenCalled();
    expect(await jobs(dead.storyId)).toMatchObject([{ state: "held" }]);
  });

  it("reserves nothing once the memory kind's cap is reached", async () => {
    const { storyId, worldId } = await edition();
    await db
      .insertInto("model_call")
      .values({
        id: randomUUID(),
        stage: "plate",
        unit: `plate/${worldId}/memory/filled`,
        prompt_id: "plate-memory",
        prompt_version: 1,
        provider: "openai",
        model: "gpt-image-2.5-flare",
        settings: "{}",
        request_sha256: "0".repeat(64),
        request: "{}",
        cost_usd: KIND_CAP_USD.memory.toFixed(6),
        latency_ms: 0,
        attempt: 1,
        fallback_used: false,
        error: null,
        key_owner: null,
        reader_id: null,
        site: null,
      })
      .execute();
    const fake = vi.fn(async () => picture()) as unknown as typeof fetch;
    await drawMemoryArt(db, storyId, 1, { apiKey: SITE_KEY, dir, fetch: fake });
    expect(fake).not.toHaveBeenCalled();
    expect(await jobs(storyId)).toEqual([]);
    expect(await reservations(worldId)).toHaveLength(1);
  });
});
