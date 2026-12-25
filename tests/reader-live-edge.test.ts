import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { atLiveReadingEdge, createStatusReadScheduler } from "@/app/t/[slug]/read/Reader";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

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

describe("live status read scheduling", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps one read out at a time, and runs refreshes asked meanwhile once after it", async () => {
    const slow = deferred<boolean>();
    let reads = 0;
    const timed: boolean[] = [];
    const scheduler = createStatusReadScheduler();
    scheduler.start({
      read: (byTimer) => {
        timed.push(byTimer);
        reads += 1;
        return reads === 1 ? slow.promise : Promise.resolve(true);
      },
      canRead: () => true,
      cadence: () => 2_500,
    });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(reads).toBe(1);
    scheduler.refresh();
    scheduler.refresh();
    slow.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toBe(2);
    await vi.advanceTimersByTimeAsync(2_499);
    expect(reads).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toBe(3);
    // Only the timer's own read may look at the story's mark first; the page's requests read the story whole.
    expect(timed).toEqual([false, false, true]);
    scheduler.stop();
  });

  it("retries a failing read after a delay that doubles to the settled cadence, and resumes the cadence once it answers", async () => {
    let failing = true;
    let reads = 0;
    const scheduler = createStatusReadScheduler();
    scheduler.start({
      read: async () => {
        reads += 1;
        return !failing;
      },
      canRead: () => true,
      cadence: () => 15_000,
    });

    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toBe(1);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(reads).toBe(2);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(reads).toBe(3);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(reads).toBe(4);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(reads).toBe(5);
    failing = false;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(reads).toBe(6);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(reads).toBe(6);
    await vi.advanceTimersByTimeAsync(1);
    expect(reads).toBe(7);
    scheduler.stop();
  });

  it("drops a late answer after navigation: the old story schedules nothing, and the new one reads once after it", async () => {
    const late = deferred<boolean>();
    const started: string[] = [];
    const scheduler = createStatusReadScheduler();
    scheduler.start({
      read: () => {
        started.push("old");
        return late.promise;
      },
      canRead: () => true,
      cadence: () => 2_500,
    });
    scheduler.stop();
    scheduler.start({
      read: async () => {
        started.push("new");
        return true;
      },
      canRead: () => true,
      cadence: () => 2_500,
    });

    await vi.advanceTimersByTimeAsync(10_000);
    expect(started).toEqual(["old"]);
    late.resolve(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(["old", "new"]);
    await vi.advanceTimersByTimeAsync(2_500);
    expect(started).toEqual(["old", "new", "new"]);
    scheduler.stop();
  });

  it("reads nothing while the tab is hidden, and reads at once when it is shown again", async () => {
    let visible = false;
    let reads = 0;
    const scheduler = createStatusReadScheduler();
    scheduler.start({
      read: async () => {
        reads += 1;
        return true;
      },
      canRead: () => visible,
      cadence: () => 2_500,
    });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(reads).toBe(0);
    visible = true;
    scheduler.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(reads).toBe(1);
    scheduler.stop();
  });
});
