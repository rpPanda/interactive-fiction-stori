// Context budget: a tool result the agent has already used is cut down to a summary, so step 20 does not carry the
// raw results of the 19 before it.
import type { ModelMessage } from "ai";

export interface TrimOptions {
  /** Results longer than this are trimmed once used. */
  afterChars: number;
  /** How much of a trimmed result is kept when no summary is given for its tool. */
  keepChars: number;
  /** Tools whose results are guidance the agent keeps (loaded skills). */
  keep: string[];
  /** A tool's own summary of its result: what it found, with the source ids. */
  summaries?: Record<string, (text: string) => string>;
}

export const DEFAULT_TRIM: TrimOptions = { afterChars: 2_000, keepChars: 400, keep: [] };

type ResultPart = Extract<Extract<ModelMessage, { role: "tool" }>["content"][number], { type: "tool-result" }>;

function trimmed(part: ResultPart, opts: TrimOptions): ResultPart {
  const { output } = part;
  if (opts.keep.includes(part.toolName) || (output.type !== "text" && output.type !== "json")) return part;
  const text = typeof output.value === "string" ? output.value : JSON.stringify(output.value);
  if (text.length <= opts.afterChars) return part;
  const summary = opts.summaries?.[part.toolName]?.(text) ?? `${text.slice(0, opts.keepChars)} …[trimmed ${text.length - opts.keepChars} characters; ask again if you need them]`;
  return { ...part, output: { type: "text", value: summary } };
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
