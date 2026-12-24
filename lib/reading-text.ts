// What the reading page sets text and places from, apart from any story: the place plates a
// synthetic world carries, a chapter's number in words, and the reader's name in a line.
// Kept apart from the sample stories (lib/reading.ts) so a real reading page never loads them.

import type { WorldId } from "./catalogue";
import { storyArtSrc } from "./story-art";

export type Place = {
  name: string;
  subject: string; // what a plate of this place shows, after the world's art direction
  plate?: { src: string; alt: string; width: number; height: number };
};

export const PLACES: Record<WorldId, Record<string, Place>> = {
  holmes: {
    "brook-street": {
      name: "Brook Street, Mayfair",
      subject: "A narrow Victorian Mayfair street at dusk in thick fog, a row of iron gas lamps receding along the railings, every lamp dark except one at the far end that burns white outside a black-painted door standing slightly ajar. A lamplighter's ladder leans on the nearest post. No people.",
      plate: {
        src: storyArtSrc("brook-street.webp"),
        alt: "A foggy Mayfair street of railings and iron lamp posts, all dark but one far off outside an open door. A lamplighter’s ladder leans on the nearest post.",
        width: 1536,
        height: 1024,
      },
    },
    "baker-street": {
      name: "221B Baker Street",
      subject: "A Georgian London terrace at night in fog, a first-floor bay window lit from inside, a street door held half open on a chain, wet pavement and area railings in front. No readable numbers or signs.",
      plate: {
        src: storyArtSrc("baker-street.webp"),
        alt: "A lit bay window in a London terrace at night, the street door beside it open on its chain, rain on the pavement.",
        width: 1536,
        height: 1024,
      },
    },
    "hanway-street": {
      name: "Hanway Street",
      subject: "A narrow Fitzrovia side street at night, a public house with its blinds drawn and a thin line of light at the edge of one blind.",
      plate: {
        src: storyArtSrc("hanway-street.webp"),
        alt: "A narrow street at night in fog, a public house on the corner with its blinds drawn and a thin line of light at the edge of one.",
        width: 1536,
        height: 1024,
      },
    },
    "horseferry-road": {
      name: "The gas company’s office, Horseferry Road",
      subject: "A Victorian gasworks office at night seen from its yard, coke carts and a chained gate, one sash window in the brick office wall, the black bulk of a gasholder behind.",
      plate: {
        src: storyArtSrc("horseferry-road.webp"),
        alt: "A gasworks yard at night: a brick office with one lit window, coke carts behind a chained gate, a gasholder looming in the fog.",
        width: 1536,
        height: 1024,
      },
    },
    "mount-street": {
      name: "Mount Street, Mayfair",
      subject: "A wide Mayfair street of tall red-brick houses at night with every gas lamp out, fog lying in the road, one lantern carried up out of an area by an unseen figure.",
      plate: {
        src: storyArtSrc("mount-street.webp"),
        alt: "A terrace of tall houses at night with every lamp dark and fog lying in the road; one figure climbs the area steps with a lantern.",
        width: 1536,
        height: 1024,
      },
    },
  },
  austen: {
    "purvis-lodge": {
      name: "The breakfast room, Purvis Lodge",
      subject: "The inside of a plain Regency breakfast room on a frosty morning, a tall sash window with bare winter trees beyond, a round table with a teapot, a toast rack and a folded letter, two empty chairs. No people.",
      plate: {
        src: storyArtSrc("purvis-lodge.webp"),
        alt: "Cut-paper silhouette of a breakfast table by a tall window, a teapot, a toast rack and a folded letter between two empty chairs, frost and bare trees outside.",
        width: 1536,
        height: 1024,
      },
    },
    meryton: {
      name: "Meryton",
      subject: "A small English market-town street in winter, a coaching inn with a hanging sign shaped as a blank oval, bow-fronted shop windows, two militia officers in silhouette and a lady in a bonnet and pelisse crossing the muddy road.",
      plate: {
        src: storyArtSrc("meryton.webp"),
        alt: "Cut-paper silhouette of a snowy market-town street: two officers talking, a lady in a bonnet crossing the muddy road, a carriage at the inn.",
        width: 1536,
        height: 1024,
      },
    },
  },
};

const NUMBER_WORDS = [
  "",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
];

export function numberWord(n: number) {
  return NUMBER_WORDS[n] ?? String(n);
}

const HONORIFICS = new Set(["mr", "mrs", "miss", "ms", "dr", "sir", "lady", "lord", "captain", "capt", "colonel", "col", "rev", "reverend", "madame", "mme", "monsieur"]);
const NAME_JOINERS = new Set(["and", "&"]);

/** Whom a story is with, or null: a legacy plan with no protagonist name is shown as "The protagonist" (src/story/display-copy.ts), which is no name to ask after. */
export const namedViewpoint = (who: string | null | undefined) => (who && !/^the protagonist$/i.test(who.trim()) ? who : null);

/** {name} is the reader's full name, {first} the first word after any leading honorifics and joiners. */
export function fill(text: string, name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words.find((word) => {
    const normalized = word.toLowerCase().replace(/\.$/, "");
    return !HONORIFICS.has(normalized) && !NAME_JOINERS.has(normalized);
  }) ?? words[0] ?? name;
  return text.replaceAll("{name}", () => name).replaceAll("{first}", () => first);
}

/** Whether a text contains a name as whole words. */
export function nameIn(text: string, name: string) {
  return new RegExp(`(^|[^\\p{L}])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u").test(text);
}

/** Whether a text names a person, by their full name or their surname, as whole words. */
export const namedIn = (text: string, name: string) => nameIn(text, name) || nameIn(text, name.split(" ").at(-1)!);
