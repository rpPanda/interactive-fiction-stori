// A title planned from a reader's own world is that reader's alone: found by its slug, begun from, and counted among a world's recent
// plans by them and no one else. To anyone else it is as good as missing. A title planned for a reader with no world of their own is
// open by its slug as ever.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { askForTitle } from "@/src/story/ask";
import { PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { recentPlans } from "@/src/story/recent";
import { findTitle, titleBySlug, titleSlug, titlesInWorld } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { ensureReaderWorld, moveReaderWorlds } from "@/src/world/reader-world";
import { pinFor } from "@/src/world/snapshot";
import { createTestDb } from "./test-db";
import { writeTemplate } from "./shelf-fixture";
import { buildWorld } from "./world-fixture";

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;
const planned = (title: string, surname: string) => ({
  ...placeholdered,
  title,
  cast: placeholdered.cast.map((c, i) => (i === 2 ? { ...c, name: `Mr. ${surname}` } : c)),
  telling: { mode: "close", viewpoints: [{ name: "Agnes Pell", about: "A typewriter girl at a City shipping office." }], person: "third" },
});

describe("a title planned from a reader's own world", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  const owner = `anon_${"1".repeat(32)}`;
  const other = `anon_${"2".repeat(32)}`;
  const nobodyYet = `anon_${"3".repeat(32)}`;
  let privateId: string;
  let publicId: string;
  let privateSlug: string;
  let publicSlug: string;

  /** A reader's ask, planned and written into a title as the engine leaves it: the pool row of the ask, its template story written. */
  async function asked(readerId: string, title: string, surname: string) {
    const key = randomUUID();
    expect(await askForTitle(db, w.worldId, key, Infinity, { readerId, keyOwner: null })).toMatchObject({ ok: true });
    const row = await db.selectFrom("story_plan_pool").select(["id", "reader_world_id"]).where("begin_key", "=", `ask/${key}`).executeTakeFirstOrThrow();
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(planned(title, surname)), world_seq: await pinFor(db, w.worldId) }).where("id", "=", row.id).execute();
    await writeTemplate(db, row.id);
    return row;
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, w.worldId, bodies, w.actor)).rejected).toEqual([]);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, w.worldId, w.actor);
    await db.updateTable("world").set({ visibility: "public" }).where("id", "=", w.worldId).execute();

    // The owner has a world of their own here; the other reader has begun nothing.
    const mine = await ensureReaderWorld(db, owner, w.worldId);
    const secret = await asked(owner, "The Private One", "Ormerod");
    expect(secret.reader_world_id).toBe(mine.id);
    privateId = secret.id;
    privateSlug = titleSlug("The Private One", privateId);
    const open = await asked(nobodyYet, "The Open One", "Pargeter");
    expect(open.reader_world_id).toBeNull();
    publicId = open.id;
    publicSlug = titleSlug("The Open One", publicId);
  });
  afterAll(async () => drop());

  it("is found by its owner, by the engine, and by no one else, who get what a missing title gets", async () => {
    const missing = await findTitle(db, "no-such-title-00000000");
    expect(await findTitle(db, privateSlug, { readerId: owner })).toMatchObject({ ok: true, title: { planId: privateId } });
    expect(await findTitle(db, privateSlug, "engine")).toMatchObject({ ok: true });
    for (const who of [{ readerId: other }, { readerId: null }, undefined]) {
      expect(await findTitle(db, privateSlug, who)).toEqual(missing);
      expect(await titleBySlug(db, privateSlug, who)).toBeNull();
    }
    // A title planned for a reader with no world of their own opens by its slug, as asked titles always did.
    expect(await findTitle(db, publicSlug)).toMatchObject({ ok: true });
    expect(await findTitle(db, publicSlug, { readerId: other })).toMatchObject({ ok: true });
  });

  it("cannot be begun, cloned or read into a story by another reader; its owner can", async () => {
    const stories = async () => Number((await db.selectFrom("story").select((eb) => eb.fn.countAll<string>().as("n")).executeTakeFirstOrThrow()).n);
    const before = await stories();
    for (const readerId of [other, null]) {
      expect(await startFromTitle(db, privateId, { tone: "tense" }, randomUUID(), Infinity, { readerId, keyOwner: null })).toEqual({ none: "gone" });
    }
    expect(await stories()).toBe(before);
    expect(await startFromTitle(db, privateId, { tone: "tense" }, randomUUID(), Infinity, { readerId: owner, keyOwner: null })).toMatchObject({ fresh: true });
    expect(await stories()).toBe(before + 1);
    // The title nobody owns is begun by anyone.
    expect(await startFromTitle(db, publicId, { tone: "tense" }, randomUUID(), Infinity, { readerId: other, keyOwner: null })).toMatchObject({ fresh: true });
  });

  it("is not among the recent plans of another reader's planning, but is among its owner's", async () => {
    const titles = async (reader?: string | null) => (await recentPlans(db, w.worldId, undefined, reader)).map((p) => p.title);
    expect(await titles()).toContain("The Open One");
    expect(await titles()).not.toContain("The Private One");
    expect(await titles(other)).not.toContain("The Private One");
    expect(await titles(owner)).toEqual(expect.arrayContaining(["The Private One", "The Open One"]));
    // Nor are the people it invented counted against what another reader's plan may name.
    const used = (await recentPlans(db, w.worldId)).flatMap((p) => p.invented);
    expect(used.join(" ")).not.toContain("Ormerod");
  });

  it("is on no shelf, even when its row is left unclaimed, and follows its reader to their account at sign-in", async () => {
    const strayId = randomUUID();
    const mine = (await db.selectFrom("reader_world").select("id").where("reader_id", "=", owner).executeTakeFirstOrThrow()).id;
    await db.insertInto("story_plan_pool").values({ id: strayId, world_id: w.worldId, plan: JSON.stringify(planned("Left Unclaimed", "Quillfeather")), world_seq: await pinFor(db, w.worldId), reader_world_id: mine }).execute();
    await writeTemplate(db, strayId);
    expect((await titlesInWorld(db, w.worldId)).map((t) => t.title)).not.toContain("Left Unclaimed");

    const user = `user_${randomUUID()}`;
    await db.transaction().execute((trx) => moveReaderWorlds(trx, owner, user));
    expect(await findTitle(db, privateSlug, { readerId: user })).toMatchObject({ ok: true });
    expect(await findTitle(db, privateSlug, { readerId: owner })).toEqual({ ok: false, reason: "no-title" });
  });
});
