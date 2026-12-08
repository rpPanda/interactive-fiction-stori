import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { briefFor, EPILOGUE_MARK } from "@/src/story/director";
import { emptyStory, takeAction } from "@/src/story/state";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick, offerProblem } from "@/src/story/telling/choices";
import { wholeParagraphs } from "@/src/story/telling/write";
import { storyView } from "@/src/story/view";
import { createTestDb } from "./test-db";

const started = () => ({ ...emptyStory(), plan: PLAN, settings: SETTINGS });
const worded = (action: string) => ({ action, label: `Do ${action}`, risk: "A risk.", told: `Hester did ${action}.`, changed: `Now ${action}.`, title: `After ${action}` });

describe("writing", () => {
  it("hands over only whole paragraphs until the stream ends", () => {
    expect(wholeParagraphs("One.\n\nTwo, half", false)).toEqual(["One."]);
    expect(wholeParagraphs("One.\n\n\"Two,\" she said.", true)).toEqual(["One.", "“Two,” she said."]);
  });
});

describe("choices", () => {
  it("code's own pick is always a fair offer", () => {
    const one = started();
    const two = takeAction(one, "follow-ned");
    for (const state of [one, two, takeAction(one, "ask-lisle")]) {
      const pick = fallbackPick(state).map((a) => a.key);
      expect(pick.length).toBeGreaterThanOrEqual(2);
      expect(pick.length).toBeLessThanOrEqual(4);
      expect(offerProblem(state, pick)).toBeNull();
    }
    expect(offerProblem(two, ["accuse-lisle", "wait-holmes"])).toMatch(/solve/);
  });
});

describe("story view", () => {
  let db: Db;
  let drop: () => Promise<void>;
  beforeAll(async () => ({ db, drop } = await createTestDb()));
  afterAll(async () => drop());

  it("shows the chosen chapters only, choices once a chapter is written, and the ending with its epilogue", async () => {
    const worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Test world" }).execute();
    const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
    const chapter = (number: number, branch: string, paragraphs: string[], complete = true) =>
      db
        .insertInto("story_chapter")
        .values({ story_id: id, number, branch, brief: JSON.stringify({}), title: `T${number}${branch}`, paragraphs: JSON.stringify(paragraphs), complete })
        .execute();
    await appendStoryOperations(db, id, [{ kind: "choice.offer", after: 1, choices: ["follow-ned", "ask-lisle"].map(worded) }], "test");
    await chapter(1, "", ["Fog.", "Holmes."], false);
    let view = (await storyView(db, id))!;
    expect(view.chapters).toHaveLength(1);
    expect(view.chapters[0].choices).toEqual([]);

    await db.updateTable("story_chapter").set({ complete: true }).where("story_id", "=", id).execute();
    await chapter(2, "follow-ned", ["The den."]);
    await chapter(2, "ask-lisle", ["The office."]);
    view = (await storyView(db, id))!;
    expect(view.chapters[0].choices.map((c) => c.id)).toEqual(["follow-ned", "ask-lisle"]);

    await appendStoryOperations(db, id, [{ kind: "choice.make", after: 1, action: "follow-ned" }], "test");
    await appendStoryOperations(db, id, [{ kind: "choice.offer", after: 2, choices: ["accuse-hurd", "accuse-lisle", "wait-holmes"].map(worded) }], "test");
    await appendStoryOperations(db, id, [{ kind: "choice.make", after: 2, action: "accuse-hurd" }], "test");
    await chapter(3, "accuse-hurd", ["Hurd falls.", EPILOGUE_MARK, "Hester keeps her place."]);
    view = (await storyView(db, id))!;
    expect(view.chapters.map((c) => c.title)).toEqual(["T1", "T2follow-ned", "T3accuse-hurd"]);
    expect(JSON.stringify(view)).not.toContain("The office.");
    expect(view.chapters[0].chosen).toEqual({ id: "follow-ned", told: "Hester did follow-ned.", changed: "Now follow-ned." });
    expect(view.chapters[2].last).toBe(true);
    expect(view.chapters[2].paragraphs.map((p) => p.text)).toEqual(["Hurd falls."]);
    expect(view.ending).toEqual({ outcome: "won", line: "Hurd is exposed: he sold the settlement to Dr. Roylott for twenty pounds to cover his debts.", epilogue: [{ id: "3.e1", text: "Hester keeps her place." }] });
    expect(JSON.stringify(view)).not.toContain(PLAN.secrets.truth);
    expect((await loadStory(db, id)).ending).toBe("solved");
    expect(briefFor(await loadStory(db, id)).must.join(" ")).toContain(EPILOGUE_MARK);
  });
});
