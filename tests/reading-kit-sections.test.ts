// Sections and forms on the reading page (plan UI-9): the marks a chapter is stored with reach the view typed, the page
// sets each section by its form, and a chapter with no marks reads exactly as it always did.
import { randomUUID } from "node:crypto";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PLAN, SETTINGS } from "@/fixtures/stories/settlement";
import { documentFormOf, epigraphOf, notesOf, platesHere, sectionRuns } from "@/app/t/[slug]/read/kit-marks";
import { SectionRun, type RunProps } from "@/app/t/[slug]/read/KitParts";
import { allTitles } from "@/lib/catalogue";
import { DEFAULT_GROUPS, DOCUMENT_FORMS } from "@/lib/kit-vocab";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { getStory, SAMPLE_PATHS as TITLE_PATHS } from "@/lib/reading";
import { compile, passageEnds, SECTION_FORMS, type Paragraph, type SectionView } from "@/lib/story";
import { SAMPLE_PATHS, SAMPLE_STORY, SAMPLE_TITLE } from "@/src/looks/sample-chapter";
import type { Db } from "@/src/db";
import { FORMS } from "@/src/story/plan-telling";
import { appendStoryOperations, createStory } from "@/src/story/store";
import { markedParagraph, PARAGRAPH_MARKS } from "@/src/story/telling/typeset";
import { setParagraphs, storyView } from "@/src/story/view";
import { createTestDb } from "./test-db";

vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => {}, redirect: () => {}, useRouter: () => ({}), useSearchParams: () => new URLSearchParams("state=hopeful") }));

const LETTER = ["@heading Dr. Corder", "@date 4 March 1887", "@salutation My dear Hester,", "I write because I must.", "I will say no more.", "@signature C."];
const MIXED = [...LETTER, "@break", "The house was quiet when she read it.", "She read it again."];

