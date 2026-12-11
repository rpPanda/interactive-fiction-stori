import { beforeEach, describe, expect, it, vi } from "vitest";

const writeOn = vi.fn(async () => {});
const needsWriting = vi.fn(async () => true);
const pausedBy = vi.fn(async (): Promise<string | null> => null);
const view = { target: 3, chapters: [], ending: null, people: {}, failed: false, closed: false };

vi.mock("next/server", () => ({ after: (work: () => unknown) => void work() }));
vi.mock("@/src/story/service", () => ({
  read: vi.fn(async () => view),
  needsWriting,
  pausedBy,
  writeOn,
  begin: vi.fn(),
  choose: vi.fn(),
  refillPool: vi.fn(),
  retryFailed: vi.fn(),
  storyDb: vi.fn(),
}));
vi.mock("@/src/publishing/gates", () => ({ storyWorldGate: async () => null, mayGoOn: async () => true }));

const { readLiveProgress, readLiveStory } = await import("@/app/t/[slug]/read/actions");
const id = "9661dd93-716d-4684-aaf4-d60d6d5f9561";

describe("reading a story's progress", () => {
  beforeEach(() => vi.clearAllMocks());

  it("never schedules writing for Your books, which only reads", async () => {
    expect(await readLiveProgress(id)).toBe(view);
    expect(needsWriting).not.toHaveBeenCalled();
    expect(writeOn).not.toHaveBeenCalled();
  });

  it("leaves the reading page to keep a story being written", async () => {
    await readLiveStory(id);
    expect(writeOn).toHaveBeenCalledWith(id);
  });

  it("does not start writing a story the budget holds back, and tells the reader why", async () => {
    pausedBy.mockResolvedValueOnce("writing on the site's keys is paused for now");
    const shown = await readLiveStory(id);
    expect(shown).toMatchObject({ blocked: "writing on the site's keys is paused for now" });
    expect(writeOn).not.toHaveBeenCalled();
    delete (view as { blocked?: string }).blocked;
  });

  it("refuses an id that is not a story id", async () => {
    expect(await readLiveProgress("not-an-id")).toBeNull();
  });
});
