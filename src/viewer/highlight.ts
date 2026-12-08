// Finds an entity's names in the original text, which keeps curly quotes and abbreviation stops.

const ABBREVIATION = /^(Mr|Mrs|Ms|Dr|St|Messrs|Mme|Mlle|Col|Capt|Rev|Prof|Lt|Gen|Sgt)$/;

function formPattern(form: string): string {
  return form
    .replace(/_/g, "")
    .trim()
    .split(/\s+/)
    .map((word) => {
      const bare = word.replace(/\.$/, "");
      if (ABBREVIATION.test(bare)) return `${bare}\\.?`;
      return word
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/['\u2018\u2019]/g, "['\u2018\u2019]")
        .replace(/["\u201C\u201D]/g, '["\u201C\u201D]');
    })
    .join("\\s+");
}

/** A pattern matching any of the forms as whole words, longest first, also with a capitalised first letter. */
export function namesPattern(forms: string[]): RegExp | null {
  const variants = new Set<string>();
  for (const form of forms) {
    const clean = form.replace(/_/g, "").trim();
    if (!clean) continue;
    variants.add(clean);
    variants.add(clean.charAt(0).toUpperCase() + clean.slice(1));
  }
  const sorted = [...variants].sort((a, b) => b.length - a.length);
  if (!sorted.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${sorted.map(formPattern).join("|")})(?![\\p{L}\\p{N}])`, "gu");
}

/** Splits text into plain and matched parts. */
export function splitByPattern(text: string, pattern: RegExp | null): { text: string; match: boolean }[] {
  if (!pattern) return [{ text, match: false }];
  const parts: { text: string; match: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), match: false });
    parts.push({ text: m[0], match: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), match: false });
  return parts;
}
