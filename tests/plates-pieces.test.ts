// G4, G6, G7 and G8 through the plates pipeline: the new picture kinds are drawn once per what they depend on, rated, kept under
// their own caps and reservations, and paid for by a reader's own key; a visual brief is checked and drawn; the frontispiece is
// drawn once when a story ends and shown on the bound page. Every request is a stub: nothing here reaches an image model.
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/plates/[world]/[place]/route";
import { syntheticPlan } from "@/fixtures/stories/long";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { PartPage } from "@/app/t/[slug]/read/KitParts";
import { drawHeadpieces } from "@/src/art/headpiece";
import { NO_FACE_RULE } from "@/lib/plate-prompt";
import type { Kit } from "@/lib/kit";
import { drawFrontispiece, frontispieceBrief } from "@/src/art/frontispiece";
import { drawVisualBrief } from "@/src/art/brief";
import type { Db } from "@/src/db";
import { presetModels } from "@/src/llm/catalog";
import { saveReaderKey } from "@/src/keys/store";
import { withKeyScope, type KeyScope } from "@/src/llm/scope";
import { SAMPLE_TITLE } from "@/src/looks/sample-chapter";
import { drawPieces, wantPiece, drawnPiece, type PieceRequest } from "@/src/plates/pieces";
import { spend } from "@/src/plates/draw";
import { parsePlateName, plateFile } from "@/src/plates/files";
import { KIND_CAP_USD } from "@/src/plates/kinds";
import { Work } from "@/src/work";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick } from "@/src/story/telling/choices";
import { storyView } from "@/src/story/view";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { createTestDb } from "./test-db";
import { holmesKit } from "./kit-author-fixture";
import { buildWorld, para, part } from "./world-fixture";

