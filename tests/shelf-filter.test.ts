import { describe, expect, it } from "vitest";
import { GENRES, LENGTHS } from "@/lib/catalogue";
import { filterShelfTitles, genreFilterOptions, lengthFilterOptions, shelfFilterState, type ShelfFilterTitle } from "@/lib/shelf-filter";

const titles: ShelfFilterTitle[] = [
  { title: "The Lamplighter’s Ledger", genre: "mystery", length: "short", world: { name: "Sherlock Holmes’s London", slug: "holmes-london" } },
  { title: "A Winter Engagement", genre: "romance", length: "medium", world: { name: "Pride and Prejudice", slug: "pride-prejudice" } },
  { title: "The Missing Map", genre: "adventure", length: "novel", world: { name: "Sherlock Holmes’s London", slug: "holmes-london" } },
];

describe("shelf filters", () => {
  it("matches the search on title or world, case-insensitively", () => {
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "  LAMPLIGHTER " }))).toEqual([titles[0]]);
    expect(filterShelfTitles(titles, shelfFilterState(titles, { q: "PRIDE AND PREJUDICE" }))).toEqual([titles[1]]);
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
});
