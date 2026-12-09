import { describe, expect, it } from "vitest";
import { askHref, askLabel, canonHint, canonLabel, isCanon, isLength, isTone, LENGTH_DETAIL, OFFERED_CANONS, planNote, termsLine } from "@/app/t/[slug]/edition/terms";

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
      "A short story of about 20 minutes, close to Doyle’s book, and tense.",
    );
    expect(termsLine({ canon: "depart", tone: "wry", author: null })).toBe(
      "A short story of about 20 minutes, free to depart from the books, and wry.",
    );
    expect(termsLine({ canon: "after", tone: "dark", author: "Jane Austen" })).toBe(
      "A short story of about 20 minutes, beginning after the books end, and dark.",
    );
  });

  it("words a longer length as a line, an option detail, and an ask on the world's page", () => {
    expect(termsLine({ length: "medium", canon: "keep", tone: "wry", author: "Arthur Conan Doyle" })).toBe("A medium story of about an hour, close to Doyle’s book, and wry.");
    expect(termsLine({ length: "novel", canon: "after", tone: "dark", author: null })).toBe("A novel of about two hours, beginning after the books end, and dark.");
    expect(LENGTH_DETAIL.medium).toBe("about ten chapters, about an hour");
    expect(planNote("medium")).toBe("A medium story is planned for you alone, in about six minutes, and then waits on your shelf.");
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