// What the reading page queues: recorded, not run.
const queued = vi.hoisted(() => ({ work: [] as { kind: string; storyId?: string }[] }));
vi.mock("@/src/work", async (original) => ({ ...(await original<typeof import("@/src/work")>()), later: (work: { kind: string; storyId?: string }) => void queued.work.push(work) }));
vi.mock("next/navigation", () => ({ notFound: () => {}, redirect: () => {}, useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const actor = "author:test";
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const USAGE = { input_tokens: 120, input_tokens_details: { text_tokens: 120, image_tokens: 0 }, output_tokens: 300 };
const MEASURED = (120 * 5 + 300 * 30) / 1e6;

describe("pictures of the other kinds", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let world: Awaited<ReturnType<typeof buildWorld>>;
  let dir: string;
  const sent: { body: Record<string, unknown>; auth: string | null; inflight: { cost_usd: string | null; prompt_id: string; unit: string | null }[] }[] = [];

  const kitWith = (name: string, style: string): Kit => {
    const base = holmesKit();
    return { ...base, name, pictures: { ...base.pictures, style } };
  };
  const setKit = async (kit: Kit) => {
    const result = await applyEdits(db, world.worldId, [{ kind: "kit.set", kit, source: "by hand" }], actor);
    expect(result.rejected).toEqual([]);
    return result.applied.at(-1)!.seq;
  };
  const stub = (respond: () => Response = () => new Response(JSON.stringify({ data: [{ b64_json: WEBP.toString("base64") }], usage: USAGE }))) =>
    vi.fn(async (_url: unknown, init?: RequestInit) => {
      const inflight = await db.selectFrom("model_call").select(["cost_usd", "prompt_id", "unit"]).where("error", "=", "in flight").execute();
      sent.push({ body: JSON.parse(String(init?.body)), auth: new Headers(init?.headers).get("authorization"), inflight });
      return respond();
    });
  const rows = (kind?: string) => {
    const q = db.selectFrom("model_call").selectAll().where("stage", "=", "plate").orderBy("created_at");
    return (kind ? q.where("prompt_id", "=", `plate-${kind}`) : q).execute();
  };
  const want = async (request: PieceRequest, rating = "teens" as const) => {
    const found = await wantPiece(db, { id: world.worldId, rating }, request);
    expect(found, JSON.stringify(request)).not.toBeNull();
    return found!;
  };
  const record = (unit: string, promptId: string, cost: string) =>
    db.insertInto("model_call").values({ id: randomUUID(), stage: "plate", unit, prompt_id: promptId, prompt_version: 1, provider: "openai", model: "gpt-image-2.5-flare", settings: "{}", request_sha256: "x", request: "{}", cost_usd: cost, latency_ms: 1, attempt: 1, fallback_used: false, error: null }).execute();

  /** A story played to its end by the first legal choice each time, its protagonist's facts as the story recorded them. */
  async function ended(over: { facts?: boolean } = { facts: true }) {
    const id = await createStory(db, world.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, actor);
    for (let state = await loadStory(db, id); !state.ending; state = await loadStory(db, id)) {
      const picked = fallbackPick(state);
      const offer = { kind: "choice.offer" as const, after: state.chapter, choices: picked.map((a) => ({ action: a.key, label: a.label, told: a.label, title: "A title" })) };
      await appendStoryOperations(db, id, [offer, { kind: "choice.make", after: state.chapter, action: picked[0].key }], actor);
    }
    const taken: string[] = [];
    for (let n = 1; n <= (await loadStory(db, id)).chapter; n++) {
      const branch = n === 1 ? "" : (await loadStory(db, id)).chosen[n - 2].action;
      taken.push(branch);
      await db.insertInto("story_chapter").values({ story_id: id, number: n, branch, brief: JSON.stringify({}), title: `Chapter ${n}`, paragraphs: JSON.stringify([`The ${n}th hour struck at the office.`]), complete: true }).execute();
    }
    if (over.facts) {
      const fact = (n: number, subject: string, text: string, extra: object = {}) => ({ id: `f${n}`, subject, text, kind: "detail" as const, holder: null, cites: [], knownToProtagonist: true, importance: 2 as const, quote: "", ...extra });
      await appendStoryOperations(
        db,
        id,
        [
          {
            kind: "fact.record",
            chapter: 1,
            facts: [
              fact(1, "Hester Dunn", "Her mother had died that spring, and she had not yet taken off the black."),
              fact(2, "Hester", "She wore a ring on a chain at her neck, the only thing her mother left."),
              fact(3, "Sherlock Holmes", "He bore a long scar from an old wound."),
              fact(4, "Hester Dunn", "She thought she had a scar from the fall.", { kind: "belief", holder: "Hester Dunn", cites: ["f1"] }),
              fact(5, "Hester Dunn", "She carried a key to the office door."),
            ],
          },
        ],
        actor,
      );
    }
    return id;
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    world = await buildWorld(db);
    dir = await mkdtemp(path.join(tmpdir(), "pieces-"));
    vi.stubEnv("PLATES_DIR", dir);
    (globalThis as { storyDb?: Db }).storyDb = db;
    // The world's kit draws with the style that lists every kind, and its two places are said to connect.
    const connect = { kind: "fact.state" as const, factId: randomUUID(), subjectId: world.id.lantern, link: "connected_to", objectId: world.id.quell, at: part(1), until: null, says: null, certainty: "stated" as const, status: "accepted" as const, note: "", passages: [para(1, 1)], quote: "knocked twice at the door of the Blue Lantern" };
    expect((await applyEdits(db, world.worldId, [connect], actor)).rejected).toEqual([]);
    await setKit(kitWith("Fog proof", "plate-pieces"));
    await markReady(db, world.worldId, actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", world.worldId).execute();
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    delete (globalThis as { storyDb?: Db }).storyDb;
    await rm(dir, { recursive: true, force: true });
    await drop();
  });
  afterEach(() => {
    sent.length = 0;
  });

  it("draws each kind in the shape and at the reservation of its kind, each under its own prompt id, and keeps each with its record", async () => {
    const headpiece = await want({ kind: "headpiece", placeId: world.id.lantern });
    const cameo = await want({ kind: "cameo", character: { key: "agnes", about: "Keeper of the Blue Lantern" } });
    const map = await want({ kind: "map" });
    const initial = await want({ kind: "initial", letter: "B" });
    const fetch = stub();
    const report = await drawPieces(db, [headpiece, cameo, map, initial], { dir, apiKey: "site-key", fetch });
    expect(report.failed).toEqual([]);
    expect(report.drawn.map((d) => d.kind)).toEqual(["headpiece", "cameo", "map", "initial"]);

    expect(sent.map((s) => [s.body.size, s.body.quality])).toEqual([["1536x1024", "low"], ["1024x1024", "low"], ["1536x1024", "medium"], ["1024x1024", "low"]]);
    // Each request was reserved at the ceiling of its own kind before it was sent, under its kind's prompt id.
    expect(sent.map((s) => s.inflight.map((r) => [r.prompt_id, r.cost_usd]))).toEqual([[["plate-headpiece", "0.040000"]], [["plate-cameo", "0.040000"]], [["plate-map", "0.060000"]], [["plate-initial", "0.040000"]]]);
    for (const kind of ["headpiece", "cameo", "map", "initial"]) {
      const [row] = await rows(kind);
      expect(row).toMatchObject({ error: null, input_tokens: 120, output_tokens: 300, model: "gpt-image-2.5-flare" });
      expect(Number(row.cost_usd)).toBeCloseTo(MEASURED, 8);
      expect(row.settings).toEqual({ size: expect.any(String), quality: expect.any(String), style: "plate-pieces@1", kind });
      expect(row.unit).toMatch(new RegExp(`^plate/${world.worldId}/${kind}/[0-9a-f-]{36}$`));
    }

    // Each is kept at its own address, with the rating and style it was drawn under, and what its kind records.
    const stored = async (w: (typeof report.drawn)[number]) => JSON.parse(await readFile(plateFile(w.worldId, w.placeKey, dir, w.style, w.kind)!.replace(/\.webp$/, ".json"), "utf8"));
    expect(await stored(report.drawn[0])).toEqual({ rating: "teens", style: "plate-pieces@1", kind: "headpiece" });
    expect(await stored(report.drawn[1])).toEqual({ rating: "teens", style: "plate-pieces@1", kind: "cameo" });
    expect(await stored(report.drawn[2])).toMatchObject({ kind: "map", labels: expect.arrayContaining([expect.objectContaining({ name: "Blue Lantern" }), expect.objectContaining({ name: "Quell" })]) });
    expect((await stored(report.drawn[2])).labels).toHaveLength(2);
    expect(await stored(report.drawn[3])).toEqual({ rating: "teens", style: "plate-pieces@1", kind: "initial", letter: "B" });
    expect(path.basename(plateFile(world.worldId, headpiece.placeKey, dir, headpiece.style, "headpiece")!)).toBe(`${headpiece.placeKey}.headpiece.plate-pieces.1.webp`);

    // The prompts are those of their kinds: a cameo is never told a name, a map is told where places lie and how they relate.
    expect(cameo.prompt).toContain(NO_FACE_RULE);
    expect(cameo.prompt).toContain("Keeper of the Blue Lantern");
    expect(cameo.prompt).not.toMatch(/Agnes/);
    expect(map.prompt).toMatch(/Blue Lantern \(.+\)\./);
    expect(map.prompt).toMatch(/(Blue Lantern connects to Quell|Quell connects to Blue Lantern)\./);
    expect(map.prompt).toMatch(/Draw no letters or numbers at all/);
    expect(initial.prompt).toMatch(/<<<LETTER: [^\n]*\nB\nEND LETTER>>>/);
    expect(headpiece.prompt).toMatch(/<<<PLACE: [^\n]*\nBlue Lantern\. An inn on the harbour steps\./);
    // The world's period is data, outside the rules.
    expect(headpiece.prompt).toMatch(/<<<ERA: [^\n]*\nPeriod: A harbour town in the 1890s/);
  });

  it("serves a drawn piece at an address that names its kind and style, only while its rating fits", async () => {
    const headpiece = await want({ kind: "headpiece", placeId: world.id.lantern });
    const found = await drawnPiece(world.worldId, headpiece.placeKey, "headpiece", headpiece.style, "teens", dir);
    expect(found?.src).toMatch(new RegExp(`^/plates/${world.worldId}/${headpiece.placeKey}\\.headpiece\\.plate-pieces\\.1\\.webp\\?v=[0-9a-f]{8}-teens$`));
    expect(await drawnPiece(world.worldId, headpiece.placeKey, "headpiece", headpiece.style, "everyone", dir)).toBeNull();
    expect(await drawnPiece(world.worldId, headpiece.placeKey, "cameo", headpiece.style, "teens", dir)).toBeNull();
    expect(parsePlateName(`${headpiece.placeKey}.headpiece.plate-pieces.1.webp`)).toEqual({ place: headpiece.placeKey, kind: "headpiece", style: "plate-pieces@1", ext: "webp" });
    expect(parsePlateName(`${headpiece.placeKey}.plate-pieces.1.json`)).toEqual({ place: headpiece.placeKey, kind: "place", style: "plate-pieces@1", ext: "json" });
    expect(parsePlateName(`${headpiece.placeKey}.thumbnail.plate-pieces.1.webp`)).toBeNull();
    expect(parsePlateName(`${headpiece.placeKey}.headpiece.plate-landscape.1.webp`)?.kind).toBe("headpiece");
    // A chapter's memory picture is private: this shared route never names it, so it is served only by its own route.
    expect(parsePlateName(`${headpiece.placeKey}.memory.plate-pieces.1.webp`)).toBeNull();

    const get = (name: string) => GET(new Request("http://x/plates/w/p"), { params: Promise.resolve({ world: world.worldId, place: name }) } as never);
    const served = await get(`${headpiece.placeKey}.headpiece.plate-pieces.1.webp`);
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect(Buffer.from(await served.arrayBuffer())).toEqual(WEBP);
    expect((await get(`${headpiece.placeKey}.cameo.plate-pieces.1.webp`)).status).toBe(404);
  });

  it("draws a piece once: the same request again is a picture already drawn, and any other part of its key is another picture", async () => {
    const fetch = stub();
    const again = await want({ kind: "headpiece", placeId: world.id.lantern });
    expect((await drawPieces(db, [again], { dir, apiKey: "k", fetch })).drawn).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();

    const key = (request: PieceRequest) => want(request).then((w) => w.placeKey);
    const base = await key({ kind: "headpiece", placeId: world.id.lantern });
    expect(base).toBe(again.placeKey);
    expect(await key({ kind: "headpiece", placeId: world.id.quell })).not.toBe(base);
    expect(await key({ kind: "headpiece", placeId: world.id.lantern, direction: { hour: "dusk" } })).not.toBe(base);
    expect(await key({ kind: "headpiece", placeId: world.id.lantern, direction: {} })).toBe(base);
    expect(await key({ kind: "initial", letter: "B" })).not.toBe(await key({ kind: "initial", letter: "C" }));
    expect(await key({ kind: "cameo", character: { key: "Agnes", about: "x" } })).toBe(await key({ kind: "cameo", character: { key: "agnes", about: "y" } }));

    // A look with another art direction is another look, so its headpiece is another picture; one with another style is drawn in that style.
    await setKit({ ...kitWith("Other look", "plate-pieces"), plate: { ...holmesKit().plate, direction: "A one-ink wash on cream paper." } });
    expect(await key({ kind: "headpiece", placeId: world.id.lantern })).not.toBe(base);
    await setKit(kitWith("Fog proof", "plate-pieces"));
    expect(await key({ kind: "headpiece", placeId: world.id.lantern })).toBe(base);
  });

  it("draws only what the world's style lists, and nothing that is not in the world", async () => {
    await setKit(kitWith("Plain plates", "plate-landscape"));
    for (const request of [{ kind: "headpiece", placeId: world.id.lantern }, { kind: "cameo", character: { key: "a", about: "b" } }, { kind: "map" }, { kind: "initial", letter: "A" }] as PieceRequest[]) {
      expect(await wantPiece(db, { id: world.worldId, rating: "teens" }, request), request.kind).toBeNull();
    }
    await setKit(kitWith("Fog proof", "plate-pieces"));
    const none = { id: world.worldId, rating: "teens" as const };
    expect(await wantPiece(db, none, { kind: "headpiece", placeId: randomUUID() })).toBeNull();
    expect(await wantPiece(db, none, { kind: "initial", letter: "b" })).toBeNull();
    expect(await wantPiece(db, none, { kind: "map", placeIds: [world.id.lantern] })).toBeNull();
    expect(await wantPiece(db, none, { kind: "cameo", character: { key: "agnes", about: "  " } })).toBeNull();
    expect(await wantPiece(db, none, { kind: "frontispiece", artToken: randomUUID(), details: [], alt: "x" })).toBeNull();
  });

  it("holds each kind to its own cap: one kind's spend is not another's, and a request that would pass its kind's cap is not sent", async () => {
    // The initials' cap is $0.50 (kinds.ts); the site's keys have spent $0.48 of it.
    await record(`plate/${world.worldId}/initial/spent`, "plate-initial", "0.480000");
    expect(await spend(db, "initial")).toBeCloseTo(0.48 + MEASURED, 6);
    const none = stub();
    const refused = await drawPieces(db, [await want({ kind: "initial", letter: "C" })], { dir, apiKey: "k", fetch: none });
    expect(none).not.toHaveBeenCalled();
    expect(refused).toMatchObject({ drawn: [], stoppedBy: "cap" });
    // The cameos' cap is untouched by it.
    const cameo = await want({ kind: "cameo", character: { key: "harrow", about: "A captain who comes ashore at dusk." } });
    expect((await drawPieces(db, [cameo], { dir, apiKey: "k", fetch: stub() })).drawn).toHaveLength(1);

    // An explicit cap is held to the kind's own spend and its own ceiling: $0.04 for a cameo, $0.06 for a map.
    const cameoSpent = await spend(db, "cameo");
    const other = await want({ kind: "cameo", character: { key: "cole", about: "A deckhand." } });
    const tooLow = stub();
    expect(await drawPieces(db, [other], { dir, apiKey: "k", fetch: tooLow, capUsd: cameoSpent + 0.04 - 0.001 })).toMatchObject({ drawn: [], stoppedBy: "cap" });
    expect(tooLow).not.toHaveBeenCalled();
    expect((await drawPieces(db, [other], { dir, apiKey: "k", fetch: stub(), capUsd: cameoSpent + 0.04 + 0.001 })).drawn).toHaveLength(1);
    const mapAgain = await want({ kind: "map", placeIds: [world.id.lantern, world.id.quell] });
    const mapSpent = await spend(db, "map");
    expect(await drawPieces(db, [{ ...mapAgain, placeKey: randomUUID() }], { dir, apiKey: "k", fetch: stub(), capUsd: mapSpent + 0.06 - 0.001 })).toMatchObject({ drawn: [], stoppedBy: "cap" });
    expect(KIND_CAP_USD).toEqual({ place: 2, headpiece: 1, cameo: 1, map: 0.5, initial: 0.5, frontispiece: 2, memory: 1 });
  });

  it("keeps a lost request at its kind's ceiling and releases one the API refused", async () => {
    const before = await spend(db, "headpiece");
    const quay = await want({ kind: "headpiece", placeId: world.id.quell });
    const reset = vi.fn(async () => {
      throw new Error("connection reset");
    });
    const failed = await drawPieces(db, [quay], { dir, apiKey: "k", fetch: reset as never });
    expect(failed.failed[0].error).toContain("connection reset");
    expect(await spend(db, "headpiece")).toBeCloseTo(before + 0.04, 6);
    const refused = vi.fn(async () => new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 }));
    await drawPieces(db, [quay], { dir, apiKey: "k", fetch: refused });
    expect(await spend(db, "headpiece")).toBeCloseTo(before + 0.04, 6);
  });

  it("is paid for by a reader's own key when one is in scope, held only to the reader's own limit, never the site's cap", async () => {
    const scope: KeyScope = { owner: "reader-own", provider: "openai", apiKey: "sk-proj-READERKEY-0123456789abcdef", models: presetModels("openai", "balanced") };
    const siteBefore = await spend(db, "initial");
    // The initials' site cap is spent; a reader's own key draws regardless.
    const fetch = stub();
    const another = { ...(await want({ kind: "initial", letter: "E" })), placeKey: randomUUID() };
    const report = await withKeyScope(scope, () => drawPieces(db, [another], { dir, fetch }));
    expect(report.drawn).toHaveLength(1);
    expect(sent[0].auth).toBe(`Bearer ${scope.apiKey}`);
    const [row] = (await rows("initial")).slice(-1);
    expect(row).toMatchObject({ key_owner: "reader-own", error: null });
    expect(await spend(db, "initial")).toBeCloseTo(siteBefore, 8);
  });

  describe("a visual brief", () => {
    const cast = [{ name: "Agnes Pell", part: "Keeper of the Blue Lantern" }];

    it("is checked, then drawn through the same pipeline: only what is asked, once", async () => {
      const input = { chapter: 2, rating: "teens", pieces: [{ kind: "headpiece", place: world.id.lantern, direction: { hour: "dusk", weather: "fog", mood: "tense" } }, { kind: "cameo", character: "Agnes Pell" }] };
      const fetch = stub();
      const first = await drawVisualBrief(db, world.worldId, input, cast, { dir, apiKey: "k", fetch });
      expect(first.problems).toEqual([]);
      expect(first.report?.drawn.map((d) => d.kind)).toEqual(["headpiece", "cameo"]);
      expect(first.report?.drawn[0].prompt).toMatch(/<<<DIRECTION: [^\n]*\nthe hour is dusk; the weather is fog; the mood is tense\.\nEND DIRECTION>>>/);
      expect(first.report?.drawn[1].prompt).toContain("Keeper of the Blue Lantern");
      const second = await drawVisualBrief(db, world.worldId, input, cast, { dir, apiKey: "k", fetch });
      expect(second.report?.drawn).toEqual([]);
      expect(fetch).toHaveBeenCalledTimes(1 + 1);
    });

    it("draws nothing when it breaks a rule: a face, a looser rating, a kind the style does not draw, a cap", async () => {
      const fetch = stub();
      const refuse = async (input: unknown) => {
        const out = await drawVisualBrief(db, world.worldId, input, cast, { dir, apiKey: "k", fetch });
        expect(out.report).toBeNull();
        return out.problems.join(" | ");
      };
      expect(await refuse({ chapter: 1, rating: "teens", pieces: [{ kind: "cameo", character: "Agnes Pell", note: "a clear view of her face" }] })).toMatch(/no-face rule/);
      expect(await refuse({ chapter: 1, rating: "adults", pieces: [] })).toMatch(/looser than the world's teens/);
      expect(await refuse({ chapter: 1, rating: "teens", pieces: [{ kind: "headpiece", place: randomUUID() }] })).toMatch(/no such place/);
      await record(`plate/${world.worldId}/map/spent`, "plate-map", "0.480000");
      expect(await refuse({ chapter: 1, rating: "teens", pieces: [{ kind: "map" }] })).toMatch(/map: 1 would cost up to \$0\.06; the cap leaves \$0\.0\d/);
      await setKit(kitWith("Plain plates", "plate-landscape"));
      expect(await refuse({ chapter: 1, rating: "teens", pieces: [{ kind: "initial", letter: "A" }] })).toMatch(/does not draw a initial/);
      await setKit(kitWith("Fog proof", "plate-pieces"));
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe("the frontispiece", () => {
    it("is made by code from the ending's tone, what the choices cost and what the story established of the protagonist: a closed list of marks, never the story's own words, a name or a stat", async () => {
      const id = await ended();
      const brief = frontispieceBrief(await loadStory(db, id))!;
      expect(brief.tone).toMatch(/^(hopeful|bittersweet|dark)$/);
      // Her mother's death and her ring (the first two marks that match), not the scar that is Holmes's, not a belief, and not a third mark.
      expect(brief.details.slice(-2)).toEqual(["a black mourning band on one sleeve", "a ring on one hand"]);
      expect(brief.details[0]).toMatch(/^standing/);
      expect(brief.alt).toMatch(/^A silhouette of the story’s protagonist, standing .*a black mourning band on one sleeve, a ring on one hand\.$/);
      const everything = JSON.stringify(brief);
      expect(everything).not.toMatch(/Hester|Dunn|Holmes|mother|spring|scar|key|\d/);

      // Not before the story has ended.
      const early = await createStory(db, world.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, actor);
      expect(frontispieceBrief(await loadStory(db, early))).toBeNull();
      const bare = frontispieceBrief(await loadStory(db, await ended({ facts: false })))!;
      expect(bare.details[0]).toMatch(/^standing/);
      expect(bare.details.join(" ")).not.toMatch(/mourning|ring|scar/);
    });

    it("is drawn once when the story ends, in the look's medium and without a face, under its own cap, and the bound page then shows it with alt text from the same description", async () => {
      const id = await ended();
      const early = await createStory(db, world.worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, actor);
      const fetch = stub();
      expect(await drawFrontispiece(db, early, { dir, apiKey: "k", fetch })).toBeNull();
      expect(fetch).not.toHaveBeenCalled();

      // Before it is drawn, the view says so quietly: it is on its way.
      const waiting = (await storyView(db, id))!;
      expect(waiting.ending).not.toBeNull();
      expect(waiting).toMatchObject({ frontispiece: null, frontispiecePending: true });

      const report = await drawFrontispiece(db, id, { dir, apiKey: "k", fetch });
      expect(report?.drawn).toHaveLength(1);
      expect(sent[0].body).toMatchObject({ size: "1024x1536", quality: "medium" });
      // Its key is the story's own random art token, never the story's id.
      const token = (await db.selectFrom("story").select("art_token").where("id", "=", id).executeTakeFirstOrThrow()).art_token!;
      expect(token).toMatch(/^[0-9a-f-]{36}$/);
      expect(token).not.toBe(id);
      expect(sent[0].inflight).toEqual([{ cost_usd: "0.060000", prompt_id: "plate-frontispiece", unit: `plate/${world.worldId}/frontispiece/${token}` }]);
      const prompt = report!.drawn[0].prompt;
      expect(prompt).toContain(NO_FACE_RULE);
      expect(prompt).toMatch(/<<<DETAILS: [^\n]*\n[^\n]*a black mourning band on one sleeve[^\n]*\nEND DETAILS>>>/);
      expect(prompt).toContain(holmesKit().plate.direction.slice(0, 40)); // the look's art direction is in it
      expect(prompt).not.toMatch(/Hester|Dunn/);
      expect(report!.drawn[0]).toMatchObject({ kind: "frontispiece", placeKey: token });

      // Once: a second request at the end of the story draws nothing and spends nothing.
      expect(await drawFrontispiece(db, id, { dir, apiKey: "k", fetch })).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(1);

      const shown = (await storyView(db, id))!;
      expect(shown.frontispiecePending).toBeUndefined();
      expect(shown.frontispiece!.src).not.toContain(id);
      expect(shown.frontispiece).toEqual({ src: expect.stringMatching(new RegExp(`^/plates/${world.worldId}/${token}\\.frontispiece\\.plate-pieces\\.1\\.webp\\?v=[0-9a-f]{8}-teens$`)), alt: expect.stringMatching(/^A silhouette of the story’s protagonist, standing/) });

      // The bound page sets it above the title, with that alt text; a bound page with none has only the book itself.
      const { BoundEdition } = await import("@/app/t/[slug]/read/Reader");
      const page = (frontispiece: NonNullable<typeof shown.frontispiece> | null) =>
        renderToString(
          createElement(BoundEdition, {
            title: SAMPLE_TITLE,
            samples: false,
            samplePaths: {},
            view: { target: 3, chapters: [{ number: 1, title: "One", last: true, paragraphs: [], complete: true, choices: [], chosen: null }], ending: null, people: {} },
            ending: { tone: "bittersweet", line: "It ended quietly.", epilogue: [] },
            name: "Reader",
            look: holmesKit(),
            frontispiece,
            end: "The end.",
            headingRef: { current: null },
          }),
        ).replace(/<!-- -->/g, "");
      const html = page(shown.frontispiece ?? null);
      const figure = /<figure class="[^"]*frontispiece/;
      expect(html).toMatch(figure);
      expect(html).toContain(`alt="${shown.frontispiece!.alt}"`);
      expect(html).toContain(`src="${shown.frontispiece!.src.replace(/&/g, "&amp;")}"`);
      expect(html.search(figure)).toBeLessThan(html.indexOf('id="bound-heading"'));
      expect(html.search(figure)).toBeGreaterThan(html.indexOf("The end."));
      expect(page(null)).not.toMatch(figure);
    });

    it("is not drawn in a style that does not list it, is given up after two failures, and is drawn by the work the reading page asks for", async () => {
      const failing = stub(() => new Response(JSON.stringify({ error: { message: "billing hard limit" } }), { status: 400 }));
      const id = await ended();
      expect((await drawFrontispiece(db, id, { dir, apiKey: "k", fetch: failing }))?.failed).toHaveLength(1);
      expect((await storyView(db, id))!.frontispiecePending).toBe(true);
      expect((await drawFrontispiece(db, id, { dir, apiKey: "k", fetch: failing }))?.failed).toHaveLength(1);
      expect(await drawFrontispiece(db, id, { dir, apiKey: "k", fetch: failing })).toBeNull();
      expect(failing).toHaveBeenCalledTimes(2);
      expect((await storyView(db, id))!).toMatchObject({ frontispiece: null });
      expect((await storyView(db, id))!.frontispiecePending).toBeUndefined();

      // A story that pinned a world whose style draws only places has none, and is never waiting for one.
      await setKit(kitWith("Plain plates", "plate-landscape"));
      const plain = await ended();
      const fetch = stub();
      expect(await drawFrontispiece(db, plain, { dir, apiKey: "k", fetch })).toBeNull();
      expect(fetch).not.toHaveBeenCalled();
      expect(await storyView(db, plain)).toMatchObject({ frontispiece: null });
      expect((await storyView(db, plain))!.frontispiecePending).toBeUndefined();
      await setKit(kitWith("Fog proof", "plate-pieces"));

      // The work the reading page queues once the story has ended.
      expect(Work.safeParse({ kind: "frontispiece", storyId: id }).success).toBe(true);
      expect(Work.safeParse({ kind: "frontispiece", storyId: "not-an-id" }).success).toBe(false);
    });
  });

  describe("a part page's headpiece", () => {
    const pictureKit = (headpiece: Kit["openings"]["headpiece"], style = "plate-pieces"): Kit => {
      const kit = kitWith("Picture kit", style);
      return { ...kit, openings: { ...kit.openings, headpiece } };
    };
    /** A medium book, three choices into it: part one opens at chapter one, part two at chapter four, both in the Blue Lantern. */
    async function longBook() {
      const plan = syntheticPlan("medium");
      for (const act of plan.acts) act.place = "The common room of the Blue Lantern";
      const id = await createStory(db, world.worldId, { kind: "story.start", plan, settings: SETTINGS }, actor);
      const taken: string[] = [];
      for (let after = 1; after <= 3; after++) {
        const picked = fallbackPick(await loadStory(db, id));
        await appendStoryOperations(db, id, [{ kind: "choice.offer", after, choices: picked.map((a) => ({ action: a.key, label: a.label, told: a.label, title: "A title" })) }, { kind: "choice.make", after, action: picked[0].key }], actor);
        taken.push(picked[0].key);
      }
      for (let n = 1; n <= 4; n++) {
        await db.insertInto("story_chapter").values({ story_id: id, number: n, branch: n === 1 ? "" : taken[n - 2], brief: JSON.stringify({}), title: `Chapter ${n}`, paragraphs: JSON.stringify([`Paragraph of chapter ${n}.`]), complete: true }).execute();
      }
      return id;
    }

    it("is the picture drawn for the place the part opens in, once for the place whatever the parts, when the kit's headpiece is a picture and the style draws one", async () => {
      await setKit(pictureKit("picture"));
      const id = await longBook();
      const waiting = (await storyView(db, id))!;
      expect(waiting.chapters.map((c) => [c.number, c.partTitle !== undefined, c.headpiece])).toEqual([[1, true, undefined], [2, true, undefined], [3, true, undefined], [4, true, undefined]]);
      expect(waiting.headpiecePending).toBe(true);

      const fetch = stub();
      const report = await drawHeadpieces(db, id, { dir, apiKey: "k", fetch });
      // Two parts open in the one place: one picture, one request, at the headpiece's shape and reservation.
      expect(report?.drawn.map((d) => d.kind)).toEqual(["headpiece"]);
      expect(sent.map((s) => [s.body.size, s.body.quality, s.inflight[0].cost_usd])).toEqual([["1536x1024", "low", "0.040000"]]);
      expect(report!.drawn[0].prompt).toMatch(/<<<PLACE: [^\n]*\nBlue Lantern\./);

      const shown = (await storyView(db, id))!;
      const src = shown.chapters[0].headpiece;
      expect(src).toMatch(new RegExp(`^/plates/${world.worldId}/[0-9a-f-]{36}\\.headpiece\\.plate-pieces\\.1\\.webp\\?v=[0-9a-f]{8}-teens$`));
      expect(shown.chapters[3].headpiece).toBe(src);
      expect(shown.chapters.map((c) => c.headpiece !== undefined)).toEqual([true, false, false, true]); // only a chapter that opens a part has one
      expect(shown.headpiecePending).toBeUndefined();
      // The place already has its picture: nothing more is drawn or spent, for this story or another's.
      expect((await drawHeadpieces(db, id, { dir, apiKey: "k", fetch }))?.drawn).toEqual([]);
      expect((await drawHeadpieces(db, await longBook(), { dir, apiKey: "k", fetch }))?.drawn).toEqual([]);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(shown)).not.toContain("Blue Lantern");

      // The title page sets it in the headpiece slot, decorative; without a picture it is the kit's variant.
      const set = (headpiece: Kit["openings"]["headpiece"], picture?: string) => renderToString(createElement(PartPage, { number: 1, title: "The Long Fog", headpiece, picture })).replace(/<!-- -->/g, "");
      const html = set("picture", src);
      expect(html).toMatch(/<div class="[^"]*" data-kind="picture" aria-hidden="true"><img alt=""/);
      expect(html).toContain(`src="${src}"`);
      expect(html.indexOf("<img")).toBeLessThan(html.indexOf('id="part-1"'));
      expect(set("picture")).toContain('data-kind="rule"');
      expect(set("picture", undefined)).not.toContain("<img");
      expect(set("rule", src)).not.toContain("<img");
      expect(set("ornament", src)).toContain('data-kind="ornament"');
      expect(set("none", src)).not.toContain("headpiece");
    });

    it("is the kit's variant where the kit's headpiece is not a picture, or the style draws none, and a failing picture is given up after two tries", async () => {
      const fetch = stub();
      await setKit(pictureKit("rule"));
      const ruled = await longBook();
      expect(await drawHeadpieces(db, ruled, { dir, apiKey: "k", fetch })).toBeNull();
      expect((await storyView(db, ruled))!.headpiecePending).toBeUndefined();
      await setKit(pictureKit("picture", "plate-landscape"));
      const plain = await longBook();
      expect(await drawHeadpieces(db, plain, { dir, apiKey: "k", fetch })).toBeNull();
      expect((await storyView(db, plain))!.headpiecePending).toBeUndefined();
      expect(fetch).not.toHaveBeenCalled();

      // Another look is another picture of the same place; one that fails twice is given up.
      await setKit({ ...pictureKit("picture"), plate: { ...holmesKit().plate, direction: "A wash in sepia ink on cream paper." } });
      const failing = stub(() => new Response(JSON.stringify({ error: { message: "billing hard limit" } }), { status: 400 }));
      const id = await longBook();
      expect((await drawHeadpieces(db, id, { dir, apiKey: "k", fetch: failing }))?.failed).toHaveLength(1);
      expect((await storyView(db, id))!.headpiecePending).toBe(true);
      expect((await drawHeadpieces(db, id, { dir, apiKey: "k", fetch: failing }))?.failed).toHaveLength(1);
      expect(await drawHeadpieces(db, id, { dir, apiKey: "k", fetch: failing })).toBeNull();
      expect(failing).toHaveBeenCalledTimes(2);
      expect((await storyView(db, id))!.headpiecePending).toBeUndefined();
      expect(Work.safeParse({ kind: "headpieces", storyId: id }).success).toBe(true);
      await setKit(kitWith("Fog proof", "plate-pieces"));
    });

    it("stops asking for a picture when its kind's cap is reached: the page is not read again for it and nothing is queued, so it keeps the kit's rule", async () => {
      const { readLiveStory } = await import("@/app/t/[slug]/read/actions");
      const queuedFor = (id: string, kind: string) => queued.work.filter((w) => w.kind === kind && w.storyId === id).length;
      // The site's keys have spent all but a little of the kind's cap; this much more, and a draw of it would pass.
      const spendUpTo = async (kind: "headpiece" | "frontispiece", leaves: number, unit: string) => {
        const room = KIND_CAP_USD[kind] - (await spend(db, kind)) - leaves;
        await record(unit, `plate-${kind}`, room.toFixed(6));
      };
      const raise = (unit: string, by: number) => db.updateTable("model_call").set({ cost_usd: sql`cost_usd + ${by}` }).where("unit", "=", unit).execute();
      const clear = (unit: string) => db.deleteFrom("model_call").where("unit", "=", unit).execute();

      // A part page's headpiece: asked for while a draw would fit under the cap ($0.04 at the headpiece's ceiling), not after.
      await setKit({ ...pictureKit("picture"), plate: { ...holmesKit().plate, direction: "A woodcut in black ink on cream paper." } });
      const book = await longBook();
      const unit = `plate/${world.worldId}/headpiece/cap`;
      await spendUpTo("headpiece", 0.05, unit);
      expect((await storyView(db, book))!.headpiecePending).toBe(true);
      await readLiveStory(book);
      expect(queuedFor(book, "headpieces")).toBe(1);
      await raise(unit, 0.02); // $0.03 left: a draw that may cost $0.04 would pass the cap
      const full = (await storyView(db, book))!;
      expect(full.headpiecePending).toBeUndefined();
      expect(full.chapters.every((c) => c.headpiece === undefined)).toBe(true);
      await readLiveStory(book);
      expect(queuedFor(book, "headpieces")).toBe(1);
      await clear(unit);

      // The frontispiece, the same: nothing is shown, nothing is asked for.
      const ended1 = await ended();
      const fUnit = `plate/${world.worldId}/frontispiece/cap`;
      await spendUpTo("frontispiece", 0.07, fUnit);
      expect((await storyView(db, ended1))!.frontispiecePending).toBe(true);
      await readLiveStory(ended1);
      expect(queuedFor(ended1, "frontispiece")).toBe(1);
      await raise(fUnit, 0.02); // $0.05 left, under the $0.06 a draw may cost
      const bound = (await storyView(db, ended1))!;
      expect(bound).toMatchObject({ frontispiece: null });
      expect(bound.frontispiecePending).toBeUndefined();
      await readLiveStory(ended1);
      expect(queuedFor(ended1, "frontispiece")).toBe(1);
      await clear(fUnit);
      expect((await storyView(db, ended1))!.frontispiecePending).toBe(true);
    });

    it("holds a reader's own key to the reader's own monthly limit, not the site's cap", async () => {
      const { readLiveStory } = await import("@/app/t/[slug]/read/actions");
      const owner = "reader-own";
      process.env.KEY_ENCRYPTION_KEY = randomBytes(32).toString("base64");
      try {
        await saveReaderKey(db, owner, { provider: "openai", apiKey: "sk-proj-READERKEY-0123456789abcdef", preset: "balanced", models: presetModels("openai", "balanced"), capUsd: 1 });
        await setKit({ ...pictureKit("picture"), plate: { ...holmesKit().plate, direction: "An etching in green ink on pale paper." } });
        const book = await longBook();
        await db.updateTable("story").set({ key_owner: owner, reader_id: owner }).where("id", "=", book).execute();
        // The site's headpiece cap is spent, which a reader's own key does not mind.
        await record(`plate/${world.worldId}/headpiece/site`, "plate-headpiece", (KIND_CAP_USD.headpiece - (await spend(db, "headpiece"))).toFixed(6));
        const paid = (usd: string, unit: string) => db.insertInto("model_call").values({ id: randomUUID(), stage: "plate", unit, prompt_id: "plate-headpiece", prompt_version: 1, provider: "openai", model: "gpt-image-2.5-flare", settings: "{}", request_sha256: "x", request: "{}", cost_usd: usd, latency_ms: 1, attempt: 1, fallback_used: false, error: null, key_owner: owner, reader_id: owner }).execute();
        await paid("0.500000", `plate/${world.worldId}/headpiece/own-1`);
        const before = queued.work.length;
        expect((await storyView(db, book))!.headpiecePending).toBe(true);
        await readLiveStory(book);
        expect(queued.work.slice(before).filter((w) => w.kind === "headpieces")).toEqual([{ kind: "headpieces", storyId: book }]);
        // The reader's month has $0.03 left of the $1 they set: a draw that may cost $0.04 would pass it.
        await paid("0.470000", `plate/${world.worldId}/headpiece/own-2`);
        expect((await storyView(db, book))!.headpiecePending).toBeUndefined();
        const after = queued.work.length;
        await readLiveStory(book);
        expect(queued.work.slice(after).filter((w) => w.kind === "headpieces")).toEqual([]);
        // A story the site pays for is still held to the site's cap.
        const sitePaid = await longBook();
        expect((await storyView(db, sitePaid))!.headpiecePending).toBeUndefined();
      } finally {
        delete process.env.KEY_ENCRYPTION_KEY;
        await db.deleteFrom("model_call").where("unit", "in", [`plate/${world.worldId}/headpiece/site`, `plate/${world.worldId}/headpiece/own-1`, `plate/${world.worldId}/headpiece/own-2`]).execute();
        await setKit(kitWith("Fog proof", "plate-pieces"));
      }
    });
  });
});
