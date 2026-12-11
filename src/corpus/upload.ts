// A book brought in from a file a person chose: text or Markdown, read as UTF-8, divided into chapters, stored.
// Every refusal is one plain sentence saying why and what to do. Server only; the page's action calls ingestUpload.
import type { Db } from "@/src/db";
import { parseBook, sha256, type IngestReport } from "./parse";
import { ingestBook, slugify } from "./store";

/** The three answers on the screen: whose book it is. */
export type RightsAnswer = "wrote_it" | "permission" | "public_domain_us";
export const RIGHTS_ANSWERS: readonly RightsAnswer[] = ["wrote_it", "permission", "public_domain_us"];

export const isRightsAnswer = (value: unknown): value is RightsAnswer => RIGHTS_ANSWERS.includes(value as RightsAnswer);

/** What the corpus records: it keeps two values, so "I wrote it" and "I have written permission" are both the uploader's word. */
export const rightsBasisOf = (answer: RightsAnswer): "public_domain_us" | "uploader_confirmed" =>
  answer === "public_domain_us" ? "public_domain_us" : "uploader_confirmed";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** More divisions than this is a file whose headings are not chapters (every line a heading), not a book. */
export const MAX_DIVISIONS = 2000;

export interface UploadFile {
  name: string;
  /** The bytes, so that text that is not UTF-8 is noticed; a string is taken as already decoded. */
  content: string | Uint8Array;
}

export type UploadRefusal =
  | "not_text"
  | "too_large"
  | "not_utf8"
  | "empty"
  | "no_chapters"
  | "empty_chapters"
  | "too_many_headings"
  | "already_in"
  | "no_title";

export type Refused = { ok: false; reason: UploadRefusal; message: string; workId?: string };

type Format = "text" | "markdown";

const EXTENSIONS: Record<string, Format> = { ".txt": "text", ".md": "markdown", ".markdown": "markdown" };

const extensionOf = (name: string) => /\.[^./\\]+$/.exec(name.toLowerCase())?.[0] ?? "";

const refuse = (reason: UploadRefusal, message: string, workId?: string): Refused => ({ ok: false, reason, message, workId });

/** The file as text and how to read it, or why not. */
export function readUpload(file: UploadFile): { ok: true; text: string; format: Format } | Refused {
  const format = EXTENSIONS[extensionOf(file.name)];
  if (!format) {
    return refuse("not_text", "We can only read plain text (.txt) and Markdown (.md) files for now: save your book as plain text from your writing program and choose that file.");
  }
  const bytes = typeof file.content === "string" ? Buffer.byteLength(file.content, "utf8") : file.content.byteLength;
  if (bytes > MAX_UPLOAD_BYTES) {
    return refuse("too_large", `This file is ${(bytes / 1024 / 1024).toFixed(1)} MB and we read files up to ${MAX_UPLOAD_BYTES / 1024 / 1024} MB: bring in the book without pictures or other material around the text.`);
  }
  let text: string;
  if (typeof file.content === "string") {
    text = file.content;
  } else {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(file.content);
    } catch {
      return refuse("not_utf8", "This file isn't saved as UTF-8 text, so some characters would come out wrong: in your writing program choose Save As, then plain text with UTF-8 encoding, and choose that file.");
    }
  }
  if (text.includes("\u0000")) {
    return refuse("not_text", "This doesn't look like a text file: it holds data that isn't text. Save your book as plain text (.txt) or Markdown (.md) and choose that file.");
  }
  if (!text.trim()) return refuse("empty", "This file is empty: choose the file that holds your book.");
  return { ok: true, text, format };
}

const titleCase = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

