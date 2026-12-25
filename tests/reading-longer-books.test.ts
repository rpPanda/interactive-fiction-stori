// Longer books on the reading page (plan UI-6): a part opens on its title page, with the told line that led there and
// never what the part is for; the journal says where the reader is in parts and chapters; the reader's place is a library
// key of its own; the first paint wears the reader's own light from a cookie; a seat of a withheld role is named by the
// people it meets.
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Journal } from "@/app/t/[slug]/read/Journal";
import { syntheticPlan } from "@/fixtures/stories/long";
import { SETTINGS } from "@/fixtures/stories/settlement";
import { seatLabels, castLine } from "@/app/t/[slug]/edition/terms";
import { comfortOf, NIGHT_COOKIE, TEXT_COOKIE } from "@/lib/comfort-cookie";
import type { ReadTitle } from "@/lib/read-title";
import type { Place } from "@/lib/reading-text";
import type { SamplePaths } from "@/lib/reading";
import { PUBLISHED_KITS } from "@/lib/published-looks";
import { compile, landingOf, opensPart, partFields, whereLine, type Paragraph, type PartSpan, type SampleStory } from "@/lib/story";
import { keyKind, shouldTakeServer } from "@/src/library/keys";
import { checkEntry } from "@/src/library/schema";
import type { Db } from "@/src/db";
import { DEFAULT_CAST, type CastPicker } from "@/src/story/cast-policy";
import { fallbackPick } from "@/src/story/telling/choices";
import { appendStoryOperations, createStory, loadStory } from "@/src/story/store";
import { storyView } from "@/src/story/view";
import { createTestDb } from "./test-db";

const search = vi.hoisted(() => ({ state: "" }));
const session = vi.hoisted(() => ({ user: null as { id: string; email: string; name: string; role: "reader" } | null }));
vi.mock("@/src/auth/session", () => ({ getSessionUser: async () => session.user }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => {}, redirect: () => {}, useRouter: () => ({}), useSearchParams: () => new URLSearchParams(search.state) }));

const PARTS: PartSpan[] = [
  { title: "The Long Fog", from: 1, to: 2 },
  { title: "The Reckoning", from: 3, to: 3 },
  { title: "Afterwards", from: 4, to: 4 },
];

const paragraph = (id: string, text: string): Paragraph => ({ id, text });
const chapter = (title: string, next?: string) => ({
  title,
  paragraphs: [paragraph(`${title}-1`, `The first paragraph of ${title}.`), paragraph(`${title}-2`, `The second paragraph of ${title}.`)],
  ...(next ? { choices: [{ id: `to-${next}`, label: `Go on to ${next}`, told: `They went on to ${next}.`, next }] } : { ending: "hopeful" }),
});

/** A four-chapter story in three parts, walked straight through. */
const STORY: SampleStory = {
  slug: "parts-sample",
  target: 4,
  start: "one",
  parts: PARTS,
  people: {},
  chapters: { one: chapter("One", "two"), two: chapter("Two", "three"), three: chapter("Three", "four"), four: chapter("Four") },
  endings: { hopeful: { tone: "hopeful", line: "It came right.", epilogue: [paragraph("e1", "The end of it.")] } },
};
const PATHS: SamplePaths = { "parts-sample": { turn: ["to-two", "to-three"], hopeful: ["to-two", "to-three", "to-four"] } };
const TITLE: ReadTitle = {
  slug: "parts-sample",
  title: "The Fog Ledger",
  genre: "mystery",
  world: null,
  cast: [],
  chapterOne: "One",
  sampleOpening: null,
  defaultName: "Marian Quill",
  defaultTone: "wry",
  retired: false,
  live: false,
  viewpoint: null,
};

async function page(state: string, first?: { night: "auto" | "day" | "night"; step: "small" | "standard" | "large" }) {
  search.state = state ? `state=${state}` : "";
  const { Reader } = await import("@/app/t/[slug]/read/Reader");
  return renderToStaticMarkup(createElement(Reader, { slug: TITLE.slug, title: TITLE, story: STORY, look: PUBLISHED_KITS.holmes, samples: true, sampleData: { places: {}, paths: PATHS }, first }));
}

