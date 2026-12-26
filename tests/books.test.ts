import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { arrivingBook, begunSavedPlanIds, BookSections } from "@/app/books/Books";
import { bookCount, finishedLine, placeLines, plate, sortBooks, tally, whenLine } from "@/lib/books";
import { beginNewEdition, openBook, openedTerms, splitKey, type Edition, type SavedTitle } from "@/lib/edition";

const at = (day: number, hour = 12, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const NOW = at(9, 12);

describe("Your books section order", () => {
  it("puts Reading now before planned and ready titles in the rendered shelf", () => {
    const section = (id: string, title: string) =>
      createElement("section", { "aria-labelledby": id }, createElement("h2", { id }, title));
    const html = renderToStaticMarkup(
      createElement(BookSections, {
        reading: section("reading", "Reading now"),
        planning: section("planning", "Being prepared"),
        ready: section("ready", "Ready for you"),
        saved: section("saved", "Saved for later"),
        finished: section("finished", "Finished"),
      }),
    );

    expect([...html.matchAll(/<h2 id="([^"]+)"/g)].map(([, id]) => id)).toEqual([
      "reading",
      "planning",
      "ready",
      "saved",
      "finished",
    ]);
  });

  it("removes a save when any edition of its slug is in the reader's library", () => {
    const saved: [string, SavedTitle][] = [
      ["plan-a", { slug: "kept-title", title: "Kept title", world: "A world", savedAt: NOW }],
      ["plan-b", { slug: "later-title", title: "Later title", world: "A world", savedAt: NOW }],
    ];
    const editions: [string, Edition][] = [["kept-title#412", opened("Kept title")]];

    expect(begunSavedPlanIds(saved, editions)).toEqual(["plan-a"]);
  });
});

const opened = (title: string, rest: Edition = {}): Edition => ({
  storyId: `story-${title}`,
  title,
  world: "Sherlock Holmes’s London",
  telling: "Through Agnes Pell’s eyes",
  number: 421,
  name: "Ines Hart",
  ...rest,
});

describe("sortBooks", () => {
  const records: [string, Edition][] = [
    ["lamplighters-ledger", { number: 412, name: "Nell", made: ["follow"] }], // a synthetic sample: no story, no book
    ["older", opened("Older", { readAt: at(5), begunAt: at(2) })],
    ["newer", opened("Newer", { readAt: at(8, 23, 10), begunAt: at(7) })],
    ["done", opened("Done", { ended: "hopeful", endedOn: "2026-12-06", readAt: at(6), begunAt: at(3) })],
    ["ask:abc", { ask: { key: "abc", world: "Sherlock Holmes’s London", at: at(9, 11, 40) } }],
    ["a-case-of-your-own", { storyId: "old-story", name: "Hester", arrivedAt: at(4) }], // made by the retired live title
    ["planned-for-you", { title: "Planned For You", world: "Sherlock Holmes’s London", readAt: at(9, 11, 50), picture: { src: "/plates/w/p.webp", alt: "A street." } }], // asked for, planned, not opened
  ];
  const shelf = sortBooks(records);

  it("sortBooks carries each edition's length, and null when it has none", () => {
    const books = sortBooks([
      ["medium", opened("Medium", { length: "medium" })],
      ["without-length", opened("Without length")],
    ]).reading;

    expect(books.map(({ slug, length }) => [slug, length])).toEqual([
      ["medium", "medium"],
      ["without-length", null],
    ]);
  });

  it("counts a record once it has a story, and keeps samples and asked-for titles out of the count", () => {
    expect(shelf.reading.map((b) => b.slug)).toEqual(["newer", "older", "a-case-of-your-own"]);
    expect(shelf.finished.map((b) => b.slug)).toEqual(["done"]);
    expect(shelf.asked).toHaveLength(1);
    expect(shelf.ready.map((b) => [b.slug, b.href, b.picture?.src])).toEqual([["planned-for-you", "/t/planned-for-you", "/plates/w/p.webp"]]);
    expect(bookCount(shelf)).toBe(4);
  });

  it("reads an older record's title from the catalogue and opens it where it still reads", () => {
    const old = shelf.reading.find((b) => b.slug === "a-case-of-your-own")!;
    expect(old.title).toBe("A Case of Your Own");
    expect(old.href).toBe("/samples/a-case-of-your-own/read");
    expect(old.readAt).toBe(at(4));
    expect(shelf.reading[0].href).toBe("/t/newer/read");
  });

  it("prints the bookplate from the records", () => {
    const p = plate(shelf);
    expect(p).toMatchObject({ name: "Ines Hart", editions: 4, finished: 1, since: at(2) });
    expect(tally(p, NOW)).toBe("Four editions since 2 December. One finished.");
    expect(tally(plate(sortBooks([])), NOW)).toBe("No books yet.");
  });

  it("carries each edition's length, and null when it has none", () => {
    const books = sortBooks([
      ["medium", opened("Medium", { length: "medium", readAt: at(8) })],
      ["unset", opened("Unset", { readAt: at(7) })],
    ]).reading;
    expect(books.map((b) => [b.slug, b.length])).toEqual([
      ["medium", "medium"],
      ["unset", null],
    ]);
  });
});

