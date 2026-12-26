import { describe, expect, it } from "vitest";
import { startExtrasOf } from "@/app/w/[world]/rules";
import { askHref, canonHint, canonLabel, isCanon, isTone, leadIsAdult, narrationChoices, narrationTerms, openingTerms, permittedTerms, termsLine } from "@/app/t/[slug]/edition/terms";
import { genresOffered, knownGenre } from "@/lib/catalogue";
import { coverOf } from "@/lib/titles";
import type { TitleStartPolicy } from "@/src/story/titles";

describe("the terms Your edition offers", () => {
  it("offers only the closenesses a title's policy takes, and refuses any other", () => {
    expect(isCanon("depart", ["keep", "depart"])).toBe(true);
    expect(isCanon("after", ["keep", "depart"])).toBe(false);
    expect(isCanon("depart", ["keep"])).toBe(false);
  });
});

const controls = { tone: false, narration: false, canon: false, length: false, cast: false, seat: false, protagonistPronouns: false, protagonistAbout: false, printedFor: true };
const published: TitleStartPolicy = {
  requested: false,
  allowPronouns: false,
  canons: [],
  closeness: null,
  controls,
  locked: { tone: "dark", narration: { person: "third", tense: "past", teller: { kind: "protagonist", name: null }, voice: { id: "world-voice", version: 1 } }, canon: "keep", length: "short", cast: true, seat: true },
};
const requested: TitleStartPolicy = {
  requested: true,
  allowPronouns: true,
  canons: ["keep", "depart"],
  closeness: null,
  controls: { ...controls, tone: true, narration: true, canon: true, protagonistPronouns: true, protagonistAbout: true },
  locked: null,
};

describe("what an edition records when its book is opened", () => {
  it("keeps a published title's approved tone and records none of the closeness, telling or identity it does not allow", () => {
    expect(openingTerms(published, { tone: "wry", canon: "depart", narration: { tense: "present" }, protagonistPronouns: "she", protagonistAbout: "A girl of 17" })).toEqual({
      tone: "dark",
      canon: null,
      narration: null,
      protagonistPronouns: null,
      protagonistAbout: null,
    });
  });

  it("keeps a requested title's tone, closeness, telling and identity, and records the age it asks for", () => {
    expect(openingTerms(requested, { tone: "light", canon: "depart", narration: undefined, protagonistPronouns: "he", protagonistAbout: " I am 34 " })).toEqual({
      tone: "light",
      canon: "depart",
      narration: null,
      protagonistPronouns: "he",
      protagonistAbout: "I am 34",
    });
  });

  it("records only a closeness the title offers, and none where its world or plan fixes it", () => {
    const picked = { tone: "light" as const, canon: "depart" as const, narration: undefined, protagonistPronouns: null, protagonistAbout: "" };
    expect(openingTerms({ ...requested, canons: ["keep"] }, picked).canon).toBeNull();
    expect(openingTerms({ ...requested, canons: [] }, picked).canon).toBeNull();
    expect(openingTerms(requested, { ...picked, canon: "after" }).canon).toBeNull();
  });

  it("opens from the back cover with only the stored terms a title takes, clearing a stale closeness, telling or identity", () => {
    const stored = { tone: "wry" as const, canon: "depart" as const, narration: { tense: "present" as const }, protagonistPronouns: "she" as const, protagonistAbout: "A girl of 17" };
    expect(permittedTerms(published, stored)).toEqual({ tone: "dark", canon: null, narration: null, protagonistPronouns: null, protagonistAbout: null });
    expect(permittedTerms(requested, stored)).toEqual({ tone: "wry", canon: "depart", narration: { tense: "present" }, protagonistPronouns: "she", protagonistAbout: "A girl of 17" });
    expect(permittedTerms({ ...requested, canons: ["keep"] }, { canon: "depart" }).canon).toBeNull();
  });

  it("takes an adult reader's age as the engine does: an adult, and never a title whose own protagonist is a minor", () => {
    expect(leadIsAdult("I am 34", "A clerk.")).toBe(true);
    expect(leadIsAdult("", "A clerk.")).toBe(false);
    expect(leadIsAdult("I am 16", "A clerk.")).toBe(false);
    expect(leadIsAdult("I am 34", "A 15-year-old clerk.")).toBe(false);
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

  it("words a longer length as a line, and asks for it on the world's page", () => {
    expect(termsLine({ length: "medium", canon: "keep", tone: "wry", author: "Arthur Conan Doyle" })).toBe("A medium story of 6–8 chapters, close to Doyle’s book, and wry.");
    expect(termsLine({ length: "novel", canon: "after", tone: "dark", author: null })).toBe("A novel of 11–14 chapters, beginning after the books end, and dark.");
    expect(askHref("sherlock-holmess-london", "medium")).toBe("/w/sherlock-holmess-london?ask=medium");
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
    expect(isCanon("canon", ["keep", "depart"])).toBe(false);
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
