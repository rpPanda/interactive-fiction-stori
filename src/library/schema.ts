// Server code only. The one place a library entry from a browser is checked (docs/AUTH.md section 5): whatever the
// browser sends is data to validate, never trusted. Unknown keys of an edition are stripped, not stored.
import { z } from "zod";
import type { Edition } from "@/lib/edition";
import { NarrationTerms } from "@/src/story/terms";
import { byteLength, COMFORT_VALUES, keyKind, MAX_COUNTER, MAX_ENTRIES_PER_CALL, MAX_SAVED_VALUE_BYTES, MAX_VALUE_BYTES, READ_AT_SLACK_MS, SLUG, type KeyKind } from "./keys";

const text = z.string().max(2048);
const count = z.number().finite();

// Built from the Edition type in lib/edition.ts: `satisfies` makes the compiler flag a field added there and not here.
const EditionSchema = z.object({
  name: text.optional(),
  background: text.optional(),
  want: text.optional(),
  flaw: text.optional(),
  tone: z.enum(["light", "wry", "tense", "dark"]).optional(),
  length: z.enum(["short", "medium", "novel"]).optional(),
  canon: z.enum(["keep", "depart", "after"]).optional(),
  // Kept when it is well formed and dropped when it is not, so a stale value never refuses the whole push.
  narration: NarrationTerms.optional().catch(undefined),
  genre: text.optional(),
  number: count.optional(),
  set: z.boolean().optional(),
  chapter: count.optional(),
  made: z.array(text).max(200).optional(),
  beat: count.optional(),
  turnAt: count.optional(),
  arrivedAt: count.optional(),
  storyId: z.uuid().optional(),
  beginKey: z.uuid().optional(),
  ended: text.optional(),
  endedOn: text.optional(),
  title: text.optional(),
  hook: text.optional(),
  question: text.optional(),
  world: text.optional(),
  picture: z.object({ src: text, alt: text, unoptimized: z.boolean().optional() }).optional(),
  viewpoint: text.optional(),
  telling: text.optional(),
  readAt: count.optional(),
  begunAt: count.optional(),
  ask: z.object({ key: text, world: text, at: count, canon: z.literal("after").optional(), length: z.enum(["medium", "novel"]).optional() }).optional(),
  choice: text.optional(),
  beatAfter: count.optional(),
}) satisfies z.ZodType<Edition>;

/** Where a reader last was in an edition (lib/edition.ts, Place): the story it is in, the paragraph last in view, and when. */
const PlaceSchema = z.object({ storyId: z.uuid(), at: z.string().regex(/^\d{1,3}\.e?\d{1,4}$/), readAt: count });
const SavedSchema = z.object({
  slug: z.string().max(160),
  title: z.string().max(256),
  world: z.string().max(256),
  savedAt: count,
});

export type Entry = { key: string; value: string };
export type CheckedEntry = { key: string; kind: KeyKind; value: string; readAt: number | null };

export const PushInput = z.array(z.object({ key: z.string().max(200), value: z.string().max(MAX_VALUE_BYTES * 4) })).max(MAX_ENTRIES_PER_CALL);
export const ForgetInput = z.string().max(200);

/** The entry as it will be stored, or the reason it is refused. `now` is ms since 1970. */
export function checkEntry(entry: Entry, now: number): { ok: true; entry: CheckedEntry } | { ok: false; error: string } {
  const { key, value } = entry;
  const kind = keyKind(key);
  if (!kind) return { ok: false, error: "That is not a library key." };
  if (byteLength(value) > MAX_VALUE_BYTES) return { ok: false, error: `The value for ${key} is too large.` };

  if (kind === "counter") {
    const number = /^\d{1,7}$/.test(value) ? Number(value) : NaN;
    if (!(number >= 0 && number <= MAX_COUNTER)) return { ok: false, error: "The edition counter is out of range." };
    return { ok: true, entry: { key, kind, value: String(number), readAt: null } };
  }
  if (kind === "current") {
    if (!SLUG.test(value)) return { ok: false, error: "The current title is not valid." };
    return { ok: true, entry: { key, kind, value, readAt: null } };
  }
  if (kind === "wholeChapter") {
    if (value !== "" && value !== "1") return { ok: false, error: "The whole-chapter setting is not valid." };
    return { ok: true, entry: { key, kind, value, readAt: null } };
  }
  if (kind === "comfort") {
    if (!COMFORT_VALUES[key].includes(value)) return { ok: false, error: "That reading setting is not valid." };
    return { ok: true, entry: { key, kind, value, readAt: null } };
  }

  if (kind === "saved") {
    if (byteLength(value) > MAX_SAVED_VALUE_BYTES) return { ok: false, error: `The saved title ${key} is too large.` };
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      return { ok: false, error: `The saved title ${key} is not valid.` };
    }
    const record = SavedSchema.safeParse(parsed);
    if (!record.success) return { ok: false, error: `The saved title ${key} is not valid.` };
    return { ok: true, entry: { key, kind, value: JSON.stringify(record.data), readAt: null } };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { ok: false, error: `The edition ${key} is not valid.` };
  }
  const record = kind === "place" ? PlaceSchema.safeParse(parsed) : EditionSchema.safeParse(parsed);
  if (!record.success) return { ok: false, error: `The ${kind === "place" ? "place" : "edition"} ${key} is not valid.` };
  const readAt = record.data.readAt === undefined ? null : Math.min(Math.max(0, Math.floor(record.data.readAt)), now + READ_AT_SLACK_MS);
  const clamped = readAt === null ? record.data : { ...record.data, readAt };
  return { ok: true, entry: { key, kind, value: JSON.stringify(clamped), readAt } };
}

/** Every entry of a push, checked, or the first reason it is refused: a bad entry refuses the whole push. */
export function checkPush(entries: Entry[], now: number): { ok: true; entries: CheckedEntry[] } | { ok: false; error: string } {
  const seen = new Set<string>();
  const checked: CheckedEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.key)) return { ok: false, error: "A key was sent twice." };
    seen.add(entry.key);
    const result = checkEntry(entry, now);
    if (!result.ok) return result;
    checked.push(result.entry);
  }
  return { ok: true, entries: checked };
}
