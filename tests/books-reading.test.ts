import { beforeEach, describe, expect, it, vi } from "vitest";
import { passageEnds, type Paragraph, typeParagraphs } from "@/lib/story";

const writeOn = vi.fn(async () => {});
const needsWriting = vi.fn(async () => true);
const pausedBy = vi.fn(async (): Promise<string | null> => null);
type TestPlace = { name: string; plate: { src: string; alt: string; width: number; height: number; unoptimized: true } };
const view = {
  target: 3,
  chapters: [] as { paragraphs: Paragraph[] }[],
  ending: null as { epilogue: Paragraph[] } | null,
  people: {},
  failed: false,
  closed: false,
};
const placeRead = vi.hoisted(() => ({
  readingPlaces: vi.fn(async (_db: unknown, _storyId: string, text: string[]) => ({
    placeIds: text.map((): string | null => null),
    places: {} as Record<string, TestPlace>,
  })),
}));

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
vi.mock("@/src/plates", () => ({ readingPlaces: placeRead.readingPlaces }));
const pinned = vi.hoisted(() => ({ experience: vi.fn(async (): Promise<unknown> => null) }));
vi.mock("@/src/story/experience", () => ({ pinnedExperience: pinned.experience, interiorOff: async () => false }));

const art = vi.hoisted(() => ({ readMemoryArtForReader: vi.fn(async (): Promise<unknown> => null) }));
vi.mock("@/src/art/memory-read", () => art);
const glance = vi.hoisted(() => ({ storyGlance: vi.fn(async () => ({ target: 3, chapters: [], ending: null })) }));
vi.mock("@/src/story/view", async (original) => ({ ...(await original<typeof import("@/src/story/view")>()), storyGlance: glance.storyGlance }));

const { readLiveProgress, readLiveStory } = await import("@/app/t/[slug]/read/actions");
const id = "9661dd93-716d-4684-aaf4-d60d6d5f9561";

