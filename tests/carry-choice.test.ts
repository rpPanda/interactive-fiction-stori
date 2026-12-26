// A choice made at the end of the free first chapter, carried through sign-up into the book (app/t/[slug]/OpenBook.tsx).
import { beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({ beginLiveStory: vi.fn(), chooseLive: vi.fn(), permittedEditionTerms: vi.fn() }));
vi.mock("@/app/t/[slug]/read/actions", () => actions);
vi.mock("@/src/auth/client", () => ({ authClient: {} }));

import { carryChoice } from "@/app/t/[slug]/OpenBook";

const KEY = "eoo:edition:the-lamp-room";
const store = new Map<string, string>();
vi.stubGlobal("window", {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  dispatchEvent: () => true,
});
const edition = () => JSON.parse(store.get(KEY)!);

describe("a choice carried into the book", () => {
  beforeEach(() => {
    store.clear();
    store.set(KEY, JSON.stringify({ set: true, title: "The Lamp Room", tone: "tense", name: "a reader" }));
    actions.permittedEditionTerms.mockReset().mockResolvedValue({ tone: "calm", canon: null });
    actions.beginLiveStory.mockReset().mockResolvedValue({ storyId: "story-1" });
    actions.chooseLive.mockReset().mockResolvedValue({ story: {} });
  });

  it("begins the story, makes the choice after chapter one, and opens at chapter two", async () => {
    await carryChoice("the-lamp-room", "keep-the-letter");
    expect(actions.chooseLive).toHaveBeenCalledWith("story-1", "keep-the-letter", { chapter: 1, branch: "" });
    expect(edition()).toMatchObject({ storyId: "story-1", made: ["keep-the-letter"], chapter: 2, beat: 0 });
    // The terms are the ones the title takes, not whatever this browser kept.
    expect(actions.beginLiveStory.mock.calls[0][0]).toMatchObject({ tone: "calm", canon: undefined });
    expect(actions.beginLiveStory.mock.calls[0][0].beginKey).toBe(edition().beginKey);
  });

  it("opens at chapter one, with the choices still to make, when the story refuses the choice", async () => {
    actions.chooseLive.mockResolvedValue({ error: "That choice can’t be made now." });
    await carryChoice("the-lamp-room", "keep-the-letter");
    expect(edition()).toMatchObject({ storyId: "story-1", made: [], chapter: 1 });
  });

  it("leaves a book already begun as it is, and one the reading page began meanwhile", async () => {
    store.set(KEY, JSON.stringify({ storyId: "older", made: ["tell"] }));
    await carryChoice("the-lamp-room", "keep-the-letter");
    expect(actions.beginLiveStory).not.toHaveBeenCalled();

    store.set(KEY, JSON.stringify({ set: true }));
    actions.chooseLive.mockImplementation(async () => {
      store.set(KEY, JSON.stringify({ ...edition(), storyId: "story-1", made: [], beat: 6 }));
      return { story: {} };
    });
    await carryChoice("the-lamp-room", "keep-the-letter");
    expect(edition()).toMatchObject({ storyId: "story-1", beat: 6 });
  });
});
