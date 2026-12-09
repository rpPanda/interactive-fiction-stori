// A Markdown file as the parser's pieces: headings with their depth, and paragraphs with the markup taken out.
// Pure: no I/O. No rule here may name a particular book.

export interface MarkdownPiece {
  kind: "paragraph" | "heading";
  text: string;
  /** Number of # (or 1 for === and 2 for --- underlines); headings only. */
  depth: number;
}

const FRONT_MATTER = /^---[ \t]*\n([\s\S]*?)\n(?:---|\.\.\.)[ \t]*(?:\n|$)/;
const ATX = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([*_-])(?:[ \t]*\1){2,}[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const FENCE = /^ {0,3}(```|~~~)/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])[ \t]+/;

/** The title and author a front-matter block names, if there is one. */
export function markdownMeta(raw: string): { title: string | null; author: string | null } {
  const block = FRONT_MATTER.exec(raw.replace(/^\uFEFF/, ""))?.[1] ?? "";
  const field = (key: string) => {
    const value = new RegExp(`^${key}:[ \\t]*(.+)$`, "im").exec(block)?.[1].trim().replace(/^(["'])(.*)\1$/, "$2");
    return value || null;
  };
  return { title: field("title"), author: field("author") };
}

/** Inline markup out of a run of text: links keep their words, images and notes go, emphasis loses its marks. */
export function stripInline(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/!\[[^\]]*\]\[[^\]]*\]/g, "")
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1")
    .replace(/<(https?:\/\/[^>\s]+)>/g, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/`+([^`]+)`+/g, "$1")
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(?<![\w*])\*(?=[^\s*])([^*]*?[^\s*])\*(?![\w*])/g, "$1")
    .replace(/(?<![\w_])_(?=[^\s_])([^_]*?[^\s_])_(?![\w_])/g, "$1")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, "$1")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** One block (lines between blank lines) as paragraphs or a heading. */
function fromBlock(lines: string[], inFence: boolean): MarkdownPiece[] {
  if (inFence) return [{ kind: "paragraph", text: lines.map((l) => l.trim()).join(" ").trim(), depth: 0 }];
  const out: MarkdownPiece[] = [];
  // A block of nothing but list items is a list: one paragraph each. A number that starts a wrapped line is not an item.
  if (lines.every((l) => LIST_ITEM.test(l) && !RULE.test(l))) {
    return lines.flatMap((l) => fromBlock([l.replace(LIST_ITEM, "")], false));
  }
  let run: string[] = [];
  const flush = () => {
    const text = stripInline(run.map((l) => l.replace(/^ {0,3}>[ \t]?/, "").replace(/(?:\\| {2,})$/, "")).join(" "));
    if (text) out.push({ kind: "paragraph", text, depth: 0 });
    run = [];
  };
  for (const [i, line] of lines.entries()) {
    const atx = ATX.exec(line);
    if (atx) {
      flush();
      const text = stripInline(atx[2]);
      if (text) out.push({ kind: "heading", text, depth: atx[1].length });
      continue;
    }
    const underline = SETEXT.exec(line);
    if (underline && run.length && i === lines.length - 1) {
      const text = stripInline(run.join(" "));
      run = [];
      if (text) out.push({ kind: "heading", text, depth: underline[1][0] === "=" ? 1 : 2 });
      continue;
    }
    if (RULE.test(line)) {
      flush();
      continue;
    }
    if (/^ {0,3}\[[^\]]+\]:[ \t]+\S+/.test(line)) continue;
    run.push(line);
  }
  flush();
  return out;
}

/** The body of a Markdown file as pieces in order. */
export function markdownPieces(body: string): MarkdownPiece[] {
  const text = body.replace(FRONT_MATTER, "");
  const pieces: MarkdownPiece[] = [];
  let block: string[] = [];
  let fenced = false;
  const close = (inFence = false) => {
    if (block.length) pieces.push(...fromBlock(block, inFence));
    block = [];
  };
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      close(fenced);
      fenced = !fenced;
    } else if (!line.trim()) close(fenced);
    else block.push(line);
  }
  close(fenced);
  return pieces;
}

/**
 * Which depth is which level (0 a part or book, 1 a chapter, 2 a section within it) from the depths the file uses. A
 * shallowest depth used once above deeper ones is the book's title, not a division. Depths beyond the third stay text.
 */
export function markdownLevels(depths: number[]): Map<number, number | null> {
  const counts = new Map<number, number>();
  for (const d of depths) counts.set(d, (counts.get(d) ?? 0) + 1);
  const used = [...counts.keys()].sort((a, b) => a - b);
  const levels = new Map<number, number | null>(used.map((d) => [d, null]));
  const divisions = used.length > 1 && counts.get(used[0]) === 1 ? used.slice(1) : used;
  const first = divisions.length === 1 ? 1 : 0;
  divisions.slice(0, 3).forEach((d, i) => levels.set(d, first + i));
  return levels;
}
