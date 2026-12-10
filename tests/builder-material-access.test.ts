// Who sees the builder's proposed and hidden material (Engine I): on the Material page, in History, through the loader the page
// uses and through every reader that stories and agents have. Only what the author approved is seen by anyone who is not the
// world's author or the superadmin, a visitor of a read-only server included, and on the house's own worlds (holmes, austen) the
// superadmin alone sees the rest. Nothing here reaches a model.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WORLDS } from "@/lib/catalogue";
import SOURCES from "@/lib/look-drafts/sources.json";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { mayReviewMaterial } from "@/src/looks/access";
import { loadCastingMaterial } from "@/src/story/casting";
import { loadPlannerSeeds } from "@/src/story/seeds";
import { worldSituationBeats } from "@/src/story/showrunner/situations";
import { getReviewed } from "@/src/viewer/reviewed";
import { applyEdits, currentState } from "@/src/world/edits";
import { approvedSeeds, approvedSituations, judgedStandings } from "@/src/world/material";
import type { OperationBody } from "@/src/world/operations";
import { pinFor } from "@/src/world/snapshot";
import { show } from "./show-page";
import { createTestDb } from "./test-db";

type TestReader = { id: string; kind: "user"; isSuperadmin: boolean; isAuthor: boolean; canBuildOnSiteKeys: boolean };

