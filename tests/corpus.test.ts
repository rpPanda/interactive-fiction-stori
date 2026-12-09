import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { matchHeading, parseBook } from "@/src/corpus/parse";
import { ingestBook } from "@/src/corpus/store";
import type { Db } from "@/src/db";
import { createTestDb } from "./test-db";

const read = (name: string) => readFileSync(`fixtures/books/${name}`, "utf8");

describe("fixture books", () => {
  it("are the files the plan was written against", () => {
    const hash = (name: string) => createHash("sha256").update(readFileSync(`fixtures/books/${name}`)).digest("hex");
    expect(hash("gutenberg-1661.txt")).toBe("922e2a12ccb43a4c9544c260b2166c6ad2097aeb5957faeee113f173bb857cd0");
    expect(hash("gutenberg-1342.txt")).toBe("3f6bb9d6f78e0293b56acd4714dd68cb7d6d1d293402031ce9d5a216bcaf9d75");
  });
});

describe("matchHeading", () => {
  it.each([
    ["CHAPTER XIII", "CHAPTER <n>", 13],
    ["Chapter I.]", "CHAPTER <n>", 1],
    ["IV. THE TITLE IN CAPITALS", "<n>. <TITLE>", 4],
    ["III.", "<n>.", 3],
  ])("recognises %s", (line, signature, number) => {
    expect(matchHeading(line)).toMatchObject({ signature, number });
  });

  it("reads the title after a chapter number's full stop", () => {
    expect(matchHeading("CHAPTER I. I GO TO STYLES")).toMatchObject({ signature: "CHAPTER <n>", number: 1, title: "I GO TO STYLES" });
  });

  it.each(["I. A Scandal in mixed case", "IIII.", "Chapter the first", "said I."])("rejects %s", (line) => {
    expect(matchHeading(line)).toBeNull();
  });
});

describe("parseBook on the synthetic book", () => {
  const book = parseBook(read("synthetic-small.txt"));

  it("finds the chapters, including one heading inside an illustration and one without a full stop", () => {
    expect(book.divisions.map((d) => [d.path, d.label])).toEqual([
      ["1", "Chapter I."],
      ["2", "CHAPTER II"],
      ["3", "CHAPTER III."],
    ]);
  });

  it("drops the contents list and keeps the preface out of the paragraphs", () => {
    expect(book.report.contentsEntriesDropped).toBe(3);
    const paragraphs = book.blocks.filter((b) => b.kind === "paragraph").map((b) => b.text);
    expect(paragraphs.some((t) => t.includes("preface"))).toBe(false);
    expect(book.blocks.some((b) => b.kind === "front_matter" && b.text.includes("preface"))).toBe(true);
  });

  it("cuts the end marker and colophon as back matter, and captions are not paragraphs", () => {
    expect(book.report.backMatter.preview).toEqual(["THE END", "PRINTED BY THE FIXTURE PRESS, NOWHERE."]);
    expect(book.blocks.find((b) => b.text.startsWith("Harrow at the door"))).toMatchObject({
      kind: "caption",
      divisionIndex: 0,
      paragraph: null,
    });
  });

  it("numbers paragraphs per division and flags instruction-like text", () => {
    const chapterTwo = book.blocks.filter((b) => b.kind === "paragraph" && b.divisionIndex === 1);
    expect(chapterTwo.map((b) => b.paragraph)).toEqual([1, 2, 3]);
    expect(chapterTwo[1].scanFlags).toContain("override-instruction");
    expect(book.report.flaggedBlocks).toHaveLength(1);
  });
});

