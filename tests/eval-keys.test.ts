import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBook } from "@/src/corpus/parse";
import { normalizeForMatch } from "@/src/world/mentions";
import type { AnswerKey } from "@/eval/key-recall";

const BOOK_FILES: Record<string, string> = {
  "the-adventures-of-sherlock-holmes": "fixtures/books/gutenberg-1661.txt",
  "pride-and-prejudice": "fixtures/books/gutenberg-1342.txt",
};

describe("answer keys", () => {
  for (const file of readdirSync("eval/keys")) {
    const key = JSON.parse(readFileSync(`eval/keys/${file}`, "utf8")) as AnswerKey;

    it(`${key.work}: every name and alias appears in the book's paragraphs`, () => {
      const book = parseBook(readFileSync(BOOK_FILES[key.work], "utf8"));
      const text = normalizeForMatch(
        book.blocks
          .filter((b) => b.kind === "paragraph")
          .map((b) => b.text)
          .join("\n"),
      ).toLowerCase();
      const missing = key.entries
        .flatMap((e) => [e.name, ...e.aliases])
        .filter((form) => !text.includes(normalizeForMatch(form).toLowerCase()));
      expect(missing).toEqual([]);
    });
  }
});
