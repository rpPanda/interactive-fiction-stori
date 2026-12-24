// The human story-quality comparison: two stored stories become pages a judge can read blind and a key kept apart.
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN_V2, SETTINGS } from "@/fixtures/stories/settlement";
import { assignLabels } from "@/eval/story-quality/format";
import { compareStories, writeComparison } from "@/scripts/story-quality-compare";
import type { Db } from "@/src/db";
import { EPILOGUE_MARK } from "@/src/story/director";
import { fromV2 } from "@/src/story/plan-v2";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick } from "@/src/story/telling/choices";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

describe("which story is A", () => {
  it("is fixed by the seed, not by the order the stories are given in, and differs between seeds", () => {
    const ids: [string, string] = ["one", "two"];
    expect(assignLabels(["two", "one"], "s")).toEqual(assignLabels(ids, "s"));
    const firsts = new Set(Array.from({ length: 20 }, (_, i) => assignLabels(ids, `seed-${i}`)[0]));
    expect([...firsts].sort()).toEqual(["one", "two"]);
  });
});

describe("the comparison of two stored stories", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let dir: string;
  let ids: [string, string];
  const plan = fromV2(PLAN_V2);
  const chapters = plan.acts.length;

  /** A finished story whose every chapter and ending carry `mark`, with one model call priced at `usd`. */
  async function finished(worldId: string, mark: string, usd: number | null) {
    const id = await createStory(db, worldId, { kind: "story.start", plan, settings: SETTINGS }, "test");
    const branches = [""];
    for (let after = 1; after < chapters; after++) {
      const offered = fallbackPick(await loadStory(db, id));
      await appendStoryOperations(
        db,
        id,
        [
          { kind: "choice.offer", after, choices: offered.map((a) => ({ action: a.key, label: a.label, told: "They chose.", title: "A title" })) },
          { kind: "choice.make", after, action: offered[0].key },
        ],
        "test",
      );
      branches.push(offered[0].key);
    }
    for (let n = 1; n <= chapters; n++) {
      const paragraphs = [`${mark} chapter ${n} prose.`, ...(n === chapters ? [EPILOGUE_MARK, `${mark} epilogue prose.`] : [])];
      await db.insertInto("story_chapter").values({ story_id: id, number: n, branch: branches[n - 1], brief: JSON.stringify({}), title: `Secret title ${mark}`, paragraphs: JSON.stringify(paragraphs), complete: true }).execute();
    }
    await db
      .insertInto("model_call")
      .values({ id: randomUUID(), unit: `story/${id}/1/start`, stage: "test", prompt_id: "test", prompt_version: 1, provider: "maker", model: `model-${mark}`, settings: {}, request_sha256: "test", request: {}, cost_usd: usd, latency_ms: 1234, attempt: 1, fallback_used: false })
      .execute();
    return id;
  }

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    dir = await mkdtemp(path.join(tmpdir(), "story-quality-"));
    const { worldId } = await buildWorld(db);
    ids = [await finished(worldId, "Amber", 0.25), await finished(worldId, "Birch", null)];
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
    await drop();
  });

  it("writes pages with the prose, choices and ending but nothing of their source, and a key apart from them", async () => {
    const out = path.join(dir, "full");
    await writeComparison(out, await compareStories(db, ids));
    expect((await readdir(out)).sort()).toEqual(["key.json", "pages"]);
    expect((await readdir(path.join(out, "pages"))).sort()).toEqual(["A.md", "B.md"]);
    for (const target of [out, path.join(out, "pages")]) expect((await stat(target)).mode & 0o077).toBe(0);
    for (const target of [path.join(out, "key.json"), path.join(out, "pages", "A.md"), path.join(out, "pages", "B.md")]) {
      expect((await stat(target)).mode & 0o077).toBe(0);
    }
    const key = JSON.parse(await readFile(path.join(out, "key.json"), "utf8"));
    for (const label of ["A", "B"]) {
      const page = await readFile(path.join(out, "pages", `${label}.md`), "utf8");
      const mark = key.stories[label].storyId === ids[0] ? "Amber" : "Birch";
      expect(page).toContain(`${mark} chapter ${chapters} prose.`);
      expect(page).toContain(`${mark} epilogue prose.`);
      expect(page).toContain("**Choices offered:**");
      expect(page).toContain("**(taken)**");
      for (const hidden of [...ids, plan.title, "Secret title", `model-${mark}`, "maker", "0.25", "1234"]) expect(page).not.toContain(hidden);
      expect(key.stories[label]).toEqual({
        storyId: ids[mark === "Amber" ? 0 : 1],
        proseWordsShown: 4 * chapters + 3,
        models: [`maker/model-${mark}`],
        costUsd: mark === "Amber" ? 0.25 : "unknown",
        modelCallLatencyMs: 1234,
      });
    }
    await expect(writeComparison(out, await compareStories(db, ids))).rejects.toThrow("EEXIST");
  });

  it("shows only the first chapter and its offered choices in the chapter-1 mode, never the ending or the choice taken", async () => {
    const { pages, key } = await compareStories(db, ids, { chapterOne: true });
    expect(key.mode).toBe("chapter-1");
    for (const page of pages) {
      expect(page).toMatch(/(Amber|Birch) chapter 1 prose\./);
      expect(page).toContain("**Choices offered:**");
      expect(page).not.toMatch(/chapter 2|epilogue|## Ending|taken/);
    }
  });
});
