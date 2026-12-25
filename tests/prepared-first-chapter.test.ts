// The prepared first chapter a visitor with no account may read (previewOf and preparedFirstChapter, src/story/prepared.ts), against the
// real schema. Only a title on the shelf for everyone, in a world open to the viewer, with its chapter written, is read. Private and
// unlisted-without-key worlds, taken-down worlds, titles the author took off the shelf, asks, a reader's own world's titles, a reader's
// copy and an unwritten title are not. A reader's story is begun with a copy of the chapter only when its protagonist is the title's own.
import { randomUUID } from "node:crypto";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROMANCE_SHORT } from "@/fixtures/stories/romance";
import { PLAN } from "@/fixtures/stories/settlement";
import { PUBLISHED } from "@/lib/published-looks";
import type { Db } from "@/src/db";
import { SHELF_ADULT_ABOUT } from "@/src/story/age";
import { askForTitle } from "@/src/story/ask";
import { PROTAGONIST, startFromTitle } from "@/src/story/pool";
import { preparedFirstChapter, previewOf } from "@/src/story/prepared";
import type { Terms } from "@/src/story/terms";
import { titleSlug } from "@/src/story/titles";
import { applyEdits } from "@/src/world/edits";
import { markReady } from "@/src/world/ready";
import { ensureReaderWorld } from "@/src/world/reader-world";
import { pinFor } from "@/src/world/snapshot";
import { writeTemplate } from "./shelf-fixture";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

const placeholdered = JSON.parse(JSON.stringify(PLAN).split("Hester Dunn").join(PROTAGONIST).split("Hester").join(PROTAGONIST)) as typeof PLAN;

/** A plan as the shelf holds it: its viewpoint is the placeholder, so its story is written as the protagonist. */
const shelfPlan = (title: string, surname: string) => ({
  ...placeholdered,
  title,
  cast: placeholdered.cast.map((c, i) => (i === 2 ? { ...c, name: `Mr. ${surname}` } : c)),
  telling: { mode: "close", viewpoints: [{ name: PROTAGONIST, about: "A typewriter girl at a City shipping office." }], person: "third" },
});

const SENTENCE = `${PROTAGONIST} opened the ledger at nine, and the lamps went out on Brook Street.`;
const SHARE_KEY = "a-share-key-for-the-unlisted-world";
const anonymous = { readerId: null, isAdmin: false, linkKeys: [] as string[] };
const nobodyYet = `anon_${"3".repeat(32)}`;
const owner = `anon_${"1".repeat(32)}`;

