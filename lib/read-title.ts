// What the reading page needs of a title, whether it is a synthetic sample under /samples, a title on the shelf, or a
// book whose title has since left the shelf. The page reads this, never a catalogue entry or an engine Title.
import type { CoverTitle } from "@/components/Cover";
import { knownGenre, type Genre, type Title, type Tone, type WorldId } from "./catalogue";
import { clothOf, type Cloth } from "./cloth";
import type { Edition } from "./edition";
import { firstSentence, coverOf, lengthKind, type TitleCard } from "./titles";

export type ReadTitle = {
  slug: string;
  title: string;
  genre: Genre;
  thread?: Genre;
  /** The cloth its world's books are bound in; none for a sample. */
  cloth?: Cloth | null;
  /** The story's already-published cover art; used as a non-spoiling wait-scene fallback. */
  picture?: { src: string; alt: string; unoptimized?: boolean } | null;
  /** A synthetic title's world, for its place plates and look drafts; null for every other. */
  world: WorldId | null;
  /** The people the reader may know of, by name, with their part. */
  cast: { name: string; part: string }[];
  /** The first chapter's title before it has been written; samples only. */
  chapterOne: string | null;
  sampleOpening: string | null;
  defaultName: string;
  defaultTone: Tone;
  /** A sample whose live story can no longer be begun; editions already begun still read. */
  retired: boolean;
  /** The engine writes this story, rather than the browser walking a sample. */
  live: boolean;
  /** Whom the story is with at the start, until the story itself says. */
  viewpoint: string | null;
};

/** The next title offered at the ending, preferring this world before tonight's shelf. */
export type After = {
  next: { slug: string; world: string; cover: CoverTitle; lead: string } | null;
  /** The reader's own page for this world (what their stories changed in it), when the title is in one. */
  yours?: { href: string; world: string } | null;
};

export function sampleReadTitle(t: Title): ReadTitle {
  return {
    slug: t.slug,
    title: t.title,
    genre: t.genre,
    thread: t.thread,
    picture: t.cover.src ? { src: t.cover.src, alt: t.cover.alt, unoptimized: t.cover.unoptimized } : null,
    world: t.world,
    cast: t.cast,
    chapterOne: t.opening.chapterTitle,
    sampleOpening: t.opening.paragraph,
    defaultName: t.suggestion.name,
    defaultTone: t.defaults.tone,
    live: Boolean(t.live),
    retired: Boolean(t.live),
    viewpoint: null,
  };
}

export function liveReadTitle(t: TitleCard): ReadTitle {
  return {
    slug: t.slug,
    title: t.title,
    genre: t.genre,
    cloth: t.cloth,
    picture: t.picture,
    world: null,
    cast: t.cast,
    chapterOne: null,
    sampleOpening: null,
    defaultName: "a reader",
    defaultTone: t.tone,
    live: true,
    retired: false,
    viewpoint: t.viewpoints[0]?.name ?? null,
  };
}

/** A book whose title is no longer on the shelf, from what the edition kept of it. Null when it kept no title. */
export function keptReadTitle(slug: string, e: Edition | null | undefined): ReadTitle | null {
  if (!e?.title || !e.storyId) return null;
  return {
    slug,
    title: e.title,
    genre: knownGenre(e.genre),
    cloth: e.cloth ?? clothOf(null, e.world ?? ""),
    picture: e.picture ?? null,
    world: null,
    cast: [],
    chapterOne: null,
    sampleOpening: null,
    defaultName: "a reader",
    defaultTone: e.tone ?? "tense",
    live: true,
    retired: false,
    viewpoint: e.viewpoint ?? null,
  };
}

/** The next title, as the page after the bound edition prints it: its cover and two sentences. */
export function afterOf(next: TitleCard | null, yours: After["yours"] = null): After {
  return {
    yours,
    next: next
      ? { slug: next.slug, world: next.world.name, cover: coverOf(next), lead: `${firstSentence(next.blurb)} ${lengthKind(next.length)}, ready now.` }
      : null,
  };
}
