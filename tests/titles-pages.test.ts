import { describe, expect, it } from "vitest";
import { afterOf, keptReadTitle } from "@/lib/read-title";
import { cardOf, closeTo, coverOf, defaultsLine, firstSentence, worldSlug } from "@/lib/titles";
import type { Title } from "@/src/story/titles";

const title = {
  slug: "the-watch-in-the-drawer-e240da83",
  planId: "e240da83-0000-0000-0000-000000000000",
  world: { id: "w1", name: "Sherlock Holmes’s London" },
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
  genre: "mystery",
  rating: "teens",
  length: "short",
  chapters: 3,
  addedAt: new Date("2026-12-01"),
} as Title;

describe("what the pages print of a title", () => {
  it("makes a world's address word and the defaults line from the title's own data", () => {
    expect(worldSlug("Sherlock Holmes’s London")).toBe("sherlock-holmess-london");
    expect(worldSlug("  Pride & Prejudice! ")).toBe("pride-prejudice");
    const card = cardOf(title);
    expect(card.world.slug).toBe("sherlock-holmess-london");
    expect(defaultsLine(card)).toBe("A short story of about 20 minutes, close to Doyle’s book, told through Ruth Ashby’s eyes.");
    expect(closeTo(null)).toBe("the book");
  });

  it("shows the first sentence and the default tone only when the engine gives them", () => {
    expect(cardOf(title)).toMatchObject({ firstSentence: null, tone: "tense" });
    const later = { ...title, firstSentence: "At a quarter to nine, Ruth was folding a letter.", defaults: { tone: "wry" } } as Title;
    expect(cardOf(later)).toMatchObject({ firstSentence: "At a quarter to nine, Ruth was folding a letter.", tone: "wry" });
  });

  it("makes a type-only cover with one place for a picture, and two sentences for the next title", () => {
    expect(coverOf(cardOf(title)).cover?.src).toBeNull();
    expect(afterOf(cardOf(title)).next?.lead).toBe("A pledged silver watch vanishes from Ruth Ashby’s locked shop. A short story, ready now.");
    expect(firstSentence("Mr. Dacre came. He sat.")).toBe("Mr. Dacre came.");
  });

  it("reads a book whose title left the shelf from what its edition kept, and only if it kept one", () => {
    expect(keptReadTitle("x", { storyId: "s", title: "Kept", viewpoint: "Ruth Ashby" })).toMatchObject({ title: "Kept", live: true, viewpoint: "Ruth Ashby", world: null });
    expect(keptReadTitle("x", { storyId: "s" })).toBeNull();
    expect(keptReadTitle("x", { title: "No story yet" })).toBeNull();
  });
});
