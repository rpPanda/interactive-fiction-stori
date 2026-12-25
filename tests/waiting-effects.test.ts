import { describe, expect, it } from "vitest";
import { frameLoopRuns } from "@/app/t/[slug]/read/FogEffect";

describe("the waiting effects' frame loop", () => {
  const seen = { hidden: false, onScreen: true, obscured: false, paused: false, reducedMotion: false };

  it("runs only for a visible, on-screen, unobscured scene the reader has not paused or limited", () => {
    expect(frameLoopRuns(seen)).toBe(true);
    expect(frameLoopRuns({ ...seen, hidden: true })).toBe(false);
    expect(frameLoopRuns({ ...seen, onScreen: false })).toBe(false);
    expect(frameLoopRuns({ ...seen, obscured: true })).toBe(false);
    expect(frameLoopRuns({ ...seen, paused: true })).toBe(false);
    expect(frameLoopRuns({ ...seen, reducedMotion: true })).toBe(false);
  });
});