describe("a part's title page", () => {
  it("opens each part, the first included, with its name; the told line that led into it stands there, and nowhere else", async () => {
    // The story as it is set in the column: the contents of the bound edition and the journal's record come after it.
    const whole = await page("hopeful");
    const html = whole.slice(0, whole.indexOf('id="bound-heading"'));
    expect(html.length).toBeGreaterThan(0);
    for (const part of PARTS) expect(html).toContain(part.title);
    const at = (needle: string) => html.indexOf(needle);
    // Each title page comes before its chapter's heading, and Part two's holds the told line of the choice after chapter two.
    expect(at('id="part-1"')).toBeLessThan(at('id="chapter-1"'));
    expect(at('id="part-2"')).toBeGreaterThan(at('id="chapter-2"'));
    expect(at('id="part-2"')).toBeLessThan(at('id="chapter-3"'));
    expect(at("They went on to three.")).toBeGreaterThan(at('id="part-2"'));
    expect(at("They went on to three.")).toBeLessThan(at('id="chapter-3"'));
    expect(html.match(/They went on to three\./g)).toHaveLength(1);
    // A choice inside a part is told at the foot of its chapter, as it always was.
    expect(at("They went on to two.")).toBeGreaterThan(at('id="chapter-1"'));
    expect(at("They went on to two.")).toBeLessThan(at('id="chapter-2"'));
    expect(html.match(/id="part-\d"/g)).toHaveLength(3);
    // Part one has no line that led there.
    expect(html.slice(at('id="part-1"'), at('id="chapter-1"'))).not.toContain("went on to");
  });

  it("finds the chapters that open a part, and none in a story of one part", () => {
    const view = compile(STORY, ["to-two", "to-three", "to-four"]);
    expect(view.chapters.map((_, i) => opensPart(view.chapters, i))).toEqual([true, false, true, true]);
    expect(view.chapters.map((c) => [c.part, c.parts, c.endsPart === true])).toEqual([
      [1, 3, false],
      [1, 3, true],
      [2, 3, true],
      [3, 3, false],
    ]);
    const plain = compile({ ...STORY, parts: undefined }, ["to-two"]);
    expect(plain.chapters.map((_, i) => opensPart(plain.chapters, i))).toEqual([false, false]);
    expect(plain.chapters.every((c) => c.part === undefined && c.partTitle === undefined)).toBe(true);
  });

  it("takes from a plan's part its name and place only, never what it is for", () => {
    const secret = "The murderer is the clerk.";
    const parts = [{ title: "Fog", from: 1, to: 2, purpose: secret }, { title: "Rain", from: 3, to: 4, purpose: secret }] as unknown as PartSpan[];
    const out = JSON.stringify([1, 2, 3, 4].map((n) => partFields(parts, n)));
    expect(out).toContain("Fog");
    expect(out).not.toContain(secret);
    expect(partFields(parts, 9)).toEqual({});
  });
});

describe("where you are, in a longer book", () => {
  it("says the part and the chapter, or the chapter alone in a story of one part", () => {
    expect(whereLine({ number: 6, part: 2, parts: 4 })).toBe("part two of four, chapter six");
    expect(whereLine({ number: 6 })).toBe("chapter six");
  });

  it("is in the journal of the page", async () => {
    const html = await page("turn");
    expect(html).toContain("Part two of three, chapter three, Three.");
    expect(await page("hopeful")).toContain("It ended in part three of three, chapter four.");
  });

  it("uses the story's target count without guessing a length label or a missing target", () => {
    const view = compile(STORY, []);
    const markup = (target?: number) =>
      renderToStaticMarkup(
        createElement(Journal, {
          open: false,
          onClose: () => {},
          title: TITLE,
          view: target === undefined ? null : { ...view, target },
          chapter: view.chapters[0],
          ended: null,
          read: [],
          place: null,
          name: TITLE.defaultName,
          wholeChapter: false,
          onWholeChapter: () => {},
          reduced: false,
          journalName: "Journal",
          night: false,
          nightChoice: "auto",
          onNight: () => {},
          textStep: "standard",
          onTextStep: () => {},
        }),
      );
    expect(markup(11)).toContain("About eleven chapters.");
    expect(markup(11)).not.toContain("medium length");
    expect(markup()).not.toContain("About three chapters.");
  });
});

