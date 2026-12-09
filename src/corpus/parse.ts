// Stage 1 (ingest): a book file in, divisions and blocks out. Pure: no I/O.
// Every rule here is general. No rule may name a particular book.

import { createHash } from "node:crypto";
import { scanText } from "@/src/safety/scan";
import { markdownLevels, markdownMeta, markdownPieces } from "./markdown";

export type BlockKind = "paragraph" | "heading" | "caption" | "front_matter" | "back_matter";

export interface ParsedDivision {
  index: number;
  parentIndex: number | null;
  level: number;
  ordinal: number;
  label: string;
  title: string | null;
  /** Counted ordinals from the top level down, such as "3" or "1.2". */
  path: string;
  sha256: string;
}

export interface ParsedBlock {
  position: number;
  kind: BlockKind;
  text: string;
  divisionIndex: number | null;
  /** Paragraph number within its division; null for anything that is not a paragraph. */
  paragraph: number | null;
  sha256: string;
  scanFlags: string[];
}

export interface IngestReport {
  container: "gutenberg" | "plain" | "markdown";
  invisibleCharactersRemoved: number;
  replacementCharacters: number;
  headingSignatures: { signature: string; count: number; level: number | null }[];
  contentsEntriesDropped: number;
  divisionsByLevel: Record<string, number>;
  frontMatter: { blocks: number; words: number; preview: string[] };
  backMatter: { blocks: number; words: number; preview: string[] };
  captions: number;
  paragraphs: number;
  paragraphWords: number;
  keptShare: number;
  emptyDivisions: string[];
  shortDivisions: string[];
  flaggedBlocks: { position: number; flags: string[] }[];
}

export interface ParsedBook {
  meta: { title: string | null; author: string | null; sourceId: string | null };
  divisions: ParsedDivision[];
  blocks: ParsedBlock[];
  report: IngestReport;
}

const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu;
const ROMAN = /^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;
const HEADING_WORDS = "CHAPTER|BOOK|PART|VOLUME|VOL\\.|STAVE|LETTER|SECTION|EPISODE";
const WORD_HEADING = new RegExp(`^(${HEADING_WORDS})\\s+([IVXLCDM]+|\\d+)\\.?(?:\\s*[.:\\u2014-]\\s*(.+))?$`, "i");
const NUMBER_TITLE_HEADING = /^([IVXLCDM]+|\d+)\.\s+(.+)$/;
const BARE_NUMBER_HEADING = /^([IVXLCDM]+|\d+)\.?$/;
const END_MARKER = /^(the\s+end|finis)\.?$/i;
const MAX_HEADING_LENGTH = 100;
const CONTENTS_GAP_WORDS = 20;
const SHORT_DIVISION_WORDS = 300;

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const wordCount = (text: string) => (text.match(/\S+/g) ?? []).length;

function parseNumber(token: string): number | null {
  if (/^\d+$/.test(token)) return Number(token);
  const upper = token.toUpperCase();
  if (!upper || !ROMAN.test(upper)) return null;
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < upper.length; i++) {
    const value = values[upper[i]];
    const next = values[upper[i + 1]] ?? 0;
    total += value < next ? -value : value;
  }
  return total;
}

interface HeadingMatch {
  signature: string;
  number: number;
  title: string | null;
}

/**
 * Whether text reads as a chapter's title rather than as a sentence: it opens with a capital (or a quotation mark and
 * a capital), and is either all capitals or does not end like a sentence.
 */
