// Who a seed's premise names, read by code: the world's characters it mentions, and names that are no one's in the world, which a
// premise may not invent. A name is read as it stands in running text: "Joss's" and "Vane’s" are Joss and Vane, and a feast day
// ("Michaelmas"), a day or a month, or a title on its own, is not a person. Nothing here asks a model.
import type { WorldState } from "@/src/world/reducer";

const TITLE_WORDS = ["Mr", "Mrs", "Miss", "Ms", "Dr", "Sir", "Lady", "Lord", "Captain", "Colonel", "Major", "Inspector", "Reverend", "Professor", "Uncle", "Aunt", "Madame", "Monsieur", "Master", "Mistress", "Dame", "General", "Sergeant", "Lieutenant", "Admiral", "Doctor", "Constable", "Father", "Mother", "Brother", "Sister"];
/** Capitalised words that are no one's name: titles on their own, days, months, feast days and seasons of the year. */
const NOT_PEOPLE = new Set([
  ...TITLE_WORDS,
  "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday",
  "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December",
  "Michaelmas", "Martinmas", "Candlemas", "Lammas", "Whitsun", "Whitsunday", "Whitsuntide", "Christmas", "Easter", "Lent", "Advent", "Epiphany", "Shrovetide", "Hogmanay", "Midsummer", "Yuletide",
  "Spring", "Summer", "Autumn", "Winter",
]);
const TITLED = new RegExp(`\\b(?:${TITLE_WORDS.join("|")})\\.?\\s+\\p{Lu}[\\p{L}'’-]+`, "gu");
/** A feast whose second word would pass for a surname. */
const LADY_DAY = /\bLady Day\b/g;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A word without its possessive: Joss's, Joss’s and Joss' are Joss. A name with an apostrophe inside it (O'Brien) is left as it is. */
export const stripPossessive = (word: string) => word.replace(/['’]s?$/i, "");

/** Whether a capitalised word is one a person can be called by: not a title, a day, a month or a feast day. */
export const isPersonalWord = (word: string) => !NOT_PEOPLE.has(stripPossessive(word));

/** Active characters named in the text by their name or an alias of three letters or more, and titled names that match none of them. */
export function namesIn(state: Pick<WorldState, "entities">, text: string): { known: string[]; unknown: string[] } {
  const people = Object.values(state.entities).filter((e) => e.status === "active" && e.kind === "character");
  const known = people.filter((e) => [e.name, ...e.aliases].some((n) => n.length >= 3 && new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, "u").test(text))).map((e) => e.id);
  const forms = people.flatMap((e) => [e.name, ...e.aliases]);
  const unknown = (text.replace(LADY_DAY, "").match(TITLED) ?? []).filter((titled) => {
    const surname = stripPossessive(titled.trim().split(/\s+/).at(-1)!);
    // "Father Christmas" is not a father with a surname.
    return isPersonalWord(surname) && !forms.some((f) => f.split(/\s+/).includes(surname));
  });
  return { known: [...new Set(known)], unknown: [...new Set(unknown.map(stripPossessive))] };
}

/**
 * Capitalised words in a premise, not at the start of a sentence, that are no part of any name in the world and no title, day,
 * month or feast day, with the possessive taken off: what the model brought into the world's story that the world does not
 * hold. A place or a thing the world lacks is among them as a person is.
 */
export function strangersIn(state: Pick<WorldState, "entities">, premise: string): string[] {
  const parts = new Set(
    Object.values(state.entities)
      .flatMap((e) => [e.name, ...e.aliases])
      .flatMap((n) => n.split(/\s+/))
      .map((w) => stripPossessive(w.replace(/[.,]$/, ""))),
  );
  const words = [...premise.replace(LADY_DAY, "").matchAll(/(?<!^|[.!?]\s)\b\p{Lu}[\p{L}'’-]+/gu)].map((m) => stripPossessive(m[0]));
  return [...new Set(words.filter((w) => w.length > 1 && !parts.has(w) && isPersonalWord(w)))];
}
