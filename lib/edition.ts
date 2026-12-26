"use client";

// The reader's own edition of a title, kept in this browser until accounts exist.

import { useMemo, useSyncExternalStore } from "react";
import type { z } from "zod";
import { forgetLibraryKey } from "@/app/library/actions";
import { authClient } from "@/src/auth/client";
import {
  DIRTY_KEY,
  editionsView,
  isSyncedKey,
  MAX_SAVED_VALUE_BYTES,
  NIGHT_KEY,
  OWNER_KEY,
  parseDirty,
  PLACE_PREFIX,
  SAVED_PREFIX,
  TEXT_STEP_KEY,
  byteLength,
  keyKind,
} from "@/src/library/keys";
import type { CastSettings } from "@/src/story/cast-policy";
import { NarrationTerms, ProtagonistAbout, ProtagonistPronounPreference, Terms } from "@/src/story/terms";
import type { Canon, Length, Tone } from "./catalogue";
import type { Cloth } from "./cloth";
import { NIGHT_COOKIE, TEXT_COOKIE, writeComfortCookie } from "./comfort-cookie";
import type { TextStep } from "./reading-kit";

export type Edition = {
  name?: string;
  background?: string;
  want?: string;
  flaw?: string;
  tone?: Tone;
  length?: Length;
  canon?: Canon;
  protagonistPronouns?: ProtagonistPronounPreference;
  narration?: NarrationTerms; // how the reader asked to have it told: person, tense, teller and author (only what they changed)
  protagonistAbout?: string; // the reader's description of the protagonist's age, for a title for adults only: the engine checks it at the start
  genre?: string; // the genre pack the title was planned in, for its cover's band in Your books
  cloth?: Cloth; // the cloth its world's books were bound in when it was opened, for its cover and spine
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
  // What Your books needs of a title once it has left the shelf, written when the book is opened.
  title?: string;
  hook?: string;
  question?: string;
  world?: string; // the name of the world it is set in
  picture?: { src: string; alt: string; unoptimized?: boolean }; // its drawn cover, when it had one
  viewpoint?: string; // whom the story is with at the start, for the page to name until the story itself says
  telling?: string; // how it is told, the one line the back cover prints ("Through Agnes Pell’s eyes")
  readAt?: number; // the last time the reader did anything in this edition (ms since 1970); every save sets it
  begunAt?: number; // when this edition was first saved; a new edition starts it again
  // A title asked for on a world page and still being planned. It has no slug yet, so the record is kept under
  // askSlug(key); when the title is ready it is replaced by a normal edition (slice 3 does both).
  ask?: {
    key: string;
    world: string;
    at: number;
    canon?: "after";
    length?: "medium" | "novel";
    cast?: CastSettings;
    seat?: string;
    genre?: string;
    narration?: NarrationTerms;
    emailWhenReady?: boolean;
  };
  readyNoticeAskKey?: string;
  choice?: string; // before 9 December 2026: the one choice made; read as made[0]
  beatAfter?: number; // before 9 December 2026: paragraphs read after that choice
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

function store(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

/** The library keys changed here since they were last pushed (components/LibrarySync.tsx pushes them); empty for an anonymous browser. */
export const readDirty = () => parseDirty(read(DIRTY_KEY));

/** Forgets that these keys are changed. Writes no change event: it is bookkeeping, not a change to the library. */
export function dropDirty(keys: Iterable<string>) {
  const gone = new Set(keys);
  const left = readDirty().filter((key) => !gone.has(key));
  try {
    if (left.length) window.localStorage.setItem(DIRTY_KEY, JSON.stringify(left));
    else window.localStorage.removeItem(DIRTY_KEY);
  } catch {
    // Nothing kept; the next sync pushes a little more than it had to.
  }
}

/** A key changed in a browser that belongs to an account (the marker is set) is pushed at the next sync. */
function markDirty(key: string) {
  if (!isSyncedKey(key) || !read(OWNER_KEY)) return;
  const dirty = readDirty();
  if (!dirty.includes(key)) store(DIRTY_KEY, JSON.stringify([...dirty, key]));
}

/** Whether the browser kept it: it may not (private mode, full storage), and then the edition lasts for this page only. */
function write(key: string, value: string) {
  const kept = store(key, value);
  markDirty(key);
  window.dispatchEvent(new Event(CHANGE));
  return kept;
}

/**
 * "Begins after they end" is not offered until the engine plans it (S3): a copy not yet begun, whatever it saved or
 * carried from before, is close to the books. A book already begun keeps the terms it began with.
 */
export const unbegunCanon = (canon: Canon | undefined): Canon | undefined => (canon === "after" ? "keep" : canon);

const takes = <T extends z.ZodType>(schema: T, value: unknown): z.output<T> | undefined => {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
};

/**
 * A stored edition with each term the term schemas would refuse dropped: a copy kept by an earlier version may hold a tone
 * no longer offered, or an over-long description. The reader's name and every other term are kept as they are.
 */
export function usableEdition(edition: Edition): Edition {
  return {
    ...edition,
    tone: takes(Terms.shape.tone, edition.tone),
    canon: takes(Terms.shape.canon, edition.canon),
    narration: takes(NarrationTerms, edition.narration),
    protagonistPronouns: takes(ProtagonistPronounPreference, edition.protagonistPronouns),
    protagonistAbout: takes(ProtagonistAbout, edition.protagonistAbout),
    name: takes(Terms.shape.printedFor, edition.name),
  };
}

function parse(raw: string | null): Edition | null {
  if (!raw) return null;
  try {
    const edition = JSON.parse(raw) as Edition | null;
    return edition && typeof edition === "object" ? usableEdition(edition) : null;
  } catch {
    return null;
  }
}

export function readEdition(slug: string) {
  return parse(read(PREFIX + slug));
}

/**
 * Where the reader last was in an edition: the paragraph of the chapter they had in view (its id, "6.14"), against the
 * story it belongs to, so a new edition of the same title never opens on an old place. It is a record of its own, beside
 * the edition's, so that a signed-in reader's other devices open the book where this one left it (the newest write wins,
 * src/library/keys.ts) and nothing else the edition keeps is rewritten by it.
 */
export type Place = { storyId: string; at: string; readAt: number };

function parsePlace(raw: string | null): Place | null {
  if (!raw) return null;
  try {
    const place = JSON.parse(raw) as Partial<Place> | null;
    return place && typeof place.storyId === "string" && typeof place.at === "string" ? { storyId: place.storyId, at: place.at, readAt: Number(place.readAt) || 0 } : null;
  } catch {
    return null;
  }
}

export const readPlace = (slug: string) => parsePlace(read(PLACE_PREFIX + slug));

export function savePlace(slug: string, storyId: string, at: string) {
  write(PLACE_PREFIX + slug, JSON.stringify({ storyId, at, readAt: Date.now() }));
}

/** Undefined until the browser has been read, so the page can tell "not loaded" from "none". */
export function usePlace(slug: string): Place | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(PLACE_PREFIX + slug) ?? "",
    () => undefined,
  );
  return useMemo(() => (raw === undefined ? undefined : parsePlace(raw)), [raw]);
}