describe("marks, from the stored paragraphs to the view", () => {
  it("types every paragraph of a chapter with marks, and numbers its sections", () => {
    const { paragraphs, sections } = setParagraphs(MIXED, 2, ["letter", "prose"]);
    expect(paragraphs.map((p) => [p.id, p.kind, p.section, p.text])).toEqual([
      ["2.1", "heading", 0, "Dr. Corder"],
      ["2.2", "date", 0, "4 March 1887"],
      ["2.3", "salutation", 0, "My dear Hester,"],
      ["2.4", "prose", 0, "I write because I must."],
      ["2.5", "prose", 0, "I will say no more."],
      ["2.6", "signature", 0, "C."],
      ["2.7", "break", 1, ""],
      ["2.8", "prose", 1, "The house was quiet when she read it."],
      ["2.9", "prose", 1, "She read it again."],
    ]);
    // The teller is the name the heading shows; a section with no heading has none.
    expect(sections).toEqual([{ form: "letter", teller: "Dr. Corder" }, { form: "prose", teller: null }]);
  });

  it("knows every mark the writer can make, and every form the plan has", () => {
    for (const mark of PARAGRAPH_MARKS) {
      const [one] = setParagraphs([markedParagraph(mark, "Words"), "Prose."], 1).paragraphs;
      expect(one.kind, mark).toBe(mark);
    }
    expect([...SECTION_FORMS]).toEqual([...FORMS]);
    // Every form but prose is set from one of the kit's document forms.
    expect(documentFormOf("prose")).toBeNull();
    for (const form of SECTION_FORMS.filter((f) => f !== "prose")) expect(DOCUMENT_FORMS, form).toContain(documentFormOf(form));
  });

  it("leaves a chapter with no marks exactly as it was, whatever the form of its prose", () => {
    const stored = ["One.", "Two.", "Three."];
    const plain = [{ id: "3.1", text: "One." }, { id: "3.2", text: "Two." }, { id: "3.3", text: "Three." }];
    expect(setParagraphs(stored, 3)).toEqual({ paragraphs: plain });
    expect(setParagraphs(stored, 3, ["prose", "prose"])).toEqual({ paragraphs: plain });
    expect(setParagraphs(["One."], 3, [], "e")).toEqual({ paragraphs: [{ id: "3.e1", text: "One." }] });
  });

  it("sets a chapter the brief calls a letter as a letter, though the writer left no marks", () => {
    const { paragraphs, sections } = setParagraphs(["She wrote and wrote.", "She stopped."], 1, ["letter"]);
    expect(paragraphs.map((p) => p.kind)).toEqual(["prose", "prose"]);
    expect(sections).toEqual([{ form: "letter", teller: null }]);
  });

  it("drops a mark with no words but a scene break", () => {
    const { paragraphs } = setParagraphs(["Prose.", "@signature", "@break", "More."], 1);
    expect(paragraphs.map((p) => p.kind)).toEqual(["prose", "break", "prose"]);
  });

  it("breaks a passage at every section, and counts a scene break as no words", () => {
    const words = (n: number) => Array.from({ length: n }, () => "word").join(" ");
    const at = (kind: Paragraph["kind"], section: number, text = words(10)): Paragraph => ({ id: `${section}.${kind}.${text.length}`, text, kind, section });
    const paras = [at("prose", 0), at("prose", 0), at("break", 1, ""), at("prose", 1), at("prose", 1), at("heading", 2, "Mrs Hudson"), at("prose", 2)];
    expect(passageEnds(paras, paras.length, paras.length, true)).toEqual([2, 5, 7]);
    // Unsectioned paragraphs are as they were: only words and places end a passage.
    const plain = paras.map(({ id, text }) => ({ id, text }));
    expect(passageEnds(plain, plain.length, plain.length, true)).toEqual([7]);
  });

  describe("through the database", () => {
    let db: Db;
    let drop: () => Promise<void>;
    let worldId: string;
    beforeAll(async () => {
      ({ db, drop } = await createTestDb());
      worldId = randomUUID();
      await db.insertInto("world").values({ id: worldId, name: "Test world" }).execute();
    });
    afterAll(async () => drop());

    const chapterOne = async (paragraphs: string[], brief: unknown) => {
      const id = await createStory(db, worldId, { kind: "story.start", plan: PLAN, settings: SETTINGS }, "test");
      await appendStoryOperations(db, id, [], "test");
      await db.insertInto("story_chapter").values({ story_id: id, number: 1, branch: "", brief: JSON.stringify(brief), title: "A title", paragraphs: JSON.stringify(paragraphs), complete: true }).execute();
      return (await storyView(db, id))!;
    };

    it("carries the marks, the forms and the teller the page names, and nothing else of the brief", async () => {
      const brief = {
        must: ["The ledger is the culprit's own."],
        sections: [
          { telling: { form: "letter", narrator: { teller: { name: "Secret Sender" } } }, knower: "Secret Sender", covers: [0], mark: { kind: "heading", text: "Dr. Corder" }, minWords: 5, foreshadow: [], may: [], howTheyKnow: "witnessed" },
          { telling: { form: "prose" }, knower: null, covers: [], mark: { kind: "break", text: null }, minWords: 5, foreshadow: [], may: [], howTheyKnow: "witnessed" },
        ],
        part: { title: "The Part Title", number: 2, of: 3, purpose: "the turn" },
      };
      const view = await chapterOne(MIXED, brief);
      const [one] = view.chapters;
      expect(one.sections).toEqual([{ form: "letter", teller: "Dr. Corder" }, { form: "prose", teller: null }]);
      expect(one.part).toBe(2);
      expect(one.paragraphs.map((p) => p.kind)).toEqual(["heading", "date", "salutation", "prose", "prose", "signature", "break", "prose", "prose"]);
      expect(one.paragraphs.map((p) => p.section)).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1]);
      const out = JSON.stringify(view);
      for (const hidden of ["Secret Sender", "The ledger is the culprit", "The Part Title", "the turn"]) expect(out).not.toContain(hidden);
    });

    it("reads a chapter written before marks as it always was", async () => {
      const view = await chapterOne(["One.", "Two."], {});
      const [one] = view.chapters;
      expect(one.paragraphs).toEqual([{ id: "1.1", text: "One." }, { id: "1.2", text: "Two." }]);
      expect(Object.keys(one)).not.toContain("sections");
      expect(Object.keys(one)).not.toContain("part");
    });

    it("reads a brief the page does not understand as a chapter with no sections", async () => {
      const view = await chapterOne(["One."], { sections: "all of them", part: 3 });
      expect(view.chapters[0].paragraphs).toEqual([{ id: "1.1", text: "One." }]);
    });
  });
});

