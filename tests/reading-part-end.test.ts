// Between the acts: where a part has ended, the reader has chosen and the next part is not in the book yet, the page holds the
// story so far from the reader's own turns, the people met (a name with an entry opens it), one picture if one is drawn and,
// under it, one ruled line and the stage in plain words. Never what a part is for, a name not yet met, a spinner or a count.
// And the first mention of a person in the prose opens their entry.
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { syntheticPlan } from "@/fixtures/stories/long";
import { SETTINGS } from "@/fixtures/stories/settlement";
import type { Db } from "@/src/db";
import { writePlate } from "@/src/plates/files";
import { styleRef, styleAt } from "@/src/plates/style";
import { worldPlaces } from "@/src/plates/resolve";
import { interludeArt } from "@/src/story/interlude";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { fallbackPick } from "@/src/story/telling/choices";
import { storyView } from "@/src/story/view";
import { setRating } from "@/src/world/ready";
import { PartEnd } from "@/app/t/[slug]/read/KitParts";
import { captureReaderRecapAtOpen, ReaderRecap } from "@/app/t/[slug]/read/Reader";
import { nameForms, nameRuns, partEndWords, recapOf, RECAP_LINES } from "@/app/t/[slug]/read/kit-marks";
import { createTestDb } from "./test-db";
import { buildWorld } from "./world-fixture";

vi.mock("next/navigation", () => ({ useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));

const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([4, 0, 0, 0]), Buffer.from("WEBPVP8 ")]);
const told = (n: number) => `They took the turn numbered ${n}.`;
const render = (over: Partial<Parameters<typeof PartEnd>[0]> = {}) =>
  renderToStaticMarkup(createElement(PartEnd, { recap: [], people: [], onWho: () => {}, blankRef: () => {}, ...over }));
const renderReaderRecap = (over: Partial<Parameters<typeof ReaderRecap>[0]> = {}) =>
  renderToStaticMarkup(createElement(ReaderRecap, { chapters: [], live: true, returning: false, name: "Marian Quill", ...over }));

describe("the words of the wait", () => {
  it("say the honest stage in plain words, and 'set' where the stage is not known, with no count, percent or time", () => {
    expect(partEndWords("planning")).toBe("The next part is being planned.");
    expect(partEndWords("writing")).toBe("The next part is being written.");
    expect(partEndWords(undefined)).toBe("The next part is being set.");
    for (const text of [partEndWords("planning"), partEndWords("writing"), partEndWords(undefined)]) expect(text).not.toMatch(/\d|%|minute|second|chapter|generating|loading/i);
  });
});

describe("the story so far", () => {
  const chapters = (n: number) => Array.from({ length: n }, (_, i) => ({ chosen: { id: `c${i + 1}`, told: told(i + 1) } }));

  it("is the told lines of the reader's own turns, the latest few in order, without the last, which stands above", () => {
    expect(recapOf(chapters(1))).toEqual([]);
    expect(recapOf(chapters(3))).toEqual([told(1), told(2)]);
    expect(recapOf(chapters(9))).toEqual([5, 6, 7, 8].map(told));
    expect(recapOf(chapters(9))).toHaveLength(RECAP_LINES);
    // A chapter with no turn taken (the one being read) adds nothing.
    expect(recapOf([...chapters(2), { chosen: null }])).toEqual([told(1), told(2)]);
  });
});

