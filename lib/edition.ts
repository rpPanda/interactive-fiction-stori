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
  chapter?: number; // set once the book is opened
  beat?: number; // paragraphs of the current chapter revealed so far
  choice?: string; // the choice made at the end of the current chapter
  beatAfter?: number; // paragraphs after the choice revealed so far
};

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
