import { readFileSync } from "node:fs";
import path from "node:path";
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

describe("a choice that is not made", () => {
  it("clears the pending choice on every exit, so the choices can be chosen again", () => {
    const reader = readFileSync(path.join(import.meta.dirname, "..", "app", "t", "[slug]", "read", "Reader.tsx"), "utf8");
    const choose = reader.slice(reader.indexOf("async function chooseLiveStory"), reader.indexOf("function choose(id"));
    expect(choose.slice(choose.indexOf("} finally {"))).toContain("setChoicePending((pending) => (pending === storyId ? null : pending));");
  });
});