/** The record key of a title asked for and not yet planned; see Edition.ask. */
export const askSlug = (askKey: string) => `ask:${askKey}`;

export function saveEdition(slug: string, patch: Edition) {
  const was = readEdition(slug);
  const now = Date.now();
  const next = { ...was, begunAt: was?.begunAt ?? now, ...patch, readAt: patch.readAt ?? now };
  write(PREFIX + slug, JSON.stringify(next));
  return next;
}

export type SavedTitle = { slug: string; title: string; world: string; savedAt: number };

function isSavedTitle(value: unknown): value is SavedTitle {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const saved = value as Record<string, unknown>;
  return (
    typeof saved.slug === "string" &&
    saved.slug.length <= 160 &&
    typeof saved.title === "string" &&
    saved.title.length <= 256 &&
    typeof saved.world === "string" &&
    saved.world.length <= 256 &&
    typeof saved.savedAt === "number" &&
    Number.isFinite(saved.savedAt)
  );
}

function parseSaved(raw: string | null): SavedTitle | null {
  if (!raw || byteLength(raw) > MAX_SAVED_VALUE_BYTES) return null;
  try {
    const saved: unknown = JSON.parse(raw);
    return isSavedTitle(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** Keeps a title under its plan ID, which survives a title's display name changing. */
export function saveTitle(title: { planId: string; slug: string; title: string; world: { name: string } }): boolean {
  const key = SAVED_PREFIX + title.planId;
  const saved: SavedTitle = { slug: title.slug, title: title.title, world: title.world.name, savedAt: Date.now() };
  const value = JSON.stringify(saved);
  if (keyKind(key) !== "saved" || !isSavedTitle(saved) || byteLength(value) > MAX_SAVED_VALUE_BYTES) return false;
  return write(key, value);
}

/** Removes this title from this device. Saved-title keys are not part of the account sync. */
export function unsaveTitle(planId: string) {
  const key = SAVED_PREFIX + planId;
  if (keyKind(key) !== "saved") return;
  removeLocal(key);
}

/** Removes an edition record, as when a title asked for turns into its own edition. */
export function removeEdition(slug: string) {
  removeLocal(PREFIX + slug);
  // In a signed-in browser (the library marker is set) the account forgets it too, or another device would bring it back.
  const owner = read(OWNER_KEY);
  if (owner && isSyncedKey(PREFIX + slug)) {
    dropDirty([PREFIX + slug]);
    forgetLibraryKey(owner, PREFIX + slug).catch(() => {});
  }
  if (read(PLACE_PREFIX + slug) === null) return;
  removeLocal(PLACE_PREFIX + slug);
  if (owner && isSyncedKey(PLACE_PREFIX + slug)) {
    dropDirty([PLACE_PREFIX + slug]);
    forgetLibraryKey(owner, PLACE_PREFIX + slug).catch(() => {});
  }
}

/** For the library sync (components/LibrarySync.tsx): this browser's own keys, with the change event the pages listen to. */
export const readLocal = read;
/** Written by the sync itself (a pulled copy, the marker): not a change of the reader's to push back. */
export function writeLocal(key: string, value: string) {
  store(key, value);
  window.dispatchEvent(new Event(CHANGE));
}
export const CHANGE_EVENT = CHANGE;
export function removeLocal(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing kept, nothing to remove.
  }
  window.dispatchEvent(new Event(CHANGE));
}

export function issueNumber(slug: string) {
  const existing = readEdition(slug)?.number;
  if (existing) return existing;
  const number = Number(read(COUNTER)) || FIRST_NUMBER;
  write(COUNTER, String(number + 1));
  saveEdition(slug, { number });
  return number;
}

/** Where an earlier edition of a title is kept once a newer one is begun: its own record, with its own number. */
export const copyKey = (slug: string, number: number) => `${slug}#${number}`;

/** A record's key, split into the title's slug and the edition's number when it is a kept copy. */
export function splitKey(key: string): { slug: string; copy: number | null } {
  const at = key.lastIndexOf("#");
  const copy = at < 0 ? NaN : Number(key.slice(at + 1));
  return Number.isInteger(copy) ? { slug: key.slice(0, at), copy } : { slug: key, copy: null };
}

/**
 * A finished book cannot be rewound. A new edition of the same title keeps the reader and
 * their terms, takes the next number, and starts again from chapter one. The edition it
 * replaces is kept beside it, as it was, under its own key (copyKey), so it stays in Your
 * books and can still be read. The record is replaced only once that copy is kept: if the browser will not keep it,
 * nothing changes and this returns null, so the story id of the finished edition is never lost. The new edition keeps only the terms
 * the title takes, as the server gives them (`permitted`, from permittedEditionTerms): none where it is not open to the reader. Left out,
 * the check having failed or not been made, it keeps the terms the edition it replaces held.
 */
export function beginNewEdition(slug: string, permitted?: OpenTerms | null): number | null {
  const earlier = readEdition(slug);
  if (earlier?.storyId) {
    const key = PREFIX + copyKey(slug, earlier.number ?? earlier.begunAt ?? Date.now());
    const copy = JSON.stringify(earlier);
    if (!write(key, copy) || read(key) !== copy) return null;
  }
  const { name, background, want, flaw, length, number: old, title, hook, question, world, telling, genre } = earlier ?? {};
  const number = Math.max(Number(read(COUNTER)) || FIRST_NUMBER, (old ?? 0) + 1);
  write(COUNTER, String(number + 1));
  const now = Date.now();
  const terms: OpenTerms =
    permitted === undefined
      ? { tone: earlier?.tone, canon: earlier?.canon, narration: earlier?.narration, protagonistPronouns: earlier?.protagonistPronouns, protagonistAbout: earlier?.protagonistAbout }
      : (permitted ?? {});
  const kept = {
    name,
    background,
    want,
    flaw,
    length,
    title,
    hook,
    question,
    world,
    telling,
    genre,
    tone: terms.tone,
    canon: unbegunCanon(terms.canon ?? undefined),
    protagonistPronouns: terms.protagonistPronouns ?? undefined,
    narration: terms.narration ?? undefined,
    protagonistAbout: terms.protagonistAbout ?? undefined,
  };
  write(PREFIX + slug, JSON.stringify({ ...kept, number, set: true, begunAt: now, readAt: now }));
  return number;
}

/** Printed for, when the reader gives no name. */
export const PRINTED_FOR_DEFAULT = "a reader";

/** The name to print on a cover: none when the reader gave none. */
export const ownName = (name: string | undefined): string | undefined => (name && name !== PRINTED_FOR_DEFAULT ? name : undefined);

/** What a back cover knows of a title, to keep with the edition. */
type Opening = {
  slug: string;
  genre?: string;
  cloth?: Cloth | null;
  title: string;
  hook: string;
  question: string;
  telling: string;
  viewpoints: { name: string }[];
  world: { name: string };
  tone: Tone;
  canon: Canon;
  length?: Length;
  picture: { src: string; alt: string; unoptimized?: boolean } | null;
};

/** The terms a reader sets on Your edition; left out, they are the title's own defaults, and null clears what an earlier copy held. */
export type OpenTerms = {
  name?: string;
  tone?: Tone;
  canon?: Canon | null;
  protagonistPronouns?: ProtagonistPronounPreference | null;
  narration?: NarrationTerms | null;
  protagonistAbout?: string | null;
};

/**
 * Opens the book on the title's defaults: its own length, close to the books, the title's tone, printed for "a reader"
 * (terms the reader has already set on Your edition stand). The title's own words are kept in the record so Your books
 * can show it once it has left the shelf. An edition already begun is left as it is; the page goes on from its place.
 */
export function openBook(t: Opening, terms: OpenTerms = {}) {
  const was = readEdition(t.slug);
  if (was?.storyId) return was;
  const protagonistPronouns =
    terms.protagonistPronouns === undefined ? was?.protagonistPronouns : (terms.protagonistPronouns ?? undefined);
  const canon = terms.canon === undefined ? (unbegunCanon(was?.canon) ?? t.canon) : (terms.canon ?? undefined);
  const narration = terms.narration === undefined ? was?.narration : (terms.narration ?? undefined);
  const protagonistAbout = terms.protagonistAbout === undefined ? was?.protagonistAbout : (terms.protagonistAbout ?? undefined);
  const next = saveEdition(t.slug, {
    title: t.title,
    hook: t.hook,
    question: t.question,
    world: t.world.name,
    telling: t.telling,
    ...(t.genre ? { genre: t.genre } : {}),
    ...(t.cloth ? { cloth: t.cloth } : {}),
    viewpoint: t.viewpoints[0]?.name,
    picture: t.picture ?? undefined,
    name: terms.name ?? was?.name ?? PRINTED_FOR_DEFAULT,
    tone: terms.tone ?? was?.tone ?? t.tone,
    length: t.length ?? "short",
    canon,
    protagonistPronouns,
    narration,
    protagonistAbout,
    set: true,
  });
  issueNumber(t.slug);
  return readEdition(t.slug) ?? next;
}

/**
 * The terms opening a book records, from the server's answer for the title (permittedEditionTerms): a refusal (null) clears what the title
 * does not take; a failed check clears nothing the reader stored, and the server decides when the book is begun.
 */
export async function openedTerms(check: Promise<OpenTerms | null>, tone: Tone): Promise<OpenTerms> {
  try {
    return (await check) ?? { tone, canon: null, narration: null, protagonistPronouns: null, protagonistAbout: null };
  } catch {
    return {};
  }
}

/**
 * A title asked for turns into its own edition once it is planned: the record kept under askSlug(key) is replaced by
 * one under the title's slug, holding what Your books needs to list it (it has no story until it is opened).
 */
export function keepAskedTitle(
  askKey: string,
  world: string,
  t: { slug: string; title: string; hook: string; question: string; tellingLine: string; length?: Length; genre?: string; cloth?: Cloth | null },
  narration?: NarrationTerms,
  readyNoticeAskKey?: string,
) {
  saveEdition(t.slug, {
    title: t.title,
    hook: t.hook,
    question: t.question,
    world,
    telling: t.tellingLine,
    ...(t.length ? { length: t.length } : {}),
    ...(t.genre ? { genre: t.genre } : {}),
    ...(t.cloth ? { cloth: t.cloth } : {}),
    ...(narration ? { narration } : {}),
    ...(readyNoticeAskKey ? { readyNoticeAskKey } : {}),
  });
  removeEdition(askSlug(askKey));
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

/** Every edition record in this browser, by slug, as one string: a snapshot that only changes when a record does. */
function allRaw() {
  try {
    const keys = Object.keys(window.localStorage)
      .filter((k) => k.startsWith(PREFIX))
      .sort();
    return keys.map((k) => `${k.slice(PREFIX.length)}\t${window.localStorage.getItem(k)}`).join("\n");
  } catch {
    return "";
  }
}

/**
 * Undefined until the browser has been read; then every edition record in it, as Your books lists them. A browser that
 * belongs to an account (the marker is set) lists nothing for anyone else, or for nobody signed in, however its sync is going.
 */
export function useEditions(): [string, Edition][] | undefined {
  const raw = useSyncExternalStore(subscribe, allRaw, () => undefined);
  const marker = useSyncExternalStore(subscribe, () => read(OWNER_KEY) ?? "", () => undefined);
  const { data, isPending } = authClient.useSession();
  const userId = data?.user.id ?? null;
  return useMemo(() => {
    if (raw === undefined || marker === undefined) return undefined;
    const view = editionsView(marker, { pending: isPending, userId });
    if (view === "loading") return undefined;
    if (view === "none") return [];
    return raw.split("\n").flatMap((line) => {
      const at = line.indexOf("\t");
      const edition = at < 0 ? null : parse(line.slice(at + 1));
      return edition ? [[line.slice(0, at), edition] as [string, Edition]] : [];
    });
  }, [raw, marker, isPending, userId]);
}

/** Saved titles in this browser, kept apart by account marker in the same way as editions. */
export function useSaved(): [string, SavedTitle][] | undefined {
  const raw = useSyncExternalStore(subscribe, allSavedRaw, () => undefined);
  const marker = useSyncExternalStore(subscribe, () => read(OWNER_KEY) ?? "", () => undefined);
  const { data, isPending } = authClient.useSession();
  const userId = data?.user.id ?? null;
  return useMemo(() => {
    if (raw === undefined || marker === undefined) return undefined;
    const view = editionsView(marker, { pending: isPending, userId });
    if (view === "loading") return undefined;
    if (view === "none") return [];
    return raw.split("\n").flatMap((line) => {
      const at = line.indexOf("\t");
      const saved = at < 0 ? null : parseSaved(line.slice(at + 1));
      return saved ? [[line.slice(0, at), saved] as [string, SavedTitle]] : [];
    });
  }, [raw, marker, isPending, userId]);
}

function allSavedRaw() {
  try {
    const keys = Object.keys(window.localStorage)
      .filter((key) => key.startsWith(SAVED_PREFIX) && keyKind(key) === "saved")
      .sort();
    return keys.map((key) => `${key.slice(SAVED_PREFIX.length)}\t${window.localStorage.getItem(key)}`).join("\n");
  } catch {
    return "";
  }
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

/** The page's light: "auto" follows the device until the reader chooses; then it is remembered, per browser and per account. */
export type NightChoice = "auto" | "day" | "night";

export function setNightChoice(choice: NightChoice) {
  write(NIGHT_KEY, choice === "auto" ? "" : choice);
  writeComfortCookie(NIGHT_COOKIE, choice);
}

export function useNightChoice(): NightChoice | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(NIGHT_KEY) ?? "",
    () => undefined,
  );
  return raw === undefined ? undefined : raw === "day" || raw === "night" ? raw : "auto";
}

export function setTextStep(step: TextStep) {
  write(TEXT_STEP_KEY, step === "standard" ? "" : step);
  writeComfortCookie(TEXT_COOKIE, step);
}

/** The reader's text size, a step from the look's own; "standard" is the look's own size. */
export function useTextStep(): TextStep | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(TEXT_STEP_KEY) ?? "",
    () => undefined,
  );
  return raw === undefined ? undefined : raw === "small" || raw === "large" ? raw : "standard";
}

export function useCurrentSlug(): string | null | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(CURRENT) ?? "",
    () => undefined,
  );
  return raw === undefined ? undefined : raw || null;
}
