import { GENRES } from "@/lib/catalogue";

/**
 * The characters the renderer draws from its bundled regular sans with no further file: printable ASCII, Latin-1 except U+00AD, and
 * the dashes and quotes listed. Any other character makes it fetch a font (Google Fonts) or an emoji image (jsDelivr). Checked
 * character by character against the installed @vercel/og; tests/preview-pages.test.ts draws the whole set and asserts no fetch.
 */
const DRAWN = /^[\x20-\x7e\u00a0-\u00ac\u00ae-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d]$/;

/** The text as the renderer can draw it: NFC-normalised, its drawable characters only, in one line, at most `max` long; "" when none is. */
export function drawable(text: string, max: number): string {
  return Array.from(text.normalize("NFC"))
    .filter((ch) => DRAWN.test(ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Whether the edition card renderer can draw a known genre, the title and the world name. */
export function canDrawEditionCard(title: string, world: string, genre: string): boolean {
  return Object.hasOwn(GENRES, genre) && Boolean(drawable(title, 120)) && Boolean(drawable(world, 120));
}
