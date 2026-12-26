import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GENRES, LENGTHS } from "@/lib/catalogue";
import { ShelfFilters } from "@/components/ShelfFilters";
import {
  filterShelfTitles,
  genreFilterOptions,
  lengthFilterOptions,
  shelfFilterState,
  shelfTagOptions,
  shownCount,
  tagsForRating,
  type ShelfFilterTitle,
} from "@/lib/shelf-filter";
import type { StoryTags } from "@/src/story/tags";

vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));

const tags = (overrides: Partial<StoryTags> = {}): StoryTags => ({
  kind: ["Magic system"],
  moods: ["Cosy", "Lighthearted"],
  pace: ["Steady"],
  era: ["Victorian"],
  setting: [],
  themes: ["Justice", "Loyalty"],
  bonds: [],
  tropes: [],
  plot: [],
  stakes: ["Reputation or honour"],
  protagonist: [],
  structure: [],
  ending: ["Happy"],
  notices: [],
  ...overrides,
});

const titles: ShelfFilterTitle[] = [
  {
    title: "The Lamplighter’s Ledger",
    author: "Arthur Conan Doyle",
    book: "The Adventures of Sherlock Holmes",
    genre: "mystery",
    length: "short",
    world: { name: "Sherlock Holmes’s London", slug: "holmes-london" },
    rating: "teens",
    tags: tags({ notices: ["Violence (not graphic)"] }),
  },
  {
    title: "A Winter Engagement",
    author: "Jane Austen",
    book: "Pride and Prejudice",
    genre: "romance",
    length: "medium",
    world: { name: "Pride and Prejudice", slug: "pride-prejudice" },
    rating: "everyone",
    tags: tags({ kind: ["Slow burn"], moods: ["Cosy", "Tense"], themes: ["Loyalty"], notices: ["Sexual content (not explicit)"] }),
  },
  { title: "The Missing Map", author: null, book: null, genre: "adventure", length: "novel", world: { name: "Sherlock Holmes’s London", slug: "holmes-london" } },
];