describe("waiting and failure on the page", () => {
  it("keeps a plain line and two quiet actions beside a wait for the next words", async () => {
    const html = await page("turn");
    expect(html).toContain("This chapter is still being set.");
    expect(html).not.toMatch(/Your place is (?:kept|saved)/);
    expect(html).toContain("Read the story so far</button>");
    expect(html).toContain(">Your books</a>");
  });

  it("uses one live announcement region for a reading wait", async () => {
    const html = await page("turn");
    expect(html.match(/role="status"/g)).toHaveLength(1);
  });

  it("says a failed chapter in plain words, with Try again and no technical detail", async () => {
    const html = await page("offline");
    const from = html.indexOf("We could not finish the next chapter.");
    const failure = html.slice(from, html.indexOf("</div>", from));
    expect(failure).toContain("Everything you have read is still here.");
    expect(failure).toContain("Try again");
    expect(failure).not.toMatch(/keys?|budget|limit|paused/i);
  });
});

describe("place plates on the reading page", () => {
  it("reserves a lazy, async image slot before the prose", async () => {
    search.state = "state=hopeful";
    const first = STORY.chapters.one.paragraphs[0];
    const story: SampleStory = {
      ...STORY,
      chapters: { ...STORY.chapters, one: { ...STORY.chapters.one, paragraphs: [{ ...first, place: "blue-lantern" }, ...STORY.chapters.one.paragraphs.slice(1)] } },
    };
    const place: Place = {
      name: "Blue Lantern",
      subject: "A harbour inn.",
      plate: { src: "/plates/blue-lantern.webp", alt: "An illustration of the Blue Lantern.", width: 1536, height: 1024 },
    };
    const { Reader } = await import("@/app/t/[slug]/read/Reader");
    const html = renderToStaticMarkup(
      createElement(Reader, {
        slug: TITLE.slug,
        title: TITLE,
        story,
        look: PUBLISHED_KITS.holmes,
        samples: true,
        sampleData: { places: { "blue-lantern": place }, paths: PATHS },
      }),
    );

    expect(html.indexOf("<figure")).toBeLessThan(html.indexOf("The first paragraph of One."));
    expect(html).toContain('alt="An illustration of the Blue Lantern."');
    expect(html).toContain('width="1536" height="1024"');
    expect(html).toContain('loading="lazy" decoding="async"');
  });

  it("leaves an undrawn place as prose without an empty plate frame", async () => {
    search.state = "state=hopeful";
    const first = STORY.chapters.one.paragraphs[0];
    const story: SampleStory = {
      ...STORY,
      chapters: { ...STORY.chapters, one: { ...STORY.chapters.one, paragraphs: [{ ...first, place: "undrawn-place" }, ...STORY.chapters.one.paragraphs.slice(1)] } },
    };
    const { Reader } = await import("@/app/t/[slug]/read/Reader");
    const html = renderToStaticMarkup(
      createElement(Reader, {
        slug: TITLE.slug,
        title: TITLE,
        story,
        look: PUBLISHED_KITS.holmes,
        samples: true,
        sampleData: { places: { "undrawn-place": { name: "Unillustrated place", subject: "A place with no plate." } }, paths: PATHS },
      }),
    );

    expect(html).toContain("The first paragraph of One.");
    expect(html).not.toContain("Unillustrated place");
  });
});

describe("the story as the reader's view hands it over", () => {
  let db: Db;
  let drop: () => Promise<void>;
  let worldId: string;
  beforeAll(async () => {
    ({ db, drop } = await createTestDb());
    worldId = randomUUID();
    await db.insertInto("world").values({ id: worldId, name: "Test world" }).execute();
  });
  afterAll(async () => drop());

  async function begin(size: "medium" | "novel", choices: number) {
    const plan = syntheticPlan(size);
    const id = await createStory(db, worldId, { kind: "story.start", plan, settings: SETTINGS }, "test");
    const taken: string[] = [];
    for (let after = 1; after <= choices; after++) {
      const offered = fallbackPick(await loadStory(db, id));
      await appendStoryOperations(db, id, [{ kind: "choice.offer", after, choices: offered.map((a) => ({ action: a.key, label: a.label, told: a.label, title: "A title" })) }, { kind: "choice.make", after, action: offered[0].key }], "test");
      taken.push(offered[0].key);
    }
    const branches = ["", ...taken];
    for (let n = 1; n <= choices + 1; n++) {
      await db.insertInto("story_chapter").values({ story_id: id, number: n, branch: branches[n - 1], brief: JSON.stringify({}), title: `Chapter ${n}`, paragraphs: JSON.stringify([`Paragraph of chapter ${n}.`]), complete: true }).execute();
    }
    return { id, plan };
  }

  it("names each chapter's part, and the part's end, and never says what a part is for", async () => {
    const { id, plan } = await begin("medium", 3);
    const view = (await storyView(db, id))!;
    expect(view.chapters.map((c) => [c.number, c.part, c.partTitle, c.parts, c.endsPart === true])).toEqual([
      [1, 1, "The Missing Copy", 4, false],
      [2, 1, "The Missing Copy", 4, false],
      [3, 1, "The Missing Copy", 4, true],
      [4, 2, "The Shop and Its People", 4, false],
    ]);
    expect(opensPart(view.chapters, 3)).toBe(true);
    const out = JSON.stringify(view);
    for (const part of plan.parts!) expect(out).not.toContain(part.purpose);
    // Parts that have not begun are not named: the view holds the chapters read, each with its own part's name.
    expect(out).not.toContain("Baker Street");
    expect(out).not.toContain("The Reckoning");
  });
});