function looksLikeTitle(text: string): boolean {
  const title = text.trim();
  if (!title || title.length > 80 || !/^["'\u2018\u201C(]?[\p{Lu}\d]/u.test(title)) return false;
  return !/\p{Ll}/u.test(title) || !/[.!?,;]$/.test(title);
}

/** Recognises a heading-shaped line. Returns null for anything else. */
export function matchHeading(line: string): HeadingMatch | null {
  const text = line.trim().replace(/\]$/, "").trim();
  if (!text || text.length > MAX_HEADING_LENGTH) return null;

  const word = WORD_HEADING.exec(text);
  if (word) {
    const number = parseNumber(word[2]);
    if (number === null) return null;
    return { signature: `${word[1].toUpperCase()} <n>`, number, title: word[3]?.trim() || null };
  }
  const titled = NUMBER_TITLE_HEADING.exec(text);
  if (titled && !/\p{Ll}/u.test(titled[2])) {
    const number = parseNumber(titled[1]);
    if (number === null) return null;
    return { signature: "<n>. <TITLE>", number, title: titled[2].trim() };
  }
  const bare = BARE_NUMBER_HEADING.exec(text);
  if (bare) {
    const number = parseNumber(bare[1]);
    if (number === null) return null;
    return { signature: "<n>.", number, title: null };
  }
  return null;
}

function clean(raw: string): { text: string; invisible: number } {
  let invisible = 0;
  const text = raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .normalize("NFC")
    .replace(INVISIBLE, () => {
      invisible += 1;
      return "";
    });
  return { text, invisible };
}

function unwrapContainer(text: string): {
  body: string;
  container: IngestReport["container"];
  meta: ParsedBook["meta"];
} {
  const start = /^\*\*\* ?START OF (THE|THIS) PROJECT GUTENBERG EBOOK.*$/im.exec(text);
  const end = /^\*\*\* ?END OF (THE|THIS) PROJECT GUTENBERG EBOOK.*$/im.exec(text);
  if (!start) return { body: text, container: "plain", meta: { title: null, author: null, sourceId: null } };
  const header = text.slice(0, start.index);
  return {
    body: text.slice(start.index + start[0].length, end ? end.index : undefined),
    container: "gutenberg",
    meta: {
      title: /^Title:\s*(.+)$/m.exec(header)?.[1].trim() ?? null,
      author: /^Author:\s*(.+)$/m.exec(header)?.[1].trim() ?? null,
      sourceId: /\[eBook #(\d+)\]/.exec(header)?.[1] ?? null,
    },
  };
}

/** Splits on blank lines, keeping a bracketed illustration together across blank lines. */
function rawBlocks(body: string): string[] {
  const pieces = body.split(/\n[ \t]*\n+/);
  const out: string[] = [];
  let open: string[] | null = null;
  let depth = 0;
  for (const piece of pieces) {
    if (!piece.trim()) continue;
    if (open) {
      open.push(piece);
    } else if (/^\s*\[Illustration/i.test(piece)) {
      open = [piece];
      depth = 0;
    } else {
      out.push(piece);
      continue;
    }
    depth += (piece.match(/\[/g) ?? []).length - (piece.match(/\]/g) ?? []).length;
    if (depth <= 0) {
      out.push(open.join("\n"));
      open = null;
    }
  }
  if (open) out.push(open.join("\n"));
  return out;
}

function joinLines(lines: string[]): string {
  return lines.reduce((acc, line) => {
    if (!acc) return line;
    return acc.endsWith("\u2014") || line.startsWith("\u2014") ? acc + line : `${acc} ${line}`;
  }, "");
}

interface Piece {
  kind: "paragraph" | "caption" | "heading";
  text: string;
  heading?: HeadingMatch;
}

function toPieces(block: string): Piece[] {
  const lines = block
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (/^\[Illustration/i.test(lines[0] ?? "")) {
    const inner = lines.join("\n").replace(/^\[Illustration:?/i, "").replace(/\]\s*$/, "");
    const innerLines = inner
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const pieces: Piece[] = [];
    const captionLines: string[] = [];
    for (const line of innerLines) {
      const heading = matchHeading(line);
      if (heading) pieces.push({ kind: "heading", text: line.replace(/\]$/, "").trim(), heading });
      else captionLines.push(line);
    }
    if (captionLines.length) pieces.unshift({ kind: "caption", text: joinLines(captionLines) });
    return pieces;
  }
  const text = joinLines(lines);
  if (lines.length === 1) {
    const heading = matchHeading(text);
    if (heading) return [{ kind: "heading", text, heading }];
  }
  // A heading line with its title on the line below, no blank line between: "CHAPTER I." then "I GO TO STYLES".
  if (lines.length === 2) {
    const heading = matchHeading(lines[0]);
    if (heading && !heading.title && looksLikeTitle(lines[1]) && !matchHeading(lines[1])) {
      return [{ kind: "heading", text, heading: { ...heading, title: lines[1] } }];
    }
  }
  return [{ kind: "paragraph", text }];
}

/** Drops runs of three or more headings with almost no text between them: contents lists. */
function dropContentsLists(pieces: Piece[]): number {
  const headingPositions = pieces.flatMap((p, i) => (p.kind === "heading" ? [i] : []));
  const isContents = new Set<number>();
  let run: number[] = [];
  const flush = () => {
    if (run.length >= 3) run.forEach((i) => isContents.add(i));
    run = [];
  };
  for (let k = 0; k < headingPositions.length; k++) {
    const i = headingPositions[k];
    const next = headingPositions[k + 1];
    const gapWords =
      next === undefined
        ? Infinity
        : pieces.slice(i + 1, next).reduce((n, p) => n + (p.kind === "paragraph" ? wordCount(p.text) : 0), 0);
    // A contents list counts upwards; a number that goes back down starts the book itself.
    const previous = run.length ? pieces[run[run.length - 1]].heading!.number : null;
    if (previous !== null && pieces[i].heading!.number <= previous) flush();
    run.push(i);
    if (gapWords >= CONTENTS_GAP_WORDS) flush();
  }
  flush();
  for (const i of isContents) {
    pieces[i] = { kind: "paragraph", text: pieces[i].text };
  }
  return isContents.size;
}

/** Decides which heading signature is which level. Returns signature → level, or null if ignored. */
function assignLevels(pieces: Piece[]): Map<string, number | null> {
  const bySignature = new Map<string, number[]>();
  pieces.forEach((p, i) => {
    if (p.kind === "heading" && p.heading) {
      const list = bySignature.get(p.heading.signature) ?? [];
      list.push(i);
      bySignature.set(p.heading.signature, list);
    }
  });
  const levels = new Map<string, number | null>();
  const words = pieces.map((p) => (p.kind === "paragraph" ? wordCount(p.text) : 0));
  const wordsBetween = (a: number, b: number) => words.slice(a, b).reduce((n, w) => n + w, 0);

  // Level 1: the signature whose headings span the most text.
  let primary: string | null = null;
  let bestSpan = -1;
  for (const [signature, positions] of bySignature) {
    if (positions.length < 2) continue;
    const span = wordsBetween(positions[0], pieces.length);
    if (span > bestSpan) {
      bestSpan = span;
      primary = signature;
    }
  }
  for (const signature of bySignature.keys()) levels.set(signature, null);
  if (!primary) return levels;
  levels.set(primary, 1);
  const primaryPositions = bySignature.get(primary)!;

  for (const [signature, positions] of bySignature) {
    if (signature === primary) continue;
    // Level 0: each heading is followed, with no text between, by a level-1 heading numbered 1.
    const container = positions.every((pos) => {
      const nextPrimary = primaryPositions.find((p) => p > pos);
      return (
        nextPrimary !== undefined &&
        wordsBetween(pos + 1, nextPrimary) === 0 &&
        pieces[nextPrimary].heading?.number === 1
      );
    });
    if (container) {
      levels.set(signature, 0);
      continue;
    }
    // Level 2: inside level-1 divisions, numbering from 1 in each one it appears in.
    let nested = positions[0] > primaryPositions[0];
    let lastParent = -1;
    let expected = 1;
    for (const pos of positions) {
      const parent = primaryPositions.filter((p) => p < pos).length;
      if (parent !== lastParent) {
        lastParent = parent;
        expected = 1;
      }
      if (pieces[pos].heading?.number !== expected) nested = false;
      expected += 1;
    }
    if (nested) levels.set(signature, 2);
  }
  return levels;
}

/** Pieces of a Markdown file: its headings carry their depth in place of a number, which only plain text counts. */
function markdownBookPieces(body: string): Piece[] {
  return markdownPieces(body).map((p) =>
    p.kind === "heading"
      ? { kind: "heading", text: p.text, heading: { signature: "#".repeat(p.depth), number: 0, title: matchHeading(p.text)?.title ?? null } }
      : { kind: "paragraph", text: p.text },
  );
}

function markdownBookLevels(pieces: Piece[]): Map<string, number | null> {
  const levels = markdownLevels(pieces.map((p) => ({ kind: p.heading ? "heading" : "paragraph", text: p.text, depth: p.heading?.signature.length ?? 0 })));
  return new Map([...levels].map(([depth, level]) => ["#".repeat(depth), level]));
}

/** A book file in. `markdown` reads # headings as divisions and takes the markup out of the text. */
export function parseBook(raw: string, format: "text" | "markdown" = "text"): ParsedBook {
  const markdown = format === "markdown";
  const { text, invisible } = clean(raw);
  const { body, container, meta } = markdown
    ? { body: text, container: "markdown" as const, meta: { ...markdownMeta(text), sourceId: null } }
    : unwrapContainer(text);
  const pieces = markdown ? markdownBookPieces(body) : rawBlocks(body).flatMap(toPieces);
  const contentsEntriesDropped = markdown ? 0 : dropContentsLists(pieces);
  const levels = markdown ? markdownBookLevels(pieces) : assignLevels(pieces);

  const isDivisionHeading = (p: Piece) =>
    p.kind === "heading" && p.heading !== undefined && levels.get(p.heading.signature) != null;
  const firstStructural = pieces.findIndex(
    (p) => isDivisionHeading(p) && levels.get(p.heading!.signature)! <= 1,
  );

  const divisions: ParsedDivision[] = [];
  const blocks: ParsedBlock[] = [];
  const open: (number | null)[] = [null, null, null]; // open division index per level 0..2
  const counters = [0, 0, 0];
  const paragraphCounters = new Map<number, number>();

  const pushBlock = (kind: BlockKind, text: string, divisionIndex: number | null) => {
    let paragraph: number | null = null;
    if (kind === "paragraph" && divisionIndex !== null) {
      paragraph = (paragraphCounters.get(divisionIndex) ?? 0) + 1;
      paragraphCounters.set(divisionIndex, paragraph);
    }
    blocks.push({
      position: blocks.length,
      kind,
      text,
      divisionIndex,
      paragraph,
      sha256: sha256(text),
      scanFlags: kind === "paragraph" ? scanText(text) : [],
    });
  };

  pieces.forEach((piece, i) => {
    if (firstStructural === -1 || i < firstStructural) {
      pushBlock("front_matter", piece.text, null);
      return;
    }
    if (isDivisionHeading(piece)) {
      const level = levels.get(piece.heading!.signature)!;
      for (let l = level + 1; l < open.length; l++) {
        open[l] = null;
        counters[l] = 0;
      }
      const parentIndex = open.slice(0, level).reverse().find((d) => d !== null) ?? null;
      counters[level] += 1;
      const pathParts = open
        .slice(0, level)
        .filter((d): d is number => d !== null)
        .map((d) => String(divisions[d].ordinal));
      pathParts.push(String(counters[level]));
      const index = divisions.length;
      divisions.push({
        index,
        parentIndex,
        level,
        ordinal: counters[level],
        label: piece.text,
        title: piece.heading!.title,
        path: pathParts.join("."),
        sha256: "",
      });
      open[level] = index;
      pushBlock("heading", piece.text, index);
      return;
    }
    const current = [...open].reverse().find((d) => d !== null) ?? null;
    pushBlock(piece.kind, piece.text, current);
  });

  // Back matter: everything after an end marker in the last division.
  const lastDivision = divisions.length - 1;
  const endMarker = blocks.findLastIndex(
    (b) => b.divisionIndex === lastDivision && END_MARKER.test(b.text.trim()),
  );
  if (endMarker !== -1) {
    for (const block of blocks.slice(endMarker)) {
      block.kind = "back_matter";
      block.divisionIndex = null;
      block.paragraph = null;
      block.scanFlags = [];
    }
  }

  // Division hashes over their paragraphs, children included: each paragraph goes to its division and the ones above it,
  // so the work grows with the text and the depth, not with the square of the number of divisions.
  const texts = divisions.map((): string[] => []);
  for (const b of blocks) {
    if (b.kind !== "paragraph") continue;
    for (let d = b.divisionIndex; d !== null; d = divisions[d].parentIndex) texts[d].push(b.text);
  }
  for (const division of divisions) division.sha256 = sha256(texts[division.index].join("\n"));

  return { meta, divisions, blocks, report: buildReport() };

  function buildReport(): IngestReport {
    const paragraphs = blocks.filter((b) => b.kind === "paragraph");
    const front = blocks.filter((b) => b.kind === "front_matter");
    const back = blocks.filter((b) => b.kind === "back_matter");
    const paragraphWords = paragraphs.reduce((n, b) => n + wordCount(b.text), 0);
    const allWords = blocks.reduce((n, b) => n + wordCount(b.text), 0);
    const divisionWords = new Map<number, number>();
    for (const b of paragraphs) {
      if (b.divisionIndex === null) continue;
      let d: number | null = b.divisionIndex;
      while (d !== null) {
        divisionWords.set(d, (divisionWords.get(d) ?? 0) + wordCount(b.text));
        d = divisions[d].parentIndex;
      }
    }
    const signatureCounts = new Map<string, number>();
    for (const p of pieces) {
      if (p.kind === "heading" && p.heading) {
        signatureCounts.set(p.heading.signature, (signatureCounts.get(p.heading.signature) ?? 0) + 1);
      }
    }
    const preview = (list: ParsedBlock[]) => list.slice(0, 8).map((b) => b.text.slice(0, 80));
    return {
      container,
      invisibleCharactersRemoved: invisible,
      replacementCharacters: (text.match(/\uFFFD/g) ?? []).length,
      headingSignatures: [...signatureCounts].map(([signature, count]) => ({
        signature,
        count,
        level: levels.get(signature) ?? null,
      })),
      contentsEntriesDropped,
      divisionsByLevel: divisions.reduce<Record<string, number>>((acc, d) => {
        acc[d.level] = (acc[d.level] ?? 0) + 1;
        return acc;
      }, {}),
      frontMatter: { blocks: front.length, words: front.reduce((n, b) => n + wordCount(b.text), 0), preview: preview(front) },
      backMatter: { blocks: back.length, words: back.reduce((n, b) => n + wordCount(b.text), 0), preview: preview(back) },
      captions: blocks.filter((b) => b.kind === "caption").length,
      paragraphs: paragraphs.length,
      paragraphWords,
      keptShare: allWords ? paragraphWords / allWords : 0,
      emptyDivisions: divisions.filter((d) => !divisionWords.get(d.index)).map((d) => d.path),
      shortDivisions: divisions
        .filter((d) => (divisionWords.get(d.index) ?? 0) > 0 && divisionWords.get(d.index)! < SHORT_DIVISION_WORDS)
        .map((d) => d.path),
      flaggedBlocks: blocks.filter((b) => b.scanFlags.length).map((b) => ({ position: b.position, flags: b.scanFlags })),
    };
  }
}

export function paragraphAddress(slug: string, division: ParsedDivision, paragraph: number): string {
  return `${slug}/${division.path}/p${paragraph}`;
}

export function divisionAddress(slug: string, division: ParsedDivision): string {
  return `${slug}/${division.path}`;
}
