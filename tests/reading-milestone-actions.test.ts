import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => ({
  after: [] as Array<() => unknown>,
  begin: vi.fn(),
  choose: vi.fn(),
  read: vi.fn(),
  needsWriting: vi.fn(),
  record: vi.fn(),
  pinned: vi.fn(),
  later: vi.fn(),
}));
vi.mock("@/src/art/memory-draw", () => ({ memoryArtLive: () => true }));

vi.mock("next/server", () => ({
  after: (work: () => unknown) => void mocked.after.push(work),
}));
vi.mock("@/src/auth/access", () => ({ currentViewer: async () => null }));
vi.mock("@/app/t/[slug]/read/first-kit", () => ({ storyKit: vi.fn() }));
vi.mock("@/src/publishing/gates", () => ({
  mayGoOn: async () => true,
  storyWorldGate: async () => null,
}));
vi.mock("@/src/keys/reader", () => ({
  whoNow: async () => ({ readerId: "reader", keyOwner: null }),
}));
vi.mock("@/src/story/state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/src/story/state")>()),
  StoryOperationRejected: class StoryOperationRejected extends Error {},
}));
vi.mock("@/src/story/service", () => ({
  begin: mocked.begin,
  choose: mocked.choose,
  needsWriting: mocked.needsWriting,
  pausedBy: vi.fn(),
  read: mocked.read,
  retryFailed: vi.fn(),
  storyDb: () => ({}),
}));
vi.mock("@/src/story/view", () => ({ storyView: vi.fn() }));
vi.mock("@/src/story/experience", () => ({ pinnedExperience: mocked.pinned }));
vi.mock("@/src/work", () => ({ later: mocked.later }));
vi.mock("@/app/t/[slug]/read/record-milestone", () => ({
  recordOwnedReadingMilestone: mocked.record,
}));

const STORY_ID = "019b1234-5678-7abc-8def-0123456789ab";
const POSITION = { chapter: 1, branch: "" };

beforeEach(() => {
  mocked.after.length = 0;
  mocked.begin.mockReset().mockResolvedValue({ ok: true, storyId: STORY_ID, worldId: randomUUID() });
  mocked.choose.mockReset().mockResolvedValue({
    chapters: [{ number: 1, chosen: { id: "choice-1" }, paragraphs: [] }],
  });
  mocked.read.mockReset();
  mocked.needsWriting.mockReset().mockResolvedValue(false);
  mocked.record.mockReset().mockResolvedValue(true);
  mocked.pinned.mockReset().mockResolvedValue(null);
  mocked.later.mockReset();
});

it("queues a chapter picture only for a chapter the edition selected", async () => {
  const { chooseLive } = await import("@/app/t/[slug]/read/actions");
  const queued = () => mocked.later.mock.calls.filter(([work]) => work.kind === "memory").length;
  for (const pinned of [null, "damaged", { interior: "existing", chapters: [] }, { interior: "off", chapters: [1] }, { interior: "selected", chapters: [2] }]) {
    mocked.pinned.mockResolvedValueOnce(pinned);
    await chooseLive(STORY_ID, "choice-1", POSITION);
  }
  expect(queued()).toBe(0);
  mocked.pinned.mockResolvedValueOnce({ interior: "selected", chapters: [1] });
  await chooseLive(STORY_ID, "choice-1", POSITION);
  expect(queued()).toBe(1);
});

describe("live reading measurement hooks", () => {
  it("records a successful begin after the action has returned", async () => {
    const { beginLiveStory } = await import("@/app/t/[slug]/read/actions");
    const result = await beginLiveStory({ slug: "title", beginKey: randomUUID() });

    expect(result).toEqual({ storyId: STORY_ID });
    expect(mocked.after).toHaveLength(1);
    expect(mocked.record).not.toHaveBeenCalled();
    await mocked.after[0]();
    expect(mocked.record).toHaveBeenCalledWith({ storyId: STORY_ID, kind: "started", chapter: 0 });
  });

  it("records the chapter of this choice even when the returned view has a later tab's choice", async () => {
    const { chooseLive } = await import("@/app/t/[slug]/read/actions");
    mocked.choose.mockResolvedValueOnce({
      chapters: [
        { number: 1, chosen: { id: "choice-1" }, paragraphs: [] },
        { number: 2, chosen: { id: "choice-from-another-tab" }, paragraphs: [] },
      ],
    });
    expect(await chooseLive(STORY_ID, "choice-1", POSITION)).toHaveProperty("story");
    expect(mocked.choose).toHaveBeenCalledWith(STORY_ID, "choice-1", null, POSITION);
    expect(mocked.after).toHaveLength(1);
    await mocked.after[0]();
    expect(mocked.record).toHaveBeenCalledWith({ storyId: STORY_ID, kind: "chosen", chapter: 1 });
  });

  it("does not record a rejected choice", async () => {
    const { StoryOperationRejected } = await import("@/src/story/state");
    const { chooseLive } = await import("@/app/t/[slug]/read/actions");
    mocked.choose.mockRejectedValueOnce(new StoryOperationRejected("stale choice"));

    expect(await chooseLive(STORY_ID, "choice-1", POSITION)).toEqual({ error: "That choice can’t be made now." });
    expect(mocked.after).toHaveLength(0);
    expect(mocked.record).not.toHaveBeenCalled();
  });

  it.each([
    ["the old measurement flag", true],
    ["an omitted position", undefined],
  ])("asks a legacy %s client to reload without making a choice", async (_shape, legacyPosition) => {
    const { chooseLive } = await import("@/app/t/[slug]/read/actions");

    expect(await chooseLive(STORY_ID, "choice-1", legacyPosition as unknown as typeof POSITION)).toEqual({
      error: "This page is out of date. Reload this page to go on.",
    });
    expect(mocked.choose).not.toHaveBeenCalled();
    expect(mocked.after).toHaveLength(0);
  });

  it("does not let a failed measurement sink block a successful begin", async () => {
    const { beginLiveStory } = await import("@/app/t/[slug]/read/actions");
    mocked.record.mockRejectedValueOnce(new Error("sink unavailable"));

    expect(await beginLiveStory({ slug: "title", beginKey: randomUUID() })).toEqual({ storyId: STORY_ID });
    await expect(mocked.after[0]()).resolves.toBeUndefined();
  });

  it("omits events for an archived edition", async () => {
    const { beginLiveStory, chooseLive } = await import("@/app/t/[slug]/read/actions");

    await beginLiveStory({ slug: "title", beginKey: randomUUID() }, false);
    await chooseLive(STORY_ID, "choice-1", POSITION, false);

    expect(mocked.after).toHaveLength(0);
    expect(mocked.record).not.toHaveBeenCalled();
  });

  it("does not finish a book when a read poll returns the ending", async () => {
    const { readLiveStory } = await import("@/app/t/[slug]/read/actions");
    mocked.read.mockResolvedValue({
      chapters: [{ number: 1, complete: true, paragraphs: [] }],
      ending: { tone: "hopeful", epilogue: [] },
      frontispiecePending: false,
      headpiecePending: false,
      closed: false,
    });

    expect(await readLiveStory(STORY_ID)).toHaveProperty("ending");
    expect(mocked.after).toHaveLength(0);
    expect(mocked.record).not.toHaveBeenCalled();
  });
});