describe("the reader's place, a library key of its own", () => {
  const storyId = randomUUID();
  const place = (readAt: number, at = "4.12") => JSON.stringify({ storyId, at, readAt });
  let testDb: Awaited<ReturnType<typeof createTestDb>>;
  let actions: typeof import("@/app/library/actions");
  const saved = { DATABASE_URL: process.env.DATABASE_URL };
  beforeAll(async () => {
    testDb = await createTestDb();
    process.env.DATABASE_URL = testDb.url;
    await testDb.db.insertInto("auth_user").values({ id: "reader-a", name: "a", email: "a@example.com" }).execute();
    actions = await import("@/app/library/actions");
  });
  afterAll(async () => {
    await (globalThis as unknown as { libraryDb?: { destroy(): Promise<void> } }).libraryDb?.destroy();
    process.env.DATABASE_URL = saved.DATABASE_URL;
    await testDb.drop();
  });
  beforeEach(async () => {
    await testDb.db.deleteFrom("reader_store").execute();
    session.user = { id: "reader-a", email: "a@example.com", name: "a", role: "reader" };
  });

  it("is a library key beside its edition, never one for another prefix", () => {
    expect(keyKind("eoo:place:the-fall")).toBe("place");
    expect(keyKind("eoo:place:the-fall#413")).toBe("place");
    for (const bad of ["eoo:place:", "eoo:place:a b", `eoo:place:${"a".repeat(161)}`, "eoo:places:x"]) expect(keyKind(bad), bad).toBeNull();
  });

  it("goes to the account and comes back to another device, the newest write standing", async () => {
    const key = "eoo:place:the-fall";
    expect(await actions.pushLibrary("reader-a", [{ key, value: place(1000, "4.12") }])).toEqual({ ok: true });
    // A later write from the other device replaces it; an earlier one does not.
    expect(await actions.pushLibrary("reader-a", [{ key, value: place(2000, "5.3") }])).toEqual({ ok: true });
    expect(await actions.pushLibrary("reader-a", [{ key, value: place(1500, "4.20") }])).toEqual({ ok: true });
    const pulled = await actions.pullLibrary("reader-a");
    expect(pulled.ok && pulled.entries.find((e) => e.key === key)).toEqual({ key, value: place(2000, "5.3") });
    // On the device, the newer record is taken, the older is not, and a tie keeps the account's.
    expect(shouldTakeServer(key, place(1000), place(2000), null)).toBe(true);
    expect(shouldTakeServer(key, place(3000), place(2000), null)).toBe(false);
    expect(shouldTakeServer(key, place(2000, "4.1"), place(2000, "5.3"), null)).toBe(true);
    expect(shouldTakeServer(key, null, place(2000), null)).toBe(true);
  });

  it("keeps the place and nothing else of what it was sent, and refuses what is not a place", () => {
    const now = 5_000_000;
    const ok = checkEntry({ key: "eoo:place:x", value: JSON.stringify({ storyId, at: "6.14", readAt: now + 99 * 60_000, extra: "kept?" }) }, now);
    expect(ok.ok && JSON.parse(ok.entry.value)).toEqual({ storyId, at: "6.14", readAt: now + 5 * 60_000 });
    for (const value of [JSON.stringify({ storyId: "not-a-uuid", at: "6.14", readAt: 1 }), JSON.stringify({ storyId, at: "<script>", readAt: 1 }), JSON.stringify({ storyId, at: "6.14" }), "[]", "x"]) {
      expect(checkEntry({ key: "eoo:place:x", value }, now).ok, value).toBe(false);
    }
  });

  it("keeps an edition's genre and narration across devices, dropping a narration that is malformed instead of refusing the push", () => {
    const edition = (narration: unknown) => JSON.stringify({ title: "A title", genre: "mystery", narration, readAt: 1000 });
    const kept = checkEntry({ key: "eoo:edition:a", value: edition({ person: "third", tense: "past", teller: { kind: "chronicler", name: "Dr. Hale" } }) }, 5000);
    expect(kept.ok && JSON.parse(kept.entry.value)).toMatchObject({ genre: "mystery", narration: { person: "third", tense: "past", teller: { kind: "chronicler", name: "Dr. Hale" } } });
    const dropped = checkEntry({ key: "eoo:edition:a", value: edition({ person: "fourth" }) }, 5000);
    expect(dropped.ok && JSON.parse(dropped.entry.value)).toEqual({ title: "A title", genre: "mystery", readAt: 1000 });
  });

  it("opens on the paragraph the reader last had in view, or else the last one revealed", () => {
    const given = [paragraph("4.1", "a"), paragraph("4.2", "b"), paragraph("4.3", "c")];
    expect(landingOf(given, "4.2")).toBe("4.2");
    // A place in another chapter, or one not yet revealed, is not one the reader has been given here.
    expect(landingOf(given, "3.9")).toBe("4.3");
    expect(landingOf(given, undefined)).toBe("4.3");
    expect(landingOf([], "4.2")).toBeUndefined();
  });
});