describe("what a book says of its place", () => {
  const book = sortBooks([["newer", opened("Newer", { readAt: at(8, 23, 10), made: [], beat: 4 })]]).reading[0];
  const chapter = (number: number, complete: boolean, chosen: string | null = null) => ({ number, complete, chosen: chosen ? { id: chosen } : null });

  it("keeps the place of a reader who has begun the chapter", () => {
    const story = { target: 3, chapters: [chapter(1, true)], ending: null };
    expect(placeLines(book, story, NOW)).toEqual({
      where: "Chapter 1 of about 3.",
      when: "Last read yesterday at 23:10. Your place is kept.",
    });
  });

  it("uses the live story target without falling back to an older chapter count", () => {
    const novel = { ...book, edition: { ...book.edition, length: "novel" as const } };
    expect(placeLines(novel, { target: 12, chapters: [chapter(1, true)], ending: null }, NOW).where).toBe(
      "Chapter 1 of about 12.",
    );
  });

  it("says when the next chapter is written and waiting, or still being set", () => {
    const made = sortBooks([["newer", opened("Newer", { readAt: at(8), made: ["follow"], beat: 0 })]]).reading[0];
    const written = { target: 3, chapters: [chapter(1, true, "follow"), chapter(2, true)], ending: null };
    expect(placeLines(made, written, NOW).when).toBe("Chapter two is ready for you.");
    const setting = { target: 3, chapters: [chapter(1, true, "follow"), chapter(2, false)], ending: null };
    expect(placeLines(made, setting, NOW).when).toBe("Chapter two is being set.");
  });

  it("does not trust a kept place that is on other choices than the engine's", () => {
    const story = { target: 3, chapters: [chapter(1, true, "tell"), chapter(2, true)], ending: null };
    expect(placeLines(book, story, NOW).when).toBe("Chapter two is ready for you.");
  });

  it("falls back to what the record knows when the engine has no story", () => {
    expect(placeLines(book, null, NOW)).toEqual({ where: null, when: "Last read yesterday at 23:10. Your place is kept." });
  });

  it("describes a finished book", () => {
    const done = sortBooks([["done", opened("Done", { ended: "hopeful", endedOn: "2026-12-06" })]]).finished[0];
    const story = { target: 3, chapters: [chapter(1, true), chapter(2, true), chapter(3, true)], ending: { line: "It ended." } };
    expect(finishedLine(done, story, NOW)).toBe("Three chapters. Finished 6 December.");
  });
});

describe("whenLine", () => {
  it("names the day the way a reader would", () => {
    expect(whenLine(at(9, 8, 5), NOW)).toBe("today at 08:05");
    expect(whenLine(at(8, 23, 10), NOW)).toBe("yesterday at 23:10");
    expect(whenLine(at(5, 9, 30), NOW)).toBe("on Saturday at 09:30");
    expect(whenLine(at(1, 9, 30), NOW)).toBe("on 1 December");
  });
});