describe("reading a story's progress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    view.chapters = [];
    view.ending = null;
  });

  it("carries the reader's ready pictures for an authorized reader, and none when interior is off", async () => {
    const picture = { chapter: 1, src: `/memory-art/${id}/1`, alt: "A lamp in the archive.", width: 1536, height: 1024 };
    art.readMemoryArtForReader.mockResolvedValueOnce([picture]);
    pinned.experience.mockResolvedValueOnce({ interlude: "memory", effect: "still", interior: "selected" });
    expect(await readLiveStory(id)).toMatchObject({ memoryArt: [picture] });

    art.readMemoryArtForReader.mockResolvedValueOnce(null);
    pinned.experience.mockResolvedValueOnce({ interlude: "memory", effect: "still", interior: "selected" });
    expect(await readLiveStory(id)).toMatchObject({ memoryArt: [] });

    pinned.experience.mockResolvedValueOnce({ interlude: "memory", effect: "still", interior: "off" });
    expect(await readLiveStory(id)).toMatchObject({ memoryArt: [] });
    pinned.experience.mockResolvedValueOnce(null);
    expect(await readLiveStory(id)).toMatchObject({ memoryArt: [] });
    expect(art.readMemoryArtForReader).toHaveBeenCalledTimes(2);
  });

  it("never schedules writing for Your books, which only reads", async () => {
    expect(await readLiveProgress(id)).toEqual({ target: 3, chapters: [], ending: null });
    expect(glance.storyGlance).toHaveBeenCalledWith(undefined, id);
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

  it("sends the text on without pictures when the picture store is slow", async () => {
    vi.useFakeTimers();
    art.readMemoryArtForReader.mockReturnValueOnce(new Promise(() => {}));
    pinned.experience.mockResolvedValueOnce({ interlude: "memory", effect: "still", interior: "selected" });
    const read = readLiveStory(id);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await read).toMatchObject({ memoryArt: [] });
    vi.useRealTimers();
  });

  it("gives the waiting page only the edition's pinned interlude, effect and interior, and nothing for an edition that pins none", async () => {
    needsWriting.mockResolvedValueOnce(false);
    pinned.experience.mockResolvedValueOnce({ version: 1, source: "custom", recipe: "the-expedition", kit: { name: "Kit" }, interlude: "letters", effect: "fog", interior: "off", chapters: [2], allowPronouns: true });
    const shown = await readLiveStory(id);
    if (!shown || !("chapters" in shown)) throw new Error("Expected a live story.");
    expect(shown.experience).toEqual({ interlude: "letters", effect: "fog", interior: "off" });

    needsWriting.mockResolvedValueOnce(false);
    expect(await readLiveStory(id)).toMatchObject({ experience: null });
  });

  it("refuses an id that is not a story id", async () => {
    expect(await readLiveProgress("not-an-id")).toBeNull();
  });

  it("keeps drawn and undrawn place ids aligned across chapters and the epilogue", async () => {
    const blue = "blue-lantern-place";
    const quell = "quell-place";
    const plate: TestPlace = {
      name: "Blue Lantern",
      plate: { src: "/plates/world/blue.webp?v=1-teens", alt: "Blue Lantern.", width: 1536, height: 1024, unoptimized: true },
    };
    view.chapters = [
      { paragraphs: [{ id: "1.1", text: "At the Blue Lantern." }, { id: "1.2", text: "They went on to Quell." }] },
      { paragraphs: [{ id: "2.1", text: "The road was quiet." }] },
    ];
    view.ending = { epilogue: [{ id: "e.1", text: "They returned to Quell." }] };
    placeRead.readingPlaces.mockResolvedValueOnce({ placeIds: [blue, quell, null, quell], places: { [blue]: plate } });
    needsWriting.mockResolvedValueOnce(false);

    const shown = await readLiveStory(id);
    if (!shown || !("chapters" in shown)) throw new Error("Expected a live story.");
    expect(shown.placePlates).toEqual({ [blue]: plate });
    expect(shown.chapters.map((chapter) => chapter.paragraphs.map((paragraph) => paragraph.plate ?? null))).toEqual([[blue, quell], [null]]);
    expect(shown.ending?.epilogue.map((paragraph) => paragraph.plate ?? null)).toEqual([quell]);
    expect(placeRead.readingPlaces).toHaveBeenCalledWith(undefined, id, [
      "At the Blue Lantern.",
      "They went on to Quell.",
      "The road was quiet.",
      "They returned to Quell.",
    ]);
  });

  it("names places on live paragraphs without opening a passage at each", async () => {
    const blue = "blue-lantern-place";
    const quell = "quell-place";
    view.chapters = [{ paragraphs: [{ id: "1.1", text: "At the Blue Lantern." }, { id: "1.2", text: "They went on to Quell." }] }];
    placeRead.readingPlaces.mockResolvedValueOnce({ placeIds: [blue, quell], places: {} });
    needsWriting.mockResolvedValueOnce(false);

    const shown = await readLiveStory(id);
    if (!shown || !("chapters" in shown)) throw new Error("Expected a live story.");
    expect(shown.placePlates).toEqual({});
    expect(shown.chapters[0].paragraphs.map((paragraph) => paragraph.plate)).toEqual([blue, quell]);
    expect(shown.chapters[0].paragraphs.map((paragraph) => paragraph.place)).toEqual([undefined, undefined]);
    expect(passageEnds(shown.chapters[0].paragraphs, 2, 2, true)).toEqual([2]);
  });

  it("does not fail a live read when a plate sidecar or bucket read fails", async () => {
    view.chapters = [{ paragraphs: [{ id: "1.1", text: "At the Blue Lantern." }] }];
    placeRead.readingPlaces.mockRejectedValueOnce(new Error("plate store unavailable"));
    needsWriting.mockResolvedValueOnce(false);

    await expect(readLiveStory(id)).resolves.toMatchObject({ placePlates: {}, chapters: [{ paragraphs: [{ id: "1.1", text: "At the Blue Lantern." }] }] });
  });
});

describe("typed prose emphasis", () => {
  it("turns stored emphasis markers into inline runs and removes malformed markers", () => {
    const [paragraph] = typeParagraphs<Paragraph>([{ id: "1.1", text: "A *quiet word* and an unmatched * marker." }]).paragraphs;

    expect(paragraph.text).toBe("A quiet word and an unmatched  marker.");
    expect(paragraph.inline).toEqual([
      { text: "A " },
      { text: "quiet word", emphasis: "italic" },
      { text: " and an unmatched  marker." },
    ]);
    expect(paragraph.inline?.map((run) => run.text).join("")).not.toContain("*");
  });
});