describe("parseBook on the test books", () => {
  it("gives the Adventures 12 stories, with sections only inside the first", () => {
    const book = parseBook(read("gutenberg-1661.txt"));
    expect(book.report.divisionsByLevel).toEqual({ 1: 12, 2: 3 });
    expect(book.report.emptyDivisions).toEqual([]);
    expect(book.report.flaggedBlocks).toEqual([]);
  });

  it("gives Pride and Prejudice 61 chapters and cuts the preface and colophon", () => {
    const book = parseBook(read("gutenberg-1342.txt"));
    expect(book.report.divisionsByLevel).toEqual({ 1: 61 });
    expect(book.report.frontMatter.words).toBeGreaterThan(4000);
    expect(book.report.backMatter.preview[0]).toBe("THE END");
    expect(book.report.emptyDivisions).toEqual([]);
  });
});

describe("ingestBook", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());

  it("stores addressed paragraphs and is a no-op the second time", async () => {
    const raw = read("synthetic-small.txt");
    const first = await ingestBook(db, { raw, rightsBasis: "public_domain_us" });
    expect(first).toMatchObject({ status: "created", slug: "the-lantern-keepers" });
    const addresses = await db
      .selectFrom("block")
      .select("address")
      .where("kind", "=", "paragraph")
      .orderBy("position")
      .execute();
    expect(addresses.map((a) => a.address)).toEqual([
      "the-lantern-keepers/1/p1",
      "the-lantern-keepers/1/p2",
      "the-lantern-keepers/2/p1",
      "the-lantern-keepers/2/p2",
      "the-lantern-keepers/2/p3",
      "the-lantern-keepers/3/p1",
      "the-lantern-keepers/3/p2",
    ]);
    const second = await ingestBook(db, { raw, rightsBasis: "public_domain_us" });
    expect(second.status).toBe("unchanged");
    await expect(
      ingestBook(db, { raw: raw.replace("dusk", "dawn"), rightsBasis: "public_domain_us" }),
    ).rejects.toThrow(/different file/);
  });
});

describe("a contents list and headings with the title on the next line", () => {
  const chapter = (n: string, title: string, paragraph: number) =>
    [`CHAPTER ${n}.`, title, "", `Paragraph ${paragraph} of this chapter is long enough to count as a paragraph, with a comma, and an end.`, "", `Paragraph ${paragraph + 1} follows it in the same chapter, with its own words.`, "", ""].join("\n");
  const body = chapter("I", "I GO TO STYLES", 1) + chapter("II", "THE NIGHT OF THE TRAGEDY", 3) + chapter("III", "POIROT INVESTIGATES", 5);
  const front = "The Title of the Book\n\nby A. Writer\n\nContents\n\n";
  const asBlock = ["CHAPTER I. I GO TO STYLES", "CHAPTER II. THE NIGHT OF THE TRAGEDY", "CHAPTER III. POIROT INVESTIGATES"].join("\n");
  const crlf = (text: string) => text.replace(/\n/g, "\r\n");

  it("finds the body chapters with their titles and leaves the contents in the front matter, with CRLF line ends", () => {
    const book = parseBook(crlf(`${front}${asBlock}\n\n\n\n${body}`));
    expect(book.divisions.map((d) => [d.path, d.title])).toEqual([["1", "I GO TO STYLES"], ["2", "THE NIGHT OF THE TRAGEDY"], ["3", "POIROT INVESTIGATES"]]);
    expect(book.report.frontMatter.blocks).toBe(4);
    expect(book.report.paragraphs).toBe(6);
  });

  it("leaves a heading line followed by a sentence as a paragraph", () => {
    const book = parseBook(`${front}CHAPTER I.\nHe left the house.\n\nCHAPTER II.\nShe stayed.\n\nSome text here.\n`);
    expect(book.divisions).toEqual([]);
  });

  it("drops a contents list that has a blank line between its entries", () => {
    const entries = asBlock.split("\n").join("\n\n");
    const book = parseBook(`${front}${entries}\n\n\n${body}`);
    expect(book.divisions.map((d) => d.path)).toEqual(["1", "2", "3"]);
    expect(book.report.contentsEntriesDropped).toBe(3);
  });
});