describe("shelf filters", () => {
  it("matches the search on title or world, case-insensitively", () => {
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "  LAMPLIGHTER " }))).toEqual([titles[0]]);
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "PRIDE AND PREJUDICE" }))).toEqual([titles[1]]);
    // Part words, any order, and a typed apostrophe for a printed one.
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "ledger holmes's lon" }))).toEqual([titles[0]]);
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "winter’s engagement" }))).toEqual([titles[1]]);
  });

  it("combines genre, length and world, and ignores unknown values", () => {
    const selected = shelfFilterState(titles, { genre: "adventure", length: "novel", world: "holmes-london" });
    expect(filterShelfTitles(titles, selected)).toEqual([titles[2]]);

    const ignored = shelfFilterState(titles, { genre: "western", length: "epic", world: "not-on-this-shelf", extra: "ignored" });
    expect(filterShelfTitles(titles, ignored)).toEqual(titles);
  });

  it("gives no titles for a combination no title has", () => {
    const filters = shelfFilterState(titles, { genre: "romance", length: "short", world: "pride-prejudice" });
    expect(filterShelfTitles(titles, filters)).toEqual([]);
  });

  it("also matches the author and the source book, word by word and without accents", () => {
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "CONAN doyle" }))).toEqual([titles[0]]);
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "austén prejudice" }))).toEqual([titles[1]]);
    // Each word must be in the same title: an author here and a title word there match nothing; a title with no author still matches on its title.
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "austen missing" }))).toEqual([]);
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "missing map" }))).toEqual([titles[2]]);
  });

  it("reads how many titles or worlds an address asks for, and falls back to the first page", () => {
    expect(shownCount("60", 30)).toBe(60);
    expect(shownCount("24", 12)).toBe(24);
    // However far "Show more" has gone, it does not fall back.
    expect(shownCount("1020", 30)).toBe(1020);
    for (const junk of [undefined, "", "junk", "-30", "0", "2.5", "12", "1e99", ["60"]]) expect(shownCount(junk, 30)).toBe(30);
  });

  it("keeps valid genre and length options even when tonight has no matching titles", () => {
    const currentTitles = [titles[0]];
    expect(currentTitles.some((title) => title.genre === "adventure")).toBe(false);
    expect(currentTitles.some((title) => title.length === "novel")).toBe(false);
    expect(genreFilterOptions.map(({ value }) => value)).toEqual(Object.keys(GENRES));
    expect(lengthFilterOptions.map(({ value }) => value)).toEqual(Object.keys(LENGTHS));
    expect(genreFilterOptions.map(({ value }) => value)).toContain("adventure");
    expect(lengthFilterOptions.map(({ value }) => value)).toContain("novel");
  });

  it("trims and caps the search query at 100 characters", () => {
    const filters = shelfFilterState(titles, { q: `  ${"a".repeat(105)}  ` });
    expect(filters.q).toBe("a".repeat(100));
  });

  it("filters by tags together with search and the catalogue filters", () => {
    const filters = shelfFilterState(titles, { q: "lamplighter", genre: "mystery", length: "short", kind: "Magic system" });
    expect(filterShelfTitles(titles, filters)).toEqual([titles[0]]);

    const ignored = shelfFilterState(titles, { kind: "Fantasy", moods: ["Tense", "unknown"], notices: "unknown" });
    expect(ignored.tags).toEqual({});
    expect(filterShelfTitles(titles, ignored)).toEqual(titles);
  });

  it("lists only tags in use with title counts, and matches any or all for moods and themes", () => {
    const filters = shelfFilterState(titles, {});
    const options = shelfTagOptions(titles, filters);
    expect(options.kinds).toEqual([
      { heading: "Fantasy", options: [{ value: "Magic system", count: 1 }] },
      { heading: "Romance", options: [{ value: "Slow burn", count: 1 }] },
    ]);
    expect(options.groups.find(({ key }) => key === "moods")?.options).toEqual([
      { value: "Cosy", count: 2 },
      { value: "Lighthearted", count: 1 },
    ]);
    expect(options.notices).toEqual([
      { value: "Violence (not graphic)", count: 1 },
      { value: "Sexual content (not explicit)", count: 1 },
    ]);

    const any = shelfFilterState(titles, { moods: ["Lighthearted", "Cosy"], themes: ["Justice", "Loyalty"] });
    expect(filterShelfTitles(titles, any)).toEqual([titles[0], titles[1]]);

    const all = shelfFilterState(titles, { moods: ["Lighthearted", "Cosy"], moodMatch: "all", themes: ["Justice", "Loyalty"], themeMatch: "all" });
    expect(filterShelfTitles(titles, all)).toEqual([titles[0]]);

    const withNotice = shelfFilterState(titles, { notices: ["Violence (not graphic)"] });
    expect(filterShelfTitles(titles, withNotice)).toEqual([titles[1], titles[2]]);
  });

  it("removes tags that the world's current rating or a Teen lead disallows", () => {
    const restricted = tagsForRating(
      tags({ moods: ["Cosy", "Tense", "Dark"], kind: ["Slow burn", "Magic system"], tropes: ["Enemies to lovers"], protagonist: ["Teen"] }),
      "teens",
    );
    expect(restricted).toMatchObject({
      moods: ["Cosy", "Tense"],
      kind: ["Magic system"],
      tropes: [],
      protagonist: ["Teen"],
    });

    const everyone = tagsForRating(tags({ moods: ["Cosy", "Tense", "Dark"], protagonist: ["Teen"] }), "everyone");
    expect(everyone?.moods).toEqual(["Cosy"]);
    expect(everyone?.protagonist).toEqual([]);
  });

  it("names removable kind and notice filters when they leave no titles", () => {
    const filters = shelfFilterState(titles, { kind: "Magic system", notices: "Violence (not graphic)" });
    const html = renderToStaticMarkup(createElement(ShelfFilters, {
      filters,
      genres: genreFilterOptions,
      lengths: lengthFilterOptions,
      worlds: [
        { value: "holmes-london", label: "Sherlock Holmes’s London" },
        { value: "pride-prejudice", label: "Pride and Prejudice" },
      ],
      tagOptions: shelfTagOptions(titles, filters),
      resultCount: 0,
    }));

    expect(html).toContain("No titles match these filters. Remove a filter to broaden your search:");
    expect(html).toContain('aria-label="Remove Kind: Magic system filter"');
    expect(html).toContain('aria-label="Remove Without: Violence (not graphic) filter"');
  });
});