describe("the prepared first chapter a visitor with no account may read", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  let open: string;
  let unlisted: string;
  let askNoWorld: string;
  let askOwn: string;
  let copy: string;
  let unwritten: string;

  /** A title on the shelf: a pool row with a whole plan and its template (first chapter and offer) written. */
  async function listed(title: string, surname: string) {
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({ id, world_id: w.worldId, plan: JSON.stringify(shelfPlan(title, surname)), world_seq: await pinFor(db, w.worldId) }).execute();
    await writeTemplate(db, id, SENTENCE);
    return id;
  }

  /** An ask as the engine leaves it: a pool row with taken_at set and a begin key of its own, made for a reader (in their own world, if they have one). */
  async function asked(readerId: string, title: string, surname: string) {
    const key = randomUUID();
    expect(await askForTitle(db, w.worldId, key, Infinity, { readerId, keyOwner: null })).toMatchObject({ ok: true });
    const row = await db.selectFrom("story_plan_pool").select("id").where("begin_key", "=", `ask/${key}`).executeTakeFirstOrThrow();
    await db.updateTable("story_plan_pool").set({ plan: JSON.stringify(shelfPlan(title, surname)), world_seq: await pinFor(db, w.worldId) }).where("id", "=", row.id).execute();
    await writeTemplate(db, row.id, SENTENCE);
    return row.id;
  }

  async function setWorld(patch: { visibility?: string; share_key?: string | null; removed_at?: Date | null }) {
    await db.updateTable("world").set(patch).where("id", "=", w.worldId).execute();
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    const edit = async (...bodies: Parameters<typeof applyEdits>[2]) => expect((await applyEdits(db, w.worldId, bodies, w.actor)).rejected).toEqual([]);
    await edit({ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" });
    await edit({ kind: "world.profile.set", field: "summary", text: "A harbour town and its lamps.", passages: [] });
    await markReady(db, w.worldId, w.actor);
    await setWorld({ visibility: "public" });

    open = await listed("The Lamp Room", "Pargeter");
    unlisted = await listed("The Shut Room", "Harker");
    await edit({ kind: "title.desk.set", planId: unlisted, desk: { status: "unlisted" } });
    askNoWorld = await asked(nobodyYet, "The Open Ask", "Ormerod");
    await ensureReaderWorld(db, owner, w.worldId);
    askOwn = await asked(owner, "The Own Ask", "Pell");
    // A reader's copy of a title: taken when begun, its own begin key, and a plan that only points at the title it copies.
    copy = randomUUID();
    const source = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", open).executeTakeFirstOrThrow();
    await db.insertInto("story_plan_pool").values({ id: copy, world_id: w.worldId, plan: JSON.stringify({ copyOf: open }), taken_at: sql`now()`, story_id: source.story_id, begin_key: randomUUID() }).execute();
    // A title planned and not yet written: no first chapter, so nothing to read.
    unwritten = randomUUID();
    await db.insertInto("story_plan_pool").values({ id: unwritten, world_id: w.worldId, plan: JSON.stringify(shelfPlan("The Unwritten Room", "Vane")), world_seq: await pinFor(db, w.worldId) }).execute();
  });
  afterAll(async () => drop());

  it("reads a title on the shelf, in an open world, with its protagonist as the page reads it elsewhere", async () => {
    const preview = await previewOf(db, titleSlug("The Lamp Room", open), anonymous);
    expect(preview).not.toBeNull();
    expect(preview!.title.planId).toBe(open);
    expect(preview!.paragraphs[0]).toMatch(/^The protagonist opened the ledger/);
    expect(preview!.title.firstSentence).toMatch(/^The protagonist opened the ledger/);
    expect(JSON.stringify(preview)).not.toContain(PROTAGONIST);
    expect(await preparedFirstChapter(db, open)).toEqual(preview!.paragraphs);
  });

  it("follows the world: private, unlisted without its key, and taken down all refuse, and an unlisted world opens with its key", async () => {
    const slug = titleSlug("The Lamp Room", open);
    await setWorld({ visibility: "unlisted", share_key: SHARE_KEY });
    expect(await previewOf(db, slug, anonymous)).toBeNull();
    expect(await previewOf(db, slug, { ...anonymous, linkKeys: ["a-wrong-key"] })).toBeNull();
    expect(await previewOf(db, slug, { ...anonymous, linkKeys: [SHARE_KEY] })).not.toBeNull();

    await setWorld({ visibility: "private" });
    expect(await previewOf(db, slug, anonymous)).toBeNull();
    expect(await previewOf(db, slug, { ...anonymous, linkKeys: [SHARE_KEY] })).toBeNull();

    await setWorld({ visibility: "unlisted", removed_at: new Date() });
    expect(await previewOf(db, slug, { ...anonymous, linkKeys: [SHARE_KEY] })).toBeNull();

    await setWorld({ visibility: "public", share_key: null, removed_at: null });
    expect(await previewOf(db, slug, anonymous)).not.toBeNull();
  });

  it("does not read a title the author took off the shelf, an ask, a reader's own world's title, a reader's copy or an unwritten title", async () => {
    const cases: [string, string, string][] = [
      ["taken off the shelf by the author", "The Shut Room", unlisted],
      ["asked for a reader with no world of their own", "The Open Ask", askNoWorld],
      ["asked for a reader in their own world", "The Own Ask", askOwn],
      ["a reader's copy", "The Lamp Room", copy],
      ["not yet written", "The Unwritten Room", unwritten],
    ];
    for (const [what, title, id] of cases) {
      const slug = titleSlug(title, id);
      expect(await previewOf(db, slug, anonymous), what).toBeNull();
      expect(await previewOf(db, slug, { readerId: nobodyYet, isAdmin: false, linkKeys: [] }), what).toBeNull();
    }
    // The owner of an ask in their own world sees it on their own pages, never as a preview.
    expect(await previewOf(db, titleSlug("The Own Ask", askOwn), { readerId: owner, isAdmin: false, linkKeys: [] })).toBeNull();
    // The row-level read refuses the same rows, by taken_at and reader_world_id.
    expect(await preparedFirstChapter(db, askNoWorld)).toBeNull();
    expect(await preparedFirstChapter(db, askOwn)).toBeNull();
    expect(await preparedFirstChapter(db, copy)).toBeNull();
    expect(await preparedFirstChapter(db, unwritten)).toBeNull();
  });

  /** A listed title whose first chapter is the given paragraphs (the template's first paragraph is replaced). */
  async function withChapter(title: string, paragraphs: string[]) {
    const id = await listed(title, "Quill");
    const row = await db.selectFrom("story_plan_pool").select("story_id").where("id", "=", id).executeTakeFirstOrThrow();
    await db.updateTable("story_chapter").set({ paragraphs: JSON.stringify(paragraphs) }).where("story_id", "=", row.story_id).where("number", "=", 1).execute();
    return id;
  }

  it("reads an opening that shows a reveal as the protagonist comes upon it, as chapter one may", async () => {
    const reveal = placeholdered.threads[0].reveals[0].text;
    const id = await withChapter("The Plain Opening", [SENTENCE, `${reveal} She put the paper back in the drawer, and said nothing.`, "The rain came on before supper."]);
    expect(await previewOf(db, titleSlug("The Plain Opening", id), anonymous)).not.toBeNull();
    expect(await preparedFirstChapter(db, id)).not.toBeNull();
  });

  it("withholds a chapter that shows a fixed secret, a reveal's meaning or later material, and fails closed", async () => {
    const thread = placeholdered.threads[0];
    const leaks: Record<string, string> = {
      "a clue's secret detail": thread.answer.details[0].text,
      "what a reveal means": thread.reveals[0].meaning,
      "a beat from a later chapter": placeholdered.acts[1].beats[0],
      "a choice's outcome": placeholdered.actions[0].outcome,
    };
    let n = 0;
    for (const [what, leak] of Object.entries(leaks)) {
      n++;
      const title = `The Screened Room ${n}`;
      const id = await withChapter(title, [SENTENCE, `She read it twice, and then she read the line again. ${leak} The lamps were lit.`]);
      expect(await previewOf(db, titleSlug(title, id), anonymous), what).toBeNull();
      expect(await preparedFirstChapter(db, id), what).toBeNull();
    }
  });

  it("reads nothing for a slug that names no title", async () => {
    expect(await previewOf(db, "no-such-title-00000000", anonymous)).toBeNull();
  });
});

