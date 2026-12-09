import type { Title as CoverTitle } from "@/lib/catalogue";
import type { Title } from "./data";

/**
 * A live title in the shape components/Cover reads today. The cover is type-only: no picture, so it shows the story's
 * question. The covers work replaces Cover's prop with the live Title, and this goes.
 */
export function coverTitle(t: Pick<Title, "slug" | "title" | "hook" | "question" | "genre">): CoverTitle {
  return { slug: t.slug, title: t.title, hook: t.hook, question: t.question, genre: t.genre, cover: { src: null, alt: t.question } } as CoverTitle;
}

/** The blank cover a title is developing on: bands printed, nothing else. */
export function blankCover(): CoverTitle {
  return coverTitle({ slug: "asked-for", title: "", hook: "", question: "", genre: "mystery" });
}
