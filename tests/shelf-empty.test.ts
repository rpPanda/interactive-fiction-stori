import { createElement } from "react";
import Link from "next/link";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Shelf, type InProgress } from "@/components/Shelf";

vi.mock("@/lib/edition", () => ({ useEditions: () => [] }));

const inProgress: InProgress = {
  slug: "a-book",
  href: "/t/a-book",
  title: "A Book",
  genre: "mystery",
  number: 412,
  chapter: 3,
};

describe("shelf empty states", () => {
  it("offers Your books and keeps the current book available when no new title is ready", () => {
    const html = renderToStaticMarkup(
      createElement(Shelf, {
        titles: [],
        label: "Tonight’s titles",
        inProgress,
        emptyState: createElement(
          "div",
          null,
          createElement("p", null, "No stories are ready tonight."),
          createElement(Link, { href: "/books" }, "Your books"),
        ),
      }),
    );

    expect(html).toContain("No stories are ready tonight.");
    expect(html).toContain('href="/books"');
    expect(html).toContain("Your books");
    expect(html).toContain('href="/t/a-book"');
    expect(html).toContain("Continue A Book");
    expect(html).not.toContain("<ol");
  });

  it("offers a way to clear filters when no titles match", () => {
    const html = renderToStaticMarkup(
      createElement(Shelf, {
        titles: [],
        label: "Tonight’s titles",
        emptyState: createElement(
          "div",
          null,
          createElement("p", null, "No titles match your search and filters."),
          createElement(Link, { href: "/" }, "Clear search and filters"),
        ),
      }),
    );

    expect(html).toContain("No titles match your search and filters.");
    expect(html).toContain('href="/">Clear search and filters</a>');
    expect(html).not.toContain("<ol");
  });

  it("names a cover's link by the line printed on it and by its kind and length", () => {
    const html = renderToStaticMarkup(
      createElement(Shelf, {
        titles: [
          {
            slug: "a-story",
            title: "A Story",
            hook: "A hook.",
            question: "Who did it?",
            genre: "mystery",
            href: "/t/a-story",
            kind: "Mystery · Some World",
            note: "From about 20 minutes",
          },
        ],
        label: "Tonight’s titles",
      }),
    );

    expect(html).toContain('aria-label="A Story. Who did it? A hook. Mystery · Some World. From about 20 minutes. Read the back cover."');
  });
});
