// Name lists from a book's own characters, by code alone: the given names and surnames its people carry, so a person a
// story invents sounds like the book's. Each character's name and aliases are split after any honorific ("Miss Elizabeth
// Bennet": given Elizabeth, surname Bennet), and an honorific says which given names are a man's or a woman's.
import { NAMES_MAX, type NameLists } from "@/src/world/operations";

type Sex = "masculine" | "feminine";

/** Words before a name, with what they say of the bearer. After Mr, Dr or Captain one word is a surname; after Sir or Dame, a given name. */
const HONORIFICS: Record<string, { sex?: Sex; takes: "surname" | "given" | "either"; /** A single word after it may be a given name: "Miss Elizabeth". */ first?: true }> = {
  mr: { sex: "masculine", takes: "surname" },
  mister: { sex: "masculine", takes: "surname" },
  monsieur: { sex: "masculine", takes: "surname" },
  herr: { sex: "masculine", takes: "surname" },
  master: { sex: "masculine", takes: "surname", first: true },
  uncle: { sex: "masculine", takes: "surname", first: true },
  mrs: { sex: "feminine", takes: "surname" },
  miss: { sex: "feminine", takes: "surname", first: true },
  ms: { sex: "feminine", takes: "surname" },
  madame: { sex: "feminine", takes: "surname" },
  mme: { sex: "feminine", takes: "surname" },
  mademoiselle: { sex: "feminine", takes: "surname" },
  mlle: { sex: "feminine", takes: "surname" },
  aunt: { sex: "feminine", takes: "surname", first: true },
  sir: { sex: "masculine", takes: "given" },
  dame: { sex: "feminine", takes: "given" },
  lord: { sex: "masculine", takes: "either" },
  lady: { sex: "feminine", takes: "either" },
  baron: { sex: "masculine", takes: "either" },
  baroness: { sex: "feminine", takes: "either" },
  count: { sex: "masculine", takes: "either" },
  countess: { sex: "feminine", takes: "either" },
  dr: { takes: "surname" },
  doctor: { takes: "surname" },
  captain: { takes: "surname" },
  capt: { takes: "surname" },
  colonel: { takes: "surname" },
  col: { takes: "surname" },
  major: { takes: "surname" },
  general: { takes: "surname" },
  lieutenant: { takes: "surname" },
  lt: { takes: "surname" },
  sergeant: { takes: "surname" },
  inspector: { takes: "surname" },
  admiral: { takes: "surname" },
  professor: { takes: "surname" },
  prof: { takes: "surname" },
  reverend: { takes: "surname" },
  rev: { takes: "surname" },
  cousin: { takes: "surname", first: true },
  old: { takes: "either" },
  young: { takes: "either" },
  little: { takes: "either" },
  poor: { takes: "either" },
  dear: { takes: "either" },
  good: { takes: "either" },
};

