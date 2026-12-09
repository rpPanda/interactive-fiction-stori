"use client";

// The reader's own edition of a title, kept in this browser until accounts exist.

import { useMemo, useSyncExternalStore } from "react";
import type { Canon, Length, Tone } from "./catalogue";

export type Edition = {
  name?: string;
  background?: string;
  want?: string;
  flaw?: string;
  tone?: Tone;
  length?: Length;
  canon?: Canon;
  number?: number;
  set?: boolean; // the edition has been set up and can be opened
  chapter?: number; // set once the book is opened; the chapter the reader is in
  made?: string[]; // the choice made at the end of each chapter, in order
  beat?: number; // paragraphs of the current chapter revealed to the reader
  turnAt?: number; // when the current chapter began to be written (ms since 1970); cleared once set
  arrivedAt?: number; // when the current chapter reached the reader; the next is written ahead from then
  storyId?: string; // a live title's story in the engine; a new edition starts a new one
  beginKey?: string; // sent when beginning a live story, so beginning twice gives the same story
  ended?: string; // the book is finished and passed for press: the tone of its ending
  endedOn?: string; // ISO date the book was finished
  choice?: string; // before 9 December 2026: the one choice made; read as made[0]
  beatAfter?: number; // before 9 December 2026: paragraphs read after that choice
  // What Your books needs of a title once it has left the shelf, written when the book is opened.
  title?: string;
  hook?: string;
  question?: string;
  world?: string; // the name of the world it is set in
  telling?: string; // how it is told, the one line the back cover prints ("Through Agnes Pell’s eyes")
};

/** The choices made and the place in the current chapter, from either storage format. */
export function readProgress(e: Edition | null | undefined) {
  // beat 0: nothing of the chapter revealed yet; the page asks for its first passage.
  if (e?.made) return { made: e.made, beat: Math.max(0, e.beat ?? 0) };
  if (e?.choice) return { made: [e.choice], beat: Math.max(0, e.beatAfter ?? 0) };
  return { made: [], beat: Math.max(0, e?.beat ?? 0) };
}

const PREFIX = "eoo:edition:";
const CURRENT = "eoo:current";
const COUNTER = "eoo:next-number";
const CHANGE = "eoo:change";
const FIRST_NUMBER = 413;

/** Set by the title page as it opens a book, so the reading page can take over its flood. */
export const ARRIVE_KEY = "eoo:arrive"; // the sample reader in progress holds No. 0412

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE, onChange);
  };
}

function read(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode or full storage: the edition lasts for this page only.
  }
  window.dispatchEvent(new Event(CHANGE));
}

function parse(raw: string | null): Edition | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Edition;
  } catch {
    return null;
  }
}

export function readEdition(slug: string) {
  return parse(read(PREFIX + slug));
}

export function saveEdition(slug: string, patch: Edition) {
  const next = { ...readEdition(slug), ...patch };
  write(PREFIX + slug, JSON.stringify(next));
  return next;
}

export function issueNumber(slug: string) {
  const existing = readEdition(slug)?.number;
  if (existing) return existing;
  const number = Number(read(COUNTER)) || FIRST_NUMBER;
  write(COUNTER, String(number + 1));
  saveEdition(slug, { number });
  return number;
}

/**
 * A finished book cannot be rewound. A new edition of the same title keeps the reader and
 * their terms, takes the next number, and starts again from chapter one.
 */
export function beginNewEdition(slug: string) {
  const { name, background, want, flaw, tone, length, canon, number: old } = readEdition(slug) ?? {};
  const number = Math.max(Number(read(COUNTER)) || FIRST_NUMBER, (old ?? 0) + 1);
  write(COUNTER, String(number + 1));
  write(PREFIX + slug, JSON.stringify({ name, background, want, flaw, tone, length, canon, number, set: true }));
  return number;
}

export function markOpened(slug: string) {
  const edition = readEdition(slug);
  if (!edition?.chapter) saveEdition(slug, { chapter: 1 });
  write(CURRENT, slug);
}

/** Undefined until the browser has been read, so pages can tell "not loaded" from "none". */
export function useEdition(slug: string): Edition | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(PREFIX + slug) ?? "",
    () => undefined,
  );
  return useMemo(() => (raw === undefined ? undefined : parse(raw)), [raw]);
}

const WHOLE_CHAPTER = "eoo:whole-chapter";

export function setWholeChapter(on: boolean) {
  write(WHOLE_CHAPTER, on ? "1" : "");
}

/** The reader's setting to show a chapter at once instead of a paragraph at a time. */
export function useWholeChapter(): boolean | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(WHOLE_CHAPTER) ?? "",
    () => undefined,
  );
  return raw === undefined ? undefined : raw === "1";
}

export function useCurrentSlug(): string | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(CURRENT) ?? "",
    () => undefined,
  );
  return raw === undefined ? undefined : raw || null;
}