describe("the first paint wears the reader's own light", () => {
  it("reads a cookie for night and text size, and nothing else it is given", () => {
    const jar = (cookies: Record<string, string>) => comfortOf((name) => cookies[name]);
    expect(jar({ [NIGHT_COOKIE]: "day", [TEXT_COOKIE]: "large" })).toEqual({ night: "day", step: "large" });
    expect(jar({ [NIGHT_COOKIE]: "night" })).toEqual({ night: "night", step: "standard" });
    expect(jar({ [NIGHT_COOKIE]: "<b>", [TEXT_COOKIE]: "huge" })).toEqual({ night: "auto", step: "standard" });
    expect(jar({})).toEqual({ night: "auto", step: "standard" });
  });

  it("is in the server's markup, before any script runs, and follows the device when nothing is chosen", async () => {
    expect(await page("hopeful", { night: "day", step: "standard" })).toContain('data-mode="day"');
    const night = await page("hopeful", { night: "night", step: "large" });
    expect(night).toContain('data-mode="night"');
    expect(night).toContain("data-dark");
    expect(night).toContain("--body-size");
    expect(await page("hopeful")).toContain('data-mode="auto"');
    const { ReaderShell } = await import("@/app/t/[slug]/read/Reader");
    expect(renderToStaticMarkup(createElement(ReaderShell, { look: PUBLISHED_KITS.holmes, first: { night: "day", step: "standard" } }))).toContain('data-mode="day"');
  });
});

describe("the seats of a book", () => {
  const seat = (id: string, role: string, meets: string[] = [], text = "") => ({ id, role, text, meets });

  it("names a seat whose role is withheld by the people it meets, and tells any still alike by their order", () => {
    const seats: CastPicker["seats"] = [
      seat("a", "a newcomer", ["Ana", "Bo"]),
      seat("b", "a newcomer", ["Ana"]),
      seat("c", "a newcomer", ["Ana"]),
      seat("d", "a newcomer"),
      seat("e", "a letter-carrier", ["Ana"], "A letter-carrier crosses at dawn."),
      seat("f", "a newcomer", ["Ana", "Bo", "Cy", "Di"]),
    ];
    const labels = seatLabels(seats);
    expect([...labels.values()]).toEqual([
      "a newcomer who meets Ana and Bo",
      "a newcomer who meets Ana",
      "a newcomer who meets Ana (2)",
      "a newcomer",
      "a letter-carrier",
      "a newcomer who meets Ana, Bo and 2 more",
    ]);
    expect(new Set(labels.values()).size).toBe(seats.length);
    // The line the page prints for the reader's choice says the same.
    expect(castLine({ cast: DEFAULT_CAST, seat: "c", picker: { people: [], seats } })).toBe("Coming in as a newcomer who meets Ana (2).");
  });
});
