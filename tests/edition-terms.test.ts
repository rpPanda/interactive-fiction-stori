import { describe, expect, it } from "vitest";
import { canonHint, canonLabel, isCanon, isTone, termsLine } from "@/app/t/[slug]/edition/terms";

describe("the edition's printed terms", () => {
  it("prints the terms as one line, naming the author's stories when the title has an author", () => {
    expect(termsLine({ canon: "keep", tone: "tense", author: "Arthur Conan Doyle" })).toBe(
      "A short story of about 20 minutes, close to Arthur Conan Doyle’s stories, and tense.",
    );
    expect(termsLine({ canon: "depart", tone: "wry", author: null })).toBe(
      "A short story of about 20 minutes, free to depart from the books, and wry.",
    );
    expect(termsLine({ canon: "after", tone: "dark", author: "Jane Austen" })).toBe(
      "A short story of about 20 minutes, beginning after the books end, and dark.",
    );
  });

  it("words how close to the books without an engine term, with or without an author", () => {
    expect(canonLabel("keep", "Jane Austen")).toBe("Close to Jane Austen’s stories");
    expect(canonLabel("keep", null)).toBe("Close to the books");
    expect(canonLabel("depart", null)).toBe("May depart from them");
    expect(canonLabel("after", null)).toBe("Begins after they end");
    expect(canonHint("Longbourn", "Jane Austen")).toBe("Longbourn as Jane Austen wrote it, or freer.");
    expect(canonHint("Longbourn", null)).toBe("Longbourn as the books have it, or freer.");
  });

  it("accepts only the keys the engine knows", () => {
    expect(isTone("tense")).toBe(true);
    expect(isTone("<script>")).toBe(false);
    expect(isCanon("after")).toBe(true);
    expect(isCanon("canon")).toBe(false);
  });
});
