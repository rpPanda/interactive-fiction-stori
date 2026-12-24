/** Where an edit came from, in words: a form, something the author asked for, an answer, or work done outside these pages. */
export function editSource(actor: string, instruction?: string): string {
  if (instruction) return `From what you asked: \u201c${instruction}\u201d`;
  if (actor === "builder:form") return "Changed on these pages";
  if (actor === "builder:instruction") return "From something you asked for";
  if (actor === "builder:review") return "An answer under Questions";
  if (actor.startsWith("curator:")) return "From a review of the world";
  return "Changed outside these pages";
}

/** The text cut to at most `max` characters, at a word break, with an ellipsis where it was cut. */
export function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max).replace(/\s+\S*$/, "")}\u2026` : text;
}