describe("the page sets each section by its form", () => {
  const run = (items: Paragraph[], section: SectionView, over: Partial<RunProps["kit"]> = {}): string =>
    renderToStaticMarkup(
      createElement(SectionRun, {
        items,
        section,
        kit: { scene: "asterism", sections: "heading", documents: { ...DEFAULT_GROUPS.documents, letter: "boxed" }, ...over },
        fresh: () => false,
        prose: (p) => createElement("p", { key: p.id, className: "prose" }, p.text) as ReactElement,
        say: (t) => t,
        opens: "x",
      }),
    );
  const items = setParagraphs(MIXED, 1, ["letter", "prose"]).paragraphs;
  const [letter, prose] = sectionRuns(items);

  it("groups the paragraphs given by section", () => {
    expect(sectionRuns(items).map((r) => [r.section, r.items.length])).toEqual([[0, 6], [1, 3]]);
    // Paragraphs with no section are each their own run, in order.
    expect(sectionRuns([{ id: "a", text: "A" }, { id: "b", text: "B" }]).map((r) => r.items.length)).toEqual([1, 1]);
  });

  it("sets a letter in the kit's template, with its teller as an h3, one level below a chapter's h2", () => {
    const html = run(letter.items, { form: "letter", teller: "Dr. Corder" });
    expect(html).toMatch(/role="group" aria-label="A letter"/);
    expect(html).toContain('data-form="letter" data-template="boxed"');
    expect(html.match(/<h3/g)).toHaveLength(1);
    expect(html).not.toContain("<h2");
    expect(html).toMatch(/<h3[^>]*>Dr\. Corder<\/h3>/);
    // Its parts, in order: date, salutation, the body, the signature.
    const order = ["4 March 1887", "My dear Hester,", "I write because I must.", "I will say no more.", "C."].map((t) => html.indexOf(t));
    expect(order.every((n, i) => n > (order[i - 1] ?? -1))).toBe(true);
    expect(html).toContain("beat-1.1");
  });

  it("sets a section in prose as plain paragraphs, with the kit's scene mark for a stored break", () => {
    const html = run(prose.items, { form: "prose", teller: null });
    expect(html).toContain('role="separator"');
    expect(html).toContain('data-mark="asterism"');
    expect(html).toContain("The house was quiet");
    expect(html).not.toContain("<h3");
    expect(html).not.toContain('role="group"');
  });

  it("sets a heading in a section of prose as an h3, with the kit's mark above it when asked", () => {
    const heading: Paragraph[] = [{ id: "h", text: "Mrs Hudson", kind: "heading", section: 2 }, { id: "p", text: "She said so.", kind: "prose", section: 2 }];
    expect(run(heading, { form: "prose", teller: "Mrs Hudson" }).match(/<h3/g)).toHaveLength(1);
    expect(run(heading, { form: "prose", teller: "Mrs Hudson" })).not.toContain('role="separator"');
    expect(run(heading, { form: "prose", teller: "Mrs Hudson" }, { sections: "scene" })).toContain('role="separator"');
    // The paragraph after a heading is flush; the one that opens the chapter carries the kit's first line and initial.
    expect(run(heading, { form: "prose", teller: "Mrs Hudson" })).toContain('data-flush="true"');
    expect(renderToStaticMarkup(createElement(SectionRun, { items: heading, section: { form: "prose", teller: null }, kit: { scene: "blank", sections: "heading", documents: DEFAULT_GROUPS.documents }, fresh: () => false, prose: () => null, say: (t) => t, opens: "p" }))).toContain('data-opens="true"');
  });

  it("sets a scene break that opens a letter outside it, and a break inside it as a separator", () => {
    const opening: Paragraph[] = [{ id: "b", text: "", kind: "break", section: 1 }, { id: "d", text: "5 March", kind: "date", section: 1 }, { id: "t", text: "Today.", kind: "prose", section: 1 }, { id: "z", text: "", kind: "break", section: 1 }, { id: "u", text: "Later.", kind: "prose", section: 1 }];
    const html = run(opening, { form: "diary", teller: null });
    expect(html.indexOf('data-mark="asterism"')).toBeLessThan(html.indexOf('role="group"'));
    expect(html).toContain('aria-label="A diary entry"');
    expect(html.match(/documentBreak/g)).toHaveLength(1);
  });
});

