import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseBook } from "@/src/corpus/parse";
import { normalizeForMatch } from "@/src/world/mentions";
import { relationshipRecall, type AnswerKey, type FactKey, type RelationshipKey } from "@/eval/key-recall";
import { CORE_LINKS, STANDINGS } from "@/src/world/operations";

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

  for (const file of readdirSync("eval/relationship-keys")) {
    const key = JSON.parse(readFileSync(`eval/relationship-keys/${file}`, "utf8")) as RelationshipKey;
    const entityKey = JSON.parse(readFileSync(`eval/keys/${file}`, "utf8")) as AnswerKey;

    it(`${key.work}: every relationship names key characters (or their other names) and real standings`, () => {
      // A key name, or one of a key character's other names: a persona such as a disguise is named by its alias.
      const names = new Set(entityKey.entries.filter((e) => e.kind === "character").flatMap((e) => [e.name, ...e.aliases]));
      expect(key.entries.flatMap((e) => [e.from, e.toward]).filter((n) => !names.has(n))).toEqual([]);
      const words = STANDINGS as Record<string, readonly string[]>;
      expect(key.entries.filter((e) => !e.words.length || e.words.some((w) => !words[e.axis]?.includes(w)))).toEqual([]);
    });
  }

  for (const file of readdirSync("eval/fact-keys")) {
    const key = JSON.parse(readFileSync(`eval/fact-keys/${file}`, "utf8")) as FactKey;
    const entityKey = JSON.parse(readFileSync(`eval/keys/${file}`, "utf8")) as AnswerKey;

    // A fact may name a place the entity key leaves out (Hunsford Parsonage) and a link the world declares (patron_of): the
    // scorer finds both by name. Each name must be in the book, and a core link must fit the key entities it joins.
    it(`${key.work}: every key fact names entities in the book, with core links that fit key entities`, () => {
      const kinds = new Map(entityKey.entries.map((e) => [e.name, e.kind]));
      const text = normalizeForMatch(
        parseBook(readFileSync(BOOK_FILES[key.work], "utf8"))
          .blocks.filter((b) => b.kind === "paragraph")
          .map((b) => b.text)
          .join("\n"),
      ).toLowerCase();
      const inBook = (name: string) => kinds.has(name) || text.includes(normalizeForMatch(name).toLowerCase());
      const fits = (l: string, s: string, o: string) =>
        !CORE_LINKS[l] || !kinds.has(s) || !kinds.has(o) || (CORE_LINKS[l].from.includes(kinds.get(s) as never) && CORE_LINKS[l].to.includes(kinds.get(o) as never));
      const bad = key.entries.filter((e) => !inBook(e.subject) || !inBook(e.object) || e.links.some((l) => !fits(l, e.subject, e.object)));
      expect(bad).toEqual([]);
    });
  }

  it("relationship recall tells the last word from any word, and prefers a key name to a shared alias", () => {
    const entities = [
      { id: "j", kind: "character", name: "Jane Bennet", aliases: ["Miss Bennet"] },
      { id: "e", kind: "character", name: "Elizabeth Bennet", aliases: ["Miss Bennet"] },
      { id: "b", kind: "character", name: "Mr. Bingley", aliases: [] },
    ];
    const entityKey: AnswerKey = { work: "w", entries: [{ kind: "character", name: "Jane Bennet", aliases: ["Miss Bennet"], importance: "major" }] };
    const moments = [
      { fromId: "e", towardId: "b", standings: [{ axis: "affection", word: "fond" }] },
      { fromId: "j", towardId: "b", standings: [{ axis: "affection", word: "loves" }] },
      { fromId: "j", towardId: "b", standings: [{ axis: "affection", word: "indifferent" }] },
    ];
    const entry = { from: "Jane Bennet", toward: "Mr. Bingley", axis: "affection", words: ["loves"] };
    expect(relationshipRecall({ work: "w", entries: [{ ...entry, when: "any" }] }, entityKey, entities, moments).recall).toBe(1);
    expect(relationshipRecall({ work: "w", entries: [{ ...entry, when: "end" }] }, entityKey, entities, moments).rows[0].seen).toEqual(["loves", "indifferent"]);
  });
});