describe("the returning reader's recap", () => {
  it("shows the story so far from chapters already left, and nothing of the current one", () => {
    const html = renderReaderRecap({
      returning: true,
      chapters: [
        { chosen: { id: "one", told: "{first} carried the letter." } },
        { chosen: { id: "two", told: "They followed the lantern." } },
        { chosen: null },
        { chosen: { id: "four", told: "The current chapter's choice." } },
      ],
    });

    expect(html).toContain("The story so far");
    expect(html).toContain("Marian carried the letter.");
    expect(html).toContain("They followed the lantern.");
    expect(html).not.toContain("The current chapter's choice.");
  });

  it("a first visit shows no recap", () => {
    const firstVisit = [{ chosen: null }];
    expect(renderReaderRecap({ chapters: firstVisit })).not.toContain("The story so far");
    expect(renderReaderRecap({ live: false, returning: true, chapters: [{ chosen: { id: "one", told: told(1) } }] })).not.toContain(
      "The story so far",
    );
  });

  it("requires saved progress and an earlier choice on opening, and does not change that decision during the session", () => {
    const firstVisit = captureReaderRecapAtOpen(null, "story-one", false, false);
    expect(firstVisit?.returning).toBe(false);
    expect(captureReaderRecapAtOpen(firstVisit, "story-one", true, true)).toBe(firstVisit);

    const returning = captureReaderRecapAtOpen(null, "story-two", true, true);
    expect(returning?.returning).toBe(true);
    expect(captureReaderRecapAtOpen(null, "story-three", true, false)?.returning).toBe(false);
  });

  it("keeps the recap above a returning reader's final chapter", () => {
    const html = renderReaderRecap({
      returning: true,
      chapters: [{ chosen: { id: "one", told: told(1) } }, { chosen: null }],
    });
    expect(html).toContain("The story so far");
  });
});

describe("reduced motion", () => {
  it("holds the page's one ruled line still, as it holds the ruled blank", () => {
    const css = readFileSync("app/t/[slug]/read/read.module.css", "utf8");
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.blankRule,\s*\.partEndRule \{\s*animation: none;/);
  });
});

describe("the part-end page, rendered", () => {
  it("holds the recap, the people met as names, one ruled line and the stage; a name with an entry is a control, one without is plain", () => {
    const html = render({ recap: [told(1), told(2)], people: [{ name: "Agnes Pell", entry: true }, { name: "Mr. Hurd", entry: false }], stage: "writing" });
    expect(html).toContain("The story so far");
    expect(html).toContain(told(1));
    expect(html).toContain(told(2));
    expect(html).toMatch(/<button[^>]*>Agnes Pell<\/button>/);
    expect(html).toMatch(/<li>Mr\. Hurd<\/li>/);
    expect(html).toContain("The next part is being written.");
    expect(html).toMatch(/aria-hidden="true"/);
    expect(html).not.toMatch(/<img|<figure|spinner|progress|role="progressbar"|%/);
  });

  it("sets the one picture only where one is drawn, never a placeholder, and the stage of each kind", () => {
    expect(render()).not.toMatch(/<img|<figure/);
    const html = render({ picture: "/plates/w/p.headpiece.x.webp?v=1", stage: "planning" });
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).toContain("p.headpiece.x.webp");
    expect(html).toContain('alt=""');
    expect(html).toContain("The next part is being planned.");
    expect(render({})).toContain("The next part is being set.");
    // No recap and no one met: the page is the rule and the stage alone.
    expect(render()).not.toContain("The story so far");
  });
});

describe("a name in the prose", () => {
  const people = nameForms(["Agnes Pell", "Mr. Ambrose Tench", "Mrs. Edith Tench"], ["Agnes Pell", "Mr. Ambrose Tench", "Mrs. Edith Tench", "Dr. Watson"]);
  const joined = (runs: { text: string }[]) => runs.map((r) => r.text).join("");

  it("opens the person at their first mention in a chapter: by full name, or by a surname no one else shares", () => {
    const seen = new Set<string>();
    const text = "Agnes Pell came in. Pell sat. Then Agnes Pell spoke to Tench.";
    const runs = nameRuns(text, people, seen);
    expect(joined(runs)).toBe(text);
    expect(runs.filter((r) => r.who)).toEqual([{ text: "Agnes Pell", who: "Agnes Pell" }]);
    expect([...seen]).toEqual(["Agnes Pell"]);
    // The next paragraph of the chapter sets no one apart a second time.
    expect(nameRuns("Agnes Pell left.", people, seen).some((r) => r.who)).toBe(false);
    // A surname two of the cast share names neither; a name inside another word is not a name.
    expect(nameRuns("Tench waited. Pellmell followed.", people, new Set()).some((r) => r.who)).toBe(false);
    expect(nameRuns("Mrs. Edith Tench waited.", people, new Set()).filter((r) => r.who).map((r) => r.who)).toEqual(["Mrs. Edith Tench"]);
  });

  it("leaves a text with no one to set apart exactly as it is", () => {
    expect(nameRuns("Nothing is named here.", people, new Set())).toEqual([{ text: "Nothing is named here." }]);
    expect(nameRuns("Agnes Pell.", [], new Set())).toEqual([{ text: "Agnes Pell." }]);
  });
});

