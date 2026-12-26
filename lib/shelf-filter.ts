import { GENRES, LENGTHS, type Genre, type Length } from "@/lib/catalogue";
import type { Rating } from "@/src/world/operations";
import {
  BONDS,
  CONTENT_NOTICES,
  ENDINGS,
  ERAS,
  KIND_TAGS,
  MOODS,
  PACES,
  PLOTS,
  PROTAGONISTS,
  RATING_MARKS,
  SETTINGS,
  STAKES,
  STRUCTURES,
  THEMES,
  TROPES,
  type StoryTags,
} from "@/src/story/tags";
import type { Title } from "@/src/story/titles";

export type TagGroup = keyof StoryTags;
export type TagSelections = Partial<Record<TagGroup, string[]>>;
export type TagMatch = "any" | "all";

export type ShelfFilterTitle = Pick<Title, "title" | "author" | "book" | "genre" | "length"> & {
  world: Pick<Title["world"], "name" | "slug">;
  rating?: Rating;
  tags?: StoryTags;
};

export type ShelfFilterState = {
  q: string;
  genre: Genre | "";
  length: Length | "";
  world: string;
  tags: TagSelections;
  moodMatch: TagMatch;
  themeMatch: TagMatch;
  tagSearch: Partial<Record<TagGroup, string>>;
};

export type ShelfFilterParams = Readonly<Record<string, string | string[] | undefined>>;

const valueOf = (value: string | string[] | undefined) => (typeof value === "string" ? value : "");

/** A count above this is read as the first page. */
const MOST_SHOWN = 1000;

/** How many of a list an address asks to show: a whole number from the page size up, else the page size. */
export function shownCount(value: string | string[] | undefined, page: number): number {
  const count = Number(valueOf(value));
  return Number.isInteger(count) && count >= page && count <= MOST_SHOWN ? count : page;
}

export const genreFilterOptions = (Object.keys(GENRES) as Genre[]).map((value) => ({
  value,
  label: GENRES[value].label,
}));

export const lengthFilterOptions = (Object.keys(LENGTHS) as Length[]).map((value) => ({
  value,
  label: LENGTHS[value].label,
}));

const TAG_VALUES: Record<TagGroup, readonly string[]> = {
  kind: KIND_TAGS,
  moods: MOODS,
  pace: PACES,
  era: ERAS,
  setting: SETTINGS,
  themes: THEMES,
  bonds: BONDS,
  tropes: TROPES,
  plot: PLOTS,
  stakes: STAKES,
  protagonist: PROTAGONISTS,
  structure: STRUCTURES,
  ending: ENDINGS,
  notices: CONTENT_NOTICES,
};
const TAG_KEYS = Object.keys(TAG_VALUES) as TagGroup[];
const SINGLE_CHOICE = new Set<TagGroup>(["pace", "era", "ending", "stakes"]);
const KIND_HEADINGS = [
  "Fantasy",
  "Science fiction",
  "Horror",
  "Mystery",
  "Romance",
  "Thriller",
  "Adventure",
  "Historical",
  "Literary",
  "Comedy",
  "Drama",
  "Slice of life",
  "War",
  "Western",
  "Mythology and folklore",
  "Political",
  "Sports",
  "Coming-of-age",
  "Family",
  "Survival",
  "Dystopia",
  "Magical realism",
] as const;
const KIND_SECTIONS = KIND_HEADINGS.map((heading, index) => ({
  heading,
  tags: KIND_TAGS.slice(index * 2, index * 2 + 2),
}));
export const TAG_GROUP_DEFINITIONS: { key: TagGroup; label: string }[] = [
  { key: "moods", label: "Mood" },
  { key: "pace", label: "Pace" },
  { key: "era", label: "Era" },
  { key: "setting", label: "Setting" },
  { key: "themes", label: "Themes" },
  { key: "bonds", label: "Bonds" },
  { key: "tropes", label: "Tropes" },
  { key: "plot", label: "Plot" },
  { key: "stakes", label: "Stakes" },
  { key: "protagonist", label: "Protagonist" },
  { key: "structure", label: "Structure" },
  { key: "ending", label: "Ending" },
];

const isAllowedTag = (value: string, rating: Rating) => {
  const mark = (RATING_MARKS as Record<string, "T" | "A" | undefined>)[value];
  return mark === undefined || (mark === "T" ? rating !== "everyone" : rating === "adults");
};

