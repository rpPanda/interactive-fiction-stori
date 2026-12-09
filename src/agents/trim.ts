// Context budget: a tool result the agent has already used is cut down to a summary, so step 20 does not carry the
// raw results of the 19 before it. The summary keeps the result's source ids (paragraph addresses, fact and entity ids),
// so what the agent concluded from it can still be traced and asked for again.
import type { ModelMessage } from "ai";

export interface TrimOptions {
  /** Results longer than this are trimmed once used. */
  afterChars: number;
  /** How much of a trimmed result's own text is kept besides its ids. */
  keepChars: number;
  /** Tools whose results are guidance the agent keeps (loaded skills). */
  keep: string[];
  /** A tool's own summary of its result: what it found, with the source ids. */
  summaries?: Record<string, (text: string) => string>;
}

export const DEFAULT_TRIM: TrimOptions = { afterChars: 2_000, keepChars: 400, keep: [] };

/** The most ids a summary lists; the rest are counted. */
export const MAX_TRIM_IDS = 60;
const TRIMMED = "…[trimmed";

/** Keys whose values name a source: an id, a paragraph address, the part where something holds, a list of passages. */
const ID_KEY = /^(id|ids|at|from|until|address|addresses|passages|source|sources)$|(Id|Ids)$/;
/** A paragraph or part address in plain text, such as the-lantern-keepers/2/p1. */
const ADDRESS = /\b[a-z0-9][a-z0-9-]*(?:\/\d+)(?:\/p\d+)?\b/g;

function collectIds(value: unknown, out: Set<string>, keyed = false): void {
  if (typeof value === "string") {
    if (keyed && value) out.add(value.slice(0, 80));
  } else if (Array.isArray(value)) {
    for (const v of value) collectIds(v, out, keyed);
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) collectIds(v, out, ID_KEY.test(k));
  }
}

/** The ids a result names: by key in a structured result, by shape in plain text. */
export function sourceIds(text: string): string[] {
  const ids = new Set<string>();
  try {
    collectIds(JSON.parse(text), ids);
  } catch {
    for (const m of text.matchAll(ADDRESS)) ids.add(m[0]);
  }
  return [...ids];
}

function summarize(text: string, opts: TrimOptions): string {
  const ids = sourceIds(text);
  const listed = ids.slice(0, MAX_TRIM_IDS).join(", ");
  const more = ids.length > MAX_TRIM_IDS ? ` and ${ids.length - MAX_TRIM_IDS} more` : "";
  const head = text.slice(0, opts.keepChars);
  return `${head} ${TRIMMED} ${text.length - head.length} characters${ids.length ? `; source ids: ${listed}${more}` : ""}; ask again if you need them]`;
}

type ResultPart = Extract<Extract<ModelMessage, { role: "tool" }>["content"][number], { type: "tool-result" }>;

function trimmed(part: ResultPart, opts: TrimOptions): ResultPart {
  const { output } = part;
  if (opts.keep.includes(part.toolName) || (output.type !== "text" && output.type !== "json")) return part;
  const text = typeof output.value === "string" ? output.value : JSON.stringify(output.value);
  if (text.length <= opts.afterChars || text.includes(TRIMMED)) return part;
  return { ...part, output: { type: "text", value: opts.summaries?.[part.toolName]?.(text) ?? summarize(text, opts) } };
}

/**
 * The messages with every tool result before the agent's latest turn trimmed, or null when nothing changed. The results
 * that came back since the agent last spoke are still unread and stay whole.
 */
export function trimUsedResults(messages: ModelMessage[], opts: TrimOptions): ModelMessage[] | null {
  const lastAssistant = messages.findLastIndex((m) => m.role === "assistant");
  let changed = false;
  const out = messages.map((m, i) => {
    if (i > lastAssistant || m.role !== "tool") return m;
    const content = m.content.map((part) => {
      if (part.type !== "tool-result") return part;
      const next = trimmed(part, opts);
      if (next !== part) changed = true;
      return next;
    });
    return { ...m, content };
  });
  return changed ? out : null;
}
