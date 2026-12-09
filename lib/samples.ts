// The synthetic catalogue as the shelf shows it, for the pages under /samples.
import type { InProgress, ShelfTitle } from "@/components/Shelf";
import { genreLine, getTitle, LENGTHS, SAMPLE_IN_PROGRESS, type Title } from "./catalogue";

export function sampleShelfTitle(t: Title): ShelfTitle {
  return {
    slug: t.slug,
    title: t.title,
    hook: t.hook,
    genre: t.genre,
    thread: t.thread,
    question: t.question,
    cover: t.cover,
    href: `/samples/${t.slug}`,
    kind: genreLine(t),
    note: t.live ? "Written for you as you read" : "Sample title, synthetic",
  };
}

/** The demonstration reader of the front page's sample states, standing first. */
export function sampleInProgress(elsewhere: boolean): InProgress {
  const t = getTitle(SAMPLE_IN_PROGRESS.slug)!;
  return {
    slug: t.slug,
    href: `/samples/${t.slug}/read?state=${elsewhere ? "elsewhere" : "resume"}`,
    title: t.title,
    genre: t.genre,
    thread: t.thread,
    number: SAMPLE_IN_PROGRESS.number,
    chapter: SAMPLE_IN_PROGRESS.chapter,
    of: LENGTHS[t.length].chapters,
    elsewhere,
  };
}