/** Tags checked against the world's current rating, including the rule for a Teen lead. */
export function tagsForRating(tags: StoryTags | undefined, rating: Rating): StoryTags | undefined {
  if (!tags) return undefined;
  const moods = tags.moods.filter((tag) => isAllowedTag(tag, rating));
  const protagonist = tags.protagonist.filter((tag) => isAllowedTag(tag, rating));
  const teenLead = protagonist.includes("Teen");
  return {
    ...tags,
    moods,
    protagonist,
    kind: teenLead ? tags.kind.filter((tag) => tag !== "Slow burn" && tag !== "Forced proximity") : tags.kind,
    tropes: teenLead ? tags.tropes.filter((tag) => tag !== "Enemies to lovers") : tags.tropes,
  };
}

function tagsOf(title: ShelfFilterTitle) {
  return title.rating ? tagsForRating(title.tags, title.rating) : title.tags;
}

type TagCounts = Record<TagGroup, Map<string, number>>;

function countsFor(titles: readonly ShelfFilterTitle[]): TagCounts {
  const counts = Object.fromEntries(TAG_KEYS.map((key) => [key, new Map<string, number>()])) as TagCounts;
  for (const title of titles) {
    const tags = tagsOf(title);
    if (!tags) continue;
    for (const key of TAG_KEYS) {
      for (const tag of tags[key]) counts[key].set(tag, (counts[key].get(tag) ?? 0) + 1);
    }
  }
  return counts;
}

/** Text as the search compares it: without case, accents, apostrophes (typed one way and printed another) or a possessive's s. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}|['’‘](s\b)?/giu, "").toLowerCase();

function baseMatches(title: ShelfFilterTitle, filters: Pick<ShelfFilterState, "q" | "genre" | "length" | "world">) {
  // Every word typed, in any order, each of them a part of the title, its author, its source book or its world's name.
  const names = plain(`${title.title} ${title.author ?? ""} ${title.book ?? ""} ${title.world.name}`);
  const matchesQuery = plain(filters.q).split(/\s+/).every((word) => names.includes(word));
  return (
    matchesQuery &&
    (!filters.genre || title.genre === filters.genre) &&
    (!filters.length || title.length === filters.length) &&
    (!filters.world || title.world.slug === filters.world)
  );
}

function tagValues(params: ShelfFilterParams, key: TagGroup) {
  const value = params[key];
  return (Array.isArray(value) ? value : value === undefined ? [] : [value]).filter((item) => typeof item === "string" && item.length > 0);
}

function matchOf(value: string | string[] | undefined): TagMatch {
  return value === "all" ? "all" : "any";
}

/** Read only the supported filter values, using worlds that are actually on this shelf. */
export function shelfFilterState(titles: readonly ShelfFilterTitle[], params: ShelfFilterParams): ShelfFilterState {
  const q = valueOf(params.q).trim().slice(0, 100);
  const genre = valueOf(params.genre);
  const length = valueOf(params.length);
  const world = valueOf(params.world);
  const worlds = new Set(titles.map((title) => title.world.slug));
  const base: Pick<ShelfFilterState, "q" | "genre" | "length" | "world"> = {
    q,
    genre: Object.keys(GENRES).includes(genre) ? (genre as Genre) : "",
    length: Object.keys(LENGTHS).includes(length) ? (length as Length) : "",
    world: worlds.has(world) ? world : "",
  };
  const baseTitles = titles.filter((title) => baseMatches(title, base));
  const counts = countsFor(baseTitles);
  const tags: TagSelections = {};
  const tagSearch: Partial<Record<TagGroup, string>> = {};

  for (const key of TAG_KEYS) {
    const inUse = counts[key];
    const values = [...new Set(tagValues(params, key))].filter((tag) => inUse.has(tag));
    const selected = SINGLE_CHOICE.has(key) ? values.slice(0, 1) : values;
    if (selected.length) Object.assign(tags, { [key]: selected });
    const search = valueOf(params[`search_${key}`]).trim().slice(0, 80);
    if (inUse.size > 15 && search) Object.assign(tagSearch, { [key]: search });
  }

  return {
    ...base,
    tags,
    moodMatch: matchOf(params.moodMatch),
    themeMatch: matchOf(params.themeMatch),
    tagSearch,
  };
}

