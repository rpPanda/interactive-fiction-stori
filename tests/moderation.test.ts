// The superadmin's report list and world takedown (app/admin/reports, src/publishing/moderation.ts): who may act, what a takedown
// changes and leaves alone, and that each change is attributed in moderation_action. Server actions are called as functions.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PUBLISHED } from "@/lib/published-looks";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { confirmRights } from "@/src/publishing/rights";
import { newShareKey, worldAccess, type Viewer } from "@/src/publishing/visibility";
import { applyEdits } from "@/src/world/edits";
import { markReady, setRating } from "@/src/world/ready";
import { createTestDb } from "./test-db";

const mocked = vi.hoisted(() => ({ reader: null as unknown }));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("@/src/identity/reader", () => ({ currentReader: async () => mocked.reader }));

const actor = "author:test";
const look = Object.values(PUBLISHED)[0];
const ids = { admin: "userAdmin", owner: "userOwner", other: "userOther", reader: "userReader" };
const user = (id: string, isSuperadmin = false) => ({ id, kind: "user", isSuperadmin, isAuthor: isSuperadmin || id === ids.owner || id === ids.other, canBuildOnSiteKeys: false });

let db: Db;
let drop: () => Promise<void>;
let world: string;
let report: string;

const as = (who: keyof typeof ids | "signed out") => {
  mocked.reader = who === "signed out" ? null : user(ids[who], who === "admin");
};
const formWith = (id: string) => {
  const form = new FormData();
  form.set("id", id);
  return form;
};
/** The form the takedown's own checkbox sends: the whole-world scope, confirmed. */
const wholeWorld = (id: string) => {
  const form = formWith(id);
  form.set("scope", "whole-world");
  form.set("confirm", "yes");
  return form;
};
const worldRow = (id: string) => db.selectFrom("world").select(["visibility", "removed_at", "removed_by"]).where("id", "=", id).executeTakeFirstOrThrow();
const auditFor = (worldId: string) => db.selectFrom("moderation_action").select(["action", "scope", "actor_id", "report_id", "story_id"]).where("world_id", "=", worldId).orderBy("created_at").execute();

/** A world-level report, as a row (no reader files these today; the list and takedown must still handle them). */
const reportWorld = async (worldId: string) => {
  const id = randomUUID();
  await db.insertInto("report").values({ id, world_id: worldId, reason: "rights", note: "Not theirs to share.", reporter_id: ids.reader }).execute();
  return id;
};

/** A reader's report on a shared edition, filed through the real path (reportStory), and the report's id. */
const storyReport = async (worldId: string, note = "Not theirs to share.") => {
  const { reportStory } = await import("@/src/publishing/stories");
  const { newShareKey } = await import("@/src/publishing/visibility");
  const storyId = randomUUID();
  await db.insertInto("story").values({ id: storyId, world_id: worldId, reader_id: ids.reader, visibility: "public", public_id: newShareKey() }).execute();
  const story = await db.selectFrom("story").innerJoin("world", "world.id", "story.world_id").select(["story.id", "story.world_id", "story.reader_id", "story.visibility", "story.public_id", "story.published_at", "story.removed_at", "story.removed_by", "world.name", "world.owner_id", "world.visibility as world_visibility", "world.share_key", "world.removed_at as world_removed_at"]).where("story.id", "=", storyId).executeTakeFirstOrThrow();
  const gated = {
    ...story,
    visibility: story.visibility as "public",
    world: { id: story.world_id, name: story.name, owner_id: story.owner_id, visibility: story.world_visibility as "public", share_key: story.share_key, removed_at: story.world_removed_at },
  };
  const done = await reportStory(db, ids.reader, gated, "harmful", note);
  expect(done).toEqual({ ok: true });
  return (await db.selectFrom("report").select("id").where("story_id", "=", storyId).where("resolved_at", "is", null).executeTakeFirstOrThrow()).id;
};