describe("what the page does with what a story may later supply", () => {
  it("sets a plate by the kit's picture frequency, and never one that does not exist", () => {
    const at = (over: Partial<Parameters<typeof platesHere>[1]> = {}) => ({ hasPlate: true, placeSeen: false, chapterPlated: false, partPlated: false, ...over });
    expect(platesHere("place", at())).toBe(true);
    expect(platesHere("place", at({ placeSeen: true }))).toBe(false);
    expect(platesHere("place", at({ chapterPlated: true, partPlated: true }))).toBe(true); // a place's own first arrival
    expect(platesHere("chapter", at({ placeSeen: true }))).toBe(true); // a place seen before, in a chapter with no plate yet
    expect(platesHere("chapter", at({ chapterPlated: true }))).toBe(false);
    expect(platesHere("part", at({ placeSeen: true, chapterPlated: true }))).toBe(true);
    expect(platesHere("part", at({ partPlated: true }))).toBe(false);
    for (const frequency of ["place", "chapter", "part"] as const) expect(platesHere(frequency, at({ hasPlate: false })), frequency).toBe(false);
  });

  it("keeps only well-formed notes and epigraphs, each note's mark once", () => {
    expect(notesOf({})).toEqual([]);
    expect(notesOf({ notes: "not a list" as never })).toEqual([]);
    expect(
      notesOf({ notes: [{ mark: "1", text: "An editor's note." }, { mark: "1", text: "Again." }, { mark: "", text: "No mark." }, { mark: "2", text: "  " }, { mark: "3", text: "Third." }, null as never] }),
    ).toEqual([{ mark: "1", text: "An editor's note." }, { mark: "3", text: "Third." }]);
    expect(epigraphOf({})).toBeNull();
    expect(epigraphOf({ epigraph: { text: "", from: "Nobody" } })).toBeNull();
    expect(epigraphOf({ epigraph: { text: "Words.", from: "A book" } })).toEqual({ text: "Words.", from: "A book" });
    expect(epigraphOf({ epigraph: { text: "Words." } })).toEqual({ text: "Words.", from: undefined });
  });
});