/** The tag controls available among titles matching search, genre, length and world. */
export function shelfTagOptions(titles: readonly ShelfFilterTitle[], filters: ShelfFilterState) {
  const baseTitles = titles.filter((title) => baseMatches(title, filters));
  const counts = countsFor(baseTitles);
  const optionList = (key: TagGroup) => {
    const search = filters.tagSearch[key]?.toLocaleLowerCase() ?? "";
    const selected = new Set(filters.tags[key] ?? []);
    return TAG_VALUES[key]
      .flatMap((value) => {
        const count = counts[key].get(value) ?? 0;
        return count ? [{ value, count }] : [];
      })
      .filter((option) => !search || option.value.toLocaleLowerCase().includes(search) || selected.has(option.value));
  };

  const kindOptions = optionList("kind");
  const byKind = new Map(KIND_SECTIONS.map(({ heading, tags }) => [heading, tags.flatMap((value) => {
    const option = kindOptions.find((item) => item.value === value);
    return option ? [option] : [];
  })]));

  return {
    kinds: KIND_SECTIONS.flatMap(({ heading }) => {
      const options = byKind.get(heading) ?? [];
      return options.length ? [{ heading, options }] : [];
    }),
    kindSearchable: counts.kind.size > 15,
    groups: TAG_GROUP_DEFINITIONS.flatMap(({ key, label }) => {
      const options = optionList(key);
      return options.length ? [{ key, label, options, singleChoice: SINGLE_CHOICE.has(key), searchable: counts[key].size > 15 }] : [];
    }),
    notices: optionList("notices"),
  };
}

export function activeFilterCount(filters: ShelfFilterState) {
  return Number(Boolean(filters.q)) + Number(Boolean(filters.genre)) + Number(Boolean(filters.length)) + Number(Boolean(filters.world)) +
    Object.values(filters.tags).reduce((count, values) => count + (values?.length ?? 0), 0);
}

/** Match a title's title, world, selected catalogue values and story tags without changing the shelf. */
export function filterShelfTitles<T extends ShelfFilterTitle>(titles: readonly T[], filters: ShelfFilterState): T[] {
  return titles.filter((title) => {
    if (!baseMatches(title, filters)) return false;
    const tags = tagsOf(title);
    return TAG_KEYS.every((key) => {
      const selected = filters.tags[key] ?? [];
      if (!selected.length) return true;
      const values = tags?.[key] ?? [];
      if (key === "notices") return !selected.some((tag) => values.includes(tag as never));
      const matchAll = (key === "moods" && filters.moodMatch === "all") || (key === "themes" && filters.themeMatch === "all");
      return SINGLE_CHOICE.has(key)
        ? (values as readonly string[]).includes(selected[0])
        : matchAll
          ? selected.every((tag) => (values as readonly string[]).includes(tag))
          : selected.some((tag) => (values as readonly string[]).includes(tag));
    });
  });
}

type RemovedFilter = { field: "q" | "genre" | "length" | "world" } | { tag: TagGroup; value: string };

/** The GET address after removing one filter, preserving the others and their match mode. */
export function shelfFilterHref(filters: ShelfFilterState, remove?: RemovedFilter): string {
  const params = new URLSearchParams();
  if (filters.q && !(remove && "field" in remove && remove.field === "q")) params.set("q", filters.q);
  if (filters.genre && !(remove && "field" in remove && remove.field === "genre")) params.set("genre", filters.genre);
  if (filters.length && !(remove && "field" in remove && remove.field === "length")) params.set("length", filters.length);
  if (filters.world && !(remove && "field" in remove && remove.field === "world")) params.set("world", filters.world);

  for (const key of TAG_KEYS) {
    const values = (filters.tags[key] ?? []).filter((value) => !(remove && "tag" in remove && remove.tag === key && remove.value === value));
    for (const value of values) params.append(key, value);
    if (values.length && key === "moods" && filters.moodMatch === "all") params.set("moodMatch", "all");
    if (values.length && key === "themes" && filters.themeMatch === "all") params.set("themeMatch", "all");
    const search = filters.tagSearch[key];
    if (search) params.set(`search_${key}`, search);
  }
  // `find` keeps the search open when the last filter goes.
  return `/?${params.toString() || "find=1"}`;
}
