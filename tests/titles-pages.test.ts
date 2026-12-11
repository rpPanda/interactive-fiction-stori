import { describe, expect, it } from "vitest";
import { afterOf, keptReadTitle } from "@/lib/read-title";
import { closeTo, coverOf, defaultsLine, firstSentence, lengthNote, sourceLine } from "@/lib/titles";
import { cardOf } from "@/src/story/card";
import type { Title } from "@/src/story/titles";

const title = {
  slug: "the-watch-in-the-drawer-e240da83",
  planId: "e240da83-0000-0000-0000-000000000000",
  world: { id: "w1", name: "Sherlock Holmes’s London", slug: "sherlock-holmess-london" },
  book: "The Adventures of Sherlock Holmes",
  author: "Arthur Conan Doyle",
  title: "The Watch in the Drawer",
  hook: "A pledged silver watch vanishes from a locked pawnshop.",
  question: "Who opened the drawer?",
  stakes: "Ruth’s shop hangs on it.",
  blurb: "A pledged silver watch vanishes from Ruth Ashby’s locked shop. Its owner wants an answer.",
  cast: [{ name: "Sherlock Holmes", part: "consulting detective", inWorld: true }],
  telling: { mode: "close", viewpoints: [{ name: "Ruth Ashby", about: "A pawnbroker’s daughter." }], person: "third" },
  tellingLine: "Through Ruth Ashby’s eyes",
  firstSentence: null,
  defaults: { tone: "tense", canon: "keep" },
  genre: "mystery",
  rating: "teens",
  length: "short",
  chapters: 3,
  addedAt: new Date("2026-12-01"),
} as Title;

describe("what the pages print of a title", () => {
  it("makes the world's address word and the defaults line from the title's own data", () => {
    const card = cardOf(title);
    expect(card.world.slug).toBe("sherlock-holmess-london");
    expect(defaultsLine(card)).toBe("A short story of 3 chapters, close to Doyle’s book, told through Ruth Ashby’s eyes.");
    expect(defaultsLine({ ...card, length: "novel", chapters: 12 })).toBe("A novel of 12 chapters, close to Doyle’s book, told through Ruth Ashby’s eyes.");
    expect(lengthNote("novel")).toBe("11–14 chapters");
    expect(lengthNote("novel", 11)).toBe("11 chapters");
    expect(closeTo(null)).toBe("the book");
  });

  it("names a world's book once, even when the world bears the book's name", () => {
    expect(sourceLine("Sherlock Holmes’s London", "The Adventures of Sherlock Holmes", "Arthur Conan Doyle")).toBe(
      "From The Adventures of Sherlock Holmes, by Arthur Conan Doyle",
    );
    expect(sourceLine("Pride and Prejudice", "Pride and Prejudice", "Jane Austen")).toBe("From the book by Jane Austen");
    expect(sourceLine("Pride and Prejudice", "Pride and Prejudice", null)).toBeNull();
    expect(sourceLine("Longbourn", null, "Jane Austen")).toBeNull();
  });

  it("carries the title's own first sentence and default terms", () => {
    expect(cardOf(title)).toMatchObject({ firstSentence: null, tone: "tense", canon: "keep" });
    const later = { ...title, firstSentence: "At a quarter to nine, Ruth was folding a letter.", defaults: { tone: "wry", canon: "depart" } } as Title;
    expect(cardOf(later)).toMatchObject({ firstSentence: "At a quarter to nine, Ruth was folding a letter.", tone: "wry", canon: "depart" });
  });

  it("makes the cover from the title's picture when it has one and type-only otherwise, and two sentences for the next title", () => {
    expect(coverOf(cardOf(title)).cover?.src).toBeNull();
    const drawn = { src: "/plates/w1/shop.webp", alt: "A shopfront." };
    expect(coverOf(cardOf(title, drawn)).cover).toEqual(drawn);
    expect(afterOf(cardOf(title)).next?.lead).toBe("A pledged silver watch vanishes from Ruth Ashby’s locked shop. A short story, ready now.");
    expect(firstSentence("Mr. Dacre came. He sat.")).toBe("Mr. Dacre came.");
  });

  it("reads a book whose title left the shelf from what its edition kept, and only if it kept one", () => {
    expect(keptReadTitle("x", { storyId: "s", title: "Kept", viewpoint: "Ruth Ashby" })).toMatchObject({ title: "Kept", live: true, viewpoint: "Ruth Ashby", world: null });
    expect(keptReadTitle("x", { storyId: "s" })).toBeNull();
    expect(keptReadTitle("x", { title: "No story yet" })).toBeNull();
  });
});