/** Lower-case words inside a surname: "de Bourgh", "van der Berg". */
const PARTICLES = new Set(["de", "du", "des", "di", "da", "del", "della", "van", "von", "der", "den", "la", "le", "ap", "ab"]);
const WORD = /^\p{Lu}[\p{L}\p{M}'’-]*$/u;
const INITIAL = /^\p{Lu}\.?$/u;
const SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;
const bare = (t: string) => t.replace(/\.$/, "");

interface Reading {
  /** The last title before the name words, which says what a single word after it is. */
  honorific: string | null;
  sex: Sex | null;
  /** The name words; null when the string is not a name: a description, a possessive, a title and a place. */
  words: string[] | null;
}

/** A name or alias as its titles and name words: "the Reverend Mr. Collins" is honorific mr, masculine, ["Collins"]. */
function read(text: string): Reading {
  let tokens = text.trim().split(/\s+/).filter(Boolean);
  if (/^(the|a|an)$/i.test(tokens[0] ?? "")) tokens = tokens.slice(1);
  let honorific: string | null = null;
  let sex: Sex | null = null;
  for (; tokens.length && HONORIFICS[bare(tokens[0]).toLowerCase()]; tokens = tokens.slice(1)) {
    honorific = bare(tokens[0]).toLowerCase();
    sex = sex ?? HONORIFICS[honorific].sex ?? null;
  }
  const words = tokens.filter((t) => !SUFFIX.test(t)).map(bare);
  // Capitalised words, with lower-case particles between them: not "the lady of the house", not "Darcy's".
  const name = words.length > 0 && words.every((w, i) => (WORD.test(w) && !/['’]s$/i.test(w)) || (PARTICLES.has(w) && i > 0 && i < words.length - 1));
  return { honorific, sex, words: name ? words : null };
}

/** Where the surname begins: at the first particle after a given name, else at the last word. */
function surnameStart(words: string[]): number {
  const particle = words.findIndex((w, i) => i > 0 && PARTICLES.has(w));
  return particle > 0 ? particle : words.length - 1;
}

/**
 * The given names (by sex, where the bearer's honorific or one of their other names shows it) and surnames of the
 * characters given, most important first: past `NAMES_MAX` a list keeps the names of the first characters. A name of two
 * words or more is split into given names and surname. One word after an honorific is a surname after Mr, Mrs, Miss or
 * Dr, a given name after Sir or Dame, and after Lord or Lady whichever the book shows it to be elsewhere; after Miss,
 * Master, Aunt or Uncle it is a given name when the book shows it is one elsewhere ("Miss Elizabeth", for "Elizabeth Bennet"). One word with no honorific is left out: nothing says which it is.
 */
export function mineNames(characters: { name: string; aliases: string[] }[]): NameLists {
  const readings = characters.map((c) => [c.name, ...c.aliases].map(read));
  // A character is a man or a woman when their names show only one.
  const sexes = readings.map((names) => {
    const shown = new Set(names.flatMap((n) => (n.sex ? [n.sex] : [])));
    return shown.size === 1 ? [...shown][0] : null;
  });
  const given = new Map<string, Set<Sex | null>>();
  const surnames = new Set<string>();
  const addGiven = (word: string, sex: Sex | null) => given.set(word, (given.get(word) ?? new Set()).add(sex));
  const single: { sex: Sex | null; honorific: string; word: string }[] = [];
  readings.forEach((names, i) => {
    for (const { honorific, words } of names) {
      if (!words) continue;
      if (words.length === 1) {
        if (!honorific) continue;
        if (HONORIFICS[honorific].takes === "given") addGiven(words[0], sexes[i]);
        else single.push({ sex: sexes[i], honorific, word: words[0] });
        continue;
      }
      const start = surnameStart(words);
      surnames.add(words.slice(start).join(" "));
      for (const w of words.slice(0, start).filter((x) => !INITIAL.test(x))) addGiven(w, sexes[i]);
    }
  });
  const knownGiven = new Set(given.keys());
  const knownSurname = new Set(surnames);
  for (const { sex, honorific, word } of single) {
    const { takes, first } = HONORIFICS[honorific];
    if ((first || takes === "either") && knownGiven.has(word) && !knownSurname.has(word)) addGiven(word, sex);
    else if (takes === "surname" || knownSurname.has(word)) surnames.add(word);
  }
  const listed = (sex: Sex) => [...given].filter(([, s]) => s.has(sex)).map(([w]) => w);
  const [masculine, feminine] = [new Set(listed("masculine")), new Set(listed("feminine"))];
  // A name the book shows for neither sex is listed as unmarked only when it is shown for neither anywhere.
  const unmarked = [...given].filter(([w, s]) => s.has(null) && !masculine.has(w) && !feminine.has(w)).map(([w]) => w);
  const cut = (words: Iterable<string>) => [...words].slice(0, NAMES_MAX).sort();
  return { given: { masculine: cut(masculine), feminine: cut(feminine), unmarked: cut(unmarked) }, surnames: cut(surnames) };
}
