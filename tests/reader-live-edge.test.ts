import { describe, expect, it } from "vitest";
import { atLiveReadingEdge } from "@/app/t/[slug]/read/Reader";

describe("the live reading edge", () => {
  it.each([
    ["visible at the bottom", { top: 780, bottom: 824 }, 800, true],
    ["partly visible at the top", { top: -24, bottom: 20 }, 800, true],
    ["below the viewport", { top: 801, bottom: 845 }, 800, false],
    ["above the viewport", { top: -45, bottom: 0 }, 800, false],
  ])("is %s", (_name, edge, viewportHeight, expected) => {
    expect(atLiveReadingEdge(edge, viewportHeight)).toBe(expected);
  });
});
