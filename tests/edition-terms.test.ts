import { describe, expect, it } from "vitest";
import { startExtrasOf } from "@/app/w/[world]/rules";
import { askHref, askLabel, canonHint, canonLabel, isCanon, isLength, isTone, LENGTH_DETAIL, narrationChoices, narrationTerms, OFFERED_CANONS, planNote, termsLine } from "@/app/t/[slug]/edition/terms";
import { genresOffered, knownGenre } from "@/lib/catalogue";
import { coverOf } from "@/lib/titles";

describe("the terms Your edition offers", () => {
  it("offers only the two closeness options the engine plans today, and refuses the third", () => {
    expect(OFFERED_CANONS).toEqual(["keep", "depart"]);
    expect(isCanon("depart")).toBe(true);
    expect(isCanon("after")).toBe(false);
  });
});

describe("the edition's printed terms", () => {
  it("prints the terms as one line, naming the author's book as the back cover does", () => {
    expect(termsLine({ canon: "keep", tone: "tense", author: "Arthur Conan Doyle" })).toBe(
      "A short story of 4 chapters, close to Doyle’s book, and tense.",
    );
    expect(termsLine({ canon: "depart", tone: "wry", author: null })).toBe(
      "A short story of 4 chapters, free to depart from the books, and wry.",
    );
    expect(termsLine({ canon: "after", tone: "dark", author: "Jane Austen" })).toBe(
      "A short story of 4 chapters, beginning after the books end, and dark.",
    );
    expect(termsLine({ chapters: 3, canon: "keep", tone: "tense", author: "Arthur Conan Doyle" })).toBe(
      "A short story of 3 chapters, close to Doyle’s book, and tense.",
    );
  });

  it("words a longer length as a line, an option detail, and an ask on the world's page", () => {
    expect(termsLine({ length: "medium", canon: "keep", tone: "wry", author: "Arthur Conan Doyle" })).toBe("A medium story of 6–8 chapters, close to Doyle’s book, and wry.");
    expect(termsLine({ length: "novel", canon: "after", tone: "dark", author: null })).toBe("A novel of 11–14 chapters, beginning after the books end, and dark.");
    expect(LENGTH_DETAIL).toEqual({
      short: "4 chapters",
      medium: "6–8 chapters",
      novel: "11–14 chapters",
    });
    expect(planNote("medium")).toBe("A medium story is planned for you alone, in about a quarter of an hour, and then waits on your shelf.");
    expect(askLabel("novel")).toBe("Ask for a novel");
    expect(askHref("sherlock-holmess-london", "medium")).toBe("/w/sherlock-holmess-london?ask=medium");
    expect(isLength("novel")).toBe(true);
    expect(isLength("epic")).toBe(false);
  });

  it("words how close to the books without an engine term, with or without an author", () => {
    expect(canonLabel("keep", "Jane Austen")).toBe("Close to Austen’s book");
    expect(canonLabel("keep", null)).toBe("Close to the book");
    expect(canonLabel("depart", null)).toBe("May depart from them");
    expect(canonLabel("after", null)).toBe("Begins after they end");
    expect(canonHint("Longbourn", "Jane Austen")).toBe("Longbourn as Jane Austen wrote it, or freer.");
    expect(canonHint("Longbourn", null)).toBe("Longbourn as the books have it, or freer.");
  });

  it("accepts only the keys the engine knows", () => {
    expect(isTone("tense")).toBe(true);
    expect(isTone("<script>")).toBe(false);
    expect(isCanon("canon")).toBe(false);
  });
});

describe("what the custom-edition redirect carries to the world's page", () => {
  const narration = { tense: "present" as const, author: "gothic", teller: { kind: "chronicler" as const, name: "Dr. Watson" } };

  it("carries the title's genre and the reader's narration beside the cast, leaving out the mystery and the defaults", () => {
    expect(askHref("austen", "medium", {}, { genre: "romance", narration })).toBe(`/w/austen?ask=medium&genre=romance&narration=${encodeURIComponent(JSON.stringify(narration))}`);
    expect(askHref("austen", "medium", {}, { genre: "mystery", narration: {} })).toBe("/w/austen?ask=medium");
    expect(askHref("austen", "novel", { seat: "s1" }, { genre: "romance" })).toBe("/w/austen?ask=novel&seat=s1&genre=romance");
  });

  it("is read back from the link by the world's page, and a damaged link asks for the plain title", () => {
    const link = new URL(askHref("austen", "medium", {}, { genre: "romance", narration }), "http://x").searchParams;
    expect(startExtrasOf(link.get("genre") ?? undefined, link.get("narration") ?? undefined)).toEqual({ genre: "romance", narration });
    expect(startExtrasOf("Not A Genre!", "{not json")).toEqual({});
    expect(startExtrasOf(undefined, JSON.stringify({ tense: "future" }))).toEqual({});
    expect(startExtrasOf(["romance"], undefined)).toEqual({});
  });

  it("asks for the defaults, as an empty answer, when a title was asked for with a way of telling and the reader sets none", () => {
    const choices = narrationChoices([{ kind: "protagonist", name: null }], [{ id: "world-voice", label: "x" }]);
    const picked = { person: "third", tense: "past", teller: "protagonist", author: "world-voice" };
    expect(narrationTerms(picked, choices)).toBeUndefined();
    expect(narrationTerms(picked, { ...choices, asked: { tense: "present" } })).toEqual({});
    expect(narrationChoices([], [], {})).not.toHaveProperty("asked");
  });
});

describe("the genre a page prints", () => {
  it("is the one the pack declares, the mystery for any other, and lists only the genres a world offers", () => {
    expect(knownGenre("romance")).toBe("romance");
    expect(knownGenre("western")).toBe("mystery");
    expect(knownGenre(undefined)).toBe("mystery");
    expect(genresOffered(["romance"])).toBe("Romances");
    expect(genresOffered(["mystery", "romance"])).toBe("Mysteries, Romances");
    expect(coverOf({ slug: "s", title: "T", hook: "h", question: "q", genre: "romance" }).genre).toBe("romance");
    expect(coverOf({ slug: "s", title: "T", hook: "h", question: "q" }).genre).toBe("mystery");
  });
});
