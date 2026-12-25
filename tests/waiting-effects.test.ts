import { afterEach, describe, expect, it, vi } from "vitest";
import { frameLoopRuns, keepNewestWipes, MAX_WIPE_POINTS, motionNow, setMotion, watchFrameLoop } from "@/app/t/[slug]/read/FogEffect";

type IntersectionCallback = (entries: { isIntersecting: boolean }[]) => void;
const intersectionCallbacks: IntersectionCallback[] = [];

class FakeIntersectionObserver {
  constructor(callback: IntersectionCallback) {
    intersectionCallbacks.push(callback);
  }
  observe() {}
  disconnect() {}
}

class FakeMutationObserver {
  observe() {}
  disconnect() {}
}

const scene = { contains: () => false } as unknown as Element;
const options = { paused: false, reducedMotion: false };

function stubPage(modals: unknown[] = []) {
  vi.stubGlobal("document", {
    visibilityState: "visible",
    body: {},
    addEventListener() {},
    removeEventListener() {},
    querySelectorAll: () => modals,
  });
  vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver);
  vi.stubGlobal("MutationObserver", FakeMutationObserver);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  intersectionCallbacks.length = 0;
});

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

  it("does not restart a loop from an observer delivery that arrives after teardown", () => {
    stubPage();
    const reports: boolean[] = [];
    const stop = watchFrameLoop(scene, options, (run) => reports.push(run));
    stop();
    intersectionCallbacks[0]!([{ isIntersecting: true }]);
    expect(reports).toEqual([false]);
  });

  it("treats a dialog that cannot answer :modal as covering the scene", () => {
    const dialog = {
      contains: () => false,
      getAttribute: () => null,
      matches: () => {
        throw new SyntaxError("':modal' is not supported");
      },
    };
    stubPage([dialog]);
    const reports: boolean[] = [];
    const stop = watchFrameLoop(scene, options, (run) => reports.push(run));
    intersectionCallbacks[0]!([{ isIntersecting: true }]);
    expect(reports).not.toContain(true);
    stop();
  });

  it("freezes wipe time while motion is paused and resumes it where it stopped", () => {
    const clock = { elapsed: 0, since: null as number | null };
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(1000);
    setMotion(clock, true);
    now.mockReturnValue(4000);
    setMotion(clock, false);
    now.mockReturnValue(90000);
    expect(motionNow(clock)).toBe(3000);
    setMotion(clock, true);
    now.mockReturnValue(91000);
    expect(motionNow(clock)).toBe(4000);
  });

  it("keeps the newest wipes once the history is full and leaves a shorter history as it is", () => {
    const history = Array.from({ length: MAX_WIPE_POINTS + 3 }, (_, at) => ({ x: 0, y: 0, at }));
    const kept = keepNewestWipes(history);
    expect(kept).toHaveLength(MAX_WIPE_POINTS);
    expect(kept[0]!.at).toBe(3);
    expect(kept[kept.length - 1]!.at).toBe(MAX_WIPE_POINTS + 2);
    const short = history.slice(0, 5);
    expect(keepNewestWipes(short)).toEqual(short);
  });
});