beforeAll(async () => {
  ({ db, drop } = await createTestDb());
  (globalThis as { storyDb?: Db; viewerDb?: Db }).storyDb = db;
  (globalThis as { storyDb?: Db; viewerDb?: Db }).viewerDb = db;
  process.env.WORLD_EDITING = "on";
  for (const [key, id] of Object.entries(ids)) {
    const role = key === "admin" ? "superadmin" : key === "reader" ? "reader" : "author";
    await db.insertInto("auth_user").values({ id, name: key, email: `${key}@example.com`, role, site_keys: false }).execute();
  }
  const { workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), slug: "moderated-book", rightsBasis: "public_domain_us" });
  await confirmRights(db, workId, "public_domain_us", ids.owner);
  world = randomUUID();
  await db.insertInto("world").values({ id: world, name: "Reported", owner_id: ids.owner, visibility: "public" }).execute();
  await db.insertInto("world_source").values({ world_id: world, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  await applyEdits(db, world, [{ kind: "look.set", look, source: "published" }], actor);
  await setRating(db, world, "teens", actor);
  await markReady(db, world, actor);
  report = await storyReport(world);
});

afterAll(async () => drop());

describe("the report list and world takedown", () => {
  it("is the superadmin's alone: every other visitor is refused, and the world and its report are unchanged", async () => {
    const { takeDownReportedWorld, dismiss, bringBackWorld } = await import("@/app/admin/reports/actions");
    for (const who of ["owner", "other", "reader", "signed out"] as const) {
      as(who);
      expect(await takeDownReportedWorld(null, formWith(report))).toEqual({ error: expect.any(String) });
      expect(await dismiss(null, formWith(report))).toEqual({ error: expect.any(String) });
      expect(await bringBackWorld(null, formWith(world))).toEqual({ error: expect.any(String) });
    }
    expect(await worldRow(world)).toMatchObject({ removed_at: null, removed_by: null });
    expect((await db.selectFrom("report").select("resolved_at").where("id", "=", report).executeTakeFirstOrThrow()).resolved_at).toBeNull();
    expect(await auditFor(world)).toEqual([]);
  });

  it("refuses a report or world id that is not one, and a missing one, as the same sentence", async () => {
    const { takeDownReportedWorld } = await import("@/app/admin/reports/actions");
    as("admin");
    expect(await takeDownReportedWorld(null, wholeWorld("not-an-id"))).toEqual({ error: "That is not here any more: reload the page." });
    expect(await takeDownReportedWorld(null, wholeWorld(randomUUID()))).toEqual({ error: "That report is already settled." });
    expect(await worldRow(world)).toMatchObject({ removed_at: null });
  });

  it("takes nothing down without the whole-world scope and its confirmation, even from the superadmin, and says what it would close", async () => {
    const { takeDownReportedWorld } = await import("@/app/admin/reports/actions");
    as("admin");
    const bare = formWith(report);
    expect(await takeDownReportedWorld(null, bare)).toEqual({ error: expect.stringMatching(/whole world/) });
    const unticked = formWith(report);
    unticked.set("scope", "whole-world");
    expect(await takeDownReportedWorld(null, unticked)).toEqual({ error: expect.stringMatching(/whole world/) });
    expect(await worldRow(world)).toMatchObject({ removed_at: null });
    expect((await db.selectFrom("report").select("resolved_at").where("id", "=", report).executeTakeFirstOrThrow()).resolved_at).toBeNull();
  });

  it("takes a reported world down: closed to readers at once, its report settled by the superadmin, and attributed in the audit", async () => {
    const { takeDownReportedWorld } = await import("@/app/admin/reports/actions");
    as("admin");
    expect(await takeDownReportedWorld(null, wholeWorld(report))).toMatchObject({ done: expect.any(String) });

    const down = await worldRow(world);
    expect(down.removed_at).toBeInstanceOf(Date);
    expect(down.removed_by).toBe(ids.admin);
    expect(down.visibility).toBe("public");
    const settled = await db.selectFrom("report").select(["resolved_by", "resolution"]).where("id", "=", report).executeTakeFirstOrThrow();
    expect(settled).toEqual({ resolved_by: ids.admin, resolution: "taken_down" });
    const reported = await db.selectFrom("report").select("story_id").where("id", "=", report).executeTakeFirstOrThrow();
    expect(await auditFor(world)).toEqual([{ action: "takedown", scope: "world", actor_id: ids.admin, report_id: report, story_id: reported.story_id }]);
    expect(await db.selectFrom("story").select("removed_at").where("world_id", "=", world).execute()).toEqual([{ removed_at: null }]);

    const gate = { owner_id: ids.owner, visibility: "public" as const, share_key: null, removed_at: down.removed_at };
    const viewer = (readerId: string | null, isAdmin = false): Viewer => ({ readerId, isAdmin, linkKeys: [] });
    expect(worldAccess(viewer("someone-else"), gate)).toBeNull();
    expect(worldAccess(viewer(null), gate)).toBeNull();
    expect(worldAccess(viewer(ids.owner), gate)).toBe("owner");
    expect(worldAccess(viewer(ids.admin, true), gate)).toBe("admin");
  });

  it("changes nothing when the world is already down, and writes no second record", async () => {
    const { takeDownReportedWorld } = await import("@/app/admin/reports/actions");
    const again = await storyReport(world, "A second report on the same world.");
    as("admin");
    expect(await takeDownReportedWorld(null, wholeWorld(again))).toEqual({ error: "This world is already taken down." });
    expect(await auditFor(world)).toHaveLength(1);
    expect((await db.selectFrom("report").select("resolved_at").where("id", "=", again).executeTakeFirstOrThrow()).resolved_at).toBeNull();
  });

  it("dismisses a report with no change to the world, and records the superadmin as the one who dismissed it", async () => {
    const { dismiss } = await import("@/app/admin/reports/actions");
    const other = await db.insertInto("world").values({ id: randomUUID(), name: "Dismissed", owner_id: ids.owner, visibility: "public" }).returning("id").executeTakeFirstOrThrow();
    const dismissable = await reportWorld(other.id);
    as("admin");
    expect(await dismiss(null, formWith(dismissable))).toEqual({ done: "Dismissed." });
    expect(await worldRow(other.id)).toMatchObject({ visibility: "public", removed_at: null });
    const closed = await db.selectFrom("report").select(["resolved_by", "resolution"]).where("id", "=", dismissable).executeTakeFirstOrThrow();
    expect(closed).toEqual({ resolved_by: ids.admin, resolution: "dismissed" });
    expect(await auditFor(other.id)).toEqual([{ action: "dismiss", scope: "report", actor_id: ids.admin, report_id: dismissable, story_id: null }]);
  });

  it("brings a taken-down world back as it was, for the superadmin only, and leaves a record", async () => {
    const { bringBackWorld } = await import("@/app/admin/reports/actions");
    as("owner");
    expect(await bringBackWorld(null, formWith(world))).toEqual({ error: expect.any(String) });
    expect((await worldRow(world)).removed_at).toBeInstanceOf(Date);
    as("admin");
    expect(await bringBackWorld(null, formWith(world))).toEqual({ done: "Brought back, as it was." });
    expect(await worldRow(world)).toMatchObject({ visibility: "public", removed_at: null, removed_by: null });
    expect((await auditFor(world)).map((a) => a.action)).toEqual(["takedown", "restore"]);
    expect(await bringBackWorld(null, formWith(world))).toEqual({ error: "This world is not taken down." });
  });

  it("leaves other open reports on the world's stories open: the takedown settles the report it was taken down from", async () => {
    const { takeDownReportedWorld } = await import("@/app/admin/reports/actions");
    const elsewhere = await db.insertInto("world").values({ id: randomUUID(), name: "Two reports", owner_id: ids.owner, visibility: "public" }).returning("id").executeTakeFirstOrThrow();
    const first = await storyReport(elsewhere.id, "First.");
    const second = await storyReport(elsewhere.id, "Second.");
    as("admin");
    expect(await takeDownReportedWorld(null, wholeWorld(first))).toMatchObject({ done: expect.any(String) });
    const open = await db.selectFrom("report").select(["id", "resolution"]).where("id", "in", [first, second]).orderBy("created_at").execute();
    expect(open).toEqual([
      { id: first, resolution: "taken_down" },
      { id: second, resolution: null },
    ]);
  });
});

