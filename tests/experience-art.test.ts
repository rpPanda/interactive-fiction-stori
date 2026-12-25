import { describe, expect, it } from "vitest";
import { selectedIllustrationChapterNumbers } from "@/lib/experience-art";

describe("selected illustration chapter options", () => {
  it("offers only nonfinal chapters when the server enables memory art in the pinned style", () => {
    expect(selectedIllustrationChapterNumbers(4, ["place", "memory"], true)).toEqual([1, 2, 3]);
  });

  it("offers nothing when the switch or style kind is missing, or there is no nonfinal chapter", () => {
    expect(selectedIllustrationChapterNumbers(4, ["place", "memory"], false)).toEqual([]);
    expect(selectedIllustrationChapterNumbers(4, ["place"], true)).toEqual([]);
    expect(selectedIllustrationChapterNumbers(1, ["place", "memory"], true)).toEqual([]);
  });
});