/** A guess at the title and author from the file, for the person to confirm or change. */
export function suggestFromUpload(file: UploadFile): { ok: true; format: Format; title: string; author: string | null } | Refused {
  const read = readUpload(file);
  if (!read.ok) return read;
  const parsed = parseBook(read.text, read.format);
  const head = read.text.replace(/^\uFEFF/, "").split(/\r?\n/).slice(0, 40);
  const byline = head.map((l) => /^\s*by\s+([^.,\d]{3,60})$/i.exec(l.replace(/[*_#]/g, ""))?.[1].trim()).find(Boolean) ?? null;
  const heading = read.format === "markdown" ? /^#\s+(.+?)\s*#*\s*$/m.exec(read.text)?.[1] : undefined;
  const fromName = titleCase(file.name.replace(/\.[^./\\]+$/, "").replace(/[-_]+/g, " ").trim());
  return { ok: true, format: read.format, title: parsed.meta.title ?? heading?.replace(/[*_]/g, "").trim() ?? (fromName || "Untitled"), author: parsed.meta.author ?? byline };
}

export interface ChapterLine {
  address: string;
  label: string;
  title: string | null;
  level: number;
  words: number;
}

export interface IngestedWork {
  work: { id: string; slug: string; title: string; author: string | null; rightsBasis: "public_domain_us" | "uploader_confirmed" };
  report: IngestReport;
  /** Words of story text (paragraphs): what the estimate is made from. */
  words: number;
  /** Every division in book order, with the heading we found and its own words. */
  chapters: ChapterLine[];
}

/** A stored work as the check page shows it. Null when there is no such work. */
export async function describeWork(db: Db, workId: string): Promise<IngestedWork | null> {
  const work = await db.selectFrom("work").selectAll().where("id", "=", workId).executeTakeFirst();
  if (!work) return null;
  const divisions = await db.selectFrom("division").select(["id", "address", "label", "title", "level"]).where("work_id", "=", workId).orderBy("position").execute();
  const blocks = await db.selectFrom("block").select(["division_id", "text"]).where("work_id", "=", workId).where("kind", "=", "paragraph").execute();
  const words = new Map<string, number>();
  for (const b of blocks) if (b.division_id) words.set(b.division_id, (words.get(b.division_id) ?? 0) + (b.text.match(/\S+/g) ?? []).length);
  const report = work.report as unknown as IngestReport;
  return {
    work: { id: work.id, slug: work.slug, title: work.title, author: work.author, rightsBasis: work.rights_basis as IngestedWork["work"]["rightsBasis"] },
    report,
    words: report.paragraphWords,
    chapters: divisions.map((d) => ({ address: d.address, label: d.label, title: d.title, level: d.level, words: words.get(d.id) ?? 0 })),
  };
}

export interface UploadRequest {
  file: UploadFile;
  /** As confirmed on screen. */
  title: string;
  author: string | null;
  rights: RightsAnswer;
  /** Whose book it is: a file already brought in is found only among that account's books, never another's. */
  ownerId?: string | null;
}

/** Brings the book in: nothing is read for meaning and nothing is spent. */
export async function ingestUpload(db: Db, request: UploadRequest): Promise<({ ok: true } & IngestedWork) | Refused> {
  const read = readUpload(request.file);
  if (!read.ok) return read;
  const title = request.title.trim();
  if (!title) return refuse("no_title", "Give the book a title: readers will see it.");
  if (!isRightsAnswer(request.rights)) throw new Error(`unknown rights answer: ${String(request.rights)}`);

  const fileSha = sha256(read.text);
  const ownerId = request.ownerId ?? null;
  const same = await db
    .selectFrom("work")
    .select(["id", "title"])
    .where("file_sha256", "=", fileSha)
    .where("owner_id", ownerId === null ? "is" : "=", ownerId)
    .executeTakeFirst();
  if (same) return refuse("already_in", `This file is already brought in as "${same.title}": go on with that one, or choose a different file.`, same.id);

  const tooMany = refuse("too_many_headings", `This file has more than ${MAX_DIVISIONS.toLocaleString("en-US")} headings, which is more than any book has chapters: give only each chapter its own heading line, and bring it in again.`);
  // Counted before the file is divided, so a file of nothing but headings costs a pass over its lines and no more.
  if (read.format === "markdown" && (read.text.match(/^ {0,3}#{1,6}[ \t]+\S/gm) ?? []).length > MAX_DIVISIONS) return tooMany;
  const parsed = parseBook(read.text, read.format);
  if (parsed.divisions.length > MAX_DIVISIONS) return tooMany;
  if (!parsed.divisions.length) {
    return refuse(
      "no_chapters",
      read.format === "markdown"
        ? "We couldn't find any chapters: give each chapter its own heading line starting with #, such as \"# Chapter 12\", and bring it in again."
        : "We couldn't find any chapters: give each chapter its own heading line, such as \"Chapter 12\", and bring it in again.",
    );
  }
  if (parsed.report.emptyDivisions.length) {
    const labels = parsed.report.emptyDivisions.map((path) => parsed.divisions.find((d) => d.path === path)?.label ?? path);
    return refuse("empty_chapters", `${labels.length === 1 ? "A heading has" : "Some headings have"} no text under ${labels.length === 1 ? "it" : "them"} (${labels.slice(0, 3).join(", ")}${labels.length > 3 ? " and more" : ""}): remove the heading or add the chapter's text, then bring it in again.`);
  }

  const base = slugify(title) || "untitled";
  // Slugs are global (a public address); one taken by anybody's book, this one's included, gets the file's hash and then a count.
  let slug = base;
  for (let n = 0; (await db.selectFrom("work").select("id").where("slug", "=", slug).executeTakeFirst()); n++) {
    slug = `${base}-${fileSha.slice(0, 6)}${n ? `-${n + 1}` : ""}`;
  }
  const outcome = await ingestBook(db, {
    raw: read.text,
    slug,
    ownerId,
    rightsConfirmedBy: ownerId,
    rightsBasis: rightsBasisOf(request.rights),
    format: read.format,
    title,
    author: request.author?.trim() || null,
  });
  const described = await describeWork(db, outcome.workId);
  if (!described) throw new Error("the book was stored but cannot be read back");
  return { ok: true, ...described };
}
