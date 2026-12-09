import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseBook, sha256 } from "@/src/corpus/parse";
import { ingestUpload, rightsBasisOf, suggestFromUpload, type UploadFile } from "@/src/corpus/upload";
import type { Db } from "@/src/db";
import { createTestDb } from "./test-db";

const para = (n: number) => `Paragraph ${n} of the story has enough words in it to count as a paragraph, with a comma, and an end.`;

const MARKDOWN = `---
title: The Lamp
author: A. Writer
---

# The Lamp

*A story in three chapters*

## Chapter 1: Dusk

The **old** man lit the [lamp](http://example.test/lamp) and said "hello". ![a picture](x.png)

> A quoted line, kept.

* * *

${para(2)}

## Chapter 2: Night

Second chapter with an _emphasised_ word and a \`code\` word.

- first item
- second item

Chapter 3: Dawn
---------------

Third chapter, under an underlined heading.
`;

const TEXT = ["A Small Book", "by Some Author", "", ...["I", "II", "III"].flatMap((n, i) => [`CHAPTER ${n}.`, "", para(i * 2 + 1), "", para(i * 2 + 2), ""])].join("\n");

const file = (name: string, content: string | Uint8Array): UploadFile => ({ name, content });

describe("Markdown and plain text divide into chapters", () => {
  it("reads # headings as divisions and keeps markup out of the corpus", () => {
    const book = parseBook(MARKDOWN, "markdown");
    expect(book.meta).toMatchObject({ title: "The Lamp", author: "A. Writer" });
    expect(book.divisions.map((d) => [d.level, d.label])).toEqual([
      [1, "Chapter 1: Dusk"],
      [1, "Chapter 2: Night"],
      [1, "Chapter 3: Dawn"],
    ]);
    const text = book.blocks.map((b) => b.text).join("\n");
    expect(text).not.toMatch(/[#*_`[\]]/);
    expect(text).toContain("The old man lit the lamp and said \"hello\".");
    expect(text).toContain("Second chapter with an emphasised word and a code word.");
    expect(book.blocks.filter((b) => b.kind === "front_matter").map((b) => b.text)).toEqual(["The Lamp", "A story in three chapters"]);
    expect(book.blocks.filter((b) => b.kind === "paragraph" && b.divisionIndex === 1).map((b) => b.text)).toContain("first item");
  });

  it("divides a part and its chapters when two depths are used, and leaves a single book title out", () => {
    const md = `# Book\n\n## Part One\n\n### Chapter 1\n\n${para(1)}\n\n### Chapter 2\n\n${para(2)}\n\n## Part Two\n\n### Chapter 3\n\n${para(3)}\n`;
    const book = parseBook(md, "markdown");
    expect(book.divisions.map((d) => [d.level, d.path, d.label])).toEqual([
      [0, "1", "Part One"],
      [1, "1.1", "Chapter 1"],
      [1, "1.2", "Chapter 2"],
      [0, "2", "Part Two"],
      [1, "2.1", "Chapter 3"],
    ]);
  });

  it("keeps the prose under a lone top-level chapter heading before its first subheading", () => {
    const prose = Array.from({ length: 3 }, (_, i) => para(i + 1).repeat(2)).join("\n\n");
    const book = parseBook(`# The Only Chapter\n\n${prose}\n\n## Scene A\n\n${para(7)}\n\n## Scene B\n\n${para(8)}\n`, "markdown");
    expect(book.divisions.map((d) => [d.level, d.label])).toEqual([[1, "The Only Chapter"], [2, "Scene A"], [2, "Scene B"]]);
    expect(book.blocks.filter((b) => b.kind === "front_matter")).toEqual([]);
    expect(book.blocks.filter((b) => b.kind === "paragraph" && b.divisionIndex === 0)).toHaveLength(3);
    // A division's hash covers its own paragraphs and its children's.
    expect(book.divisions[0].sha256).toBe(sha256([...prose.split("\n\n"), para(7), para(8)].join("\n")));
  });

  it("keeps a short prose paragraph under a lone chapter heading, and drops a byline and subtitle before the chapters", () => {
    const chapter = parseBook(`# Chapter One\n\nIt was a dark night.\n\n## Scene A\n\n${para(1)}\n\n## Scene B\n\n${para(2)}\n`, "markdown");
    expect(chapter.divisions.map((d) => [d.level, d.label])).toEqual([[1, "Chapter One"], [2, "Scene A"], [2, "Scene B"]]);
    expect(chapter.blocks.filter((b) => b.kind === "paragraph" && b.divisionIndex === 0).map((b) => b.text)).toEqual(["It was a dark night."]);

    const titled = parseBook(`# The Lamp\n\nA novel in two parts\n\nby A. Writer\n\n## Part One\n\n${para(1)}\n\n## Part Two\n\n${para(2)}\n`, "markdown");
    expect(titled.divisions.map((d) => d.label)).toEqual(["Part One", "Part Two"]);
    expect(titled.blocks.filter((b) => b.kind === "front_matter").map((b) => b.text)).toEqual(["The Lamp", "A novel in two parts", "by A. Writer"]);
  });

  it("divides plain text by its chapter headings as before", () => {
    const book = parseBook(TEXT);
    expect(book.divisions.map((d) => d.label)).toEqual(["CHAPTER I.", "CHAPTER II.", "CHAPTER III."]);
  });
});

describe("rights answers", () => {
  it("map onto the two values the corpus keeps", () => {
    expect(rightsBasisOf("wrote_it")).toBe("uploader_confirmed");
    expect(rightsBasisOf("permission")).toBe("uploader_confirmed");
    expect(rightsBasisOf("public_domain_us")).toBe("public_domain_us");
  });
});

describe("ingestUpload", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
  });
  afterAll(async () => {
    await drop();
  });

  it("stores a Markdown book with the confirmed title, the rights basis and the figures the check page shows", async () => {
    const result = await ingestUpload(db, { file: file("lamp.md", new TextEncoder().encode(MARKDOWN)), title: "The Lamp", author: "A. Writer", rights: "permission" });
    if (!result.ok) throw new Error(result.message);
    expect(result.work).toMatchObject({ title: "The Lamp", author: "A. Writer", slug: "the-lamp", rightsBasis: "uploader_confirmed" });
    expect(result.report.container).toBe("markdown");
    expect(result.chapters.map((c) => c.label)).toEqual(["Chapter 1: Dusk", "Chapter 2: Night", "Chapter 3: Dawn"]);
    expect(result.words).toBe(result.report.paragraphWords);
    expect(result.chapters.reduce((n, c) => n + c.words, 0)).toBeGreaterThanOrEqual(result.words);
  });

  it("stores plain text, and a public-domain answer as public domain", async () => {
    const suggestion = suggestFromUpload(file("a-small-book.txt", TEXT));
    expect(suggestion).toMatchObject({ ok: true, format: "text", title: "A Small Book", author: "Some Author" });
    const result = await ingestUpload(db, { file: file("a-small-book.txt", TEXT), title: "A Small Book", author: null, rights: "public_domain_us" });
    if (!result.ok) throw new Error(result.message);
    expect(result.work.rightsBasis).toBe("public_domain_us");
    expect(result.chapters).toHaveLength(3);
  });

  it("gives a different book under a taken title its own address", async () => {
    const result = await ingestUpload(db, { file: file("lamp-2.md", `# Another\n\n## One\n\n${para(1)}\n\n## Two\n\n${para(2)}\n`), title: "The Lamp", author: null, rights: "wrote_it" });
    if (!result.ok) throw new Error(result.message);
    expect(result.work.slug).toMatch(/^the-lamp-[0-9a-f]{6}$/);
  });

  it.each([
    ["a PDF", file("book.pdf", "%PDF-1.7"), "not_text"],
    ["a Word file", file("book.docx", "PK"), "not_text"],
    ["a file that is not UTF-8", file("book.txt", new Uint8Array([0x43, 0x68, 0xe9, 0x72, 0xff, 0xfe])), "not_utf8"],
    ["an empty file", file("book.txt", "  \n "), "empty"],
    ["a file over the limit", file("book.txt", new Uint8Array(5 * 1024 * 1024 + 1).fill(97)), "too_large"],
    ["text with no chapter headings", file("book.txt", `${para(1)}\n\n${para(2)}\n`), "no_chapters"],
    ["Markdown with no headings", file("book.md", `${para(1)}\n\n${para(2)}\n`), "no_chapters"],
    ["a heading with nothing under it", file("book.md", `## One\n\n${para(1)}\n\n## Two\n\n## Three\n\n${para(3)}\n`), "empty_chapters"],
    ["a file already brought in", file("again.md", MARKDOWN), "already_in"],
  ])("refuses %s in one sentence that says what to do", async (_name, upload, reason) => {
    const result = await ingestUpload(db, { file: upload, title: "Refused", author: null, rights: "wrote_it" });
    expect(result).toMatchObject({ ok: false, reason });
    if (result.ok) return;
    expect(result.message.split(/(?<=[.:?!]) /).length).toBeLessThanOrEqual(2);
    expect(result.message).toMatch(/\.$/);
    if (reason === "already_in") expect(result.workId).toBeTruthy();
  });

  it("refuses a file with more headings than a book has chapters, without dividing it", async () => {
    const md = Array.from({ length: 2001 }, (_, i) => `## Heading ${i}\n\n${para(i)}`).join("\n\n");
    const result = await ingestUpload(db, { file: file("many.md", md), title: "Many", author: null, rights: "wrote_it" });
    expect(result).toMatchObject({ ok: false, reason: "too_many_headings" });
    const fine = await ingestUpload(db, { file: file("many-ok.md", md.split("\n\n").slice(0, 2 * 2000).join("\n\n")), title: "Many ok", author: null, rights: "wrote_it" });
    expect(fine).toMatchObject({ ok: true });
  });

  it("refuses a book with no title", async () => {
    const result = await ingestUpload(db, { file: file("x.md", `## One\n\n${para(1)}\n\n## Two\n\n${para(2)}\n`), title: "  ", author: null, rights: "wrote_it" });
    expect(result).toMatchObject({ ok: false, reason: "no_title" });
  });
});