describe("a book arriving on the finished shelf", () => {
  const { finished } = sortBooks([
    ["first", opened("First", { ended: "dark", endedOn: "2026-12-04" })],
    ["second", opened("Second", { ended: "hopeful", endedOn: "2026-12-06" })],
  ]);

  it("slides in the newest book once, whatever key it is later kept under", () => {
    expect(arrivingBook(finished, "story-First")).toBe("second");
    expect(arrivingBook(finished, "story-First\nstory-Second")).toBeNull();
    const kept = sortBooks([["second#421", opened("Second", { ended: "hopeful", endedOn: "2026-12-06" })]]).finished;
    expect(arrivingBook(kept, "story-Second")).toBeNull();
  });

  it("does not move a shelf the reader already had, but does move a first finished book", () => {
    expect(arrivingBook(finished, null)).toBeNull();
    expect(arrivingBook(finished.slice(1), null)).toBe("first");
  });
});

describe("beginning a new edition of a finished book", () => {
  const store = new Map<string, string>();
  let refuse: (key: string) => boolean = () => false; // keys the browser will not keep
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (refuse(k)) throw new Error("QuotaExceededError");
        store.set(k, v);
      },
      removeItem: (k: string) => void store.delete(k),
    },
    dispatchEvent: () => true,
  });
  afterEach(() => {
    store.clear();
    refuse = () => false;
  });

  it("keeps the finished copy in Your books, readable at its own address, beside the new edition", () => {
    const finished = opened("Done", { ended: "hopeful", endedOn: "2026-12-06", number: 412, made: ["follow", "tell"], beat: 9, readAt: at(6) });
    store.set("eoo:edition:done", JSON.stringify(finished));

    const number = beginNewEdition("done", {});
    expect(number).toBeGreaterThan(412);
    expect(JSON.parse(store.get("eoo:edition:done#412")!)).toEqual(finished);
    expect(JSON.parse(store.get("eoo:edition:done")!)).toMatchObject({ number, set: true, title: "Done" });
    expect(JSON.parse(store.get("eoo:edition:done")!).storyId).toBeUndefined();

    const records = [...store].map(([k, v]) => [k.replace("eoo:edition:", ""), JSON.parse(v)] as [string, Edition]);
    const shelf = sortBooks(records);
    expect(shelf.finished.map((b) => [b.key, b.slug, b.href])).toEqual([["done#412", "done", "/t/done/read?copy=412"]]);
    expect(shelf.ready.map((b) => b.key)).toEqual(["done"]);
    expect(splitKey("done#412")).toEqual({ slug: "done", copy: 412 });
    expect(splitKey("ask:abc")).toEqual({ slug: "ask:abc", copy: null });
  });

  it("never loses the finished edition when its copy cannot be kept: nothing changes and the caller is told", () => {
    const finished = opened("Done", { ended: "hopeful", endedOn: "2026-12-06", number: 412 });
    store.set("eoo:edition:done", JSON.stringify(finished));
    refuse = (key) => key.includes("#"); // the copy's write is refused; a plain replacement would be accepted

    expect(beginNewEdition("done", null)).toBeNull();
    expect(JSON.parse(store.get("eoo:edition:done")!)).toEqual(finished);
    expect([...store.keys()].filter((k) => k.includes("#"))).toEqual([]);
  });

  it("holds a copy not yet begun to the closeness options on offer, and leaves a begun book's as it began", () => {
    store.set("eoo:edition:done", JSON.stringify(opened("Done", { ended: "hopeful", number: 412, canon: "after" })));
    beginNewEdition("done", { canon: "after" });
    expect(JSON.parse(store.get("eoo:edition:done")!).canon).toBe("keep");
    expect(JSON.parse(store.get("eoo:edition:done#412")!).canon).toBe("after");

    const title = { slug: "fresh", title: "Fresh", hook: "h", question: "q", telling: "t", viewpoints: [], world: { name: "W" }, tone: "tense" as const, canon: "keep" as const, picture: null };
    store.set("eoo:edition:fresh", JSON.stringify({ canon: "after", name: "Ines" }));
    expect(openBook(title).canon).toBe("keep");
    store.set("eoo:edition:fresh", JSON.stringify({ canon: "after", storyId: "s" }));
    expect(openBook(title).canon).toBe("after");
  });

  it("keeps an optional protagonist-pronoun preference with the edition, and can return to inference", () => {
    const title = {
      slug: "pronouns",
      title: "Pronouns",
      hook: "h",
      question: "q",
      telling: "t",
      viewpoints: [],
      world: { name: "W" },
      tone: "tense" as const,
      canon: "keep" as const,
      picture: null,
    };
    expect(openBook(title, { protagonistPronouns: "she" }).protagonistPronouns).toBe("she");
    expect(openBook(title, { protagonistPronouns: null }).protagonistPronouns).toBeUndefined();

    const chosen = openBook(title, { protagonistPronouns: "he" });
    store.set("eoo:edition:pronouns", JSON.stringify({ ...chosen, storyId: "story-pronouns", ended: "hopeful" }));
    beginNewEdition("pronouns", { protagonistPronouns: "he" });
    expect(JSON.parse(store.get("eoo:edition:pronouns")!).protagonistPronouns).toBe("he");
  });

  it("carries into a new edition only the terms the title takes, and none where it is not open to the reader", () => {
    store.set("eoo:edition:told", JSON.stringify(opened("Told", { ended: "hopeful", number: 412, tone: "wry", canon: "after", narration: { person: "second" }, protagonistPronouns: "she" })));
    beginNewEdition("told", { tone: "wry", canon: null, narration: { person: "second" }, protagonistPronouns: null });
    const next = JSON.parse(store.get("eoo:edition:told")!);
    expect(next).toMatchObject({ tone: "wry", narration: { person: "second" } });
    expect(next).not.toHaveProperty("canon");
    expect(next).not.toHaveProperty("protagonistPronouns");

    beginNewEdition("told", null);
    expect(JSON.parse(store.get("eoo:edition:told")!)).not.toHaveProperty("tone");
  });

  it("carries the reader's description of the protagonist into a new edition while the title takes it", () => {
    const about = "a grown woman of thirty";
    store.set("eoo:edition:adult", JSON.stringify(opened("Adult", { ended: "hopeful", number: 412, protagonistAbout: about })));
    beginNewEdition("adult", { protagonistAbout: about });
    expect(JSON.parse(store.get("eoo:edition:adult")!).protagonistAbout).toBe(about);
    beginNewEdition("adult");
    expect(JSON.parse(store.get("eoo:edition:adult")!).protagonistAbout).toBe(about);
    beginNewEdition("adult", { protagonistAbout: null });
    expect(JSON.parse(store.get("eoo:edition:adult")!)).not.toHaveProperty("protagonistAbout");
  });

  it("keeps the terms an edition held when no check was made, and a failed check leaves a book's stored terms as they were", async () => {
    store.set("eoo:edition:told", JSON.stringify(opened("Told", { ended: "hopeful", number: 412, tone: "wry", canon: "after", narration: { person: "second" }, protagonistPronouns: "she" })));
    beginNewEdition("told");
    expect(JSON.parse(store.get("eoo:edition:told")!)).toMatchObject({ tone: "wry", canon: "keep", narration: { person: "second" }, protagonistPronouns: "she" });

    store.set("eoo:edition:told", JSON.stringify(opened("Told", { tone: "wry", canon: "depart", narration: { person: "second" }, protagonistPronouns: "she" })));
    const title = { slug: "told", title: "Told", hook: "h", question: "q", telling: "t", viewpoints: [], world: { name: "W" }, tone: "tense" as const, canon: "keep" as const, picture: null };
    openBook(title, await openedTerms(Promise.reject(new Error("offline")), title.tone));
    expect(JSON.parse(store.get("eoo:edition:told")!)).toMatchObject({ tone: "wry", canon: "depart", narration: { person: "second" }, protagonistPronouns: "she" });
  });
});