describe("the samples keep their marks", () => {
  it("compiles the editor's preview sample to three sections: narration, a teller's heading, and a letter", () => {
    const [one] = compile(SAMPLE_STORY, []).chapters;
    expect(one.sections).toEqual([
      { form: "prose", teller: null },
      { form: "prose", teller: "Mrs. Vane" },
      { form: "letter", teller: null },
    ]);
    const shape = one.paragraphs.map((p) => `${p.section}:${p.kind}`);
    expect(shape).toEqual(["0:prose", "0:prose", "1:break", "1:heading", "1:prose", "1:prose", "2:break", "2:date", "2:salutation", "2:prose", "2:prose", "2:prose", "2:signature", "2:prose"]);
    // The marks' words, as the engine's parser reads them; ids and the sample's own fields kept.
    expect(one.paragraphs.find((p) => p.kind === "heading")).toMatchObject({ id: "k4", text: "Mrs. Vane" });
    expect(one.paragraphs.find((p) => p.kind === "date")?.text).toBe("11 November");
    expect(one.paragraphs.find((p) => p.id === "k2")?.meets).toEqual(["Mr. Pell"]);
    // A scene break and a letter's date begin a passage of their own.
    const ends = passageEnds(one.paragraphs, one.paragraphs.length, one.paragraphs.length, true);
    const at = (id: string) => one.paragraphs.findIndex((p) => p.id === id);
    expect(ends).toEqual(expect.arrayContaining([at("k3"), at("k7")]));
  });

  it("sets the sample as the page does: a heading as an h3, two scene marks, and the letter in its template, ending at its signature", () => {
    const [one] = compile(SAMPLE_STORY, []).chapters;
    const kit = { scene: "asterism" as const, sections: "heading" as const, documents: { ...DEFAULT_GROUPS.documents, letter: "set" as const } };
    const html = sectionRuns(one.paragraphs)
      .map((run) =>
        renderToStaticMarkup(
          createElement(SectionRun, { key: run.section, items: run.items, section: one.sections![run.section], kit, fresh: () => false, prose: (p) => createElement("p", { key: p.id, className: "prose" }, p.text), say: (t) => t }),
        ),
      )
      .join("");
    expect(html.match(/<h3/g)).toHaveLength(1);
    expect(html).toMatch(/<h3[^>]*>Mrs\. Vane<\/h3>/);
    expect(html.match(/role="separator"/g)).toHaveLength(2);
    expect(html).toContain('role="group" aria-label="A letter"');
    const frame = html.slice(html.indexOf('role="group"'), html.indexOf("Ada Vane"));
    expect(frame).toContain("Dear Ottoline,");
    // The narrator's last paragraph, after the signature, stands outside the letter.
    expect(html.indexOf("read it twice")).toBeGreaterThan(html.indexOf("Ada Vane"));
    expect(html.slice(html.indexOf("Ada Vane"))).not.toMatch(/documentBody[^>]*>[^<]*read it twice/);
  });

  it("reaches the page through the Reader, which takes the sectioned path for it", async () => {
    const { Reader } = await import("@/app/t/[slug]/read/Reader");
    const html = renderToStaticMarkup(
      createElement(Reader, { slug: SAMPLE_TITLE.slug, title: SAMPLE_TITLE, story: SAMPLE_STORY, look: PUBLISHED_KITS.holmes, samples: true, sampleData: { places: {}, paths: SAMPLE_PATHS }, comfort: { night: "day", step: "standard" } }),
    );
    expect(html).toMatch(/<h3 class="[^"]*">Mrs\. Vane<\/h3>/);
    expect(html).toContain('aria-label="A letter"');
    expect(html).toContain("11 November");
    expect(html).not.toContain("@heading");
    expect(html).not.toContain("@break");
    expect(html).toContain("data-opens");
  });

  it("changes nothing for the sample titles, which have no marks", () => {
    let walked = 0;
    for (const title of allTitles()) {
      const story = getStory(title.slug);
      if (!story) continue;
      const walks = [[], ...Object.values(TITLE_PATHS[title.slug] ?? {})];
      for (const made of walks) {
        const view = compile(story, made);
        walked++;
        for (const chapter of view.chapters) {
          expect(Object.keys(chapter), title.slug).not.toContain("sections");
          for (const p of chapter.paragraphs) expect(Object.keys(p).filter((k) => k === "kind" || k === "section"), `${title.slug} ${p.id}`).toEqual([]);
          // Exactly the sample's own paragraphs, as they were: the fields compile always kept.
          const raw = story.chapters[Object.keys(story.chapters).find((id) => story.chapters[id].title === chapter.title)!].paragraphs;
          for (const p of chapter.paragraphs) {
            const own = raw.find((r) => r.id === p.id)!;
            expect(p).toEqual({ id: own.id, text: own.text, place: own.place, learns: own.learns, meets: own.meets });
          }
        }
        if (view.ending) {
          expect(Object.keys(view.ending)).not.toContain("sections");
          expect(Object.values(story.endings)).toContain(view.ending); // the very ending, not a copy
        }
      }
    }
    expect(walked).toBeGreaterThan(4);
  });
});