describe("the prepared first chapter a reader's story is begun with", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let w: Awaited<ReturnType<typeof buildWorld>>;
  let pronounced: string;
  let romance: string;

  /** A title on the shelf: a pool row with this plan and its template (first chapter and offer) written. */
  async function shelve(plan: unknown) {
    const id = randomUUID();
    await db.insertInto("story_plan_pool").values({ id, world_id: w.worldId, plan: JSON.stringify(plan), world_seq: await pinFor(db, w.worldId) }).execute();
    await writeTemplate(db, id, SENTENCE);
    return id;
  }

  /** Whether a story begun from the title on these terms is given a copy of its prepared first chapter, not a fresh one. */
  async function copiesFirstChapter(planId: string, terms: Terms) {
    const started = await startFromTitle(db, planId, terms, randomUUID());
    if (!("storyId" in started)) throw new Error(`the title did not begin: ${started.none}`);
    const chapter = await db.selectFrom("story_chapter").select("number").where("story_id", "=", started.storyId).where("number", "=", 1).executeTakeFirst();
    return chapter !== undefined;
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    w = await buildWorld(db);
    await applyEdits(db, w.worldId, [{ kind: "look.set", look: PUBLISHED[Object.keys(PUBLISHED)[0] as keyof typeof PUBLISHED], source: "published" }], w.actor);
    await markReady(db, w.worldId, w.actor);
    const shelfTelling = (about: string) => ({ mode: "close", viewpoints: [{ name: "Agnes Pell", about }], person: "third" });
    pronounced = await shelve({ ...shelfPlan("The Pronoun Room", "Quill"), telling: shelfTelling("A typewriter girl at a City shipping office."), hero: { pronouns: "she/her" } });
    const romancePlan = JSON.parse(JSON.stringify(ROMANCE_SHORT).split("Harriet Long").join(PROTAGONIST).split("Harriet").join(PROTAGONIST));
    romance = await shelve({ ...romancePlan, title: "The Assembly Room", telling: shelfTelling(SHELF_ADULT_ABOUT) });
  });
  afterAll(async () => drop());

  it("copies the prepared first chapter to a reader who chose the plan's pronouns or none, and not to one who chose others", async () => {
    expect(await copiesFirstChapter(pronounced, {}), "a reader who chose nothing").toBe(true);
    expect(await copiesFirstChapter(pronounced, { protagonistPronouns: "she" }), "a reader who chose the plan's pronouns").toBe(true);
    expect(await copiesFirstChapter(pronounced, { protagonistPronouns: "he" }), "a reader who chose other pronouns").toBe(false);
  });

  it("does not copy the prepared first chapter to a reader whose own description of an adult protagonist took effect", async () => {
    expect(await copiesFirstChapter(romance, {}), "a reader who chose nothing, in an adult-only genre").toBe(true);
    expect(await copiesFirstChapter(romance, { protagonistAbout: "I am 23 years old." }), "a reader whose own description took effect").toBe(false);
  });
});