const mocked = vi.hoisted(() => ({ reader: null as unknown }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/server", () => ({ after: () => {}, connection: async () => {} }));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));

const ids = { A: "accA", B: "accB", R: "accReader", ADM: "accAdm" };
const user = (id: string, flags: Partial<Pick<TestReader, "isSuperadmin" | "isAuthor">> = {}): TestReader => ({ id, kind: "user", isSuperadmin: false, isAuthor: true, canBuildOnSiteKeys: false, ...flags });
const as = (who: TestReader | null) => void (mocked.reader = who);
const viewers = {
  signedOut: null,
  reader: user(ids.R, { isAuthor: false }),
  /** The author who owns every row below, the house's included. */
  owner: user(ids.A),
  other: user(ids.B),
  admin: user(ids.ADM, { isSuperadmin: true }),
} as const;

let db: Db;
let drop: () => Promise<void>;
const saved = { WORLD_EDITING: process.env.WORLD_EDITING };
const worlds = { house: randomUUID(), copy: randomUUID() };
const actor = "author:test";

/** What each status is called in the records, so a page or a loader that shows one can be told from the words alone. */
const WORDS = {
  scenes: { approved: "Open scene", proposed: "Draft scene", hidden: "Shelved scene" },
  seeds: { approved: "Open seed premise", proposed: "Draft seed premise", hidden: "Shelved seed premise" },
  arcs: { approved: "Open arc", proposed: "Draft arc", hidden: "Shelved arc" },
};
const PUT_AWAY = ["Draft scene", "Shelved scene", "Draft seed premise", "Shelved seed premise", "Draft arc", "Shelved arc"];
/** What no one else sees: the records, and the word for where they stand (the page's own text says "Proposed" elsewhere, of invariants). */
const SECRET_WORDS = [...PUT_AWAY, "Hidden"];
const OPEN_WORDS = ["Open scene", "Open seed premise", "Open arc"];

/** A world with three characters, a tension, a piece of knowledge, a moment in each of three directions, and each kind of material once in each status. */
async function material(worldId: string, address: string) {
  const part = address.split("/").slice(0, 2).join("/");
  const [ann, ben, cat, tension, knowledge, m1, m2, m3] = Array.from({ length: 8 }, () => randomUUID());
  const entity = (entityId: string, name: string): OperationBody => ({ kind: "entity.add", entityId, entityKind: "character", name, description: "", aliases: [], sourceDivisions: [] });
  const moment = (interactionId: string, fromId: string, towardId: string, word: "trusts" | "doubts"): OperationBody => ({ kind: "relationship.interact", interactionId, fromId, towardId, at: part, summary: "a moment", standings: [{ axis: "trust", word }], passages: [address], quote: "", certainty: "stated" });
  const statuses = ["approved", "proposed", "hidden"] as const;
  const situation = (status: (typeof statuses)[number]): OperationBody => ({ kind: "situation.add", situationId: randomUUID(), name: WORDS.scenes[status], setting: "A room.", present: [ann], roles: ["a caller"], shape: "Someone comes in.", passages: [address], status: "proposed" });
  const base: OperationBody[] = [
    entity(ann, "Ann"),
    entity(ben, "Ben"),
    entity(cat, "Cat"),
    { kind: "tension.set", tensionId: tension, nature: "secret", parties: [ann, ben], stake: "a deed", trigger: "Ben asks", from: part, passages: [address] },
    { kind: "knowledge.record", knowledgeId: knowledge, whoId: ann, act: "conceals", what: "the deed", otherId: ben, at: part, passages: [address], quote: "", certainty: "stated" },
    moment(m1, ann, ben, "trusts"),
    moment(m2, ben, ann, "trusts"),
    moment(m3, ann, cat, "trusts"),
  ];
  expect((await applyEdits(db, worldId, base, actor)).rejected).toEqual([]);
  // Each is added as the builder adds it, proposed, and then decided on by the author, as the page does.
  const adds = {
    situations: statuses.map((status) => ({ status, add: situation(status) })),
    seeds: statuses.map((status) => ({ status, add: { kind: "seed.add", seedId: randomUUID(), pattern: "secret-and-seeker", premise: WORDS.seeds[status], entities: [ann, ben], facts: [], events: [], knowledge: [knowledge], tensions: [tension], passages: [address], status: "proposed" } as OperationBody })),
    standings: statuses.map((status, i) => ({ status, add: { kind: "standing.set", fromId: [ann, ben, ann][i], towardId: [ben, ann, cat][i], standings: [{ axis: "trust", word: "doubts" }], arc: WORDS.arcs[status], moments: [[m1, m2, m3][i]], status: "proposed" } as OperationBody })),
  };
  const first = await applyEdits(db, worldId, [...adds.situations, ...adds.seeds, ...adds.standings].map((x) => x.add), actor);
  expect(first.rejected).toEqual([]);
  const decided = [...adds.situations, ...adds.seeds, ...adds.standings].flatMap(({ status, add }) => {
    if (status === "proposed") return [];
    const { kind, ...rest } = add;
    const revise = kind === "situation.add" ? "situation.revise" : kind === "seed.add" ? "seed.revise" : "standing.set";
    return [{ kind: revise, ...rest, status } as OperationBody];
  });
  expect((await applyEdits(db, worldId, decided, actor)).rejected).toEqual([]);
  return { ann, ben, cat };
}

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db;
  (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db;
  for (const [key, id] of Object.entries(ids)) await db.insertInto("auth_user").values({ id, name: key, email: `${id}@example.com`, role: key === "ADM" ? "superadmin" : key === "R" ? "reader" : "author", site_keys: false }).execute();
  // The house's own world is the one the catalogue names for holmes, owned by an author as a world handed over could be; a copy of the same book is not the house's.
  const book = await ingestBook(db, { raw: `${readFileSync("fixtures/books/synthetic-small.txt", "utf8")}\nHouse`, slug: SOURCES.holmes, rightsBasis: "public_domain_us" });
  const address = (await db.selectFrom("block").select("address").where("work_id", "=", book.workId).where("kind", "=", "paragraph").orderBy("position").executeTakeFirstOrThrow()).address!;
  for (const [key, name] of [["house", WORLDS.holmes.name], ["copy", "My copy of the casebook"]] as const) {
    await db.insertInto("world").values({ id: worlds[key], name, owner_id: ids.A }).execute();
    await db.insertInto("world_source").values({ world_id: worlds[key], work_id: book.workId, publication_order: 1, in_world_order: 1 }).execute();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect((await applyEdits(db, worlds[key], [{ kind: "world.profile.set", field: "period", text: "The 1890s.", passages: [] }], actor)).rejected).toEqual([]);
    await material(worlds[key], address);
  }
});

afterAll(async () => {
  if (saved.WORLD_EDITING === undefined) delete process.env.WORLD_EDITING;
  else process.env.WORLD_EDITING = saved.WORLD_EDITING;
  await drop();
});

const materialPage = (worldId: string) => show(() => import("@/app/worlds/[worldId]/material/page"), { params: Promise.resolve({ worldId }), searchParams: Promise.resolve({}) }, 40);
const historyPage = (worldId: string) => show(() => import("@/app/worlds/[worldId]/history/page"), { params: Promise.resolve({ worldId }) }, 40);
const editing = (on: boolean) => void (process.env.WORLD_EDITING = on ? "on" : "off");

describe("who may see what was proposed or put away", () => {
  it("is the superadmin on the house's own worlds, and the superadmin and the owner on any other", async () => {
    editing(true);
    const may = async (who: TestReader | null, worldId: string) => (as(who), mayReviewMaterial(worldId, db));
    for (const who of [viewers.signedOut, viewers.reader, viewers.other, viewers.owner]) expect(await may(who, worlds.house), `${who?.id} on the house`).toBe(false);
    expect(await may(viewers.admin, worlds.house)).toBe(true);
    expect(await may(viewers.owner, worlds.copy)).toBe(true);
    expect(await may(viewers.admin, worlds.copy)).toBe(true);
    for (const who of [viewers.signedOut, viewers.reader, viewers.other]) expect(await may(who, worlds.copy), `${who?.id} on a copy`).toBe(false);
    // Whether the server is read-only changes nothing about who may see.
    editing(false);
    expect(await may(viewers.admin, worlds.house)).toBe(true);
    expect(await may(viewers.owner, worlds.house)).toBe(false);
  });
});

describe("the Material page", () => {
  it("shows a visitor of a read-only server, signed out or a reader, only what the author approved, on the house's world and on any other", async () => {
    editing(false);
    for (const world of [worlds.house, worlds.copy]) {
      for (const who of [viewers.signedOut, viewers.reader, viewers.other]) {
        as(who);
        const text = await materialPage(world);
        for (const words of OPEN_WORDS) expect(text, `${who?.id} on ${world}`).toContain(words);
        for (const words of SECRET_WORDS) expect(text, `${words}: ${who?.id} on ${world}`).not.toContain(words);
      }
    }
  });

  it("shows the author who owns the house's row only what was approved, and no form to review it, and the same author their own world whole", async () => {
    for (const on of [false, true]) {
      editing(on);
      as(viewers.owner);
      const house = await materialPage(worlds.house);
      for (const words of OPEN_WORDS) expect(house).toContain(words);
      for (const words of SECRET_WORDS) expect(house, `${words} (editing ${on})`).not.toContain(words);
      expect(house).not.toContain("situation.edit");
      expect(house).not.toContain("Remove this scene");
    }
    editing(true);
    const copy = await materialPage(worlds.copy);
    for (const words of [...OPEN_WORDS, ...SECRET_WORDS]) expect(copy).toContain(words);
    expect(copy).toContain("situation.edit");
  });

  it("shows the superadmin everything on the house's world, with the forms, whether or not the server is read-only", async () => {
    for (const on of [false, true]) {
      editing(on);
      as(viewers.admin);
      const text = await materialPage(worlds.house);
      for (const words of [...OPEN_WORDS, ...SECRET_WORDS]) expect(text, `${words} (editing ${on})`).toContain(words);
      if (on) expect(text).toContain("situation.edit");
      else expect(text).not.toContain("situation.edit");
    }
  });

  it("is not found by another author when editing is on, as it never was", async () => {
    editing(true);
    as(viewers.other);
    await expect(materialPage(worlds.house)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("History", () => {
  it("tells of what was approved in its words, and of what was proposed or hidden only that it was, to a visitor of a read-only server", async () => {
    editing(false);
    for (const world of [worlds.house, worlds.copy]) {
      as(viewers.signedOut);
      const text = await historyPage(world);
      expect(text).toContain("Approved the recurring scene");
      expect(text).toContain("Open scene");
      expect(text).toContain("Hid a recurring scene");
      expect(text).toContain("Hid a story seed");
      for (const words of PUT_AWAY) expect(text, words).not.toContain(words);
    }
  });
});

describe("the loader the page uses and the readers stories and agents have", () => {
  const names = <T>(rows: [string, T][], pick: (r: T) => string) => rows.map(([, r]) => pick(r)).sort();

  it("gives, without review, the approved records and nothing about the rest, and with it every one", async () => {
    const open = await getReviewed(db, worlds.house, false);
    expect(names(open.situations, (r) => r.name)).toEqual([WORDS.scenes.approved]);
    expect(names(open.seeds, (r) => r.premise)).toEqual([WORDS.seeds.approved]);
    expect(names(open.standings, (r) => r.arc)).toEqual([WORDS.arcs.approved]);
    expect(JSON.stringify([...open.texts.keys(), ...open.labels.keys()])).not.toContain("moment");
    const all = await getReviewed(db, worlds.house, true);
    expect([all.situations.length, all.seeds.length, all.standings.length]).toEqual([3, 3, 3]);
  });

  it("read approved material only, on the house's world as on any other: the showrunner's beats, the planner's seeds, casting's bonds", async () => {
    for (const worldId of [worlds.house, worlds.copy]) {
      const state = await currentState(db, worldId);
      expect(approvedSituations(state).map(([, s]) => s.name)).toEqual([WORDS.scenes.approved]);
      expect(approvedSeeds(state).map(([, s]) => s.premise)).toEqual([WORDS.seeds.approved]);
      expect([...judgedStandings(state).values()].map((s) => s.arc)).toEqual([WORDS.arcs.approved]);
      const seq = await pinFor(db, worldId);
      expect((await worldSituationBeats(db, { worldId, seq })).map((b) => b.name)).toEqual([WORDS.scenes.approved]);
      const casting = await loadCastingMaterial(db, worldId, seq);
      expect((await loadPlannerSeeds(db, worldId, seq, casting)).map((s) => s.premise)).toEqual([WORDS.seeds.approved]);
      const judged = casting.bonds.filter((b) => b.judged).map((b) => [b.from, b.toward, b.moment]);
      expect(judged).toEqual([["Ann", "Ben", WORDS.arcs.approved]]);
    }
  });
});
