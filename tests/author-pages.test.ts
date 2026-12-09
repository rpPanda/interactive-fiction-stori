import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { missingBeforeReady, sourceServable, suggestRating, testOpening } from "@/src/viewer/author";
import { getDivision } from "@/src/viewer/queries";
import { STAGES } from "@/src/builder/job";
import { aboutUsd, carryOnOffer, STEPS, usd } from "@/app/worlds/steps";
import { createTestDb } from "./test-db";

describe("what is missing before a world can be marked ready", () => {
  it("names the page and the rating, in the author's words, until both are chosen", () => {
    expect(missingBeforeReady({ look: false, rating: null })).toBe("Choose the page and a rating first.");
    expect(missingBeforeReady({ look: true, rating: null })).toBe("Choose a rating first.");
    expect(missingBeforeReady({ look: false, rating: "teens" })).toBe("Choose the page first.");
    expect(missingBeforeReady({ look: true, rating: "teens" })).toBeNull();
  });
});

describe("the steps of reading a book, as an author is told them", () => {
  it("cover every stage the runner has exactly once, so none is left out of the page", () => {
    expect(STEPS.flatMap((s) => s.stages).sort()).toEqual([...STAGES].sort());
  });

  it("says a tiny cost as under a cent, never as zero", () => {
    expect([usd(0), usd(0.004), usd(0.08), usd(1)]).toEqual(["under $0.01", "under $0.01", "$0.08", "$1.00"]);
  });

  it("says an estimate as about a sum, but a tiny one only as under a cent", () => {
    expect([aboutUsd(0.004), aboutUsd(0.87)]).toEqual(["under $0.01", "about $0.87"]);
  });
});

describe("carrying a paused build on", () => {
  it("offers an exact new cap above the one it stopped at, with room for what is left", () => {
    expect(carryOnOffer(2, 0.3)).toEqual({ fromCapUsd: 2, toCapUsd: 2.5 });
    expect(carryOnOffer(2, 1.2)).toEqual({ fromCapUsd: 2, toCapUsd: 4 });
    expect(carryOnOffer(0.5, 0)).toEqual({ fromCapUsd: 0.5, toCapUsd: 1 });
    // Never above the ceiling the action refuses past; nothing is offered at the ceiling.
    expect(carryOnOffer(999.8, 1)).toEqual({ fromCapUsd: 999.8, toCapUsd: 1000 });
    expect(carryOnOffer(1000, 1)).toBeNull();
  });
});

describe("the rating suggested from the builder's content note", () => {
  it("reads a mild note that names strong content only to rule it out as for everyone", () => {
    const note =
      "Content is mild overall: there is no graphic violence, explicit sexual content, or strong profanity, and insults are generally restrained. A teenage elopement and its sexual and reputational consequences are discussed indirectly; emotional distress is more prominent.";
    expect(suggestRating(note)).toBe("everyone");
  });

  it("raises it for violence stated plainly, and again for explicit content", () => {
    expect(suggestRating("Murders recur through the book and their violence is described.")).toBe("teens");
    expect(suggestRating("Sexual violence is shown in graphic detail.")).toBe("adults");
    expect(suggestRating(undefined)).toBeNull();
  });
});

describe("the sign-off sheet's data", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    const { workId } = await ingestBook(db, { raw: readFileSync("fixtures/books/synthetic-small.txt", "utf8"), rightsBasis: "public_domain_us" });
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Quell" }).execute();
    await db.insertInto("world_source").values({ world_id: worldId, work_id: workId, publication_order: 1, in_world_order: 1 }).execute();
  });
  afterAll(async () => drop());

  it("shows a book's own text without editing only if it is public domain, never an uploaded manuscript", async () => {
    const raw = readFileSync("fixtures/books/synthetic-small.txt", "utf8");
    const mine = await ingestBook(db, { raw: `${raw}\n`, slug: "my-manuscript", rightsBasis: "uploader_confirmed" });
    const address = (await db.selectFrom("division").select("address").where("work_id", "=", mine.workId).orderBy("position").executeTakeFirstOrThrow()).address;
    const found = await getDivision(db, mine.slug, address.slice(address.indexOf("/") + 1));
    expect(found?.division.rights_basis).toBe("uploader_confirmed");
    expect(sourceServable(found!.division.rights_basis, false)).toBe(false);
    expect(sourceServable(found!.division.rights_basis, true)).toBe(true);
    expect(sourceServable("public_domain_us", false)).toBe(true);
  });

  it("sets the looks in the book's own words until a story has been told, then in that story's opening", async () => {
    const fromBook = await testOpening(db, worldId);
    expect(fromBook?.from).toBe("book");
    expect(fromBook?.paragraphs.length).toBeGreaterThan(0);

    const storyId = randomUUID();
    await db.insertInto("story").values({ id: storyId, world_id: worldId }).execute();
    await db
      .insertInto("story_chapter")
      .values([
        { story_id: storyId, number: 1, branch: "", brief: "{}", title: "The Empty Tray", paragraphs: JSON.stringify(["The clock had just struck.", "She laid the letter down."]), complete: true },
        { story_id: storyId, number: 2, branch: "", brief: "{}", title: "Later", paragraphs: JSON.stringify(["Not this."]), complete: true },
      ])
      .execute();
    expect(await testOpening(db, worldId)).toMatchObject({ from: "story", title: "The Empty Tray", paragraphs: ["The clock had just struck.", "She laid the letter down."] });
  });
});