describe("the rights record's invariants", () => {
  it("keeps a book's confirmation when the account that confirmed it is deleted (0045: erasure keeps the rights record)", async () => {
    const confirmer = "userConfirmer";
    await db.insertInto("auth_user").values({ id: confirmer, name: "confirmer", email: "confirmer@example.com", role: "author", site_keys: false }).execute();
    const { workId } = await ingestBook(db, { raw: `${readFileSync("fixtures/books/synthetic-small.txt", "utf8")}\nconfirmer`, slug: "confirmed-by-deleted", rightsBasis: "uploader_confirmed" });
    await confirmRights(db, workId, "wrote_it", confirmer);
    await db.deleteFrom("auth_user").where("id", "=", confirmer).execute();
    const work = await db.selectFrom("work").select(["rights_confirmed_by", "rights_confirmed_at"]).where("id", "=", workId).executeTakeFirstOrThrow();
    expect(work.rights_confirmed_by).toBe(confirmer);
    expect(work.rights_confirmed_at).not.toBeNull();
  });

  it("refuses a book with no confirmation joining a world open to others, and allows it into a private one", async () => {
    const { workId } = await ingestBook(db, { raw: `${readFileSync("fixtures/books/synthetic-small.txt", "utf8")}\nunjoined`, slug: "unjoined", rightsBasis: "uploader_confirmed" });
    const openWorld = await db.insertInto("world").values({ id: randomUUID(), name: "Open", owner_id: ids.owner, visibility: "unlisted" }).returning("id").executeTakeFirstOrThrow();
    const privateWorld = await db.insertInto("world").values({ id: randomUUID(), name: "Private", owner_id: ids.owner }).returning("id").executeTakeFirstOrThrow();
    await expect(db.insertInto("world_source").values({ world_id: openWorld.id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute()).rejects.toThrow(/not confirmed/);
    await db.insertInto("world_source").values({ world_id: privateWorld.id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  });

  it("holds every writer to the rule, including one that does not know it: opening is refused, closing and moderation are not", async () => {
    const { workId } = await ingestBook(db, { raw: `${readFileSync("fixtures/books/synthetic-small.txt", "utf8")}\nguarded`, slug: "guarded", rightsBasis: "uploader_confirmed" });
    const id = randomUUID();
    await db.insertInto("world").values({ id, name: "Guarded", owner_id: ids.owner }).execute();
    await db.insertInto("world_source").values({ world_id: id, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
    await expect(db.updateTable("world").set({ visibility: "unlisted" }).where("id", "=", id).execute()).rejects.toThrow(/rights to every book/);
    await expect(db.updateTable("world").set({ visibility: "public", share_key: newShareKey() }).where("id", "=", id).execute()).rejects.toThrow(/rights to every book/);
    expect((await worldRow(id)).visibility).toBe("private");

    await db.updateTable("world").set({ removed_at: new Date(), removed_by: ids.admin }).where("id", "=", id).execute();
    await db.updateTable("world").set({ removed_at: null, removed_by: null }).where("id", "=", id).execute();
    await db.updateTable("world").set({ visibility: "private" }).where("id", "=", id).execute();

    await confirmRights(db, workId, "wrote_it", ids.owner);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", id).execute();
    expect((await worldRow(id)).visibility).toBe("public");
  });
});