describe("the page between the acts, as the story gives it", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let dir: string;
  let w: Awaited<ReturnType<typeof buildWorld>>;

  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    dir = await mkdtemp(path.join(tmpdir(), "interlude-"));
    vi.stubEnv("PLATES_DIR", dir);
    w = await buildWorld(db);
    await setRating(db, w.worldId, "teens", "author:test");
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
    await drop();
  });

  /** A medium story (parts of 1 to 3 chapters, then 4 to 6, and so on) read to the end of its first part, with its choice made and no chapter four yet. */
  async function atBreak() {
    const plan = syntheticPlan("medium");
    const id = await createStory(db, w.worldId, { kind: "story.start", plan, settings: SETTINGS }, "test");
    const taken: string[] = [];
    for (let after = 1; after <= 3; after++) {
      const offered = fallbackPick(await loadStory(db, id));
      await appendStoryOperations(db, id, [{ kind: "choice.offer", after, choices: offered.map((a) => ({ action: a.key, label: a.label, told: told(after), title: "A title" })) }, { kind: "choice.make", after, action: offered[0].key }], "test");
      taken.push(offered[0].key);
    }
    const branches = ["", ...taken];
    for (let n = 1; n <= 3; n++) {
      await db.insertInto("story_chapter").values({ story_id: id, number: n, branch: branches[n - 1], brief: JSON.stringify({}), title: `Chapter ${n}`, paragraphs: JSON.stringify([`${plan.cast[0].name} stood in the hall, chapter ${n}.`]), complete: true }).execute();
    }
    return { id, plan };
  }

  it("reads as a part that has ended with its turn made and nothing of the part to come: not its name, what it is for, or anyone not yet met", async () => {
    const { id, plan } = await atBreak();
    const view = (await storyView(db, id))!;
    const last = view.chapters.at(-1)!;
    expect(view.chapters).toHaveLength(3);
    expect(last).toMatchObject({ number: 3, endsPart: true, chosen: { told: told(3) } });
    expect(recapOf(view.chapters)).toEqual([told(1), told(2)]);
    expect(Object.keys(view.people)).toEqual([plan.cast[0].name]);
    const out = JSON.stringify(view);
    for (const part of plan.parts!.slice(1)) {
      expect(out).not.toContain(part.title);
      expect(out).not.toContain(part.purpose);
    }
    for (const c of plan.cast.slice(1)) expect(out).not.toContain(c.name);
    expect(out).not.toContain(plan.threads[0].answer.text);
    // No picture is drawn: the view carries none, and the page sets none.
    expect(view.interludeArt).toBeUndefined();
  });

  it("is given the first of the pictures already drawn: the next part's headpiece, else the place's plate, else none", async () => {
    const [place] = (await worldPlaces(db, w.worldId, w.seq)).filter((p) => p.name === "Blue Lantern");
    const { id } = await atBreak();
    const facts = { place: "the Blue Lantern, on the harbour steps", present: [], met: [] };
    expect(await interludeArt(db, id, facts)).toBeNull();
    expect(await interludeArt(db, id, { ...facts, headpiece: "/plates/w/headpiece.webp?v=1" })).toBe("/plates/w/headpiece.webp?v=1");
    const style = styleRef(await styleAt(db, w.worldId, w.seq));
    await writePlate(w.worldId, place.id, WEBP, "teens", dir, style);
    expect(await interludeArt(db, id, facts)).toMatch(new RegExp(`^/plates/${w.worldId}/.*\\.webp\\?v=`));
    // The headpiece still comes first; a place the plan names that the world does not have gives none.
    expect(await interludeArt(db, id, { ...facts, headpiece: "/plates/w/headpiece.webp?v=1" })).toBe("/plates/w/headpiece.webp?v=1");
    expect(await interludeArt(db, id, { ...facts, place: "a harbour nobody has drawn" })).toBeNull();
  });
});
